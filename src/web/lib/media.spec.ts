import { describe, expect, it } from 'vitest'
import type { VideoDetails } from '../../shared/schemas/index.ts'
import {
  channelsLabel,
  codecLabel,
  colourLabel,
  formatBitrate,
  formatFrameRate,
  formatSampleRate,
  languageLabel,
  resolutionLabel,
} from './media.ts'

describe('media labels', () => {
  it('names codecs the way players do', () => {
    expect(codecLabel('h264')).toBe('H.264')
    expect(codecLabel('opus')).toBe('Opus')
    expect(codecLabel('pcm_s16le')).toBe('PCM')
    expect(codecLabel('prores')).toBe('PRORES')
  })

  it('labels resolutions by their 16:9 equivalent', () => {
    expect(resolutionLabel(3840, 2160)).toBe('4K')
    expect(resolutionLabel(3840, 1608)).toBe('4K')
    expect(resolutionLabel(7680, 4320)).toBe('8K')
    expect(resolutionLabel(1080, 1920)).toBe('1080p')
    expect(resolutionLabel(1280, 720)).toBe('720p')
    expect(resolutionLabel(640, 480)).toBe('480p')
    expect(resolutionLabel(1200, 900)).toBe('900p')
  })

  it('formats rates', () => {
    expect(formatBitrate(128_000)).toBe('128 kb/s')
    expect(formatBitrate(12_400_000)).toBe('12.4 Mb/s')
    expect(formatBitrate(150_000_000)).toBe('150 Mb/s')
    expect(formatFrameRate(60)).toBe('60 fps')
    expect(formatFrameRate(30000 / 1001)).toBe('29.97 fps')
    expect(formatSampleRate(48_000)).toBe('48 kHz')
    expect(formatSampleRate(44_100)).toBe('44.1 kHz')
  })

  it('describes channels from the layout, else the count', () => {
    expect(channelsLabel({ channels: 2, channelLayout: 'stereo' })).toBe('Stereo')
    expect(channelsLabel({ channels: 6, channelLayout: '5.1(side)' })).toBe('5.1')
    expect(channelsLabel({ channels: 1, channelLayout: null })).toBe('Mono')
    expect(channelsLabel({ channels: 4, channelLayout: 'quad' })).toBe('4 ch')
    expect(channelsLabel({ channels: null, channelLayout: null })).toBeNull()
  })

  it('summarises colour', () => {
    const video = { bitDepth: 10, chroma: '4:2:0', hdr: 'HDR10' } as VideoDetails
    expect(colourLabel(video)).toBe('10-bit 4:2:0 · HDR10')
    expect(colourLabel({ ...video, bitDepth: null, chroma: null, hdr: null })).toBeNull()
  })

  it('names languages, falling back to the tag', () => {
    expect(languageLabel('eng')).toBe('English')
    expect(languageLabel('not a tag!')).toBe('not a tag!')
  })
})
