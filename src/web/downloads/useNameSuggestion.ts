import { type Dispatch, type SetStateAction, useEffect, useState } from 'react'
import type { ProbeResponse } from '../../shared/schemas/index.ts'
import { ApiError } from '../data/client.ts'
import { useApi } from '../data/context.tsx'
import { isHttpUrl } from '../lib/format.ts'

export type PreviewState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; preview: ProbeResponse }
  | { status: 'error'; message: string; mayStillWork: boolean }

export interface NameSuggestion {
  name: string
  setName: Dispatch<SetStateAction<string>>
  preview: PreviewState
  edited: boolean
  reset: () => void
  /** Sent only when it differs from the suggestion; otherwise the server infers it. */
  customName: string | undefined
}

/**
 * Preview and name field state for the download form (ADR 0006, 0007): every URL change clears
 * the name, then fills it with the new video's suggestion (playlists have no single name);
 * responses for a superseded URL are dropped.
 */
export function useNameSuggestion(url: string, debounceMs = 400): NameSuggestion {
  const api = useApi()
  const [name, setName] = useState('')
  const [preview, setPreview] = useState<PreviewState>({ status: 'idle' })

  useEffect(() => {
    setName('')
    if (!isHttpUrl(url)) {
      setPreview({ status: 'idle' })
      return
    }
    setPreview({ status: 'loading' })
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api.probe(url, controller.signal).then(
        (result) => {
          if (controller.signal.aborted) return
          setPreview({ status: 'ready', preview: result })
          if (result.kind === 'video') setName(result.suggestedName)
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          setPreview({
            status: 'error',
            message: (error as Error).message,
            // A live stream fails as a job too; other probe errors may be transient.
            mayStillWork: !(error instanceof ApiError && error.code === 'unsupported'),
          })
        },
      )
    }, debounceMs)
    return (): void => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [url, api, debounceMs])

  const suggested =
    preview.status === 'ready' && preview.preview.kind === 'video'
      ? preview.preview.suggestedName
      : null
  const trimmed = name.trim()

  return {
    name,
    setName,
    preview,
    edited: suggested !== null && name !== suggested,
    reset: (): void => {
      if (suggested !== null) setName(suggested)
    },
    customName: trimmed === '' || trimmed === suggested ? undefined : trimmed,
  }
}
