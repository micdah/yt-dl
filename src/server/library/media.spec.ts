import { describe, expect, it } from 'vitest'
import { type FfprobeOutput, parseFfprobe } from './media.ts'

// Trimmed from real `ffprobe -show_format -show_streams -show_chapters` output.
const YOUTUBE_AV1: FfprobeOutput = {
  format: {
    format_long_name: 'QuickTime / MOV',
    duration: '634.567000',
    bit_rate: '15612345',
    tags: {
      title: 'Big Buck Bunny 60fps 4K',
      artist: 'Blender',
      date: '20141110',
      comment: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    },
  },
  streams: [
    {
      index: 0,
      codec_name: 'av1',
      duration: '634.500000',
      codec_type: 'video',
      profile: 'Main',
      width: 3840,
      height: 2160,
      display_aspect_ratio: '16:9',
      avg_frame_rate: '60/1',
      r_frame_rate: '60/1',
      bit_rate: '12400000',
      pix_fmt: 'yuv420p10le',
      color_transfer: 'smpte2084',
      disposition: { default: 1, attached_pic: 0 },
    },
    {
      index: 1,
      codec_name: 'opus',
      codec_type: 'audio',
      sample_rate: '48000',
      channels: 2,
      channel_layout: 'stereo',
      bit_rate: '128000',
      disposition: { default: 1, attached_pic: 0 },
      tags: { language: 'eng' },
    },
    {
      index: 2,
      codec_name: 'png',
      codec_type: 'video',
      width: 1280,
      height: 720,
      disposition: { default: 0, attached_pic: 1 },
    },
  ],
  chapters: [{}, {}, {}],
}

describe('parseFfprobe', () => {
  it('reads a YouTube AV1 + Opus download with an embedded cover', () => {
    expect(parseFfprobe(YOUTUBE_AV1)).toEqual({
      durationSec: 634.567,
      videoDurationSec: 634.5,
      sourceUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      coverStream: 2,
      hasVideo: true,
      details: {
        formatName: 'QuickTime / MOV',
        bitRate: 15_612_345,
        title: 'Big Buck Bunny 60fps 4K',
        artist: 'Blender',
        date: '2014-11-10',
        chapters: 3,
        video: {
          codec: 'av1',
          profile: 'Main',
          width: 3840,
          height: 2160,
          aspectRatio: '16:9',
          frameRate: 60,
          bitRate: 12_400_000,
          bitDepth: 10,
          chroma: '4:2:0',
          hdr: 'HDR10',
        },
        audio: {
          codec: 'opus',
          profile: null,
          channels: 2,
          channelLayout: 'stereo',
          sampleRate: 48_000,
          bitRate: 128_000,
          language: 'eng',
        },
      },
    })
  })

  it('handles NTSC frame rates, missing stream bitrates and untagged languages', () => {
    const { details } = parseFfprobe({
      format: { format_long_name: 'Matroska / WebM', duration: '10' },
      streams: [
        {
          index: 0,
          codec_name: 'h264',
          codec_type: 'video',
          profile: 'High',
          width: 1920,
          height: 1080,
          display_aspect_ratio: '0:1',
          avg_frame_rate: '30000/1001',
          bits_per_raw_sample: '8',
          pix_fmt: 'yuvj420p',
          color_transfer: 'bt709',
        },
        {
          index: 1,
          codec_name: 'aac',
          codec_type: 'audio',
          profile: 'LC',
          channels: 6,
          channel_layout: '5.1(side)',
          tags: { LANGUAGE: 'und' },
        },
      ],
    })
    expect(details.video).toMatchObject({
      aspectRatio: null,
      bitRate: null,
      bitDepth: 8,
      chroma: '4:2:0',
      hdr: null,
    })
    expect(details.video?.frameRate).toBeCloseTo(29.97, 2)
    expect(details.audio).toMatchObject({ profile: 'LC', channels: 6, language: null })
    expect(details.chapters).toBe(0)
  })

  it('treats a file with only a cover image as audio, preferring the default audio track', () => {
    const info = parseFfprobe({
      format: { tags: { date: '2014' } },
      streams: [
        { index: 0, codec_name: 'mp3', codec_type: 'audio', disposition: { default: 0 } },
        { index: 1, codec_name: 'aac', codec_type: 'audio', disposition: { default: 1 } },
        { index: 2, codec_name: 'mjpeg', codec_type: 'video', disposition: { attached_pic: 1 } },
      ],
    })
    expect(info).toMatchObject({ hasVideo: false, coverStream: 2 })
    expect(info.details).toMatchObject({ date: '2014', video: null, audio: { codec: 'aac' } })
  })

  it('reads bit depth and chroma from the pixel format', () => {
    const video = (pix_fmt: string) =>
      parseFfprobe({
        streams: [
          { index: 0, codec_name: 'vp9', codec_type: 'video', width: 2, height: 2, pix_fmt },
        ],
      }).details.video
    expect(video('yuva420p')).toMatchObject({ bitDepth: 8, chroma: '4:2:0' })
    expect(video('yuv422p12le')).toMatchObject({ bitDepth: 12, chroma: '4:2:2' })
    expect(video('p010le')).toMatchObject({ bitDepth: 10, chroma: '4:2:0' })
    expect(video('gray10le')).toMatchObject({ bitDepth: 10, chroma: null })
    expect(video('rgb48le')).toMatchObject({ bitDepth: null, chroma: null })
  })

  it('copes with empty output', () => {
    expect(parseFfprobe({})).toEqual({
      durationSec: null,
      videoDurationSec: null,
      sourceUrl: null,
      coverStream: null,
      hasVideo: false,
      details: {
        formatName: null,
        bitRate: null,
        title: null,
        artist: null,
        date: null,
        chapters: 0,
        video: null,
        audio: null,
      },
    })
  })
})
