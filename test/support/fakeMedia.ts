import { writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { MediaInfo, MediaTool } from '../../src/server/library/media.ts'

/** MediaTool stand-in: video files get a frame thumbnail, audio files have no picture. */
export function createFakeMedia(): MediaTool & { probes: string[] } {
  const probes: string[] = []
  return {
    probes,
    async probe(file): Promise<MediaInfo> {
      probes.push(file)
      const audio = ['.m4a', '.mp3'].includes(extname(file))
      return {
        durationSec: 42,
        sourceUrl: file.includes('[') ? 'https://www.youtube.com/watch?v=tagged' : null,
        coverStream: null,
        hasVideo: !audio,
      }
    },
    async thumbnail(_file, out, info) {
      if (!info.hasVideo) return false
      await writeFile(out, 'jpeg')
      return true
    },
  }
}
