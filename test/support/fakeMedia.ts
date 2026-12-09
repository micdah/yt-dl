import { readFile, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { MediaInfo, MediaTool } from '../../src/server/library/media.ts'

export const UNREADABLE = 'unreadable'

export interface FakeMedia extends MediaTool {
  probes: string[]
  /** Makes probes wait after reading the file until the returned function is called. */
  hold(): () => void
}

/**
 * MediaTool stand-in: video files get a frame thumbnail, audio files have no picture.
 * Probing fails for a file whose content is `UNREADABLE`.
 */
export function createFakeMedia(): FakeMedia {
  const probes: string[] = []
  let gate: Promise<void> | null = null
  return {
    probes,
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
      const unreadable = (await readFile(file, 'utf8')) === UNREADABLE
      await gate
      if (unreadable) throw new Error('ffprobe failed: invalid data')
      const audio = ['.m4a', '.mp3'].includes(extname(file))
      return {
        durationSec: 42,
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
                codec: 'av1',
                profile: 'Main',
                width: 1920,
                height: 1080,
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
      }
    },
    async thumbnail(_file, out, info) {
      if (!info.hasVideo) return false
      await writeFile(out, 'jpeg')
      return true
    },
  }
}
