// In-memory ApiClient that simulates the server's job lifecycle on a clock.
// Used by UI tests and by `npm run dev:mock` (swapped in by a Vite plugin).
import type {
  AudioDetails,
  Job,
  JobsResponse,
  LibraryFile,
  MediaDetails,
  ProbeResponse,
  VideoDetails,
  YtdlpStatus,
} from '../../src/shared/api.ts'
import { CANCELLABLE_JOB_STATES } from '../../src/shared/api.ts'
import { splitProtectedSuffix } from '../../src/shared/names.ts'
import { type ApiClient, ApiError } from '../../src/web/data/client.ts'

export interface MockOptions {
  latencyMs?: number
  probeDelayMs?: number
  maxConcurrent?: number
  seed?: boolean
}

interface VideoInfo {
  title: string
  uploader: string
  durationSec: number
  scene: string
  video?: Partial<VideoDetails>
}

const KNOWN_VIDEOS: Record<string, VideoInfo> = {
  'aqz-KE-bpKQ': {
    title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
    uploader: 'Blender',
    durationSec: 635,
    scene: '#a5d8ff,#69db7c,#2f9e44',
    video: { width: 3840, height: 2160, frameRate: 60, bitRate: 12_400_000 },
  },
  eRsGyueVLvQ: {
    title: 'Sintel',
    uploader: 'Blender',
    durationSec: 888,
    scene: '#f1f3f5,#adb5bd,#495057',
  },
  _cMxraX_5RE: {
    title: 'Sprite Fright',
    uploader: 'Blender Studio',
    durationSec: 629,
    scene: '#2b8a3e,#087f5b,#12372a',
  },
  R6MlUcmOul8: {
    title: 'Tears of Steel',
    uploader: 'Blender',
    durationSec: 734,
    scene: '#343a40,#1864ab,#0b3d6b',
  },
  'Y-rmzh0PI3c': {
    title: 'Cosmos Laundromat',
    uploader: 'Blender',
    durationSec: 730,
    scene: '#5f3dc4,#9775fa,#212529',
  },
  jNQXAC9IVRw: {
    title: 'Me at the zoo',
    uploader: 'jawed',
    durationSec: 19,
    scene: '#ced4da,#a9e34b,#5c940d',
    video: { codec: 'h264', profile: 'Main', width: 320, height: 240, aspectRatio: '4:3' },
  },
  SkVqJ1SGeL0: {
    title: 'Caminandes 3 – Llamigos',
    uploader: 'Blender',
    durationSec: 150,
    scene: '#ffd8a8,#f08c00,#a63c06',
  },
}

const PROBE_MS = 1_500
const DOWNLOAD_MS = 15_000
const PROCESS_MS = 2_500
const CANCEL_MS = 1_000
const DONE_VISIBLE_MS = 10_000

function sceneThumbnail(scene: string): string {
  const [sky, land, ground] = scene.split(',')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="${sky}"/><rect y="4" width="16" height="2.5" fill="${land}"/><rect y="6.5" width="16" height="2.5" fill="${ground}"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function videoIdFrom(url: string): string {
  const parsed = new URL(url)
  return (
    parsed.searchParams.get('v') ??
    (parsed.hostname === 'youtu.be'
      ? parsed.pathname.slice(1)
      : parsed.pathname.split('/').pop()) ??
    'unknown'
  )
}

function infoFor(id: string): VideoInfo {
  return (
    KNOWN_VIDEOS[id] ?? {
      title: `Video ${id}`,
      uploader: 'Some Channel',
      durationSec: 300,
      scene: '#74c0fc,#1c7ed6,#ffe8cc',
    }
  )
}

const OPUS_STEREO: AudioDetails = {
  codec: 'opus',
  profile: null,
  channels: 2,
  channelLayout: 'stereo',
  sampleRate: 48_000,
  bitRate: 128_000,
  language: 'en',
}

/** What ffprobe reports for a typical YouTube download: AV1 + Opus in mp4. */
function youtubeMedia(info: VideoInfo): MediaDetails {
  return {
    formatName: 'QuickTime / MOV',
    bitRate: null,
    title: info.title,
    artist: info.uploader,
    date: '2014-11-10',
    chapters: 0,
    video: {
      codec: 'av1',
      profile: 'Main',
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      frameRate: 24,
      bitRate: 2_100_000,
      bitDepth: 8,
      chroma: '4:2:0',
      hdr: null,
      ...info.video,
    },
    audio: OPUS_STEREO,
  }
}

function suggestedName(info: VideoInfo): string {
  return `${info.uploader.replaceAll(' - ', ' – ')} - ${info.title}`
}

function sizeFor(id: string): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return 200_000_000 + (hash % 1_800_000_000)
}

