// The newest stable yt-dlp release, from the same GitHub endpoint `yt-dlp -U` uses (ADR 0005).
const LATEST_RELEASE_URL = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
const TIMEOUT_MS = 10_000
const VERSION_PATTERN = /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/

export async function fetchLatestYtdlpVersion(signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const response = await fetch(LATEST_RELEASE_URL, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'yt-dl' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const { tag_name: tag } = (await response.json()) as { tag_name?: unknown }
  if (typeof tag !== 'string' || !VERSION_PATTERN.test(tag)) {
    throw new Error(`unexpected release tag ${JSON.stringify(tag)}`)
  }
  return tag
}
