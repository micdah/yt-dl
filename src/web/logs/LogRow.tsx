import { Badge, Button } from '@mantine/core'
import { IconChevronRight, IconCopy } from '@tabler/icons-react'
import { memo } from 'react'
import type { LogEntry, LogLevel } from '../../shared/schemas/index.ts'
import { formatLogTime } from '../lib/format.ts'
import classes from './LogsDrawer.module.css'

const BADGE: Record<LogLevel, { label: string; color: string }> = {
  debug: { label: 'DEBUG', color: 'gray' },
  info: { label: 'INFO', color: 'blue' },
  warn: { label: 'WARN', color: 'orange' },
  error: { label: 'ERROR', color: 'red' },
}

/** Shown as its own block under the fields, since it runs over many lines. */
function detailBlock(entry: LogEntry): string | null {
  if (entry.err) return entry.err.stack ?? `${entry.err.type}: ${entry.err.message}`
  const { stderr } = entry.fields
  return typeof stderr === 'string' ? stderr : null
}

function fieldText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

interface LogRowProps {
  entry: LogEntry
  expanded: boolean
  onToggle: (cursor: string) => void
  onCopy: (entry: LogEntry) => void
}

export const LogRow = memo(function LogRow({ entry, expanded, onToggle, onCopy }: LogRowProps) {
  const block = detailBlock(entry)
  const fields = Object.entries(entry.fields).filter(
    ([key]) => !(key === 'stderr' && block !== null && !entry.err),
  )
  const hasDetails = block !== null || fields.length > 0
  const area = entry.area ? `${entry.area}${entry.req === undefined ? '' : ` #${entry.req}`}` : ''
  const time = formatLogTime(entry.time)
  const content = (
    <>
      <span className={classes.time}>
        {time.slice(0, 8)}
        <span className={classes.ms}>{time.slice(8)}</span>
      </span>
      <Badge
        className={classes.badge}
        size="xs"
        radius="sm"
        variant="light"
        color={BADGE[entry.level].color}
        fullWidth
      >
        {BADGE[entry.level].label}
      </Badge>
      <span className={classes.area} title={area}>
        {area}
      </span>
      <span className={classes.message}>
        {area && <span className={classes.areaInline}>{area} · </span>}
        {entry.msg}
      </span>
      <span className={classes.chevron}>{hasDetails && <IconChevronRight size={12} />}</span>
    </>
  )
  const isStart = entry.area === 'server' && entry.msg.startsWith('Starting yt-dl')

  return (
    <>
      {hasDetails ? (
        <button
          type="button"
          className={classes.row}
          data-level={entry.level}
          data-start={isStart || undefined}
          aria-expanded={expanded}
          onClick={(): void => onToggle(entry.cursor)}
        >
          {content}
        </button>
      ) : (
        <div className={classes.row} data-level={entry.level} data-start={isStart || undefined}>
          {content}
        </div>
      )}
      {expanded && hasDetails && (
        <div className={classes.details}>
          {fields.length > 0 && (
            <dl className={classes.fields}>
              {fields.map(([key, value]) => (
                <div key={key} style={{ display: 'contents' }}>
                  <dt>{key}</dt>
                  <dd>{fieldText(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {block !== null && <pre className={classes.stack}>{block}</pre>}
          <Button
            size="compact-xs"
            variant="default"
            leftSection={<IconCopy size={12} />}
            onClick={(): void => onCopy(entry)}
          >
            Copy entry
          </Button>
        </div>
      )}
    </>
  )
})
