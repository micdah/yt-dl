import { describe, expect, it } from 'vitest'
import {
  ProgressTracker,
  parseStderrLine,
  parseStdoutLine,
  signInFailure,
  type YtdlpEvent,
} from './output.ts'

const progressLine = (formatId: string, downloaded: number, total: number | null) =>
  `P ${formatId} ${JSON.stringify({ status: 'downloading', downloaded_bytes: downloaded, total_bytes: total, speed: 1000, eta: 5 })}`

const asProgress = (line: string) =>
  parseStdoutLine(line) as Extract<YtdlpEvent, { type: 'progress' }>

describe('parseStdoutLine', () => {
  it('reads FORMATS, preferring filesize over filesize_approx', () => {
    expect(
      parseStdoutLine(
        'FORMATS [{"format_id": "401", "filesize": 100, "filesize_approx": 99}, {"format_id": "251", "filesize": null, "filesize_approx": 50}]',
      ),
    ).toEqual({
      type: 'formats',
      formats: [
        { formatId: '401', size: 100 },
        { formatId: '251', size: 50 },
      ],
    })
  })

  it('reads an empty FORMATS list (single-format download)', () => {
    expect(parseStdoutLine('FORMATS []')).toEqual({ type: 'formats', formats: [] })
  })

  it('reads progress, falling back to the total estimate', () => {
    const line = `P 18 ${JSON.stringify({ downloaded_bytes: 10, total_bytes: null, total_bytes_estimate: 40, speed: null, eta: null })}`
    expect(parseStdoutLine(line)).toEqual({
      type: 'progress',
      formatId: '18',
      downloaded: 10,
      total: 40,
      speed: null,
      eta: null,
    })
  })

  it('reads the final path, spaces included', () => {
    expect(parseStdoutLine('FINAL /downloads/.incomplete/j/A b [x].mp4')).toEqual({
      type: 'final',
      path: '/downloads/.incomplete/j/A b [x].mp4',
    })
  })

  it('ignores anything else', () => {
    expect(parseStdoutLine('[youtube] Extracting URL')).toBeNull()
  })
})

describe('parseStderrLine', () => {
  it('reads postprocessor events and errors', () => {
    expect(parseStderrLine('PP started Merger')).toEqual({
      type: 'postprocess',
      status: 'started',
      postprocessor: 'Merger',
    })
    expect(parseStderrLine('ERROR: [youtube] x: Video unavailable')).toEqual({
      type: 'error',
      message: 'ERROR: [youtube] x: Video unavailable',
    })
    expect(parseStderrLine('WARNING: something')).toBeNull()
  })
})

describe('signInFailure', () => {
  const cookiesHint =
    ' Use --cookies-from-browser or --cookies for the authentication. See https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp for how to manually pass cookies.'

  it.each([
    [
      'Sign in to confirm your age. This video may be inappropriate for some users.',
      'Age-restricted',
    ],
    [
      'Join this channel to get access to members-only content like this video, and other exclusive perks.',
      'Members only',
    ],
    [
      "This video is available to this channel's members on level: Fan (or any higher level).",
      'Members only',
    ],
    ['This video requires payment to watch.', 'Premium only'],
    ['This video is only available for registered users.', 'Sign-in required'],
    ["Private video. Sign in if you've been granted access to this video", 'Sign-in required'],
  ])('reads "%s" as %s, with the video id', (text, reason) => {
    expect(signInFailure(`ERROR: [youtube] dQw4w9WgXcQ: ${text}${cookiesHint}`)).toEqual({
      videoId: 'dQw4w9WgXcQ',
      reason,
    })
  })

  it("ignores the bot check, errors that don't need sign-in and the cookies hint alone", () => {
    expect(
      signInFailure(`ERROR: [youtube] abc: Sign in to confirm you’re not a bot.${cookiesHint}`),
    ).toBeNull()
    expect(signInFailure('ERROR: [youtube] abc: Video unavailable')).toBeNull()
    expect(
      signInFailure(`ERROR: [youtube] abc: HTTP Error 403: Forbidden.${cookiesHint}`),
    ).toBeNull()
  })

  it('has no video id when the line names none', () => {
    expect(signInFailure('ERROR: Sign in to confirm your age')).toEqual({
      videoId: null,
      reason: 'Age-restricted',
    })
  })
})

describe('ProgressTracker', () => {
  it('sums bytes across video and audio parts', () => {
    const tracker = new ProgressTracker()
    tracker.setFormats([
      { formatId: '401', size: 800 },
      { formatId: '251', size: 200 },
    ])
    expect(tracker.update(asProgress(progressLine('401', 400, 800)))).toMatchObject({
      percent: 40,
      downloadedBytes: 400,
      totalBytes: 1000,
      part: { index: 1, count: 2 },
    })
    tracker.update(asProgress(progressLine('401', 800, 800)))
    expect(tracker.update(asProgress(progressLine('251', 100, 200)))).toMatchObject({
      percent: 90,
      part: { index: 2, count: 2 },
    })
  })

  it('uses the reported total when FORMATS is empty', () => {
    const tracker = new ProgressTracker()
    tracker.setFormats([])
    expect(tracker.update(asProgress(progressLine('18', 25, 100)))).toMatchObject({
      percent: 25,
      totalBytes: 100,
      part: null,
    })
  })

  it('reports an unknown percentage when no size is known', () => {
    const tracker = new ProgressTracker()
    expect(tracker.update(asProgress(progressLine('18', 25, null)))).toMatchObject({
      percent: null,
      totalBytes: null,
      downloadedBytes: 25,
    })
  })

  it('takes a size-less part from its own progress lines', () => {
    const tracker = new ProgressTracker()
    tracker.setFormats([
      { formatId: '401', size: null },
      { formatId: '251', size: 200 },
    ])
    expect(tracker.update(asProgress(progressLine('401', 300, 600)))).toMatchObject({
      percent: 37.5,
      totalBytes: 800,
    })
  })
})
