import { Box, Group, Input } from '@mantine/core'
import type { ChangeEvent, JSX, ReactNode } from 'react'

interface SuffixInputProps {
  id: string
  label?: ReactNode
  /** Accessible name when there is no visible label. */
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  suffix: string
  placeholder?: string
  description?: ReactNode
  error?: ReactNode
  rightSection?: ReactNode
  autoFocus?: boolean
}

/** Text input with a fixed, non-editable suffix such as " [id].mp4". */
export function SuffixInput(props: SuffixInputProps): JSX.Element {
  const { id, label, value, onChange, suffix, placeholder, description, error, rightSection } =
    props
  return (
    <Input.Wrapper id={id} label={label} description={description} error={error}>
      <Group gap={0} wrap="nowrap" align="stretch">
        <Input
          id={id}
          aria-label={props.ariaLabel}
          value={value}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            onChange(event.currentTarget.value)
          }
          placeholder={placeholder}
          error={Boolean(error)}
          rightSection={rightSection}
          rightSectionPointerEvents="all"
          autoFocus={props.autoFocus}
          style={{ flex: 1, minWidth: 0 }}
          styles={{ input: { borderTopRightRadius: 0, borderBottomRightRadius: 0 } }}
        />
        <Box
          px="sm"
          bg="var(--app-color-inset-strong)"
          c="var(--app-color-muted)"
          fz="sm"
          style={{
            display: 'flex',
            alignItems: 'center',
            whiteSpace: 'nowrap',
            border: '1px solid var(--mantine-color-default-border)',
            borderLeft: 0,
            borderRadius: '0 var(--mantine-radius-sm) var(--mantine-radius-sm) 0',
          }}
        >
          {suffix.trim()}
        </Box>
      </Group>
    </Input.Wrapper>
  )
}
