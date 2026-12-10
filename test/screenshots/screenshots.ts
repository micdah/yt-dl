// Renders the README screenshots from the UI running against the in-memory mock API.
// Usage: npm run screenshots (see README "Screenshots").
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const outputDir = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url))

// A fixed clock keeps the mock's dates, progress and ETAs identical on every run.
const FIXED_TIME = new Date('2026-06-15T10:00:00Z')
const VIEWPORT = { width: 1280, height: 800 }

async function startMockUi(): Promise<{ server: ViteDevServer; url: string }> {
  const server = await createServer({
    configFile: `${repoRoot}vite.config.ts`,
    mode: 'mock',
    logLevel: 'warn',
    server: { port: 0, host: '127.0.0.1' },
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('Vite did not report a local URL')
  return { server, url }
}

/** Opens the app on a fresh fake clock, so each screenshot starts from the mock's seed data. */
async function openApp(page: Page, url: string): Promise<void> {
  await page.clock.install({ time: FIXED_TIME })
  await page.goto(url)
  await page.clock.runFor(1_000)
}

async function captureDownloads(page: Page, url: string): Promise<void> {
  await openApp(page, url)

  // The seed's failed and interrupted jobs would distract from the downloads in progress.
  for (let left = 2; left > 0; left -= 1) {
    await page.getByRole('button', { name: 'Dismiss' }).first().click()
    await page.clock.runFor(500)
  }

  // Timed against the mock's simulated durations so the shot shows a done, a processing
  // and a downloading job, plus the name preview for a pasted link.
  await page.clock.runFor(6_000)
  await submitDownload(page, 'https://www.youtube.com/watch?v=TLkA0RELQ1g')
  await page.clock.runFor(6_500)
  await page.getByLabel('Video or playlist URL').fill('https://www.youtube.com/watch?v=UXqq0ZvbOnk')
  await page.clock.runFor(1_500)
  await page.getByText('Blender Studio · 3:54').waitFor()
  await waitForImages(page)

  await page.screenshot({
    path: `${outputDir}downloads.png`,
    fullPage: true,
    animations: 'disabled',
  })
}

async function submitDownload(page: Page, url: string): Promise<void> {
  await page.getByLabel('Video or playlist URL').fill(url)
  await page.clock.runFor(1_500)
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.clock.runFor(500)
}

async function capturePlaylist(page: Page, url: string): Promise<void> {
  // Taller than the other shots, so the summary, the scrolling list and the button all fit.
  await page.setViewportSize({ width: VIEWPORT.width, height: 1000 })
  await openApp(page, url)
  await page
    .getByLabel('Video or playlist URL')
    .fill('https://www.youtube.com/playlist?list=PLblenderOpenMovies')
  await page.clock.runFor(1_500)
  await page.getByRole('list', { name: 'Videos' }).waitFor()
  // One row with its name being edited, to show the inline rename.
  await page.getByRole('button', { name: 'Edit folder and file name for Elephants Dream' }).click()
  await page
    .getByRole('textbox', { name: 'File name for Elephants Dream' })
    .fill('Elephants Dream (2006)')
  // A folder of its own for this one video, to show the per-video folder.
  await page.getByRole('combobox', { name: 'Folder for Elephants Dream' }).fill('Short films')
  await page.keyboard.press('Escape')
  await page.clock.runFor(500)
  await waitForImages(page)

  // JPEG, because the photo thumbnails make a PNG ten times larger.
  await page.screenshot({
    path: `${outputDir}playlist.jpg`,
    quality: 85,
    animations: 'disabled',
  })
}

async function captureLibrary(page: Page, url: string): Promise<void> {
  await openApp(page, `${url}#/library`)
  // Hovering a tile reveals its details and actions menu.
  await page.getByRole('article').first().hover()
  await page.clock.runFor(500)
  await waitForImages(page)

  // JPEG, because the photo thumbnails make a PNG ten times larger.
  await page.screenshot({
    path: `${outputDir}library.jpg`,
    quality: 85,
    animations: 'disabled',
  })
}

async function capturePlayer(page: Page, url: string): Promise<void> {
  // Taller than the other shots, so the modal with its details expanded fits without scrolling.
  await page.setViewportSize({ width: VIEWPORT.width, height: 960 })
  await openApp(page, `${url}#/library`)
  const tile = page.getByRole('article').first()
  const thumbnail = await tile.locator('img').getAttribute('src')
  await tile.getByRole('button', { name: /^Play / }).click()
  await page.clock.runFor(500)
  await page.getByRole('button', { name: 'Show all details' }).click()
  await page.clock.runFor(500)

  // The mock serves no media: the thumbnail stands in for the video's first frame, and the
  // native controls are hidden because they would show a loading spinner.
  await page.locator('video').evaluate((video: HTMLVideoElement, poster) => {
    video.poster = poster ?? ''
    video.controls = false
  }, thumbnail)
  await waitForImages(page, thumbnail)

  await page.screenshot({
    path: `${outputDir}player.jpg`,
    quality: 85,
    animations: 'disabled',
  })
}

/**
 * Waits for every image, plus `extraUrls` (e.g. a poster), to load or fail.
 * Uses decode(), as page timers are faked.
 */
async function waitForImages(page: Page, ...extraUrls: (string | null)[]): Promise<void> {
  await page.evaluate((urls) => {
    const extra = urls.flatMap((src) => (src ? [Object.assign(new Image(), { src })] : []))
    const images = [...document.images, ...extra]
    return Promise.all(images.map((image) => image.decode().catch(() => undefined)))
  }, extraUrls)
}

async function main(): Promise<void> {
  await mkdir(outputDir, { recursive: true })
  const { server, url } = await startMockUi()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    })
    await captureDownloads(await context.newPage(), url)
    await capturePlaylist(await context.newPage(), url)
    await captureLibrary(await context.newPage(), url)
    await capturePlayer(await context.newPage(), url)
  } finally {
    await browser.close()
    await server.close()
  }
  console.log(`Screenshots written to ${outputDir}`)
}

await main()
