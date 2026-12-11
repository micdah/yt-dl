import { type Query, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import type { LogEntry, LogLevel, LogsResponse } from '../../shared/schemas/index.ts'
import { useApi } from '../data/context.tsx'

const POLL_MS = 2_000
const RETRY_MS = 5_000
const PAGE_SIZE = 200
/** Kept in the list; older ones are dropped and come back with Load older. */
const MAX_ENTRIES = 5_000

export interface LogFeed {
  /** null until the first page has loaded. */
  entries: LogEntry[] | null
  /** Entries polled while paused, shown on resume. */
  waiting: number
  hasOlder: boolean
  loadingOlder: boolean
  /** The server writes debug entries (development only). */
  debug: boolean
  error: boolean
  loadOlder: () => Promise<void>
  resume: () => void
  retry: () => void
}

interface State {
  /** The level these entries were loaded for; another level starts from nothing. */
  level: LogLevel | null
  entries: LogEntry[] | null
  buffered: LogEntry[]
  older: string | null
  debug: boolean
}

const EMPTY: State = { level: null, entries: null, buffered: [], older: null, debug: false }

/** Keeps the newest entries, moving the older cursor to the first one kept. */
function capped(state: State): State {
  const { entries } = state
  if (!entries || entries.length <= MAX_ENTRIES) return state
  const kept = entries.slice(-MAX_ENTRIES)
  return { ...state, entries: kept, older: kept[0]?.cursor ?? state.older }
}

/**
 * The server log for the viewer (ADR 0016): the newest page, then polls for what's new every 2 s
 * while open and the tab is visible (TanStack pauses intervals for a hidden tab, ADR 0003).
 */
export function useLogFeed({
  open,
  minLevel,
  paused,
}: {
  open: boolean
  minLevel: LogLevel
  paused: boolean
}): LogFeed {
  const api = useApi()
  const [stored, setState] = useState<State>(EMPTY)
  const state = stored.level === minLevel ? stored : EMPTY
  const [loadingOlder, setLoadingOlder] = useState(false)
  // Kept across levels, so the level control doesn't lose Debug while a new level loads.
  const [debug, setDebug] = useState(false)
  // Read inside the query function, so the poll interval isn't restarted by every page. A new
  // level replaces the object, which marks answers for the old one as stale.
  const cursor = useRef<{ level: LogLevel; newer: string | null } | null>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  const query = useQuery({
    queryKey: ['logs', minLevel],
    enabled: open,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (current: Query<LogsResponse>): number =>
      current.state.status === 'error' ? RETRY_MS : POLL_MS,
    queryFn: async () => {
      const level = minLevel
      if (cursor.current?.level !== level) cursor.current = { level, newer: null }
      const feed = cursor.current
      const after = feed.newer
      const page = await api.logs(
        after === null ? { minLevel: level, limit: PAGE_SIZE } : { minLevel: level, after },
      )
      // Stale: the level changed, or another run of this query (Retry now) got there first.
      if (cursor.current !== feed || feed.newer !== after) return page
      feed.newer = page.newer
      setDebug(page.debug)
      if (after === null) {
        setState({
          level,
          entries: page.entries,
          buffered: [],
          older: page.older,
          debug: page.debug,
        })
      } else if (page.entries.length > 0) {
        setState((current) => {
          if (current.level !== level) return current
          return pausedRef.current
            ? { ...current, buffered: [...current.buffered, ...page.entries] }
            : capped({ ...current, entries: [...(current.entries ?? []), ...page.entries] })
        })
      }
      return page
    },
  })

  return {
    entries: state.entries,
    waiting: state.buffered.length,
    hasOlder: state.older !== null,
    loadingOlder,
    debug,
    error: query.isError,
    async loadOlder(): Promise<void> {
      const before = state.older
      if (before === null || loadingOlder) return
      setLoadingOlder(true)
      try {
        const page = await api.logs({ minLevel, before, limit: PAGE_SIZE })
        setState((current) =>
          current.level === minLevel && current.older === before
            ? {
                ...current,
                entries: [...page.entries, ...(current.entries ?? [])],
                older: page.older,
              }
            : current,
        )
      } finally {
        setLoadingOlder(false)
      }
    },
    resume(): void {
      setState((current) =>
        capped({
          ...current,
          entries: [...(current.entries ?? []), ...current.buffered],
          buffered: [],
        }),
      )
    },
    retry(): void {
      void query.refetch()
    },
  }
}
