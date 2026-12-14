// Renders the README screenshots and animated demo from the UI running against the in-memory mock API.
// Usage: npm run screenshots (see README "Screenshots").
import { mkdir } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { type Browser, chromium, type Page } from 'playwright'
import sharp from 'sharp'
import { createServer, type ViteDevServer } from 'vite'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const outputDir = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url))

// A fixed clock keeps the mock's dates, progress and ETAs identical on every run.
const FIXED_TIME = new Date('2026-06-15T10:00:00Z')
const VIEWPORT = { width: 1280, height: 800 }

// Every image is rendered in both colour schemes; the README picks one by the reader's theme (ADR 0014).
type Scheme = 'light' | 'dark'
const SCHEMES: Scheme[] = ['light', 'dark']

/** `library.jpg` in light, `library-dark.jpg` in dark. */
function imagePath(fileName: string, scheme: Scheme): string {
  return `${outputDir}${scheme === 'dark' ? fileName.replace(/\.(\w+)$/, '-dark.$1') : fileName}`
}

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

async function captureDownloads(page: Page, url: string, scheme: Scheme): Promise<void> {
  await openApp(page, url)

  // The seed's failed and interrupted jobs would distract from the downloads in progress.
  await dismissSeedFailures(page)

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
    path: imagePath('downloads.png', scheme),
    fullPage: true,
    animations: 'disabled',
  })
}

async function dismissSeedFailures(page: Page): Promise<void> {
  for (let left = 2; left > 0; left -= 1) {
    await page.getByRole('button', { name: 'Dismiss' }).first().click()
    await page.clock.runFor(500)
  }
}

async function submitDownload(page: Page, url: string): Promise<void> {
  await page.getByLabel('Video or playlist URL').fill(url)
  await page.clock.runFor(1_500)
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.clock.runFor(500)
}

async function capturePlaylist(page: Page, url: string, scheme: Scheme): Promise<void> {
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
    path: imagePath('playlist.jpg', scheme),
    quality: 85,
    animations: 'disabled',
  })
}

async function captureLibrary(page: Page, url: string, scheme: Scheme): Promise<void> {
  await openApp(page, `${url}#/library`)
  // Hovering a tile reveals its details and actions menu.
  await page.getByRole('article').first().hover()
  await page.clock.runFor(500)
  await waitForImages(page)

  // JPEG, because the photo thumbnails make a PNG ten times larger.
  await page.screenshot({
    path: imagePath('library.jpg', scheme),
    quality: 85,
    animations: 'disabled',
  })
}

/** A playlist-linked folder checked for new videos, its dialog listing them (ADR 0013). */
async function captureLinkedFolder(page: Page, url: string, scheme: Scheme): Promise<void> {
  await openApp(page, `${url}#/library`)
  await page
    .getByRole('navigation', { name: 'Folders' })
    .getByRole('button', { name: /^Blender Conference 2026/ })
    .click()
  await page.clock.runFor(500)
  await page.getByRole('button', { name: 'Check for new videos' }).click()
  await page.clock.runFor(1_500)
  await page.getByRole('button', { name: 'Download 2 videos' }).waitFor()
  await waitForImages(page)

  await page.screenshot({
    path: imagePath('linked-folder.jpg', scheme),
    quality: 85,
    animations: 'disabled',
  })
}

async function capturePlayer(page: Page, url: string, scheme: Scheme): Promise<void> {
  // Taller than the other shots, so the modal with its details expanded fits without scrolling.
  await page.setViewportSize({ width: VIEWPORT.width, height: 960 })
  await openApp(page, `${url}#/library`)
  const tile = page.getByRole('article').first()
  const thumbnail = await tile.locator('img').getAttribute('src')
  await tile.getByRole('button', { name: /^Play / }).click()
  await page.clock.runFor(500)
  await page.getByRole('button', { name: 'Show all details' }).click()
  await page.clock.runFor(500)

  await showPosterAsVideo(page, thumbnail)
  await waitForImages(page, thumbnail)

  await page.screenshot({
    path: imagePath('player.jpg', scheme),
    quality: 85,
    animations: 'disabled',
  })
}

/**
 * The mock serves no media: the thumbnail stands in for the video's first frame, and the
 * native controls are hidden because they would show a loading spinner.
 */
