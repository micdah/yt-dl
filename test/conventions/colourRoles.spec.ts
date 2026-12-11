// Every colour in the web UI comes from a scheme-aware role variable (ADR 0014). Fixed palette
// shades and colour literals only read in one colour scheme, so this fails on any that isn't
// listed below. Exceptions are counted, so a new use of an allowed colour fails too.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const webRoot = join(repoRoot, 'src/web')
// Defines the role variables themselves.
const ROLE_DEFINITIONS = 'src/web/theme.ts'

const PALETTE = 'gray|dark|blue|red|green|teal|orange|violet|yellow|cyan|grape|pink|indigo|lime'
const FIXED_COLOURS = [
  new RegExp(`\\b(?:c|bg|color)=["'](?:${PALETTE})\\.\\d["']|['"](?:${PALETTE})\\.\\d['"]`, 'g'),
  new RegExp(`--mantine-color-(?:${PALETTE})-\\d\\b`, 'g'),
  /--mantine-color-(?:white|black)\b/g,
  /\b(?:c|bg|color)="(?:white|black)"/g,
  /#[0-9a-fA-F]{3,8}\b/g,
  /\brgba?\(/g,
]

interface Exception {
  colour: string
  count: number
  reason: string
}

/** Fixed colours that read in both schemes: how often each file may use them, and why. */
const ALLOWED: Record<string, Exception[]> = {
  'src/web/library/Tile.module.css': [
    { colour: '--mantine-color-dark-6', count: 1, reason: 'backdrop behind a thumbnail' },
    {
      colour: '--mantine-color-blue-8',
      count: 4,
      reason: 'selection ring, checkbox and focus on a thumbnail',
    },
    { colour: '#fff', count: 4, reason: 'badges and checkbox on a thumbnail' },
    { colour: 'rgb(', count: 16, reason: 'scrims, badges and checkbox on a thumbnail' },
  ],
  'src/web/library/Tile.tsx': [{ colour: 'rgb(', count: 1, reason: 'menu button on a thumbnail' }],
  'src/web/components/ResizeHandle.module.css': [
    { colour: '--mantine-color-blue-6', count: 1, reason: 'resize bar on hover' },
    { colour: '--mantine-color-blue-8', count: 1, reason: 'resize bar while dragging' },
  ],
  'src/web/library/LibraryPage.module.css': [
    { colour: '--mantine-color-dark-6', count: 1, reason: 'drag image thumbnail backdrop' },
    { colour: '--mantine-color-blue-8', count: 1, reason: 'drag image badge' },
    { colour: '#fff', count: 3, reason: 'drag image borders and count' },
    { colour: 'rgb(', count: 1, reason: 'drag image shadow' },
  ],
  'src/web/library/FolderSidebar.module.css': [
    { colour: '--mantine-color-blue-6', count: 1, reason: 'drop target outline' },
    { colour: '--mantine-color-blue-8', count: 1, reason: 'drop target outline under the pointer' },
    { colour: 'rgb(', count: 1, reason: 'translucent drop target fill' },
  ],
  'src/web/library/FileModals.tsx': [
    { colour: '#000', count: 1, reason: 'player letterbox' },
    {
      colour: 'color="red.9"',
      count: 1,
      reason: 'filled Delete button: white text needs a dark fill',
    },
  ],
  'src/web/library/FolderModals.tsx': [
    {
      colour: 'color="red.9"',
      count: 1,
      reason: 'filled Delete button: white text needs a dark fill',
    },
    { colour: "'blue.6'", count: 1, reason: 'playlist placement chart, reads on both surfaces' },
    { colour: "'orange.5'", count: 1, reason: 'playlist placement chart, reads on both surfaces' },
    { colour: "'gray.5'", count: 1, reason: 'playlist placement chart, reads on both surfaces' },
  ],
  'src/web/downloads/DownloadForm.tsx': [
    { colour: 'bg="blue.3"', count: 1, reason: 'stand-in for a missing thumbnail' },
    { colour: 'c="white"', count: 1, reason: 'icon on the missing-thumbnail stand-in' },
  ],
  'src/web/downloads/PlaylistPicker.tsx': [
    { colour: 'bg="blue.3"', count: 1, reason: 'stand-in for a missing thumbnail' },
    { colour: 'c="white"', count: 1, reason: 'icon on the missing-thumbnail stand-in' },
  ],
  'src/web/downloads/JobCard.tsx': [
    { colour: 'color="gray.5"', count: 1, reason: 'progress fill, reads on both progress tracks' },
    { colour: "'blue.3'", count: 1, reason: 'progress fill, reads on both progress tracks' },
  ],
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    if (/\.spec\./.test(entry.name) || !/\.(tsx?|css)$/.test(entry.name)) return []
    return [path]
  })
}

/** How often each fixed colour occurs in a file. */
function fixedColours(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const pattern of FIXED_COLOURS) {
    for (const match of text.matchAll(pattern)) {
      counts.set(match[0], (counts.get(match[0]) ?? 0) + 1)
    }
  }
  return counts
}

describe('web colours', () => {
  const files = sourceFiles(webRoot)
    .map((path) => ({ name: relative(repoRoot, path), text: readFileSync(path, 'utf8') }))
    .filter((file) => file.name !== ROLE_DEFINITIONS)

  it('use role variables instead of fixed colours', () => {
    const offenders = files.flatMap(({ name, text }) =>
      [...fixedColours(text)].flatMap(([colour, count]) => {
        const allowed = ALLOWED[name]?.find((entry) => entry.colour === colour)?.count ?? 0
        return count > allowed ? [`${name}: ${colour} ×${count} (allowed ${allowed})`] : []
      }),
    )
    expect(offenders).toEqual([])
  })

  it('keeps no stale exceptions', () => {
    const stale = Object.entries(ALLOWED).flatMap(([name, entries]) => {
      const counts = fixedColours(files.find((file) => file.name === name)?.text ?? '')
      return entries
        .filter((entry) => (counts.get(entry.colour) ?? 0) < entry.count)
        .map((entry) => `${name}: ${entry.colour}`)
    })
    expect(stale).toEqual([])
  })
})
