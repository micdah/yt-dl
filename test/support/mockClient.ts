// In-memory ApiClient that simulates the server's job lifecycle on a clock.
// Used by UI tests and by `npm run dev:mock` (swapped in by a Vite plugin).

import { CANCELLABLE_JOB_STATES, MAX_BATCH_JOBS } from '../../src/shared/constants.ts'
import {
  isLinkablePlaylistId,
  linkedFolderName,
  splitIdSuffix,
  splitPlaylistSuffix,
  splitProtectedSuffix,
} from '../../src/shared/names.ts'
import type {
  AudioDetails,
  CreateJobRequest,
  FileRef,
  Job,
  JobsResponse,
  LibraryFile,
  LibraryFolder,
  MediaDetails,
  PlaylistEntry,
  PlaylistProbe,
  ProbeResponse,
  VideoDetails,
  YtdlpStatus,
} from '../../src/shared/schemas/index.ts'
import { type ApiClient, ApiError } from '../../src/web/data/client.ts'
import { MockLog } from './mockLog.ts'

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
  /** "YYYY-MM-DD", as ffprobe reports the tag yt-dlp embeds. */
  uploadDate: string
  /** Photo id on picsum.photos, standing in for the video thumbnail. */
  picsumId: number
  video?: Partial<VideoDetails>
}

const KNOWN_VIDEOS: Record<string, VideoInfo> = {
  'aqz-KE-bpKQ': {
    title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
    uploader: 'Blender',
    uploadDate: '2014-11-10',
    durationSec: 635,
    picsumId: 17,
    video: { width: 3840, height: 2160, frameRate: 60, bitRate: 12_400_000 },
  },
  eRsGyueVLvQ: {
    title: 'Sintel',
    uploader: 'Blender',
    uploadDate: '2010-09-27',
    durationSec: 888,
    picsumId: 29,
  },
  _cMxraX_5RE: {
    title: 'Sprite Fright',
    uploader: 'Blender Studio',
    uploadDate: '2021-10-29',
    durationSec: 629,
    picsumId: 81,
  },
  R6MlUcmOul8: {
    title: 'Tears of Steel',
    uploader: 'Blender',
    uploadDate: '2012-11-17',
    durationSec: 734,
    picsumId: 43,
  },
  'Y-rmzh0PI3c': {
    title: 'Cosmos Laundromat',
    uploader: 'Blender',
    uploadDate: '2015-08-10',
    durationSec: 730,
    picsumId: 184,
  },
  jNQXAC9IVRw: {
    title: 'Me at the zoo',
    uploader: 'jawed',
    uploadDate: '2005-04-24',
    durationSec: 19,
    picsumId: 169,
    video: { codec: 'h264', profile: 'Main', width: 320, height: 240, aspectRatio: '4:3' },
  },
  SkVqJ1SGeL0: {
    title: 'Caminandes 3 – Llamigos',
    uploader: 'Blender',
    uploadDate: '2016-01-29',
    durationSec: 150,
    picsumId: 46,
  },
  // Not in the seeded library, so downloading them doesn't end as "already in library".
  WhWc3b3KhnY: {
    title: 'Spring',
    uploader: 'Blender Studio',
    uploadDate: '2019-10-24',
    durationSec: 464,
    picsumId: 15,
  },
  mN0zPOpADL4: {
    title: 'Agent 327: Operation Barbershop',
    uploader: 'Blender Studio',
    uploadDate: '2017-05-15',
    durationSec: 231,
    picsumId: 28,
  },
  TLkA0RELQ1g: {
    title: 'Elephants Dream',
    uploader: 'Blender',
    uploadDate: '2006-03-24',
    durationSec: 654,
    picsumId: 54,
  },
  UXqq0ZvbOnk: {
    title: 'Charge',
    uploader: 'Blender Studio',
    uploadDate: '2022-11-18',
    durationSec: 234,
    picsumId: 64,
  },
  // The Blender Conference playlist: the first two are in the seeded linked folder.
  Kc0nf26Key1: {
    title: 'Blender Conference 2026 keynote',
    uploader: 'Blender',
    uploadDate: '2026-10-24',
    durationSec: 3482,
    picsumId: 1015,
  },
  Kc0nf26Grs2: {
    title: 'Grease Pencil in production',
    uploader: 'Blender',
    uploadDate: '2026-10-25',
    durationSec: 1920,
    picsumId: 1016,
  },
  Kc0nf26Geo3: {
    title: 'Geometry Nodes for set dressing',
    uploader: 'Blender',
    uploadDate: '2026-10-25',
    durationSec: 2210,
    picsumId: 1018,
  },
  Kc0nf26Lgt4: {
    title: 'Lighting a short film on a budget',
    uploader: 'Blender',
    uploadDate: '2026-10-26',
    durationSec: 1764,
    picsumId: 1019,
  },
}

