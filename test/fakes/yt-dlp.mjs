#!/usr/bin/env node
// Stand-in for the yt-dlp CLI in tests. Behaviour is chosen by markers in the URL:
//   list=… (no v=) → playlist   …/videos → channel tab   /@… → channel (lists of lists)
//   live → live stream   probefail → probe error
//   dlfail → download error      single → one format  escape → reports a file outside the -P directory
//   hangprobe → the probe waits until killed
//   hang → the download waits until killed, after its first progress line (for cancel tests)
//   hfr → a video whose best format is AV1 at 60 fps, with VP9 beside it
//   signin → a video's probe fails as age-restricted (its playlist still lists it)
//   dlauth → download fails as age-restricted, on an error line without the video id
// `-U` rewrites VERSION in this file to FAKE_YTDLP_UPDATE_TO, like the real binary replacing itself.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const VERSION = '2026.12.06'
const url = args.at(-1) ?? ''
const option = (name) => args[args.indexOf(name) + 1]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// The timer keeps the process alive; only a signal ends it.
const hangUntilKilled = () => new Promise(() => setInterval(() => {}, 60_000))

if (process.env.FAKE_YTDLP_ARGS_LOG) {
  appendFileSync(process.env.FAKE_YTDLP_ARGS_LOG, `${JSON.stringify(args)}\n`)
}

// Entries <list>a, <list>b (listed twice), a members-only video and the hidden videos yt-dlp
// can still list: a private one by title and an untitled one. A list id containing "Hidden" lists
// only the hidden ones. Channel tabs list no uploaders.
function printPlaylist(id, withUploaders) {
  const entry = (videoId, title, extra = {}) => ({
    _type: 'url',
    ie_key: 'Youtube',
    id: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title,
    duration: title && !title.startsWith('[') ? 60 : null,
    thumbnails: [{ url: `https://img.example/${videoId}.jpg` }],
    ...(withUploaders ? { uploader: 'Entry Uploader', channel: 'Entry Channel' } : {}),
    ...extra,
  })
  const hidden = [entry(`${id}p`, '[Private video]'), entry(`${id}h`, null, { availability: null })]
  const entries = id.includes('Hidden')
    ? hidden
    : [
        entry(`${id}a`, `First of ${id}`),
        entry(`${id}b`, `Second of ${id}`),
        entry(`${id}b`, `Second of ${id}`),
        entry(`${id}m`, `Members of ${id}`, { availability: 'subscriber_only' }),
        ...hidden,
      ]
  console.log(
    JSON.stringify({
      _type: 'playlist',
      id,
      title: `Playlist ${id}`,
      uploader: 'List Owner',
      channel: 'List Channel',
      webpage_url: url,
      entries,
    }),
  )
}

const format = (id, vcodec, fps) => ({ format_id: id, vcodec, width: 1920, height: 1080, fps })

function videoId() {
  const parsed = new URL(url)
  return parsed.searchParams.get('v') ?? parsed.pathname.split('/').pop() ?? 'unknown'
}

if (args.includes('--version')) {
  console.log(VERSION)
  process.exit(0)
}

if (args.includes('-U')) {
  const target = process.env.FAKE_YTDLP_UPDATE_TO
  if (target === 'fail') {
    console.error('ERROR: Unable to check for updates')
    process.exit(1)
  }
  if (target) {
    const self = process.argv[1]
    writeFileSync(
      self,
      readFileSync(self, 'utf8').replace(
        `const VERSION = '${VERSION}'`,
        `const VERSION = '${target}'`,
      ),
    )
  }
  console.log(target ? `Updated yt-dlp to stable@${target}` : 'yt-dlp is up to date')
  process.exit(0)
}

if (args.includes('-J')) {
  if (url.includes('hangprobe')) await hangUntilKilled()
  if (url.includes('probefail')) {
    console.error('ERROR: [fake] probefail: Video unavailable')
    process.exit(1)
  }
  const parsed = new URL(url)
  if (parsed.searchParams.has('list') && !parsed.searchParams.has('v')) {
    printPlaylist(parsed.searchParams.get('list'), true)
    process.exit(0)
  }
  if (parsed.pathname.endsWith('/videos')) {
    printPlaylist('UCfake', false)
    process.exit(0)
  }
  if (parsed.pathname.startsWith('/@')) {
    const tab = (name) => ({ _type: 'url', ie_key: 'YoutubeTab', id: name, url: `${url}/${name}` })
    console.log(JSON.stringify({ _type: 'playlist', id: 'UCfake', entries: [tab('videos')] }))
    process.exit(0)
  }
  const id = videoId()
  if (url.includes('signin')) {
    console.error(
      `ERROR: [youtube] ${id}: Sign in to confirm your age. This video may be inappropriate for some users. Use --cookies-from-browser or --cookies for the authentication.`,
    )
    process.exit(1)
  }
  console.log(
    JSON.stringify({
      id,
      title: `Title of ${id}`,
      uploader: 'Fake Uploader',
      channel: 'Fake Channel',
      duration: 123,
      thumbnail: `https://img.example/${id}.jpg`,
      webpage_url: `https://www.youtube.com/watch?v=${id}`,
      live_status: url.includes('live') ? 'is_live' : 'not_live',
      formats: url.includes('hfr')
        ? [format('303', 'vp9', 60), format('399', 'av01.0.09M.08', 60)]
        : [],
    }),
  )
  process.exit(0)
}

// Download mode.
const dir = option('-P')
const template = option('-o')
const fileName = template.replace('.%(ext)s', '.mp4').replaceAll('%%', '%')
const single = url.includes('single')
const steps = 4
const stepMs = Number(process.env.FAKE_YTDLP_STEP_MS ?? 2)
const parts = single
  ? [{ id: '18', size: 1000 }]
  : [
      { id: '401', size: 800 },
      { id: '251', size: 200 },
    ]

console.log(
  `FORMATS ${single ? '[]' : JSON.stringify(parts.map((p) => ({ format_id: p.id, filesize: p.size, filesize_approx: p.size })))}`,
)
for (const part of parts) {
  writeFileSync(join(dir, `${fileName}.f${part.id}.part`), '')
  for (let step = 1; step <= steps; step += 1) {
    const downloaded = Math.round((part.size * step) / steps)
    console.log(
      `P ${part.id} ${JSON.stringify({ status: 'downloading', downloaded_bytes: downloaded, total_bytes: part.size, speed: 1000, eta: 1 })}`,
    )
    if (url.includes('hang')) await hangUntilKilled()
    await sleep(stepMs)
    if (url.includes('dlauth') && step === 2) {
      console.error(
        'ERROR: Sign in to confirm your age. This video may be inappropriate for some users.',
      )
      process.exit(1)
    }
    if (url.includes('dlfail') && step === 2) {
      console.error('ERROR: [fake] dlfail: HTTP Error 403: Forbidden')
      process.exit(1)
    }
  }
}
console.error('PP started Merger')
console.error('PP finished Merger')
writeFileSync(join(dir, fileName), 'fake media')
console.log(`FINAL ${url.includes('escape') ? '/tmp/escaped.mp4' : join(dir, fileName)}`)
