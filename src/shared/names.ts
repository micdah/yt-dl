// The ` [<id>]` suffix of file names (ADR 0007), shared by server and client.

const ID_SUFFIX = / \[[^[\]]+\]$/

/** Splits a name without extension into its readable part and a trailing ` [<id>]`, if any. */
export function splitIdSuffix(stem: string): { base: string; idSuffix: string } {
  const match = ID_SUFFIX.exec(stem)
  return match
    ? { base: stem.slice(0, match.index), idSuffix: match[0] }
    : { base: stem, idSuffix: '' }
}

/** Splits a file name into its editable base and protected suffix (` [<id>]` plus extension). */
export function splitProtectedSuffix(fileName: string): { baseName: string; suffix: string } {
  const dot = fileName.lastIndexOf('.')
  const ext = dot > 0 ? fileName.slice(dot) : ''
  const { base } = splitIdSuffix(fileName.slice(0, fileName.length - ext.length))
  return { baseName: base, suffix: fileName.slice(base.length) }
}
