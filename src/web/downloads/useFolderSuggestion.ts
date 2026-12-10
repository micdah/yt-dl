import { useState } from 'react'
import type { PreviewState } from './useNameSuggestion.ts'

/**
 * Folder field state for the download form (ADR 0015). It follows the preview's suggested folder
 * (the uploader's) until the user edits it. An edit belongs to the URL it was made for, so a URL
 * change resets the field, and a preview that arrives late never overwrites an edit.
 */
export function useFolderSuggestion(url: string, preview: PreviewState) {
  const [edit, setEdit] = useState<{ url: string; value: string } | null>(null)
  const suggested = preview.status === 'ready' ? (preview.preview.suggestedFolder ?? '') : null
  const touched = edit !== null && edit.url === url
  const folder = touched ? edit.value : (suggested ?? '')
  const trimmed = folder.trim()
  // Without a suggestion (still loading, or failed) any edit is a choice, clearing included.
  const edited = touched && (suggested === null || trimmed !== suggested)

  return {
    folder,
    setFolder: (value: string) => setEdit({ url, value }),
    /** No folder is known yet; the server picks the uploader's unless the user picks one. */
    pending: !touched && suggested === null,
    edited,
    reset: () => setEdit(null),
    /** Sent only when edited; otherwise the job's own probe picks the uploader's folder. */
    request: edited ? (trimmed === '' ? null : trimmed) : undefined,
  }
}
