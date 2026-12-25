// The library: the download directory as truth, SQLite as cache (ADR 0009).
import { createHash, randomUUID } from 'node:crypto'
import type { Dirent, Stats } from 'node:fs'
import { mkdir, open, readdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { dirname, extname, join, relative } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { splitIdSuffix, splitPlaylistSuffix, splitProtectedSuffix } from '../../shared/names.ts'
import type {
  FileRef,
  LibraryFile,
  LibraryFolder,
  LibraryResponse,
} from '../../shared/schemas/index.ts'
import { AppError } from '../errors.ts'
import type { Logger } from '../logging/logger.ts'
import {
  AUDIO_EXTENSIONS,
  compareFolderNames,
  MEDIA_EXTENSIONS,
  pickFreeName,
  sanitiseBaseName,
  sanitiseFolderName,
} from '../naming.ts'
import { resolveLibraryFile, resolveLibraryFolder } from '../paths.ts'
import { directPlays } from '../playback.ts'
import { Limiter, SerialQueue } from '../queue.ts'
import type { MediaInfo, MediaTool } from './media.ts'

interface FileRow {
  /** Relative to the download root: "name", or "folder/name" for a file in a folder. */
  path: string
  size: number
  mtime_ms: number
  created_ms: number
  duration_sec: number | null
  source_url: string | null
  meta_done: number
  /** JSON of the probe's MediaInfo; null with meta_done = 1 means the probe failed. */
  media: string | null
  /** null: not generated yet; '': none possible; otherwise the JPEG's file name in the thumbs dir. */
  thumb: string | null
}

export interface FinaliseRequest {
  /** The finished file inside the job directory. */
  sourcePath: string
  baseName: string
  videoId: string
  /** Sanitised target folder, created when missing; null is the download root. */
  folder: string | null
  sourceUrl: string | null
  durationSec: number | null
}

export interface FinaliseResult {
  /** The folder as it is spelled on disk, which may differ in case from the request. */
  folder: string | null
  fileName: string
  /** True when a file for the same video was already there; the new download was discarded. */
  skipped: boolean
}

/** A video Apple TV can't direct play, as it was when it was probed (ADR 0017). */
export interface UnplayableFile {
  ref: FileRef
  videoId: string
  size: number
  mtimeMs: number
  info: MediaInfo
}

export interface LibraryOptions {
  downloadsDir: string
  thumbsDir: string
  db: DatabaseSync
  media: MediaTool
  /** Called after a file's media details are stored. */
  onProbed?: () => void
  /** The `library` logger (ADR 0016). */
  log: Logger
}

interface FileVersion {
  path: string
  size: number
  mtimeMs: number
}

interface Probed extends FileVersion {
  info: MediaInfo | null
}

const BACKGROUND_PROBES = 2
const PROBE_ANNOUNCE_INTERVAL_MS = 2_000
/** Holds an original while its replacement moves in; unlike work in progress, never cleared. */
const REPLACED_DIR = '.replaced'

const isMediaFile = (name: string): boolean =>
  !name.startsWith('.') && MEDIA_EXTENSIONS.has(extname(name).toLowerCase())

// Dirent types come from lstat, so symlinked folders are left out.
const isFolder = (entry: Dirent): boolean => entry.isDirectory() && !entry.name.startsWith('.')

/** The sanitised video id a file name carries (ADR 0006), or ''. */
const videoIdOf = (name: string): string =>
  splitIdSuffix(name.slice(0, -extname(name).length)).idSuffix.slice(2, -1)

const createdMs = (stats: Stats): number =>
  Math.trunc(stats.birthtimeMs > 0 ? stats.birthtimeMs : stats.mtimeMs)

/** The size of a finished file, once its contents are safely stored. */
async function flushedSize(path: string): Promise<number> {
  const file = await open(path, 'r+')
  try {
    await file.sync()
    return (await file.stat()).size
  } finally {
    await file.close()
  }
}

const keyOf = ({ folder, name }: FileRef): string => (folder === null ? name : `${folder}/${name}`)

/** Neither folder nor file names contain "/", so the first one separates them. */
function refOf(path: string): FileRef {
  const slash = path.indexOf('/')
  return slash < 0
    ? { folder: null, name: path }
    : { folder: path.slice(0, slash), name: path.slice(slash + 1) }
}

function thumbFileName(path: string, size: number, mtimeMs: number): string {
  return `${createHash('sha1').update(`${path}\0${size}\0${mtimeMs}`).digest('hex')}.jpg`
}

export class Library {
  readonly #dir: string
  readonly #thumbsDir: string
  readonly #db: DatabaseSync
  readonly #media: MediaTool
  readonly #onProbed: () => void
  readonly #log: Logger
  readonly #queue = new SerialQueue()
  readonly #thumbnailLimiter = new Limiter(2)
  /** Keyed by file version, so a changed file never shares an older version's probe. */
  readonly #probesInFlight = new Map<string, Promise<Probed>>()
  /** Paths waiting for a background probe slot, in arrival order. */
  readonly #probeBacklog = new Set<string>()
  #backgroundProbes = 0
  #unannouncedProbes = false
  #lastProbeAnnouncement = 0
  readonly #thumbnailsInFlight = new Map<string, Promise<string | null>>()
  readonly #thumbnailTemps = new Set<string>()
  // Time-seeded so a client never mistakes a restarted server's revision for the one it holds.
  #rev = Date.now()
  #mutationSeq = 0
  #scan: { seq: number; promise: Promise<void> } | null = null

  constructor(options: LibraryOptions) {
    this.#dir = options.downloadsDir
    this.#thumbsDir = options.thumbsDir
    this.#db = options.db
    this.#media = options.media
    this.#onProbed = options.onProbed ?? ((): void => {})
    this.#log = options.log
  }

  /** Bumped whenever the index or the folders change (ADR 0009); polled via GET /api/jobs. */
  get rev(): number {
    return this.#rev
  }

  async list(): Promise<LibraryResponse> {
    await this.rescan()
    const rows = this.#db.prepare('SELECT * FROM files').all() as unknown as FileRow[]
    return { files: rows.map(toLibraryFile), libraryRev: this.#rev }
  }

  /** Joins a pending rescan only if it was queued after the latest mutation. */
  rescan(): Promise<void> {
    if (this.#scan && this.#scan.seq === this.#mutationSeq) return this.#scan.promise
    const scan = {
      seq: this.#mutationSeq,
      promise: this.#queue.run(() => this.#reconcile()),
    }
    this.#scan = scan
    // Callers handle the scan's failure; this chain only forgets it once settled.
    scan.promise
      .finally(() => {
        if (this.#scan === scan) this.#scan = null
      })
      .catch(() => {})
    return scan.promise
  }

  /** The folders on disk, empty ones included; read in the queue so no mutation is half-done. */
  folders(): Promise<LibraryFolder[]> {
    return this.#queue.run(async () => {
      const folders: LibraryFolder[] = []
      for (const name of await this.#folderNames()) {
        const entries = await readdir(join(this.#dir, name)).catch(() => null)
        if (entries) folders.push({ name, empty: entries.length === 0 })
      }
      return folders
    })
  }

  /**
   * Maps each sanitised video id found in a file name to that file (ADR 0006), read from disk.
   * The root and every folder count: the library keeps one copy per video wherever it is.
   */
  async existingByVideoId(): Promise<Map<string, FileRef>> {
    const byId = new Map<string, FileRef>()
    for (const { ref } of await this.#mediaOnDisk()) {
      // Ids are case-sensitive: YouTube ids that differ only by case are different videos.
      const id = videoIdOf(ref.name)
      if (id && !byId.has(id)) byId.set(id, ref)
    }
    return byId
  }

  /**
   * Moves a finished download into its folder under a free name (ADR 0001, 0006, 0009), unless a
   * file for the same video is already in the library: then the download is discarded.
   */
  finalise(request: FinaliseRequest): Promise<FinaliseResult> {
    return this.#mutate(async () => {
      const existing = (await this.existingByVideoId()).get(request.videoId)
      if (existing) {
        await rm(request.sourcePath, { force: true })
        return { folder: existing.folder, fileName: existing.name, skipped: true }
      }
      const folder = request.folder === null ? null : await this.#ensureFolder(request.folder)
      const ext = extname(request.sourcePath)
      const fileName = pickFreeName(
        request.baseName,
        request.videoId,
        ext,
        await this.#takenNames(folder),
      )
      const target = join(this.#folderPath(folder), fileName)
      await rename(request.sourcePath, target)
      const stats = await stat(target)
      this.#upsert({
        path: keyOf({ folder, name: fileName }),
        size: stats.size,
        mtime_ms: Math.trunc(stats.mtimeMs),
        created_ms: createdMs(stats),
        duration_sec: request.durationSec,
        source_url: request.sourceUrl,
        meta_done: 0,
        media: null,
        thumb: null,
      })
      this.#rev += 1
      this.#probePending()
      this.#log.debug({ folder, file: fileName }, `Added "${keyOf({ folder, name: fileName })}"`)
      return { folder, fileName, skipped: false }
    })
  }

  /**
   * The mp4 videos known not to direct play, newest first. Only those with a video id and a source
   * link: replacing one is lossy, and these can be downloaded again (ADR 0017).
   */
  unplayable(): UnplayableFile[] {
    const rows = this.#db
      .prepare(
        'SELECT * FROM files WHERE media IS NOT NULL AND source_url IS NOT NULL ORDER BY created_ms DESC, path',
      )
      .all() as unknown as FileRow[]
    return rows.flatMap((row): UnplayableFile[] => {
      const ref = refOf(row.path)
      const videoId = videoIdOf(ref.name)
      const info = storedInfo(row)
      if (!info?.details.video || directPlays(info.details.video) !== false) return []
      if (!videoId || extname(ref.name).toLowerCase() !== '.mp4') return []
      return [{ ref, videoId, size: row.size, mtimeMs: row.mtime_ms, info }]
    })
  }

  /** The path of this version of a file, wherever it is now; null once changed or deleted. */
  locate(file: UnplayableFile): Promise<string | null> {
    return this.#queue.run(async () => {
      const ref = await this.#locate(file)
      return ref && this.filePath(ref)
    })
  }

  /**
   * Puts a converted file in the original's place, wherever that was renamed or moved to (ADR
   * 0017). Null, leaving `sourcePath` alone, when the original was changed or deleted.
   */
  replace(original: UnplayableFile, sourcePath: string): Promise<FileRef | null> {
    return this.#mutate(async () => {
      const ref = await this.#locate(original)
      if (!ref) return null
      const key = keyOf(ref)
      const target = await this.#requireFile(ref)
      const row = this.#row(key) ?? (await this.#rowFromDisk(key, target))
      const stats = await this.#swapIn(sourcePath, target, key)
      await this.#removeThumb(row).catch(() => {})
      this.#upsert({
        ...newRow(key, stats),
        created_ms: row.created_ms,
        duration_sec: row.duration_sec,
        source_url: row.source_url,
      })
      this.#rev += 1
      this.#probePending()
      return ref
    })
  }

  rename(ref: FileRef, baseName: string): Promise<LibraryFile> {
    return this.#mutate(async () => {
      const path = await this.#requireFile(ref)
      const base = sanitiseBaseName(baseName)
      if (!base) throw new AppError('invalid_name', 'Enter a name.')
      const { folder, name } = ref
      const newName = base + splitProtectedSuffix(name).suffix
      const existing = this.#row(keyOf(ref)) ?? (await this.#rowFromDisk(keyOf(ref), path))
      if (newName === name) return toLibraryFile(existing)

      const taken = await this.#takenNames(folder)
      taken.delete(name.toLowerCase())
      if (taken.has(newName.toLowerCase())) {
        throw new AppError('conflict', `A file named "${newName}" already exists.`)
      }
      const parent = this.#folderPath(folder)
      if (newName.toLowerCase() === name.toLowerCase()) {
        await this.#renameCaseOnly(parent, name, newName)
      } else await rename(path, join(parent, newName))

      const renamed = await this.#reindex(existing, { folder, name: newName })
      this.#rev += 1
      this.#log.info({ folder, from: name, to: newName }, `Renamed "${keyOf(ref)}" to "${newName}"`)
      return toLibraryFile(renamed)
    })
  }

  /** Moves a file to another folder, creating it when missing; null is the download root. */
  move(ref: FileRef, target: string | null): Promise<LibraryFile> {
    return this.#mutate(async () => {
      const path = await this.#requireFile(ref)
      let folder: string | null = null
      if (target !== null) {
        const wanted = sanitiseFolderName(target)
        if (!wanted) throw new AppError('invalid_name', 'Enter a folder name.')
        folder = await this.#ensureFolder(wanted)
      }
      const existing = this.#row(keyOf(ref)) ?? (await this.#rowFromDisk(keyOf(ref), path))
      if (folder === ref.folder) return toLibraryFile(existing)
      if ((await this.#takenNames(folder)).has(ref.name.toLowerCase())) {
        const where = folder === null ? 'outside any folder' : `in "${folder}"`
        throw new AppError('conflict', `A file named "${ref.name}" is already ${where}.`)
      }
      await rename(path, join(this.#folderPath(folder), ref.name))
      const moved = await this.#reindex(existing, { folder, name: ref.name })
      this.#rev += 1
      this.#probePending()
      this.#log.info(
        { from: ref.folder, to: folder, file: ref.name },
        `Moved "${keyOf(ref)}" to ${folder === null ? 'no folder' : `"${folder}"`}`,
      )
      return toLibraryFile(moved)
    })
  }

  delete(ref: FileRef): Promise<void> {
    return this.#mutate(async () => {
      const path = await this.#requireFile(ref)
      await unlink(path)
      await this.#forget(keyOf(ref))
      this.#rev += 1
      this.#log.info({ folder: ref.folder, file: ref.name }, `Deleted "${keyOf(ref)}"`)
    })
  }

  createFolder(name: string): Promise<LibraryFolder> {
    return this.#mutate(async () => {
      const wanted = sanitiseFolderName(name)
      if (!wanted) throw new AppError('invalid_name', 'Enter a folder name.')
      const clash = await this.#rootEntry(wanted)
      if (clash) throw new AppError('conflict', `"${clash.name}" already exists.`)
      await this.#rejectSecondLink(wanted, null)
      await this.#makeFolder(wanted)
      this.#log.info({ folder: wanted }, `Created folder "${wanted}"`)
      return { name: wanted, empty: true }
    })
  }

  /** Renames a folder; another folder with that name is a conflict, never a merge (ADR 0009). */
  renameFolder(folder: string, name: string): Promise<LibraryFolder> {
    return this.#mutate(async () => {
      const path = await this.#requireFolder(folder)
      const wanted = sanitiseFolderName(name)
      if (!wanted) throw new AppError('invalid_name', 'Enter a folder name.')
      const empty = (await readdir(path)).length === 0
      if (wanted === folder) return { name: folder, empty }
      // Another entry may differ from this folder only by case, on a case-sensitive volume.
      const clash = (await readdir(this.#dir)).find(
        (entry) => entry !== folder && entry.toLowerCase() === wanted.toLowerCase(),
      )
      if (clash) throw new AppError('conflict', `"${clash}" already exists.`)
      await this.#rejectSecondLink(wanted, folder)
      if (wanted.toLowerCase() === folder.toLowerCase()) {
        await this.#renameCaseOnly(this.#dir, folder, wanted)
      } else await rename(path, join(this.#dir, wanted))

      const prefix = `${folder}/`
      const rows = this.#db
        .prepare('SELECT * FROM files WHERE substr(path, 1, ?) = ?')
        .all(prefix.length, prefix) as unknown as FileRow[]
      for (const row of rows) await this.#reindex(row, { ...refOf(row.path), folder: wanted })
      this.#rev += 1
      this.#probePending()
      this.#log.info({ from: folder, to: wanted }, `Renamed folder "${folder}" to "${wanted}"`)
      return { name: wanted, empty }
    })
  }

  /** Deletes a folder only when nothing at all is in it on disk (ADR 0009). */
  deleteFolder(folder: string): Promise<void> {
    return this.#mutate(async () => {
      const path = await this.#requireFolder(folder)
      const entries = await readdir(path)
      if (entries.length > 0) {
        throw new AppError(
          'conflict',
          entries.some(isMediaFile)
            ? `"${folder}" isn't empty. Move or delete its files first.`
            : `"${folder}" holds files the library doesn't show, like hidden or non-media files.`,
        )
      }
      await rmdir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') {
          throw new AppError('conflict', `"${folder}" isn't empty.`)
        }
        throw error
      })
      this.#rev += 1
      this.#log.info({ folder }, `Deleted folder "${folder}"`)
    })
  }

  /** Validated absolute path for streaming, or null. */
  filePath(ref: FileRef): Promise<string | null> {
    return resolveLibraryFile(this.#dir, ref.folder, ref.name)
  }

  /** Path of the file's JPEG thumbnail, generating it on first use; null when none can be made. */
  async thumbnail(ref: FileRef): Promise<string | null> {
    const key = keyOf(ref)
    const path = await this.filePath(ref)
    const row = path ? this.#row(key) : null
    if (!path || !row || row.thumb === '') return null
    if (row.thumb) {
      const existing = join(this.#thumbsDir, row.thumb)
      if (await stat(existing).catch(() => null)) return existing
    }
    let pending = this.#thumbnailsInFlight.get(key)
    if (!pending) {
      pending = this.#makeThumbnail(key).finally(() => this.#thumbnailsInFlight.delete(key))
      this.#thumbnailsInFlight.set(key, pending)
    }
    return pending
  }

  /**
   * On the case-insensitive share a direct case-only rename is a silent no-op, so it goes through
   * a hidden temporary name. A stale kernel lookup of the new name can still turn the second step
   * into a no-op; that is detected, and the entry is put back under its old name.
   */
  async #renameCaseOnly(parent: string, name: string, newName: string): Promise<void> {
    const path = join(parent, name)
    const hidden = `.rename-${randomUUID()}`
    const temporary = join(parent, hidden)
    await rename(path, temporary)
    const renamed = await rename(temporary, join(parent, newName)).then(
      () => true,
      () => false,
    )
    // Applied only when the temporary name is gone and the new one is listed.
    const entries = await readdir(parent)
    if (renamed && !entries.includes(hidden) && entries.includes(newName)) return
    await rename(temporary, path)
    throw new AppError(
      'conflict',
      "The share didn't apply a change of letter case only. Rename it to a different name first.",
    )
  }

  /**
   * Moves a file onto `target`, setting the original aside until the new one is confirmed. An
   * original left there by a crash or a failing share is settled later, which needs the new file's
   * size: it is the first part of the path.
   */
  async #swapIn(sourcePath: string, target: string, key: string): Promise<Stats> {
    const size = await flushedSize(sourcePath)
    const aside = join(this.#dir, REPLACED_DIR, String(size), key)
    const original = await stat(target)
    await mkdir(dirname(aside), { recursive: true })
    await rename(target, aside)
    // The share can ignore a rename without an error (see #renameCaseOnly).
    if ((await stat(aside)).size !== original.size) throw new Error("the share didn't apply a move")
    let stats: Stats
    try {
      await rename(sourcePath, target)
      stats = await stat(target)
      if (stats.size !== size) throw new Error("the share didn't apply the replacement")
    } catch (error) {
      await rename(aside, target)
      await this.#removeEmptyAsideDirs()
      throw error
    }
    await unlink(aside).catch((error: unknown) =>
      this.#log.warn({ err: error, file: key }, `Couldn't remove the replaced "${key}" yet`),
    )
    await this.#removeEmptyAsideDirs()
    return stats
  }

  /**
   * Finishes interrupted replacements. An original is only deleted when its complete replacement is
   * in its place; otherwise it goes back.
   */
  async #settleReplacements(): Promise<void> {
    const root = join(this.#dir, REPLACED_DIR)
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => null)
    if (!entries) return
    for (const entry of entries.filter((item) => item.isFile() && isMediaFile(item.name))) {
      const aside = join(entry.parentPath, entry.name)
      const [size, ...rest] = relative(root, aside).split('/')
      const key = rest.join('/')
      const { folder, name } = refOf(key)
      try {
        const home = folder === null ? null : await this.#ensureFolder(folder)
        const target = join(this.#folderPath(home), name)
        const replacement = await stat(target).catch(() => null)
        if (replacement?.size === Number(size)) await unlink(aside)
        else {
          await rename(aside, target)
          this.#log.warn(
            { folder: home, file: name },
            `Restored "${key}" after a failed replacement`,
          )
        }
      } catch (error) {
        this.#log.warn({ err: error, folder, file: name }, `Couldn't settle the replaced "${key}"`)
      }
    }
    await this.#removeEmptyAsideDirs()
  }

  async #removeEmptyAsideDirs(): Promise<void> {
    const root = join(this.#dir, REPLACED_DIR)
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
    const dirs = entries.filter((entry) => entry.isDirectory())
    const deepestFirst = dirs
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .reverse()
    // rmdir refuses a directory that still holds an original.
    for (const path of [...deepestFirst, root]) await rmdir(path).catch(() => {})
  }

  /** Where the same version of a file is now: where it was, else by its video id. */
  async #locate({ ref, videoId, size, mtimeMs }: UnplayableFile): Promise<FileRef | null> {
    for (const candidate of [ref, (await this.existingByVideoId()).get(videoId)]) {
      const version = candidate && (await this.#version(keyOf(candidate)))
      if (version && version.size === size && version.mtimeMs === mtimeMs) return candidate
    }
    return null
  }

  /** Moves a row, and its thumbnail, to a file's new location. */
  async #reindex(row: FileRow, to: FileRef): Promise<FileRow> {
    const path = keyOf(to)
    let thumb = row.thumb
    if (thumb) {
      const moved = thumbFileName(path, row.size, row.mtime_ms)
      await rename(join(this.#thumbsDir, thumb), join(this.#thumbsDir, moved)).then(
        () => {
          thumb = moved
        },
        () => {
          thumb = null
        },
      )
    }
    const next = { ...row, path, thumb }
    this.#db.prepare('DELETE FROM files WHERE path = ?').run(row.path)
    this.#upsert(next)
    return next
  }

  // Probes outside the thumbnail slots, so waiting for ffprobe never holds one.
  async #makeThumbnail(key: string): Promise<string | null> {
    const probed = await this.#currentProbe(key)
    if (!probed) return null
    return this.#thumbnailLimiter.run(() => this.#generateThumbnail(key, probed))
  }

  async #generateThumbnail(key: string, probed: Probed): Promise<string | null> {
    const { path, size, mtimeMs, info } = probed
    const fileName = thumbFileName(key, size, mtimeMs)
    const target = join(this.#thumbsDir, fileName)
    const temporary = `${target}.tmp`
    this.#thumbnailTemps.add(temporary)
    try {
      const made = info
        ? await this.#media.thumbnail(path, temporary, info).catch(() => false)
        : false
      // Moved into place inside the queue, so a concurrent rescan never sees it as an orphan.
      return await this.#queue.run(async () => {
        const current = this.#row(key)
        if (!current || current.size !== size || current.mtime_ms !== mtimeMs) return null
        if (made) await rename(temporary, target)
        this.#upsert({ ...current, thumb: made ? fileName : '' })
        return made ? target : null
      })
    } finally {
      this.#thumbnailTemps.delete(temporary)
      await rm(temporary, { force: true })
    }
  }

  /** The file as it is on disk now, through the path-safety helper (ADR 0010). */
  async #version(key: string): Promise<FileVersion | null> {
    const path = await this.filePath(refOf(key))
    const stats = path ? await stat(path).catch(() => null) : null
    if (!path || !stats) return null
    return { path, size: stats.size, mtimeMs: Math.trunc(stats.mtimeMs) }
  }

  /** The stored probe when it matches the file on disk, otherwise a probe started now. */
  async #currentProbe(key: string): Promise<Probed | null> {
    const version = await this.#version(key)
    if (!version) return null
    const row = this.#row(key)
    if (row?.meta_done && row.size === version.size && row.mtime_ms === version.mtimeMs) {
      return { ...version, info: storedInfo(row) }
    }
    return this.#probe(key, version)
  }

  /** Probes one file version; concurrent callers share the run. `info` is null when unreadable. */
  #probe(key: string, version: FileVersion): Promise<Probed> {
    this.#probeBacklog.delete(key)
    const flightKey = `${key}\0${version.size}\0${version.mtimeMs}`
    let pending = this.#probesInFlight.get(flightKey)
    if (!pending) {
      pending = this.#probeAndStore(key, version).finally(() => {
        this.#probesInFlight.delete(flightKey)
        this.#announceProbesIfIdle()
      })
      this.#probesInFlight.set(flightKey, pending)
    }
    return pending
  }

  async #probeAndStore(key: string, version: FileVersion): Promise<Probed> {
    const info = await this.#media.probe(version.path).catch(() => null)
    // Stored inside the queue, so it never overwrites a rename, move, delete or rescan.
    await this.#queue.run(() => {
      const current = this.#row(key)
      if (!current || current.size !== version.size || current.mtime_ms !== version.mtimeMs) {
        return
      }
      this.#upsert({
        ...current,
        duration_sec: current.duration_sec ?? info?.durationSec ?? null,
        source_url: current.source_url ?? info?.sourceUrl ?? null,
        meta_done: 1,
        media: info ? JSON.stringify(info) : null,
      })
      this.#unannouncedProbes = true
      if (Date.now() - this.#lastProbeAnnouncement >= PROBE_ANNOUNCE_INTERVAL_MS) {
        this.#announceProbes()
      }
    })
    this.#onProbed()
    return { ...version, info }
  }

  /** Queues every file not probed yet for a background probe. */
  #probePending(): void {
    const rows = this.#db.prepare('SELECT path FROM files WHERE meta_done = 0').all() as {
      path: string
    }[]
    for (const { path } of rows) this.#probeBacklog.add(path)
    this.#pumpProbes()
  }

  // Never awaited by its callers: probes store through the queue, which may be running them.
  #pumpProbes(): void {
    while (this.#backgroundProbes < BACKGROUND_PROBES) {
      const [key] = this.#probeBacklog
      if (key === undefined) return
      this.#probeBacklog.delete(key)
      this.#backgroundProbes += 1
      this.#probeInBackground(key)
        .catch((error: unknown) =>
          this.#log.error({ err: error, file: key }, `Background probe of "${key}" failed`),
        )
        .finally(() => {
          this.#backgroundProbes -= 1
          this.#pumpProbes()
          this.#announceProbesIfIdle()
        })
    }
  }

  async #probeInBackground(key: string): Promise<void> {
    const version = await this.#version(key)
    const row = this.#row(key)
    if (!version || !row || row.meta_done) return
    await this.#probe(key, version)
  }

  /** Probe results bump libraryRev at most every few seconds, and once probing is done. */
  #announceProbes(): void {
    if (!this.#unannouncedProbes) return
    this.#unannouncedProbes = false
    this.#lastProbeAnnouncement = Date.now()
    this.#rev += 1
  }

  #announceProbesIfIdle(): void {
    if (this.#probesInFlight.size === 0 && this.#probeBacklog.size === 0) this.#announceProbes()
  }

  #mutate<T>(task: () => Promise<T>): Promise<T> {
    this.#mutationSeq += 1
    return this.#queue.run(async () => {
      await this.#settleReplacements()
      return task()
    })
  }

  /** Visible, non-symlink directories directly in the download root (ADR 0009). */
  async #folderNames(): Promise<string[]> {
    const entries = await readdir(this.#dir, { withFileTypes: true })
    return entries.filter(isFolder).map((entry) => entry.name)
  }

  /** Media files in the root and one level of folders; anything deeper is ignored. */
  async #mediaOnDisk(): Promise<{ ref: FileRef; path: string }[]> {
    const found: { ref: FileRef; path: string }[] = []
    const collect = async (folder: string | null): Promise<void> => {
      const parent = this.#folderPath(folder)
      const entries = await readdir(parent, { withFileTypes: true }).catch(() => [])
      for (const name of entries
        .filter((entry) => entry.isFile() && isMediaFile(entry.name))
        .map((entry) => entry.name)
        .sort()) {
        found.push({ ref: { folder, name }, path: join(parent, name) })
      }
    }
    await collect(null)
    for (const folder of (await this.#folderNames()).sort()) await collect(folder)
    return found
  }

  async #reconcile(): Promise<void> {
    await this.#settleReplacements()
    const startedAt = Date.now()
    const counts = { added: 0, removed: 0, changed: 0 }
    const onDisk = new Map<string, Stats>()
    for (const { ref, path } of await this.#mediaOnDisk()) {
      const stats = await stat(path).catch(() => null)
      if (stats) onDisk.set(keyOf(ref), stats)
    }

    let changed = false
    const rows = this.#db.prepare('SELECT * FROM files').all() as unknown as FileRow[]
    const known = new Set<string>()
    for (const row of rows) {
      known.add(row.path)
      const stats = onDisk.get(row.path)
      if (!stats) {
        await this.#forget(row.path, row)
        changed = true
        counts.removed += 1
      } else if (stats.size !== row.size || Math.trunc(stats.mtimeMs) !== row.mtime_ms) {
        await this.#removeThumb(row)
        this.#upsert(newRow(row.path, stats))
        changed = true
        counts.changed += 1
      }
    }
    for (const [key, stats] of onDisk) {
      if (known.has(key)) continue
      this.#upsert(newRow(key, stats))
      changed = true
      counts.added += 1
    }
    if (changed) this.#rev += 1
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(2)
    this.#log[changed ? 'info' : 'debug'](
      { files: onDisk.size, ...counts },
      changed
        ? `Scanned the library: ${onDisk.size} files, ${counts.added} added, ${counts.removed} removed, ${counts.changed} changed (${seconds} s)`
        : `Scanned the library: ${onDisk.size} files, no changes (${seconds} s)`,
    )
    await this.#removeOrphanThumbs()
    this.#probePending()
  }

  async #removeOrphanThumbs(): Promise<void> {
    const referenced = new Set(
      (
        this.#db.prepare("SELECT thumb FROM files WHERE thumb <> ''").all() as { thumb: string }[]
      ).map((row) => row.thumb),
    )
    for (const file of await readdir(this.#thumbsDir).catch(() => [])) {
      const path = join(this.#thumbsDir, file)
      const orphan = file.endsWith('.jpg')
        ? !referenced.has(file)
        : file.endsWith('.tmp') && !this.#thumbnailTemps.has(path)
      if (orphan) await rm(path, { force: true })
    }
  }

  /** Only called with a folder that was validated or created, so no path checks here. */
  #folderPath(folder: string | null): string {
    return folder === null ? this.#dir : join(this.#dir, folder)
  }

  async #takenNames(folder: string | null): Promise<Set<string>> {
    return new Set((await readdir(this.#folderPath(folder))).map((name) => name.toLowerCase()))
  }

  /** Any entry in the root whose name matches case-insensitively, as on the share. */
  async #rootEntry(name: string): Promise<Dirent | null> {
    const entries = await readdir(this.#dir, { withFileTypes: true })
    return entries.find((entry) => entry.name.toLowerCase() === name.toLowerCase()) ?? null
  }

  /** A playlist is linked to one folder at most (ADR 0013); `except` is the folder being renamed. */
  async #rejectSecondLink(name: string, except: string | null): Promise<void> {
    const { playlistId } = splitPlaylistSuffix(name)
    if (!playlistId) return
    const other = (await this.#folderNames())
      .sort(compareFolderNames)
      .find((folder) => folder !== except && splitPlaylistSuffix(folder).playlistId === playlistId)
    if (other) {
      throw new AppError(
        'conflict',
        `This playlist is already linked to "${splitPlaylistSuffix(other).label}".`,
      )
    }
  }

  async #makeFolder(name: string): Promise<string> {
    await mkdir(join(this.#dir, name))
    this.#rev += 1
    return name
  }

  /**
   * The folder to save into, spelled as on disk: an existing one matched case-insensitively, else
   * a new one. A case-sensitive volume can hold several matches; the exact spelling wins, then the
   * first by name, so the choice never depends on directory order.
   */
  async #ensureFolder(name: string): Promise<string> {
    const matches = (await readdir(this.#dir, { withFileTypes: true })).filter(
      (entry) => entry.name.toLowerCase() === name.toLowerCase(),
    )
    const folders = matches
      .filter(isFolder)
      .map((entry) => entry.name)
      .sort()
    const folder = folders.includes(name) ? name : folders[0]
    if (folder !== undefined) return folder
    const [other] = matches
    if (other) throw new AppError('conflict', `"${other.name}" already exists and isn't a folder.`)
    return this.#makeFolder(name)
  }

  async #requireFile(ref: FileRef): Promise<string> {
    const path = await this.filePath(ref)
    if (!path) throw new AppError('not_found', 'File not found.')
    return path
  }

  async #requireFolder(folder: string): Promise<string> {
    const path = await resolveLibraryFolder(this.#dir, folder)
    if (!path) throw new AppError('not_found', 'Folder not found.')
    return path
  }

  async #rowFromDisk(key: string, path: string): Promise<FileRow> {
    return newRow(key, await stat(path))
  }

  #row(key: string): FileRow | null {
    return (
      (this.#db.prepare('SELECT * FROM files WHERE path = ?').get(key) as unknown as FileRow) ??
      null
    )
  }

  #upsert(row: FileRow): void {
    this.#db
      .prepare(
        `INSERT INTO files (path, size, mtime_ms, created_ms, duration_sec, source_url, meta_done, media, thumb)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms,
           created_ms = excluded.created_ms, duration_sec = excluded.duration_sec,
           source_url = excluded.source_url, meta_done = excluded.meta_done,
           media = excluded.media, thumb = excluded.thumb`,
      )
      .run(
        row.path,
        row.size,
        row.mtime_ms,
        row.created_ms,
        row.duration_sec,
        row.source_url,
        row.meta_done,
        row.media,
        row.thumb,
      )
  }

  async #forget(key: string, row: FileRow | null = this.#row(key)): Promise<void> {
    this.#db.prepare('DELETE FROM files WHERE path = ?').run(key)
    if (row) await this.#removeThumb(row).catch(() => {})
  }

  async #removeThumb(row: FileRow): Promise<void> {
    if (row.thumb) await rm(join(this.#thumbsDir, row.thumb), { force: true })
  }
}

