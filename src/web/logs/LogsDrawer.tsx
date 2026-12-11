import {
  ActionIcon,
  Badge,
  Button,
  Group,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
  Title,
  Transition,
} from '@mantine/core'
import { useMediaQuery, useViewportSize } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import {
  IconArrowDown,
  IconDownload,
  IconListDetails,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconX,
} from '@tabler/icons-react'
import {
  type CSSProperties,
  Fragment,
  type JSX,
  type KeyboardEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { LogEntry, LogLevel } from '../../shared/schemas/index.ts'
import { ResizeHandle } from '../components/ResizeHandle.tsx'
import { formatLogDay, logDayKey, logEntryText } from '../lib/format.ts'
import { LogRow } from './LogRow.tsx'
import classes from './LogsDrawer.module.css'
import { useFollowBottom } from './useFollowBottom.ts'
import { useLogFeed } from './useLogFeed.ts'

const DEFAULT_WIDTH = 640
const MIN_WIDTH = 420
/** The page keeps at least this much room beside the drawer. */
const PAGE_KEEPS = 240
const WIDTH_KEY = 'yt-dl.logs.width'

const LEVELS: { value: LogLevel; label: string }[] = [
  { value: 'debug', label: 'Debug' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Warning' },
  { value: 'error', label: 'Error' },
]

function readWidth(): number {
  try {
    const stored = Number.parseInt(localStorage.getItem(WIDTH_KEY) ?? '', 10)
    return Number.isNaN(stored) ? DEFAULT_WIDTH : stored
  } catch {
    return DEFAULT_WIDTH
  }
}

function writeWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(width))
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

function copy(entry: LogEntry): void {
  navigator.clipboard.writeText(logEntryText(entry)).then(
    () => notifications.show({ message: 'Copied the entry.' }),
    () => notifications.show({ color: 'red', message: "Couldn't copy: the browser refused." }),
  )
}

function download(entries: LogEntry[]): void {
  const text = `${entries.map(logEntryText).join('\n')}\n`
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  const today = new Date()
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
  link.download = `yt-dl-${date}.log`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

/** The server log beside the page (ADR 0019, docs/design/README.md "Server logs drawer"). */
export function LogsDrawer({
  opened,
  onClose,
}: {
  opened: boolean
  onClose: () => void
}): JSX.Element {
  return (
    <Transition mounted={opened} transition="slide-left" duration={200}>
      {(style: CSSProperties): JSX.Element => <LogsPanel style={style} onClose={onClose} />}
    </Transition>
  )
}

function LogsPanel({ style, onClose }: { style: CSSProperties; onClose: () => void }): JSX.Element {
  const wide = useMediaQuery('(min-width: 48em)', true)
  const { width: viewport } = useViewportSize()
  const maxWidth = Math.max(MIN_WIDTH, (viewport || window.innerWidth) - PAGE_KEEPS)
  const [storedWidth, setStoredWidth] = useState(readWidth)
  const width = Math.min(maxWidth, Math.max(MIN_WIDTH, storedWidth))
  const panel = useRef<HTMLElement>(null)

  const [level, setLevel] = useState<LogLevel>('debug')
  const [paused, setPaused] = useState(false)
  const feed = useLogFeed({ open: true, minLevel: level, paused })
  // Without debug entries, Debug and Info show the same; the control then reads Info.
  const shownLevel = !feed.debug && level === 'debug' ? 'info' : level

  const list = useRef<HTMLDivElement>(null)
  const follow = useFollowBottom(list)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [unseen, setUnseen] = useState(0)
  // The rows and the list's height as last rendered, to tell appends from prepends.
  const seen = useRef<{ first?: string; last?: string; count: number; height: number }>({
    count: 0,
    height: 0,
  })
  const loadingOlder = useRef(false)
  const toggled = useRef(false)

  const entries = feed.entries
  // New rows: follow them, or count them for the "new entries" pill; older rows keep the view.
  useLayoutEffect(() => {
    const previous = seen.current
    const element = list.current
    seen.current = {
      first: entries?.[0]?.cursor,
      last: entries?.at(-1)?.cursor,
      count: entries?.length ?? 0,
      height: element?.scrollHeight ?? 0,
    }
    if (!entries) {
      loadingOlder.current = false
      return
    }
    // Older rows on top: keep the rows in view where they were.
    if (loadingOlder.current && previous.first && entries[0]?.cursor !== previous.first) {
      loadingOlder.current = false
      if (element) element.scrollTop += element.scrollHeight - previous.height
    }
    const lastIndex = previous.last
      ? entries.findIndex((entry) => entry.cursor === previous.last)
      : -1
    const appended = lastIndex === -1 ? entries.length : entries.length - lastIndex - 1
    if (appended === 0) return
    if (follow.following || previous.count === 0) follow.afterAppend()
    else setUnseen((count) => count + appended)
  }, [entries, follow])

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the toggled row has rendered.
  useLayoutEffect(() => {
    if (!toggled.current) return
    toggled.current = false
    seen.current.height = list.current?.scrollHeight ?? 0
    follow.afterToggle()
  }, [expanded, follow])

  if (follow.following && unseen > 0) setUnseen(0)

  const toggle = useCallback((cursor: string) => {
    toggled.current = true
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(cursor)) next.add(cursor)
      return next
    })
  }, [])

  const loadOlder = (): void => {
    loadingOlder.current = true
    void feed.loadOlder().catch(() => {
      loadingOlder.current = false
      notifications.show({ color: 'red', message: "Couldn't load older entries." })
    })
  }

  const resume = (): void => {
    setPaused(false)
    feed.resume()
    follow.jumpToBottom()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') onClose()
  }

  return (
    <aside
      ref={panel}
      aria-label="Server logs"
      className={classes.panel}
      style={{ ...style, ...(wide ? { width } : {}) }}
      onKeyDown={onKeyDown}
    >
      {wide && (
        <ResizeHandle
          label="Resize server logs"
          edge="left"
          width={width}
          min={MIN_WIDTH}
          max={maxWidth}
          onResize={(next: number): void => {
            if (panel.current) panel.current.style.width = `${next}px`
          }}
          onCommit={(next: number): void => {
            setStoredWidth(next)
            writeWidth(next)
          }}
          onReset={(): void => {
            setStoredWidth(DEFAULT_WIDTH)
            writeWidth(DEFAULT_WIDTH)
          }}
        />
      )}
      <Group justify="space-between" align="flex-start" wrap="nowrap" px="md" pt="sm" pb={10}>
        <div>
          <Title order={2} fz="md">
            Server logs
          </Title>
          <Text fz="xs" c="var(--app-color-muted)">
            Saved in /config/logs, newest 5 files of 5 MB kept
          </Text>
        </div>
        <ActionIcon variant="subtle" color="gray" aria-label="Close server logs" onClick={onClose}>
          <IconX size={18} />
        </ActionIcon>
      </Group>
      <Group gap="xs" px="md" pb={10} wrap="wrap">
        <SegmentedControl
          size="xs"
          aria-label="Minimum level"
          value={shownLevel}
          onChange={(value: string): void => setLevel(value as LogLevel)}
          data={LEVELS.filter((option) => feed.debug || option.value !== 'debug')}
        />
        <Text fz="xs" c="var(--app-color-muted)" className={classes.hideNarrow}>
          and above
        </Text>
        <Group gap={6} ml="auto" wrap="nowrap">
          <Button
            className={classes.toolButton}
            size="xs"
            variant={paused ? 'light' : 'default'}
            disabled={!entries}
            leftSection={
              paused ? <IconPlayerPlayFilled size={14} /> : <IconPlayerPauseFilled size={14} />
            }
            rightSection={
              paused && feed.waiting > 0 ? (
                <Badge size="xs" circle={feed.waiting < 10}>
                  {feed.waiting}
                </Badge>
              ) : undefined
            }
            onClick={paused ? resume : (): void => setPaused(true)}
            aria-label={paused ? 'Resume' : 'Pause'}
          >
            <span className={classes.hideNarrow}>{paused ? 'Resume' : 'Pause'}</span>
          </Button>
          <Button
            className={classes.toolButton}
            size="xs"
            variant="default"
            disabled={!entries?.length}
            leftSection={<IconDownload size={14} />}
            onClick={(): void => {
              if (entries) download(entries)
            }}
            title="Download the loaded entries as a .log file"
            aria-label="Download"
          >
            <span className={classes.hideNarrow}>Download</span>
          </Button>
        </Group>
      </Group>
      <StatusLine
        loading={!entries}
        paused={paused}
        waiting={feed.waiting}
        error={feed.error}
        onRetry={feed.retry}
      />
      <div className={classes.listBox}>
        <div ref={list} className={classes.list} role="log" aria-label="Log entries">
          {!entries ? (
            <Stack gap={9} p="md" aria-label="Loading">
              {Array.from({ length: 12 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: placeholders never reorder.
                <Skeleton key={index} height={12} width={`${55 + ((index * 37) % 40)}%`} />
              ))}
            </Stack>
          ) : (
            <>
              {feed.hasOlder ? (
                <Group justify="center" py={8}>
                  <Button
                    size="compact-xs"
                    variant="default"
                    loading={feed.loadingOlder}
                    onClick={loadOlder}
                  >
                    Load older
                  </Button>
                </Group>
              ) : (
                <Text ta="center" fz="xs" c="var(--app-color-muted)" py={10} ff="text">
                  Start of the log · oldest kept entry
                </Text>
              )}
              {entries.length === 0 ? (
                <EmptyState level={shownLevel} lowest={feed.debug ? 'debug' : 'info'} />
              ) : (
                <Rows entries={entries} expanded={expanded} onToggle={toggle} />
              )}
            </>
          )}
        </div>
        {!follow.following && unseen > 0 && !paused && (
          <Button
            className={classes.newPill}
            size="xs"
            radius="xl"
            leftSection={<IconArrowDown size={14} />}
            onClick={(): void => {
              setUnseen(0)
              follow.jumpToBottom()
            }}
          >
            {unseen} new {unseen === 1 ? 'entry' : 'entries'}
          </Button>
        )}
      </div>
    </aside>
  )
}

