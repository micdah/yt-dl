import { describe, expect, it } from 'vitest'
import { directPlayAlternative, directPlays, type VideoFormat } from './playback.ts'

const video = (codec: string, width: number, height: number, frameRate: number | null = 25) => ({
  codec,
  width,
  height,
  frameRate,
  bitRate: null,
  bitDepth: null,
})

describe('directPlays', () => {
  it.each([
    ['av1', 1920, 1080, 30.000008, true],
    ['av01.0.08M.08', 1920, 1080, 29.97, true],
    ['av1', 1920, 1080, 50, false],
    ['av1', 2048, 870, 25, false],
    ['av1', 1080, 1920, 30, false],
    ['vp9', 1920, 1080, 60, true],
    ['vp09.00.50.08', 3840, 2160, 25, false],
    ['avc1.640028', 1080, 1920, 60, true],
    ['h264', 3840, 2160, 60, true],
    ['hevc', 3840, 2160, 60, true],
    ['hevc', 7680, 4320, 25, false],
    ['mpeg4', 640, 480, 25, null],
  ])('%s %ix%i at %d fps: %s', (codec, width, height, frameRate, expected) => {
    expect(directPlays(video(codec, width, height, frameRate))).toBe(expected)
  })

  it('limits the bitrate and bit depth of AV1, when known', () => {
    const av1 = video('av1', 1920, 1080)
    expect(directPlays({ ...av1, bitRate: 12_000_000, bitDepth: 10 })).toBe(true)
    expect(directPlays({ ...av1, bitRate: 12_000_001 })).toBe(false)
    expect(directPlays({ ...av1, bitDepth: 12 })).toBe(false)
  })
})

describe('directPlayAlternative', () => {
  const format = (id: string, ...traits: Parameters<typeof video>): VideoFormat => ({
    id,
    dynamicRange: 'SDR',
    ...video(...traits),
  })

  it('keeps a best format that plays', () => {
    const formats = [format('248', 'vp9', 1920, 1080), format('399', 'av01', 1920, 1080)]
    expect(directPlayAlternative(formats)).toBeNull()
  })

  it('takes the best equal format that plays', () => {
    const formats = [
      format('299', 'avc1', 1920, 1080, 60),
      format('303', 'vp9', 1920, 1080, 60),
      format('399', 'av01', 1920, 1080, 60),
    ]
    expect(directPlayAlternative(formats)).toBe('303')
  })

  it('gives up neither resolution nor frame rate', () => {
    expect(
      directPlayAlternative([
        format('399', 'av01', 1920, 1080, 30),
        format('401', 'av01', 3840, 2160, 30),
      ]),
    ).toBeNull()
    expect(
      directPlayAlternative([
        format('137', 'avc1', 1920, 1080, 30),
        format('399', 'av01', 1920, 1080, 60),
      ]),
    ).toBeNull()
  })

  it('never swaps HDR for SDR', () => {
    const hdr = { dynamicRange: 'HDR10' }
    const best = { ...format('699', 'av01', 1920, 1080, 60), ...hdr }
    const sdr = format('303', 'vp9', 1920, 1080, 60)
    expect(directPlayAlternative([sdr, best])).toBeNull()
    expect(directPlayAlternative([{ ...sdr, id: '335', ...hdr }, sdr, best])).toBe('335')
  })

  it('leaves a best format with an unknown codec alone', () => {
    expect(
      directPlayAlternative([
        format('1', 'avc1', 1920, 1080),
        format('2', 'dvh1.05.06', 1920, 1080),
      ]),
    ).toBeNull()
  })

  it('copes with no formats', () => {
    expect(directPlayAlternative([])).toBeNull()
  })
})
