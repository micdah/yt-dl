import { describe, expect, it } from 'vitest'
import { splitIdSuffix, splitProtectedSuffix } from './names.ts'

describe('splitIdSuffix', () => {
  it('splits a trailing [id]', () => {
    expect(splitIdSuffix('Blender - Sintel [eRsGyueVLvQ]')).toEqual({
      base: 'Blender - Sintel',
      idSuffix: ' [eRsGyueVLvQ]',
    })
  })

  it('leaves names without an id alone, dots included', () => {
    expect(splitIdSuffix('Vol. 2')).toEqual({ base: 'Vol. 2', idSuffix: '' })
  })
})

describe('splitProtectedSuffix', () => {
  it('protects the id and extension, keeping a copy number editable', () => {
    expect(splitProtectedSuffix('Blender - Sintel (2) [eRsGyueVLvQ].mp4')).toEqual({
      baseName: 'Blender - Sintel (2)',
      suffix: ' [eRsGyueVLvQ].mp4',
    })
  })

  it('protects only the extension when there is no id', () => {
    expect(splitProtectedSuffix('Holiday 2025.mkv')).toEqual({
      baseName: 'Holiday 2025',
      suffix: '.mkv',
    })
  })
})