function Rows({
  entries,
  expanded,
  onToggle,
}: {
  entries: LogEntry[]
  expanded: ReadonlySet<string>
  onToggle: (cursor: string) => void
}): JSX.Element[] {
  const now = new Date()
  return entries.map((entry, index) => {
    const day = logDayKey(entry.time)
    const previous = entries[index - 1]
    return (
      <Fragment key={entry.cursor}>
        {(!previous || logDayKey(previous.time) !== day) && (
          <div className={classes.day}>{formatLogDay(entry.time, now)}</div>
        )}
        <LogRow
          entry={entry}
          expanded={expanded.has(entry.cursor)}
          onToggle={onToggle}
          onCopy={copy}
        />
      </Fragment>
    )
  })
}

function StatusLine({
  loading,
  paused,
  waiting,
  error,
  onRetry,
}: {
  loading: boolean
  paused: boolean
  waiting: number
  error: boolean
  onRetry: () => void
}): JSX.Element {
  if (error) {
    return (
      <div className={classes.status} data-error role="status">
        <span className={classes.dot} />
        Can’t reach the server. Retrying every 5 s.
        <Button size="compact-xs" variant="subtle" color="red" ml="auto" onClick={onRetry}>
          Retry now
        </Button>
      </div>
    )
  }
  return (
    <div className={classes.status} data-paused={paused || undefined} role="status">
      <span className={classes.dot} />
      {loading
        ? 'Loading the latest entries…'
        : paused
          ? `Paused · ${waiting} new ${waiting === 1 ? 'entry' : 'entries'} waiting`
          : 'Live · checking every 2 s'}
    </div>
  )
}

function EmptyState({ level, lowest }: { level: LogLevel; lowest: LogLevel }): JSX.Element {
  const label = LEVELS.find((option) => option.value === level)?.label.toLowerCase()
  return (
    <Stack align="center" gap={6} px="xl" py={64} ta="center" ff="text">
      <IconListDetails size={40} stroke={1.5} color="var(--app-color-empty-icon)" />
      <Text fw={600} fz="sm">
        No {level === lowest ? '' : `${label} or higher `}log entries yet
      </Text>
      <Text fz="sm" c="var(--app-color-muted)">
        {level === 'error' && 'Nothing has gone wrong. '}New entries appear here as they happen.
        {level !== lowest && ' Pick a lower level to see more.'}
      </Text>
    </Stack>
  )
}