function isPlaylistUrl(url: string): boolean {
  const parsed = new URL(url)
  return parsed.searchParams.has('list') && !parsed.searchParams.has('v')
}

interface SimJob extends Job {
  stateSince: number
}

export function createMockClient(options: MockOptions = {}): ApiClient {
  const now = Date.now
  const latencyMs = options.latencyMs ?? 0
  const probeDelayMs = options.probeDelayMs ?? 0
  const maxConcurrent = options.maxConcurrent ?? 3
  let jobs: SimJob[] = []
  let files: LibraryFile[] = []
  let libraryRev = 1
  let nextId = 1
  const ytdlp: YtdlpStatus = {
    version: '2026.12.06',
    latestVersion: '2027.01.15',
    updateAvailable: true,
    updating: false,
    lastUpdate: null,
  }

  const iso = (time: number) => new Date(time).toISOString()
  const delay = <T>(value: () => T, ms = latencyMs) =>
    new Promise<T>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(value())
        } catch (error) {
          reject(error)
        }
      }, ms),
    )

  function addFile(
    name: string,
    info: Partial<VideoInfo> & {
      size: number
      createdAt: number
      sourceUrl?: string
      media?: MediaDetails | null
    },
  ) {
    const ext = name.slice(name.lastIndexOf('.'))
    files.push({
      name,
      ...splitProtectedSuffix(name),
      kind: ['.m4a', '.mp3', '.opus', '.flac', '.wav'].includes(ext) ? 'audio' : 'video',
      size: info.size,
      createdAt: iso(info.createdAt),
      durationSec: info.durationSec ?? null,
      sourceUrl: info.sourceUrl ?? null,
      thumbnailUrl: info.scene ? sceneThumbnail(info.scene) : 'mock-missing-thumbnail.jpg',
      media: info.media ?? null,
    })
  }

  function setState(job: SimJob, state: Job['state'], at: number) {
    job.state = state
    job.stateSince = at
    job.updatedAt = iso(at)
  }

  function finalise(job: SimJob, at: number) {
    const taken = new Set(files.map((file) => file.name.toLowerCase()))
    const idSuffix = ` [${job.videoId}]`
    const base = (job.name ?? '').slice(0, -idSuffix.length)
    let fileName = `${job.name}.mp4`
    for (let n = 2; taken.has(fileName.toLowerCase()); n += 1)
      fileName = `${base} (${n})${idSuffix}.mp4`
    job.fileName = fileName
    job.finishedAt = iso(at)
    job.progress = null
    const info = infoFor(job.videoId ?? '')
    addFile(fileName, {
      ...info,
      size: sizeFor(job.videoId ?? ''),
      createdAt: at,
      sourceUrl: job.sourceUrl ?? undefined,
      media: youtubeMedia(info),
    })
    libraryRev += 1
    setState(job, 'done', at)
  }

  function advance(job: SimJob, at: number): boolean {
    const elapsed = at - job.stateSince
    switch (job.state) {
      case 'probing': {
        if (elapsed < PROBE_MS) return true
        const doneAt = job.stateSince + PROBE_MS
        if (isPlaylistUrl(job.url)) {
          job.error = "Playlists aren't supported — paste a single video link."
          job.finishedAt = iso(doneAt)
          setState(job, 'failed', doneAt)
          return true
        }
        const id = videoIdFrom(job.url)
        const info = infoFor(id)
        job.videoId = id
        job.name = `${job.customName ?? suggestedName(info)} [${id}]`
        job.sourceUrl = `https://www.youtube.com/watch?v=${id}`
        setState(job, 'downloading', doneAt)
        return advance(job, at)
      }
      case 'downloading': {
        const total = sizeFor(job.videoId ?? '')
        if (elapsed >= DOWNLOAD_MS) {
          job.progress = {
            percent: 100,
            downloadedBytes: total,
            totalBytes: total,
            speedBps: null,
            etaSec: null,
            part: null,
            postprocessor: 'Merger',
          }
          setState(job, 'processing', job.stateSince + DOWNLOAD_MS)
          return advance(job, at)
        }
        const fraction = elapsed / DOWNLOAD_MS
        const partIndex = fraction < 0.8 ? 1 : 2
        job.progress = {
          percent: fraction * 100,
          downloadedBytes: Math.round(total * fraction),
          totalBytes: total,
          speedBps: Math.round(total / (DOWNLOAD_MS / 1000)),
          etaSec: (partIndex === 1 ? 0.8 * DOWNLOAD_MS - elapsed : DOWNLOAD_MS - elapsed) / 1000,
          part: { index: partIndex, count: 2 },
          postprocessor: null,
        }
        return true
      }
      case 'processing':
        if (elapsed >= PROCESS_MS) {
          finalise(job, job.stateSince + PROCESS_MS)
          return true
        }
        if (job.progress)
          job.progress.postprocessor = elapsed < PROCESS_MS / 2 ? 'Merger' : 'EmbedThumbnail'
        return true
      case 'cancelling':
        return elapsed < CANCEL_MS
      case 'done':
        return elapsed < DONE_VISIBLE_MS
      default:
        return true
    }
  }

  function tick() {
    const at = now()
    jobs = jobs.filter((job) => advance(job, at))
    const holding = () =>
      jobs.filter((job) =>
        ['probing', 'downloading', 'processing', 'cancelling'].includes(job.state),
      ).length
    for (const job of jobs) {
      if (job.state === 'queued' && holding() < maxConcurrent) {
        setState(job, 'probing', at)
      }
    }
  }

  function find(id: string): SimJob {
    const job = jobs.find((candidate) => candidate.id === id)
    if (!job) throw new ApiError('not_found', 'Job not found.', 404)
    return job
  }

  function createJob(url: string, customName: string | null, at: number): SimJob {
    const job: SimJob = {
      id: `job-${nextId++}`,
      url,
      customName,
      videoId: null,
      name: null,
      fileName: null,
      sourceUrl: null,
      state: 'queued',
      progress: null,
      error: null,
      createdAt: iso(at),
      updatedAt: iso(at),
      finishedAt: null,
      stateSince: at,
    }
    jobs.push(job)
    return job
  }

  if (options.seed) {
    const start = now()
    const day = 86_400_000
    for (const [id, daysAgo] of [
      ['aqz-KE-bpKQ', 0],
      ['SkVqJ1SGeL0', 2],
      ['Y-rmzh0PI3c', 3],
      ['eRsGyueVLvQ', 1],
      ['R6MlUcmOul8', 4],
      ['_cMxraX_5RE', 1],
      ['jNQXAC9IVRw', 1],
    ] as const) {
      const info = infoFor(id)
      addFile(`${suggestedName(info)} [${id}].mp4`, {
        ...info,
        size: sizeFor(id),
        createdAt: start - daysAgo * day,
        sourceUrl: `https://www.youtube.com/watch?v=${id}`,
        media: youtubeMedia(info),
      })
    }
    addFile('Holiday 2025.mkv', {
      size: 3_400_000_000,
      createdAt: Date.parse('2025-08-02T12:00:00Z'),
      durationSec: 1442,
      scene: '#74c0fc,#1c7ed6,#ffe8cc',
      media: {
        formatName: 'Matroska / WebM',
        bitRate: 18_900_000,
        title: null,
        artist: null,
        date: null,
        chapters: 0,
        video: {
          codec: 'hevc',
          profile: 'Main 10',
          width: 3840,
          height: 2160,
          aspectRatio: '16:9',
          frameRate: 30000 / 1001,
          bitRate: null,
          bitDepth: 10,
          chroma: '4:2:0',
          hdr: 'HLG',
        },
        audio: { ...OPUS_STEREO, codec: 'aac', profile: 'LC', bitRate: 256_000, language: null },
      },
    })
    addFile('Interview recording.mp3', {
      size: 39_000_000,
      createdAt: Date.parse('2025-03-14T12:00:00Z'),
      durationSec: 2477,
      media: {
        formatName: 'MP2/3 (MPEG audio layer 2/3)',
        bitRate: 126_000,
        title: null,
        artist: null,
        date: null,
        chapters: 0,
        video: null,
        audio: {
          codec: 'mp3',
          profile: null,
          channels: 1,
          channelLayout: 'mono',
          sampleRate: 44_100,
          bitRate: 126_000,
          language: null,
        },
      },
    })
    addFile('Old clip.avi', { size: 210_000_000, createdAt: Date.parse('2019-01-03T12:00:00Z') })

    const running = createJob(
      'https://www.youtube.com/watch?v=eRsGyueVLvQ',
      "Blender - Sintel (director's cut)",
      start,
    )
    setState(running, 'probing', start - 6_000)
    createJob('https://youtu.be/R6MlUcmOul8', null, start)
    const failed = createJob(
      'https://www.youtube.com/playlist?list=PLav47HAVZMjkxzzLDqYpTCosbsWjosUN0',
      null,
      start,
    )
    failed.state = 'failed'
    failed.error = "Playlists aren't supported — paste a single video link."
    const interrupted = createJob('https://www.youtube.com/watch?v=Y-rmzh0PI3c', null, start)
    Object.assign(interrupted, {
      state: 'interrupted',
      videoId: 'Y-rmzh0PI3c',
      name: 'Blender - Cosmos Laundromat [Y-rmzh0PI3c]',
      error: 'The server restarted during this download.',
    })
  }

  return {
    listJobs: () =>
      delay((): JobsResponse => {
        tick()
        const used = jobs.filter((job) =>
          ['probing', 'downloading', 'processing', 'cancelling'].includes(job.state),
        ).length
        return {
          jobs: jobs.map(({ stateSince: _, ...job }) => structuredClone(job)),
          slots: { used, max: maxConcurrent },
          libraryRev,
        }
      }),
    createJob: ({ url, customName }) =>
      delay(() => {
        try {
          new URL(url)
        } catch {
          throw new ApiError('invalid_url', 'Enter a full link starting with https://', 400)
        }
        if (customName !== undefined && customName.replace(/^[\s.]+|[\s.]+$/g, '') === '') {
          throw new ApiError('invalid_name', "The file name can't be empty or only dots.", 400)
        }
        const job = createJob(url, customName ?? null, now())
        tick()
        return structuredClone(job)
      }),
    cancelJob: (id) =>
      delay(() => {
        const job = find(id)
        if (job.state === 'queued') jobs = jobs.filter((candidate) => candidate !== job)
        else if (CANCELLABLE_JOB_STATES.includes(job.state)) setState(job, 'cancelling', now())
        else throw new ApiError('conflict', "This download can't be cancelled.", 409)
      }),
    retryJob: (id) =>
      delay(() => {
        const job = find(id)
        if (job.state !== 'failed' && job.state !== 'interrupted')
          throw new ApiError('conflict', 'Only failed downloads can be retried.', 409)
        Object.assign(job, {
          videoId: null,
          name: null,
          fileName: null,
          progress: null,
          error: null,
          finishedAt: null,
          sourceUrl: null,
        })
        setState(job, 'queued', now())
        tick()
        return structuredClone(job)
      }),
    dismissJob: (id) =>
      delay(() => {
        const job = find(id)
        if (job.state !== 'failed' && job.state !== 'interrupted')
          throw new ApiError('conflict', 'Only failed downloads can be dismissed.', 409)
        jobs = jobs.filter((candidate) => candidate !== job)
      }),
    probe: (url) =>
      delay((): ProbeResponse => {
        if (isPlaylistUrl(url))
          throw new ApiError(
            'unsupported',
            "Playlists aren't supported — paste a single video link.",
            422,
          )
        const id = videoIdFrom(url)
        const info = infoFor(id)
        return {
          videoId: id,
          title: info.title,
          uploader: info.uploader,
          durationSec: info.durationSec,
          thumbnailUrl: sceneThumbnail(info.scene),
          suggestedName: suggestedName(info),
          suffix: ` [${id}].mp4`,
        }
      }, probeDelayMs),
    listLibrary: () => delay(() => ({ files: structuredClone(files), libraryRev })),
    renameFile: (name, baseName) =>
      delay(() => {
        const file = files.find((candidate) => candidate.name === name)
        if (!file) throw new ApiError('not_found', 'File not found.', 404)
        const clean = baseName.trim().replace(/[/\\:*?"<>|]/g, '＿')
        if (!clean) throw new ApiError('invalid_name', 'Enter a name.', 400)
        const newName = `${clean}${file.suffix}`
        if (
          files.some(
            (other) => other !== file && other.name.toLowerCase() === newName.toLowerCase(),
          )
        ) {
          throw new ApiError('conflict', `A file named “${newName}” already exists.`, 409)
        }
        Object.assign(file, { name: newName, baseName: clean })
        libraryRev += 1
        return structuredClone(file)
      }),
    deleteFile: (name) =>
      delay(() => {
        if (!files.some((file) => file.name === name))
          throw new ApiError('not_found', 'File not found.', 404)
        files = files.filter((file) => file.name !== name)
        libraryRev += 1
      }),
    fileUrl: (name, fileOptions) =>
      `mock-media/${encodeURIComponent(name)}${fileOptions?.download ? '?download=1' : ''}`,
    ytdlpStatus: () => delay(() => structuredClone(ytdlp)),
    updateYtdlp: () =>
      delay(() => {
        const toVersion = ytdlp.latestVersion ?? ytdlp.version
        ytdlp.lastUpdate = { at: iso(now()), fromVersion: ytdlp.version, toVersion, error: null }
        ytdlp.version = toVersion
        ytdlp.updateAvailable = false
        return structuredClone(ytdlp)
      }, 1_500),
  }
}

export const defaultClient = createMockClient({ seed: true, latencyMs: 120, probeDelayMs: 700 })
