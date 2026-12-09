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
  await submitDownload(page, 'https://www.youtube.com/watch?v=SkVqJ1SGeL0')
  await page.clock.runFor(6_500)
  await page.getByLabel('Video URL').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await page.clock.runFor(1_500)
  await page.getByText('Blender · 10:35').waitFor()
  await waitForImages(page)

  await page.screenshot({
    path: `${outputDir}downloads.png`,
    fullPage: true,
    animations: 'disabled',
  })
}

async function submitDownload(page: Page, url: string): Promise<void> {
  await page.getByLabel('Video URL').fill(url)
  await page.clock.runFor(1_500)
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await page.clock.runFor(500)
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

/** Waits for every image (picsum thumbnails) to load or fail. Uses decode(), as page timers are faked. */
async function waitForImages(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))),
  )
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
    await captureLibrary(await context.newPage(), url)
  } finally {
    await browser.close()
    await server.close()
  }
  console.log(`Screenshots written to ${outputDir}`)
}

await main()
