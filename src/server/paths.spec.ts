import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isSafeFileName, resolveLibraryFile } from './paths.ts'

describe('isSafeFileName', () => {
  it.each(['', '.', '..', '.hidden.mp4', 'a/b.mp4', 'a\\b.mp4', 'a\0b.mp4', '../x.mp4'])(
    'rejects %j',
    (name) => expect(isSafeFileName(name)).toBe(false),
  )

  it('accepts ordinary names with odd characters', () => {
    expect(isSafeFileName('Blender - Sintel #1 ? 100% [eRsGyueVLvQ].mp4')).toBe(true)
  })
})

describe('resolveLibraryFile', () => {
  let root: string
  let dir: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'yt-dl-paths-'))
    dir = join(root, 'downloads')
    await mkdir(join(dir, 'sub'), { recursive: true })
    await writeFile(join(dir, 'video.mp4'), 'x')
    await writeFile(join(dir, 'notes.txt'), 'x')
    await writeFile(join(root, 'outside.mp4'), 'x')
    await symlink(join(root, 'outside.mp4'), join(dir, 'link.mp4'))
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  it('resolves a regular media file in the directory', async () => {
    expect(await resolveLibraryFile(dir, 'video.mp4')).toBe(join(dir, 'video.mp4'))
  })

  it.each(['../outside.mp4', 'link.mp4', 'sub', 'notes.txt', 'missing.mp4', '.incomplete'])(
    'refuses %j',
    async (name) => expect(await resolveLibraryFile(dir, name)).toBeNull(),
  )
})
