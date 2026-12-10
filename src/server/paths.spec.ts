import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isSafeFileName, resolveLibraryFile, resolveLibraryFolder } from './paths.ts'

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
    await mkdir(join(dir, 'sub', 'nested'), { recursive: true })
    await mkdir(join(dir, '.hidden'))
    await mkdir(join(root, 'elsewhere'))
    await writeFile(join(dir, 'video.mp4'), 'x')
    await writeFile(join(dir, 'sub', 'clip.mp4'), 'x')
    await writeFile(join(dir, 'sub', 'nested', 'deep.mp4'), 'x')
    await writeFile(join(dir, '.hidden', 'secret.mp4'), 'x')
    await writeFile(join(root, 'elsewhere', 'away.mp4'), 'x')
    await symlink(join(root, 'elsewhere'), join(dir, 'linked'))
    await writeFile(join(dir, 'notes.txt'), 'x')
    await writeFile(join(root, 'outside.mp4'), 'x')
    await symlink(join(root, 'outside.mp4'), join(dir, 'link.mp4'))
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  it('resolves a regular media file in the directory', async () => {
    expect(await resolveLibraryFile(dir, null, 'video.mp4')).toBe(join(dir, 'video.mp4'))
  })

  it('resolves a regular media file in a folder', async () => {
    expect(await resolveLibraryFile(dir, 'sub', 'clip.mp4')).toBe(join(dir, 'sub', 'clip.mp4'))
  })

  it.each(['../outside.mp4', 'link.mp4', 'sub', 'notes.txt', 'missing.mp4', '.incomplete'])(
    'refuses %j in the root',
    async (name) => expect(await resolveLibraryFile(dir, null, name)).toBeNull(),
  )

  it.each([
    ['sub', 'nested/deep.mp4'],
    ['sub', 'nested'],
    ['sub/nested', 'deep.mp4'],
    ['.hidden', 'secret.mp4'],
    ['linked', 'away.mp4'],
    ['..', 'outside.mp4'],
    ['video.mp4', 'x.mp4'],
    ['missing', 'clip.mp4'],
    ['', 'video.mp4'],
  ])('refuses folder %j, file %j', async (folder, name) =>
    expect(await resolveLibraryFile(dir, folder, name)).toBeNull(),
  )
})

describe('resolveLibraryFolder', () => {
  let root: string
  let dir: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'yt-dl-folders-'))
    dir = join(root, 'downloads')
    await mkdir(join(dir, 'Blender Studio'), { recursive: true })
    await mkdir(join(dir, '.incomplete'))
    await mkdir(join(root, 'elsewhere'))
    await symlink(join(root, 'elsewhere'), join(dir, 'linked'))
    await writeFile(join(dir, 'video.mp4'), 'x')
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  it('resolves a real folder directly in the directory', async () => {
    expect(await resolveLibraryFolder(dir, 'Blender Studio')).toBe(join(dir, 'Blender Studio'))
  })

  it.each(['', '.', '..', '.incomplete', 'linked', 'video.mp4', 'missing', 'a/b', '../downloads'])(
    'refuses %j',
    async (folder) => expect(await resolveLibraryFolder(dir, folder)).toBeNull(),
  )
})
