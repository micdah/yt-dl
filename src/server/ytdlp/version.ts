/** Compares yt-dlp versions such as "2026.12.06" or "2026.12.06.1"; negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const parse = (version: string): number[] => version.trim().split('.').map(Number)
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return Number.isNaN(difference) ? 0 : difference
  }
  return 0
}

/** Whether the bundled binary should replace the working copy (ADR 0005). */
export function shouldInstallBundled(working: string | null, bundled: string): boolean {
  return working === null || compareVersions(working, bundled) < 0
}