async function showPosterAsVideo(page: Page, thumbnail: string | null): Promise<void> {
  await page.locator('video').evaluate((video: HTMLVideoElement, poster) => {
    video.poster = poster ?? ''
    video.controls = false
  }, thumbnail)
}

interface DemoFrame {
  png: Buffer
  /** How long the frame shows, in ms. */
  delay: number
}

/** Collects screenshots with their display time, for the animated demo. */
function frameRecorder(page: Page) {
  const frames: DemoFrame[] = []
  return {
    frames,
    async capture(delay: number): Promise<void> {
      await waitForImages(page)
      frames.push({ png: await page.screenshot({ animations: 'disabled' }), delay })
    },
  }
}

/**
 * Records the README's animated demo: paste a link, download it, find it in the Library
 * and play it. Captured at 1x, as a 2x animation would be several times larger.
 */
async function captureDemo(browser: Browser, url: string, scheme: Scheme): Promise<void> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    colorScheme: scheme,
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  const recorder = frameRecorder(page)
  const { capture } = recorder

  await openApp(page, url)
  await dismissSeedFailures(page)
  // Lets the seed's downloads finish and clear, so the new one shows right under the form.
  await page.clock.runFor(35_000)
  await capture(1_200)

  await page.getByLabel('Video or playlist URL').fill('https://www.youtube.com/watch?v=UXqq0ZvbOnk')
  await page.clock.runFor(300)
  await capture(500)
  await page.clock.runFor(1_500)
  await page.getByText('Blender Studio · 3:54').waitFor()
  await capture(2_200)

  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.clock.runFor(500)
  await capture(700)

  // Probing, downloading and processing take about 19 s of mock time.
  const job = page.getByRole('article').filter({ hasText: 'Blender Studio - Charge' })
  const showInLibrary = job.getByRole('link', { name: 'Show in Library' })
  for (let step = 1; ; step += 1) {
    await page.clock.runFor(1_000)
    if (await showInLibrary.isVisible()) break
    if (step === 30) throw new Error('The demo download did not finish')
    await capture(150)
  }
  await capture(1_800)

  await showInLibrary.click()
  await page.clock.runFor(1_000)
  await waitForThumbnails(page)
  await capture(1_600)

  const card = page.getByRole('article').filter({ hasText: 'Charge' })
  await card.hover()
  await page.clock.runFor(500)
  await capture(1_200)

  const thumbnail = await card.locator('img').getAttribute('src')
  await card.getByRole('button', { name: /^Play / }).click()
  await page.clock.runFor(500)
  await showPosterAsVideo(page, thumbnail)
  await waitForImages(page, thumbnail)
  await capture(3_000)

  await context.close()
  await writeAnimatedWebp(recorder.frames, imagePath('demo.webp', scheme))
}

/**
 * Waits in real time, with the fake clock stopped, until the Library's cards show and the
 * thumbnails in view have loaded; decode() doesn't wait for lazy images.
 */
async function waitForThumbnails(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const loaded = await page.locator('article img').evaluateAll(
      (images) =>
        images.length > 0 &&
        images
          .filter((image) => image.getBoundingClientRect().top < window.innerHeight)
          .every((image) => {
            const { complete, naturalWidth } = image as HTMLImageElement
            return complete && naturalWidth > 0
          }),
    )
    if (loaded) return
    await setTimeout(200)
  }
  throw new Error('Library thumbnails did not load')
}

async function writeAnimatedWebp(frames: DemoFrame[], path: string): Promise<void> {
  await sharp(
    frames.map((frame) => frame.png),
    { join: { animated: true } },
  )
    .webp({ delay: frames.map((frame) => frame.delay), loop: 0, quality: 80, effort: 6 })
    .toFile(path)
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
    for (const scheme of SCHEMES) {
      const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        colorScheme: scheme,
        reducedMotion: 'reduce',
      })
      await captureDownloads(await context.newPage(), url, scheme)
      await capturePlaylist(await context.newPage(), url, scheme)
      await captureLibrary(await context.newPage(), url, scheme)
      await captureLinkedFolder(await context.newPage(), url, scheme)
      await capturePlayer(await context.newPage(), url, scheme)
      await context.close()
      await captureDemo(browser, url, scheme)
    }
  } finally {
    await browser.close()
    await server.close()
  }
  console.log(`Screenshots and demo written to ${outputDir}`)
}

await main()
