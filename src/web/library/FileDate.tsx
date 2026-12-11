import { Tooltip } from '@mantine/core'
import type { JSX, MouseEvent } from 'react'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { formatDate, formatDay } from '../lib/format.ts'
import { fileDate } from '../lib/library.ts'
import classes from './FileDate.module.css'

/** The date the Library sorts by, with a tooltip saying whether it is the upload or Added date. */
export function FileDate({
  file,
  className,
  onClick,
}: {
  file: LibraryFile
  className?: string
  onClick?: (event: MouseEvent) => void
}): JSX.Element {
  const { at, uploaded } = fileDate(file)
  const date = uploaded ? formatDay(at) : formatDate(at)
  return (
    <Tooltip label={`${uploaded ? 'Uploaded' : 'Added'} ${date}`}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: forwards a click to a control keyboard users reach directly */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: as above */}
      <span className={[classes.date, className].filter(Boolean).join(' ')} onClick={onClick}>
        {date}
      </span>
    </Tooltip>
  )
}