function newRow(path: string, stats: Stats): FileRow {
  return {
    path,
    size: stats.size,
    mtime_ms: Math.trunc(stats.mtimeMs),
    created_ms: createdMs(stats),
    duration_sec: null,
    source_url: null,
    meta_done: 0,
    media: null,
    thumb: null,
  }
}

function storedInfo(row: FileRow): MediaInfo | null {
  return row.media ? (JSON.parse(row.media) as MediaInfo) : null
}

function toLibraryFile(row: FileRow): LibraryFile {
  const { folder, name } = refOf(row.path)
  const { baseName, suffix } = splitProtectedSuffix(name)
  const version = `${row.size.toString(36)}-${row.mtime_ms.toString(36)}`
  const inFolder = folder === null ? '' : `folder=${encodeURIComponent(folder)}&`
  return {
    folder,
    name,
    baseName,
    suffix,
    kind: AUDIO_EXTENSIONS.has(extname(name).toLowerCase()) ? 'audio' : 'video',
    size: row.size,
    createdAt: new Date(row.created_ms).toISOString(),
    durationSec: row.duration_sec,
    sourceUrl: row.source_url,
    // Relative to the app's base URL, like every URL the UI uses (ADR 0004).
    thumbnailUrl: `api/library/${encodeURIComponent(name)}/thumbnail?${inFolder}v=${version}`,
    media: storedInfo(row)?.details ?? null,
  }
}
