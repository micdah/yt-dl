import {
  ActionIcon,
  type MantineColorScheme,
  Menu,
  Text,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core'
import { useColorScheme } from '@mantine/hooks'
import { IconCheck, IconDeviceDesktop, IconMoon, IconSun } from '@tabler/icons-react'
import { type JSX, useState } from 'react'

interface Option {
  value: MantineColorScheme
  label: string
  Icon: typeof IconSun
}

const SYSTEM: Option = { value: 'auto', label: 'System', Icon: IconDeviceDesktop }
const OPTIONS: Option[] = [
  SYSTEM,
  { value: 'light', label: 'Light', Icon: IconSun },
  { value: 'dark', label: 'Dark', Icon: IconMoon },
]

/** Header control for the colour scheme; Mantine stores the choice per browser (ADR 0017). */
export function ThemeMenu(): JSX.Element {
  const { colorScheme, setColorScheme } = useMantineColorScheme()
  const device = useColorScheme()
  const current = OPTIONS.find((option) => option.value === colorScheme) ?? SYSTEM
  const [opened, setOpened] = useState(false)

  return (
    <Menu position="bottom-end" width={190} withinPortal opened={opened} onChange={setOpened}>
      <Menu.Target>
        <Tooltip label={`Theme: ${current.label}`} disabled={opened}>
          <ActionIcon variant="subtle" color="gray" aria-label={`Theme: ${current.label}`}>
            <current.Icon size={18} />
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Theme</Menu.Label>
        {OPTIONS.map(({ value, label, Icon }) => (
          <Menu.Item
            key={value}
            aria-current={value === colorScheme || undefined}
            leftSection={<Icon size={16} />}
            rightSection={
              value === colorScheme && (
                <IconCheck size={16} color="var(--app-color-accent-icon)" aria-hidden />
              )
            }
            onClick={(): void => setColorScheme(value)}
          >
            {label}
            {value === 'auto' && (
              <Text span fz="xs" c="dimmed">
                {' '}
                · {device}
              </Text>
            )}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}
