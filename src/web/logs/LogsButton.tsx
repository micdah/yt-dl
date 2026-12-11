import { ActionIcon, Tooltip } from '@mantine/core'
import { IconListDetails } from '@tabler/icons-react'
import type { JSX } from 'react'

/** Header button that opens and closes the server logs drawer (ADR 0019). */
export function LogsButton({
  opened,
  onToggle,
}: {
  opened: boolean
  onToggle: () => void
}): JSX.Element {
  return (
    <Tooltip label="Server logs">
      <ActionIcon
        variant={opened ? 'light' : 'subtle'}
        color={opened ? undefined : 'gray'}
        aria-label="Server logs"
        aria-pressed={opened}
        onClick={onToggle}
      >
        <IconListDetails size={18} />
      </ActionIcon>
    </Tooltip>
  )
}