const PROBE_MS = 1_500
const DOWNLOAD_MS = 15_000
const PROCESS_MS = 2_500
const CANCEL_MS = 1_000
const DONE_VISIBLE_MS = 10_000

function picsumThumbnail(id: number): string {
  return `https://picsum.photos/id/${id}/1280/720`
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
      uploadDate: '2024-06-01',
      picsumId: 10,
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
    date: info.uploadDate,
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

/** A rough stand-in for the server's folder sanitiser (ADR 0015). */
function cleanFolder(name: string): string | null {
  return name.replace(/[/\\:*?"<>|]/g, '＿').replace(/^[\s.]+|[\s.]+$/g, '') || null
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

/** The playlist most playlist URLs resolve to: the known films plus a few talks and one private video. */
const PLAYLIST_TITLE = 'Blender Open Movies'
// Mixed so the first rows show new, in-library and private videos side by side.
const PLAYLIST_IDS = [
  'mN0zPOpADL4',
  'eRsGyueVLvQ',
  'TLkA0RELQ1g',
  'talk-01aaaa',
  'aqz-KE-bpKQ',
  'private0000',
  'talk-02bbbb',
  'R6MlUcmOul8',
  'talk-03cccc',
  'Y-rmzh0PI3c',
  '_cMxraX_5RE',
  'SkVqJ1SGeL0',
  'talk-04dddd',
  'talk-05eeee',
]

/** A second playlist, whose linked folder is in the seeded library (ADR 0016). */
const CONFERENCE_ID = 'PLblenderConference2026'
const CONFERENCE = {
  title: 'Blender Conference 2026',
  ids: ['Kc0nf26Key1', 'Kc0nf26Grs2', 'Kc0nf26Geo3', 'Kc0nf26Lgt4'],
}
/** Playlist ids the mock answers as gone, like a deleted or private playlist. */
const GONE_PLAYLIST = /gone/i

function playlistFor(id: string): { title: string; ids: string[] } {
  return id === CONFERENCE_ID ? CONFERENCE : { title: PLAYLIST_TITLE, ids: PLAYLIST_IDS }
}

function videoIdOfFile(name: string): string | null {
  const { idSuffix } = splitIdSuffix(name.slice(0, name.lastIndexOf('.')))
  return idSuffix ? idSuffix.slice(2, -1) : null
}

interface SimJob extends Job {
  stateSince: number
  progressLoggedAt?: number
}

/** The job manager's log entry for entering a state (ADR 0019). */
const STATE_LOG: Partial<Record<Job['state'], [level: 'info' | 'warn', text: string]>> = {
  probing: ['info', 'Started job'],
  downloading: ['info', 'Downloading job'],
  processing: ['info', 'Downloaded job, post-processing'],
  done: ['info', 'Finished job'],
  skipped: ['info', 'Skipped job, already in the library:'],
  cancelling: ['info', 'Cancelling job'],
  failed: ['warn', 'Job failed:'],
}

export function createMockClient(options: MockOptions = {}): ApiClient {
  const now = Date.now
  const log = new MockLog(now)
  const latencyMs = options.latencyMs ?? 0
  const probeDelayMs = options.probeDelayMs ?? 0
  const maxConcurrent = options.maxConcurrent ?? 3
  let jobs: SimJob[] = []
  let files: LibraryFile[] = []
  let folders: string[] = []
  const lower = (text: string) => text.toLocaleLowerCase()
  function ensureFolder(name: string | null): string | null {
    if (name === null) return null
    const existing = folders.find((folder) => lower(folder) === lower(name))
    if (existing) return existing
    folders.push(name)
    return name
  }
  const linkedTo = (folder: string) => splitPlaylistSuffix(folder).playlistId
  const compareNames = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare
  const goneError = (playlistId: string) =>
    new ApiError(
      'probe_failed',
      `ERROR: [youtube:tab] ${playlistId}: The playlist does not exist.`,
      422,
    )
  /** One folder per playlist (ADR 0016); `except` is the folder being renamed. */
  function rejectSecondLink(name: string, except: string | null) {
    const playlistId = linkedTo(name)
    const other = playlistId && folders.find((f) => f !== except && linkedTo(f) === playlistId)
    if (other) {
      throw new ApiError(
        'conflict',
        `This playlist is already linked to "${splitPlaylistSuffix(other).label}".`,
        409,
      )
    }
  }
  const sameFile = (file: LibraryFile, ref: FileRef) =>
    file.folder === ref.folder && file.name === ref.name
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
    folder: string | null,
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
      folder: ensureFolder(folder),
      name,
      ...splitProtectedSuffix(name),
      kind: ['.m4a', '.mp3', '.opus', '.flac', '.wav'].includes(ext) ? 'audio' : 'video',
      size: info.size,
      createdAt: iso(info.createdAt),
      durationSec: info.durationSec ?? null,
      sourceUrl: info.sourceUrl ?? null,
      thumbnailUrl: info.picsumId ? picsumThumbnail(info.picsumId) : 'mock-missing-thumbnail.jpg',
      media: info.media ?? null,
    })
  }

  // One copy per video, across the root and every folder (ADR 0007).
  const existingFile = (id: string): FileRef | null => {
    const file = files.find((candidate) => videoIdOfFile(candidate.name) === id)
    return file ? { folder: file.folder, name: file.name } : null
  }

  function skip(job: SimJob, existing: FileRef, at: number) {
    Object.assign(job, {
      fileName: existing.name,
      folder: existing.folder,
      finishedAt: iso(at),
      progress: null,
    })
    setState(job, 'skipped', at)
  }

  function setState(job: SimJob, state: Job['state'], at: number) {
    job.state = state
    job.stateSince = at
    job.updatedAt = iso(at)
    const entry = STATE_LOG[state]
    if (entry) {
      const [level, text] = entry
      const detail = state === 'failed' ? job.error : (job.name ?? job.url)
      log.add(level, 'jobs', `${text} ${job.id}: ${detail}`, {
        fields: { job: job.id, url: job.url },
      })
    }
  }

  function finalise(job: SimJob, at: number) {
    const existing = existingFile(job.videoId ?? '')
    if (existing) return skip(job, existing, at)
    const target = ensureFolder(job.folder)
    job.folder = target
    const taken = new Set(
      files.filter((file) => file.folder === target).map((file) => file.name.toLowerCase()),
    )
    const idSuffix = ` [${job.videoId}]`
    const base = (job.name ?? '').slice(0, -idSuffix.length)
    let fileName = `${job.name}.mp4`
    for (let n = 2; taken.has(fileName.toLowerCase()); n += 1)
      fileName = `${base} (${n})${idSuffix}.mp4`
    job.fileName = fileName
    job.finishedAt = iso(at)
    job.progress = null
    const info = infoFor(job.videoId ?? '')
    addFile(target, fileName, {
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
          job.error = 'This is a playlist. Pick its videos in the form.'
          job.finishedAt = iso(doneAt)
          setState(job, 'failed', doneAt)
          return true
        }
        const id = videoIdFrom(job.url)
        const info = infoFor(id)
        job.videoId = id
        job.name = `${job.customName ?? suggestedName(info)} [${id}]`
        job.sourceUrl = `https://www.youtube.com/watch?v=${id}`
        if (job.folderFromUploader) job.folder = info.uploader
        const existing = existingFile(id)
        if (existing) {
          skip(job, existing, doneAt)
          return true
        }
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
        if (at - (job.progressLoggedAt ?? 0) >= 2_000) {
          job.progressLoggedAt = at
          log.add('debug', 'jobs', `Job ${job.id}: ${(fraction * 100).toFixed(1)}%`, {
            fields: { job: job.id, percent: fraction * 100 },
          })
        }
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
      case 'skipped':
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

  function createJob(
    url: string,
    customName: string | null,
    at: number,
    playlistTitle: string | null = null,
    folder?: string | null,
  ): SimJob {
    const job: SimJob = {
      id: `job-${nextId++}`,
      url,
      customName,
      playlistTitle,
      folder: folder === undefined ? null : folder,
      folderFromUploader: folder === undefined,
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

  function validate({ url, customName, folder }: CreateJobRequest) {
    try {
      new URL(url)
    } catch {
      throw new ApiError('invalid_url', 'Enter a full link starting with https://', 400)
    }
    if (customName !== undefined && customName.replace(/^[\s.]+|[\s.]+$/g, '') === '') {
      throw new ApiError('invalid_name', "The file name can't be empty or only dots.", 400)
    }
    if (typeof folder === 'string' && !cleanFolder(folder)) {
      throw new ApiError('invalid_name', "The folder name can't be empty or only dots.", 400)
    }
  }

  function addJob(request: CreateJobRequest, playlistTitle: string | null): SimJob {
    validate(request)
    const job = createJob(
      request.url,
      request.customName ?? null,
      now(),
      playlistTitle,
      typeof request.folder === 'string' ? cleanFolder(request.folder) : request.folder,
    )
    tick()
    return job
  }

  function playlistEntry(id: string): PlaylistEntry {
    if (id.startsWith('private')) {
      return {
        videoId: id,
        url: `https://www.youtube.com/watch?v=${id}`,
        title: '[Private video]',
        uploader: null,
        durationSec: null,
        thumbnailUrl: null,
        suggestedName: `Unknown - ${id}`,
        suggestedFolder: null,
        suffix: ` [${id}].mp4`,
        existingFile: null,
        unavailable: 'Private',
      }
    }
    const info: VideoInfo = id.startsWith('talk')
      ? {
          title: `Blender Conference talk ${id.slice(5, 7)}: making films with a tiny team`,
          uploader: 'Blender',
          durationSec: 1500 + id.charCodeAt(6) * 7,
          uploadDate: '2025-10-30',
          picsumId: 1000 + id.charCodeAt(6),
        }
      : infoFor(id)
    return {
      videoId: id,
      url: `https://www.youtube.com/watch?v=${id}`,
      title: info.title,
      uploader: info.uploader,
      durationSec: info.durationSec,
      thumbnailUrl: picsumThumbnail(info.picsumId),
      suggestedName: suggestedName(info),
      suggestedFolder: info.uploader,
      suffix: ` [${id}].mp4`,
      existingFile: existingFile(id),
      unavailable: null,
    }
  }

  if (options.seed) {
    log.seed()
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
      addFile(
        info.uploader === 'jawed' ? null : info.uploader,
        `${suggestedName(info)} [${id}].mp4`,
        {
          ...info,
          size: sizeFor(id),
          createdAt: start - daysAgo * day,
          sourceUrl: `https://www.youtube.com/watch?v=${id}`,
          media: youtubeMedia(info),
        },
      )
    }
    addFile('Family', 'Holiday 2025.mkv', {
      size: 3_400_000_000,
      createdAt: Date.parse('2025-08-02T12:00:00Z'),
      durationSec: 1442,
      picsumId: 77,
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
    addFile(null, 'Interview recording.mp3', {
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
    addFile(null, 'Old clip.avi', {
      size: 210_000_000,
      createdAt: Date.parse('2019-01-03T12:00:00Z'),
    })

    for (const [id, daysAgo] of [
      ['Kc0nf26Key1', 5],
      ['Kc0nf26Grs2', 5],
    ] as const) {
      const info = infoFor(id)
      addFile(
        linkedFolderName(CONFERENCE.title, CONFERENCE_ID),
        `${suggestedName(info)} [${id}].mp4`,
        {
          ...info,
          size: sizeFor(id),
          createdAt: start - daysAgo * day,
          sourceUrl: `https://www.youtube.com/watch?v=${id}`,
          media: youtubeMedia(info),
        },
      )
    }
    ensureFolder('Watch later')
    const running = createJob(
      'https://www.youtube.com/watch?v=WhWc3b3KhnY',
      "Blender Studio - Spring (director's cut)",
      start,
    )
    setState(running, 'probing', start - 6_000)
    createJob('https://www.youtube.com/watch?v=mN0zPOpADL4', null, start, PLAYLIST_TITLE)
    const failed = createJob('https://www.youtube.com/watch?v=gone0000000', null, start)
    failed.error = 'ERROR: [youtube] gone0000000: Video unavailable'
    setState(failed, 'failed', start)
    const interrupted = createJob('https://www.youtube.com/watch?v=Y-rmzh0PI3c', null, start)
    Object.assign(interrupted, {
      state: 'interrupted',
      videoId: 'Y-rmzh0PI3c',
      name: 'Blender - Cosmos Laundromat [Y-rmzh0PI3c]',
      error: 'The server restarted during this download.',
    })
  }

  const client: ApiClient = {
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
    createJob: (request) => delay(() => structuredClone(addJob(request, null))),
    createJobs: ({ playlistTitle, jobs: requests }) =>
      delay(() => {
        if (requests.length === 0 || requests.length > MAX_BATCH_JOBS) {
          throw new ApiError('invalid_request', `Send between 1 and ${MAX_BATCH_JOBS} videos.`, 400)
        }
        requests.forEach((request, index) => {
          try {
            validate(request)
          } catch (error) {
            const { code, message, status } = error as ApiError
            throw new ApiError(code, `Video ${index + 1}: ${message}`, status)
          }
        })
        return {
          jobs: requests.map((request) =>
            structuredClone(addJob(request, playlistTitle?.trim().slice(0, 300) || null)),
          ),
        }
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
          folder: job.folderFromUploader ? null : job.folder,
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
        if (isPlaylistUrl(url)) {
          const playlistId = new URL(url).searchParams.get('list') ?? 'PL'
          if (GONE_PLAYLIST.test(playlistId)) throw goneError(playlistId)
          const playlist = playlistFor(playlistId)
          const linkable = isLinkablePlaylistId(playlistId)
          return {
            kind: 'playlist',
            playlistId,
            title: playlist.title,
            uploader: 'Blender',
            linkable,
            suggestedFolder:
              (linkable &&
                [...folders].sort(compareNames).find((name) => linkedTo(name) === playlistId)) ||
              (linkable ? linkedFolderName(playlist.title, playlistId) : playlist.title),
            entries: playlist.ids.map(playlistEntry),
          } satisfies PlaylistProbe
        }
        const id = videoIdFrom(url)
        const info = infoFor(id)
        return {
          kind: 'video',
          videoId: id,
          title: info.title,
          uploader: info.uploader,
          durationSec: info.durationSec,
          thumbnailUrl: picsumThumbnail(info.picsumId),
          suggestedName: suggestedName(info),
          suggestedFolder: info.uploader,
          suffix: ` [${id}].mp4`,
          existingFile: existingFile(id),
        }
      }, probeDelayMs),
    listLibrary: () => delay(() => ({ files: structuredClone(files), libraryRev })),
    renameFile: (ref, baseName) =>
      delay(() => {
        const file = files.find((candidate) => sameFile(candidate, ref))
        if (!file) throw new ApiError('not_found', 'File not found.', 404)
        const clean = baseName.trim().replace(/[/\\:*?"<>|]/g, '＿')
        if (!clean) throw new ApiError('invalid_name', 'Enter a name.', 400)
        const newName = `${clean}${file.suffix}`
        if (
          files.some(
            (other) =>
              other !== file &&
              other.folder === file.folder &&
              other.name.toLowerCase() === newName.toLowerCase(),
          )
        ) {
          throw new ApiError('conflict', `A file named "${newName}" already exists.`, 409)
        }
        Object.assign(file, { name: newName, baseName: clean })
        libraryRev += 1
        return structuredClone(file)
      }),
    deleteFile: (ref) =>
      delay(() => {
        if (!files.some((file) => sameFile(file, ref)))
          throw new ApiError('not_found', 'File not found.', 404)
        files = files.filter((file) => !sameFile(file, ref))
        libraryRev += 1
      }),
    moveFile: (ref, to) =>
      delay(() => {
        const file = files.find((candidate) => sameFile(candidate, ref))
        if (!file) throw new ApiError('not_found', 'File not found.', 404)
        const wanted = to === null ? null : cleanFolder(to)
        if (to !== null && !wanted) throw new ApiError('invalid_name', 'Enter a folder name.', 400)
        const target = wanted === null ? null : ensureFolder(wanted)
        if (target === file.folder) return structuredClone(file)
        if (
          files.some((other) => other.folder === target && lower(other.name) === lower(file.name))
        ) {
          const where = target === null ? 'outside any folder' : `in "${target}"`
          throw new ApiError('conflict', `A file named "${file.name}" is already ${where}.`, 409)
        }
        file.folder = target
        libraryRev += 1
        return structuredClone(file)
      }),
    listFolders: () =>
      delay(() => ({
        folders: folders.map(
          (name): LibraryFolder => ({ name, empty: !files.some((file) => file.folder === name) }),
        ),
      })),
    createFolder: (name) =>
      delay(() => {
        const clean = cleanFolder(name)
        if (!clean) throw new ApiError('invalid_name', 'Enter a folder name.', 400)
        const clash = folders.find((folder) => lower(folder) === lower(clean))
        if (clash) throw new ApiError('conflict', `"${clash}" already exists.`, 409)
        rejectSecondLink(clean, null)
        folders.push(clean)
        libraryRev += 1
        return { name: clean, empty: true }
      }),
    renameFolder: (from, to) =>
      delay(() => {
        if (!folders.includes(from)) throw new ApiError('not_found', 'Folder not found.', 404)
        const clean = cleanFolder(to)
        if (!clean) throw new ApiError('invalid_name', 'Enter a folder name.', 400)
        const clash = folders.find((folder) => folder !== from && lower(folder) === lower(clean))
        if (clash) throw new ApiError('conflict', `"${clash}" already exists.`, 409)
        rejectSecondLink(clean, from)
        folders = folders.map((folder) => (folder === from ? clean : folder))
        for (const file of files) if (file.folder === from) file.folder = clean
        libraryRev += 1
        return { name: clean, empty: !files.some((file) => file.folder === clean) }
      }),
    deleteFolder: (name) =>
      delay(() => {
        if (!folders.includes(name)) throw new ApiError('not_found', 'Folder not found.', 404)
        if (files.some((file) => file.folder === name)) {
          throw new ApiError(
            'conflict',
            `"${name}" isn't empty. Move or delete its files first.`,
            409,
          )
        }
        folders = folders.filter((folder) => folder !== name)
        libraryRev += 1
      }),
    checkFolder: (name) =>
      delay(() => {
        if (!folders.includes(name)) throw new ApiError('not_found', 'Folder not found.', 404)
        const playlistId = linkedTo(name)
        if (!playlistId) {
          throw new ApiError(
            'invalid_request',
            `"${splitPlaylistSuffix(name).label}" isn't linked to a playlist.`,
            400,
          )
        }
        if (GONE_PLAYLIST.test(playlistId)) throw goneError(playlistId)
        const playlist = playlistFor(playlistId)
        const unfinished = jobs.filter((job) =>
          ['queued', 'probing', 'downloading', 'processing', 'cancelling'].includes(job.state),
        )
        const missing = playlist.ids
          .map(playlistEntry)
          .filter((entry) => !entry.unavailable && !entry.existingFile)
        const isPending = (entry: PlaylistEntry) =>
          unfinished.some((job) => job.url === entry.url || job.videoId === entry.videoId)
        const fresh = missing.filter((entry) => !isPending(entry))
        const batch = fresh.slice(0, MAX_BATCH_JOBS)
        return {
          playlistTitle: playlist.title,
          queued: batch.map((entry) =>
            structuredClone(addJob({ url: entry.url, folder: name }, playlist.title)),
          ),
          pending: missing.length - fresh.length,
          remaining: fresh.length - batch.length,
        }
      }, probeDelayMs),
    fileUrl: ({ folder, name }, fileOptions) => {
      const query = new URLSearchParams(fileOptions?.download ? { download: '1' } : {})
      if (folder !== null) query.set('folder', folder)
      const search = query.toString()
      return `mock-media/${encodeURIComponent(name)}${search ? `?${search}` : ''}`
    },
    ytdlpStatus: () => delay(() => structuredClone(ytdlp)),
    updateYtdlp: () =>
      delay(() => {
        const toVersion = ytdlp.latestVersion ?? ytdlp.version
        ytdlp.lastUpdate = { at: iso(now()), fromVersion: ytdlp.version, toVersion, error: null }
        ytdlp.version = toVersion
        ytdlp.updateAvailable = false
        return structuredClone(ytdlp)
      }, 1_500),
    logs: (query) => delay(() => log.read(query)),
  }
  return withRequestLog(client, log)
}

const encode = encodeURIComponent
/** Each method's route, for the mock log's request entries; `logs` and `fileUrl` aren't logged. */
const ROUTES: { [K in keyof ApiClient]?: (...args: Parameters<ApiClient[K]>) => string } = {
  listJobs: () => 'GET /api/jobs',
  createJob: () => 'POST /api/jobs',
  createJobs: () => 'POST /api/jobs/batch',
  cancelJob: (id) => `POST /api/jobs/${id}/cancel`,
  retryJob: (id) => `POST /api/jobs/${id}/retry`,
  dismissJob: (id) => `DELETE /api/jobs/${id}`,
  probe: () => 'POST /api/probe',
  listLibrary: () => 'GET /api/library',
  renameFile: (file) => `PATCH /api/library/${encode(file.name)}`,
  moveFile: (file) => `POST /api/library/${encode(file.name)}/move`,
  deleteFile: (file) => `DELETE /api/library/${encode(file.name)}`,
  listFolders: () => 'GET /api/folders',
  createFolder: () => 'POST /api/folders',
  renameFolder: (folder) => `PATCH /api/folders/${encode(folder)}`,
  deleteFolder: (folder) => `DELETE /api/folders/${encode(folder)}`,
  checkFolder: (folder) => `POST /api/folders/${encode(folder)}/check`,
  ytdlpStatus: () => 'GET /api/ytdlp',
  updateYtdlp: () => 'POST /api/ytdlp/update',
}

function withRequestLog(client: ApiClient, log: MockLog): ApiClient {
  const logged = { ...client } as Record<string, unknown>
  for (const [name, route] of Object.entries(ROUTES)) {
    const original = client[name as keyof ApiClient] as (...args: unknown[]) => Promise<unknown>
    const path = route as (...args: unknown[]) => string
    logged[name] = (...args: unknown[]) => {
      const [method = 'GET', url = ''] = path(...args).split(' ')
      return log.request(method, url, () => original(...args), name === 'listJobs')
    }
  }
  return logged as unknown as ApiClient
}

export const defaultClient = createMockClient({ seed: true, latencyMs: 120, probeDelayMs: 700 })
