import { readFile, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { MediaInfo, MediaTool } from '../../src/server/library/media.ts'
import { Arrivals } from './heldCalls.ts'

export const UNREADABLE = 'unreadable'
/** Contents of files probed as 4K video: one Apple TV can't direct play, and one it can. */
export const AV1_4K = 'av1 4k'
export const HEVC_4K = 'hevc 4k'

/** A conversion in progress, held until the test settles it or it is killed. */
export interface ConvertCall {
  readonly file: string
  readonly killed: boolean
  /** Writes the output and succeeds. */
  complete(content?: string): Promise<void>
  fail(message: string): void
}

export interface FakeMedia extends MediaTool {
  probes: string[]
  conversions: Arrivals<ConvertCall>
  /** What probing reports instead of the defaults, by file content. */
  overrides: Map<string, Partial<MediaInfo>>
  /** Makes probes wait after reading the file until the returned function is called. */
  hold(): () => void
}

/**
 * MediaTool stand-in: video files get a frame thumbnail, audio files have no picture.
 * Probing fails for a file whose content is `UNREADABLE`. Conversions are held.
 */
export function createFakeMedia(): FakeMedia {
  const probes: string[] = []
  const conversions = new Arrivals<ConvertCall>()
  const overrides = new Map<string, Partial<MediaInfo>>()
  let gate: Promise<void> | null = null
  return {
    probes,
    conversions,
    overrides,
    hold() {
      let release = () => {}
      gate = new Promise((resolve) => {
        release = () => {
          gate = null
          resolve()
        }
      })
      return release
    },
    async probe(file): Promise<MediaInfo> {
      probes.push(file)
      const content = await readFile(file, 'utf8')
      const unreadable = content === UNREADABLE
      const is4k = content === AV1_4K || content === HEVC_4K
      await gate
      if (unreadable) throw new Error('ffprobe failed: invalid data')
      const audio = ['.m4a', '.mp3'].includes(extname(file))
      return {
        durationSec: 42,
        videoDurationSec: audio ? null : 42,
        sourceUrl: file.includes('[') ? 'https://www.youtube.com/watch?v=tagged' : null,
        coverStream: null,
        hasVideo: !audio,
        details: {
          formatName: 'QuickTime / MOV',
          bitRate: 2_000_000,
          title: null,
          artist: null,
          date: null,
          chapters: 0,
          video: audio
            ? null
            : {
                codec: content === HEVC_4K ? 'hevc' : 'av1',
                profile: 'Main',
                width: is4k ? 3840 : 1920,
                height: is4k ? 2160 : 1080,
                aspectRatio: '16:9',
                frameRate: 30,
                bitRate: 1_800_000,
                bitDepth: 8,
                chroma: '4:2:0',
                hdr: null,
              },
          audio: {
            codec: 'opus',
            profile: null,
            channels: 2,
            channelLayout: 'stereo',
            sampleRate: 48_000,
            bitRate: 128_000,
            language: null,
          },
        },
        ...overrides.get(content),
      }
    },
    async thumbnail(_file, out, info) {
      if (!info.hasVideo) return false
      await writeFile(out, 'jpeg')
      return true
    },
    convert(file, out) {
      const { promise: done, resolve, reject } = Promise.withResolvers<void>()
      let killed = false
      conversions.add({
        file,
        get killed() {
          return killed
        },
        async complete(content = HEVC_4K) {
          await writeFile(out, content)
          resolve()
        },
        fail: (message) => reject(new Error(message)),
      })
      return {
        done,
        kill() {
          killed = true
          reject(new Error('killed'))
        },
      }
    },
  }
}
