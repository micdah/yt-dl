// The library: the download directory as truth, SQLite as cache (ADR 0010).
import { createHash, randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { readdir, rename, rm, stat, unlink } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { LibraryFile, LibraryResponse } from '../../shared/api.ts'
import { splitIdSuffix, splitProtectedSuffix } from '../../shared/names.ts'
import { AppError } from '../errors.ts'
import { AUDIO_EXTENSIONS, MEDIA_EXTENSIONS, pickFreeName, sanitiseBaseName } from '../naming.ts'
import { resolveLibraryFile } from '../paths.ts'
import { Limiter, SerialQueue } from '../queue.ts'
import type { MediaInfo, MediaTool } from './media.ts'

interface FileRow {
  name: string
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
  sourceUrl: string | null
  durationSec: number | null
}

export interface FinaliseResult {
  fileName: string
  /** True when a file for the same video was already there; the new download was discarded. */
  skipped: boolean
}

export interface LibraryOptions {
  downloadsDir: string
  thumbsDir: string
  db: DatabaseSync
  media: MediaTool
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

const isMediaFile = (name: string) =>
  !name.startsWith('.') && MEDIA_EXTENSIONS.has(extname(name).toLowerCase())

const createdMs = (stats: Stats) =>
  Math.trunc(stats.birthtimeMs > 0 ? stats.birthtimeMs : stats.mtimeMs)

function thumbFileName(name: string, size: number, mtimeMs: number): string {
  return `${createHash('sha1').update(`${name}\0${size}\0${mtimeMs}`).digest('hex')}.jpg`
}

export class Library {
  readonly #dir: string
  readonly #thumbsDir: string
  readonly #db: DatabaseSync
  readonly #media: MediaTool
  readonly #queue = new SerialQueue()
  readonly #thumbnailLimiter = new Limiter(2)
  /** Keyed by file version, so a changed file never shares an older version's probe. */
  readonly #probesInFlight = new Map<string, Promise<Probed>>()
  /** Names waiting for a background probe slot, in arrival order. */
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
  }

  /** Bumped whenever the index changes (ADR 0010); polled by clients via GET /api/jobs. */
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

  /** Maps each sanitised video id found in a file name to that file (ADR 0007), read from disk. */
  async existingByVideoId(): Promise<Map<string, string>> {
    const byId = new Map<string, string>()
    const entries = await readdir(this.#dir, { withFileTypes: true })
    for (const name of entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort()) {
      if (!isMediaFile(name)) continue
      const { idSuffix } = splitIdSuffix(name.slice(0, -extname(name).length))
      // Ids are case-sensitive: YouTube ids that differ only by case are different videos.
      const id = idSuffix.slice(2, -1)
      if (id && !byId.has(id)) byId.set(id, name)
    }
    return byId
  }

  /**
   * Moves a finished download into the directory under a free name (ADR 0001, 0007), unless a
   * file for the same video is already there: then the download is discarded (one copy per id).
   */
  finalise(request: FinaliseRequest): Promise<FinaliseResult> {
    return this.#mutate(async () => {
      const existing = (await this.existingByVideoId()).get(request.videoId)
      if (existing) {
        await rm(request.sourcePath, { force: true })
        return { fileName: existing, skipped: true }
      }
      const ext = extname(request.sourcePath)
      const fileName = pickFreeName(
        request.baseName,
        request.videoId,
        ext,
        await this.#takenNames(),
      )
      const target = join(this.#dir, fileName)
      await rename(request.sourcePath, target)
      const stats = await stat(target)
      this.#upsert({
        name: fileName,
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
      return { fileName, skipped: false }
    })
  }

  rename(name: string, baseName: string): Promise<LibraryFile> {
    return this.#mutate(async () => {
      const path = await this.#requireFile(name)
      const base = sanitiseBaseName(baseName)
      if (!base) throw new AppError('invalid_name', 'Enter a name.')
      const newName = base + splitProtectedSuffix(name).suffix
      const existing = this.#row(name) ?? (await this.#rowFromDisk(name, path))
      if (newName === name) return toLibraryFile(existing)

      const taken = await this.#takenNames()
      taken.delete(name.toLowerCase())
      if (taken.has(newName.toLowerCase())) {
        throw new AppError('conflict', `A file named “${newName}” already exists.`)
      }
      if (newName.toLowerCase() === name.toLowerCase()) await this.#renameCaseOnly(path, newName)
      else await rename(path, join(this.#dir, newName))

      let thumb = existing.thumb
      if (thumb) {
        const moved = thumbFileName(newName, existing.size, existing.mtime_ms)
        await rename(join(this.#thumbsDir, thumb), join(this.#thumbsDir, moved)).then(
          () => {
            thumb = moved
          },
          () => {
            thumb = null
          },
        )
      }
      const renamed = { ...existing, name: newName, thumb }
      this.#db.prepare('DELETE FROM files WHERE name = ?').run(name)
      this.#upsert(renamed)
      this.#rev += 1
      return toLibraryFile(renamed)
    })
  }

  /**
   * On the case-insensitive share a direct case-only rename is a silent no-op, so it goes through
   * a hidden temporary name. A stale kernel lookup of the new name can still turn the second step
   * into a no-op; that is detected, and the file is put back under its old name.
   */
  async #renameCaseOnly(path: string, newName: string) {
    const temporary = join(this.#dir, `.rename-${randomUUID()}`)
    await rename(path, temporary)
    await rename(temporary, join(this.#dir, newName)).catch(() => {})
    if ((await readdir(this.#dir)).includes(newName)) return
    await rename(temporary, path)
    throw new AppError(
      'conflict',
      "The share didn't apply a change of letter case only. Rename it to a different name first.",
    )
  }

  delete(name: string): Promise<void> {
    return this.#mutate(async () => {
      const path = await this.#requireFile(name)
      await unlink(path)
      await this.#forget(name)
      this.#rev += 1
    })
  }

  /** Validated absolute path for streaming, or null. */
  filePath(name: string): Promise<string | null> {
    return resolveLibraryFile(this.#dir, name)
  }

  /** Path of the file's JPEG thumbnail, generating it on first use; null when none can be made. */
  async thumbnail(name: string): Promise<string | null> {
    const path = await resolveLibraryFile(this.#dir, name)
    const row = path ? this.#row(name) : null
    if (!path || !row || row.thumb === '') return null
    if (row.thumb) {
      const existing = join(this.#thumbsDir, row.thumb)
      if (await stat(existing).catch(() => null)) return existing
    }
    let pending = this.#thumbnailsInFlight.get(name)
    if (!pending) {
      pending = this.#makeThumbnail(name).finally(() => this.#thumbnailsInFlight.delete(name))
      this.#thumbnailsInFlight.set(name, pending)
    }
    return pending
  }

  // Probes outside the thumbnail slots, so waiting for ffprobe never holds one.
  async #makeThumbnail(name: string): Promise<string | null> {
    const probed = await this.#currentProbe(name)
    if (!probed) return null
    return this.#thumbnailLimiter.run(() => this.#generateThumbnail(name, probed))
  }

  async #generateThumbnail(name: string, probed: Probed): Promise<string | null> {
    const { path, size, mtimeMs, info } = probed
    const fileName = thumbFileName(name, size, mtimeMs)
    const target = join(this.#thumbsDir, fileName)
    const temporary = `${target}.tmp`
    this.#thumbnailTemps.add(temporary)
    try {
      const made = info
        ? await this.#media.thumbnail(path, temporary, info).catch(() => false)
        : false
      // Moved into place inside the queue, so a concurrent rescan never sees it as an orphan.
      return await this.#queue.run(async () => {
        const current = this.#row(name)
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

  /** The file as it is on disk now, through the path-safety helper (ADR 0011). */
  async #version(name: string): Promise<FileVersion | null> {
    const path = await resolveLibraryFile(this.#dir, name)
    const stats = path ? await stat(path).catch(() => null) : null
    if (!path || !stats) return null
    return { path, size: stats.size, mtimeMs: Math.trunc(stats.mtimeMs) }
  }

  /** The stored probe when it matches the file on disk, otherwise a probe started now. */
  async #currentProbe(name: string): Promise<Probed | null> {
    const version = await this.#version(name)
    if (!version) return null
    const row = this.#row(name)
    if (row?.meta_done && row.size === version.size && row.mtime_ms === version.mtimeMs) {
      return { ...version, info: storedInfo(row) }
    }
    return this.#probe(name, version)
  }

  /** Probes one file version; concurrent callers share the run. `info` is null when unreadable. */
  #probe(name: string, version: FileVersion): Promise<Probed> {
    this.#probeBacklog.delete(name)
    const key = `${name}\0${version.size}\0${version.mtimeMs}`
    let pending = this.#probesInFlight.get(key)
    if (!pending) {
      pending = this.#probeAndStore(name, version).finally(() => {
        this.#probesInFlight.delete(key)
        this.#announceProbesIfIdle()
      })
      this.#probesInFlight.set(key, pending)
    }
    return pending
  }

  async #probeAndStore(name: string, version: FileVersion): Promise<Probed> {
    const info = await this.#media.probe(version.path).catch(() => null)
    // Stored inside the queue, so it never overwrites a rename, delete or rescan.
    await this.#queue.run(() => {
      const current = this.#row(name)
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
    return { ...version, info }
  }

  /** Queues every file not probed yet for a background probe. */
  #probePending() {
    const rows = this.#db.prepare('SELECT name FROM files WHERE meta_done = 0').all() as {
      name: string
    }[]
    for (const { name } of rows) this.#probeBacklog.add(name)
    this.#pumpProbes()
  }

  // Never awaited by its callers: probes store through the queue, which may be running them.
  #pumpProbes() {
    while (this.#backgroundProbes < BACKGROUND_PROBES) {
      const [name] = this.#probeBacklog
      if (name === undefined) return
      this.#probeBacklog.delete(name)
      this.#backgroundProbes += 1
      this.#probeInBackground(name)
        .catch(() => {})
        .finally(() => {
          this.#backgroundProbes -= 1
          this.#pumpProbes()
          this.#announceProbesIfIdle()
        })
    }
  }

  async #probeInBackground(name: string) {
    const version = await this.#version(name)
    const row = this.#row(name)
    if (!version || !row || row.meta_done) return
    await this.#probe(name, version)
  }

  /** Probe results bump libraryRev at most every few seconds, and once probing is done. */
  #announceProbes() {
    if (!this.#unannouncedProbes) return
    this.#unannouncedProbes = false
    this.#lastProbeAnnouncement = Date.now()
    this.#rev += 1
  }

  #announceProbesIfIdle() {
    if (this.#probesInFlight.size === 0 && this.#probeBacklog.size === 0) this.#announceProbes()
  }

  #mutate<T>(task: () => Promise<T>): Promise<T> {
    this.#mutationSeq += 1
    return this.#queue.run(task)
  }

  async #reconcile() {
    const onDisk = new Map<string, Stats>()
    for (const entry of await readdir(this.#dir, { withFileTypes: true })) {
      if (!entry.isFile() || !isMediaFile(entry.name)) continue
      const stats = await stat(join(this.#dir, entry.name)).catch(() => null)
      if (stats) onDisk.set(entry.name, stats)
    }

    let changed = false
    const rows = this.#db.prepare('SELECT * FROM files').all() as unknown as FileRow[]
    const known = new Set<string>()
    for (const row of rows) {
      known.add(row.name)
      const stats = onDisk.get(row.name)
      if (!stats) {
        await this.#forget(row.name, row)
        changed = true
      } else if (stats.size !== row.size || Math.trunc(stats.mtimeMs) !== row.mtime_ms) {
        await this.#removeThumb(row)
        this.#upsert(newRow(row.name, stats))
        changed = true
      }
    }
    for (const [name, stats] of onDisk) {
      if (known.has(name)) continue
      this.#upsert(newRow(name, stats))
      changed = true
    }
    if (changed) this.#rev += 1
    await this.#removeOrphanThumbs()
    this.#probePending()
  }

  async #removeOrphanThumbs() {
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

  async #takenNames(): Promise<Set<string>> {
    return new Set((await readdir(this.#dir)).map((name) => name.toLowerCase()))
  }

  async #requireFile(name: string): Promise<string> {
    const path = await resolveLibraryFile(this.#dir, name)
    if (!path) throw new AppError('not_found', 'File not found.')
    return path
  }

  async #rowFromDisk(name: string, path: string): Promise<FileRow> {
    return newRow(name, await stat(path))
  }

  #row(name: string): FileRow | null {
    return (
      (this.#db.prepare('SELECT * FROM files WHERE name = ?').get(name) as unknown as FileRow) ??
      null
    )
  }

  #upsert(row: FileRow) {
    this.#db
      .prepare(
        `INSERT INTO files (name, size, mtime_ms, created_ms, duration_sec, source_url, meta_done, media, thumb)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms,
           created_ms = excluded.created_ms, duration_sec = excluded.duration_sec,
           source_url = excluded.source_url, meta_done = excluded.meta_done,
           media = excluded.media, thumb = excluded.thumb`,
      )
      .run(
        row.name,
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

  async #forget(name: string, row = this.#row(name)) {
    this.#db.prepare('DELETE FROM files WHERE name = ?').run(name)
    if (row) await this.#removeThumb(row).catch(() => {})
  }

  async #removeThumb(row: FileRow) {
    if (row.thumb) await rm(join(this.#thumbsDir, row.thumb), { force: true })
  }
}

function newRow(name: string, stats: Stats): FileRow {
  return {
    name,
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
  const { baseName, suffix } = splitProtectedSuffix(row.name)
  const version = `${row.size.toString(36)}-${row.mtime_ms.toString(36)}`
  return {
    name: row.name,
    baseName,
    suffix,
    kind: AUDIO_EXTENSIONS.has(extname(row.name).toLowerCase()) ? 'audio' : 'video',
    size: row.size,
    createdAt: new Date(row.created_ms).toISOString(),
    durationSec: row.duration_sec,
    sourceUrl: row.source_url,
    // Relative to the app's base URL, like every URL the UI uses (ADR 0004).
    thumbnailUrl: `api/library/${encodeURIComponent(row.name)}/thumbnail?v=${version}`,
    media: storedInfo(row)?.details ?? null,
  }
}
