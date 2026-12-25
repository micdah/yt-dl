// Converts library videos that Apple TV can't direct play to HEVC, in place (ADR 0017).
import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileRef } from '../../shared/schemas/index.ts'
import type { Logger } from '../logging/logger.ts'
import { directPlays } from '../playback.ts'
import { Pump } from '../pump.ts'
import type { Library, UnplayableFile } from './library.ts'
import type { Conversion, MediaInfo, MediaTool } from './media.ts'

export interface ConverterOptions {
  library: Pick<Library, 'unplayable' | 'locate' | 'rescan' | 'replace'>
  media: Pick<MediaTool, 'convert' | 'probe'>
  incompleteDir: string
  /** The `convert` logger (ADR 0016). */
  log: Logger
}

const MAX_DURATION_DRIFT_SEC = 1

const displayName = ({ folder, name }: FileRef): string =>
  folder === null ? name : `${folder}/${name}`

/** Survives a rename or move, unlike the path. */
const versionKey = (file: UnplayableFile): string =>
  `${file.videoId}\0${file.size}\0${file.mtimeMs}`

const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`

/** Why the converted file can't stand in for the original; null when it can. */
function defect(original: MediaInfo, converted: MediaInfo): string | null {
  const { video, audio } = converted.details
  if (!video || !directPlays(video)) return "the result still doesn't direct play"
  if (original.details.audio && !audio) return 'the result has no audio'
  if (original.coverStream !== null && converted.coverStream === null) {
    return 'the result has no cover'
  }
  // The copied audio hides a video that ends early from the file's own duration.
  for (const length of ['durationSec', 'videoDurationSec'] as const) {
    const [before, after] = [original[length], converted[length]]
    if (before !== null && Math.abs((after ?? 0) - before) > MAX_DURATION_DRIFT_SEC) {
      return `the result lasts ${after} s instead of ${before} s`
    }
  }
  return null
}

export class Converter {
  readonly #options: ConverterOptions
  readonly #log: Logger
  readonly #pump: Pump<UnplayableFile>
  /** File versions already tried since the start, so a failing one isn't retried in a loop. */
  readonly #tried = new Set<string>()
  #conversion: Conversion | null = null
  #running: Promise<void> = Promise.resolve()
  #stopping = false

  constructor(options: ConverterOptions) {
    this.#options = options
    this.#log = options.log
    this.#pump = new Pump({
      limit: 1,
      next: (): UnplayableFile | undefined => this.#waiting()[0],
      run: (file: UnplayableFile): Promise<void> => {
        this.#running = this.#run(file)
        return this.#running
      },
    })
  }

  /** Call once the work-in-progress directory has been cleared (ADR 0008). */
  start(): void {
    if (!this.#stopping) this.#pump.resume()
  }

  /** Call when the library may hold new files to convert. */
  check(): void {
    this.#pump.pump()
  }

  /** Drops the running conversion; it starts over after a restart. */
  async shutdown(): Promise<void> {
    this.#stopping = true
    this.#pump.pause()
    this.#conversion?.kill()
    await this.#running
  }

  #waiting(): UnplayableFile[] {
    return this.#options.library.unplayable().filter((file) => !this.#tried.has(versionKey(file)))
  }

  async #run(file: UnplayableFile): Promise<void> {
    const name = displayName(file.ref)
    this.#tried.add(versionKey(file))
    const remaining = this.#waiting().length
    this.#log.info(
      { folder: file.ref.folder, file: file.ref.name, remaining },
      `Converting "${name}" to HEVC, ${remaining} more waiting`,
    )
    const startedAt = Date.now()
    const workDir = join(this.#options.incompleteDir, `convert-${randomUUID()}`)
    const converted = join(workDir, 'media.mp4')
    try {
      await this.#convert(file, workDir, converted)
      if (this.#stopping) return
      const { size } = await stat(converted)
      const ref = await this.#options.library.replace(file, converted)
      if (!ref) {
        this.#log.info(
          { file: file.ref.name },
          `Dropped the conversion of "${name}": the file was changed or deleted meanwhile`,
        )
        return
      }
      const minutes = ((Date.now() - startedAt) / 60_000).toFixed(1)
      this.#log.info(
        { folder: ref.folder, file: ref.name, oldSize: file.size, newSize: size },
        `Converted "${displayName(ref)}" to HEVC in ${minutes} min (${megabytes(file.size)} to ${megabytes(size)})`,
      )
    } catch (error) {
      if (this.#stopping) return
      this.#log.warn(
        { folder: file.ref.folder, file: file.ref.name, err: error },
        `Couldn't convert "${name}": ${(error as Error).message}`,
      )
      // Puts the original back if the share failed halfway through replacing it.
      await this.#options.library.rescan().catch(() => {})
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch((error: unknown) =>
        this.#log.warn({ err: error }, `Couldn't remove ${workDir}`),
      )
    }
  }

  async #convert(file: UnplayableFile, workDir: string, converted: string): Promise<void> {
    const { library, media } = this.#options
    const source = await library.locate(file)
    if (!source) {
      // The rescan after a failure picks a changed file up as a new version, which gets its turn.
      throw new Error('the file was changed or deleted since the last scan')
    }
    // Probed now, since the index may hold details read by an older version of the app.
    const original = await media.probe(source)
    await mkdir(workDir, { recursive: true })
    if (this.#stopping) return
    this.#conversion = media.convert(source, converted, original)
    try {
      await this.#conversion.done
    } finally {
      this.#conversion = null
    }
    const problem = defect(original, await media.probe(converted))
    if (problem) throw new Error(problem)
  }
}
