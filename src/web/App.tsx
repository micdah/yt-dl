import { ActionIcon, AppShell, Badge, Button, Group, Tabs, Text, Tooltip } from '@mantine/core'
import { IconBrandGithub, IconDownload } from '@tabler/icons-react'
import { type JSX, useState } from 'react'
import classes from './App.module.css'
import { ThemeMenu } from './components/ThemeMenu.tsx'
import { ApiError } from './data/client.ts'
import { useJobs, useLibrarySync, useUpdateYtdlp, useYtdlpStatus } from './data/queries.ts'
import { DownloadsPage } from './downloads/DownloadsPage.tsx'
import { LibraryPage } from './library/LibraryPage.tsx'
import { LogsButton } from './logs/LogsButton.tsx'
import { LogsDrawer } from './logs/LogsDrawer.tsx'
import { type Route, useRoute } from './useRoute.ts'

export function App(): JSX.Element {
  const [route, navigate] = useRoute()
  const { data } = useJobs()
  useLibrarySync()
  const jobCount = data?.jobs.length ?? 0
  const [logsOpen, setLogsOpen] = useState(false)
  const logsButton = (
    <LogsButton opened={logsOpen} onToggle={(): void => setLogsOpen((open) => !open)} />
  )

  return (
    <AppShell header={{ height: { base: 96, sm: 60 } }} padding="md" bg="var(--app-color-page)">
      <AppShell.Header>
        <Tabs
          value={route}
          onChange={(value: string | null): void => {
            if (value) navigate(value as Route)
          }}
          h="100%"
          classNames={{ list: classes.tabs, tab: classes.tab }}
        >
          <div className={classes.bar}>
            <div className={classes.brand}>
              <IconDownload size={24} color="var(--app-color-accent-icon)" aria-hidden />
              <Text fw={700} fz="lg">
                yt-dl
              </Text>
              <Group gap="xs" ml="auto" className={classes.mobileVersion}>
                <YtdlpVersion className={classes.mobileVersionText} />
                <YtdlpUpdateButton compact />
                {logsButton}
                <ThemeMenu />
                <SourceLink />
              </Group>
            </div>
            <Tabs.List aria-label="Sections">
              <Tabs.Tab
                value="downloads"
                rightSection={
                  jobCount > 0 && (
                    <Badge size="sm" variant="light" circle={jobCount < 10}>
                      {jobCount}
                    </Badge>
                  )
                }
              >
                Downloads
              </Tabs.Tab>
              <Tabs.Tab value="library">Library</Tabs.Tab>
            </Tabs.List>
            <div className={classes.tools}>
              <YtdlpVersion />
              <YtdlpUpdateButton />
              {logsButton}
              <ThemeMenu />
              <SourceLink />
            </div>
          </div>
        </Tabs>
      </AppShell.Header>
      <AppShell.Main>{route === 'library' ? <LibraryPage /> : <DownloadsPage />}</AppShell.Main>
      <LogsDrawer opened={logsOpen} onClose={() => setLogsOpen(false)} />
    </AppShell>
  )
}

/** Offers this app's source to its users, as AGPL-3.0 section 13 requires of hosted versions. */
function SourceLink(): JSX.Element {
  return (
    <Tooltip label="Source code">
      <ActionIcon
        component="a"
        href={__SOURCE_URL__}
        target="_blank"
        rel="noreferrer"
        variant="subtle"
        color="gray"
        aria-label="Source code"
      >
        <IconBrandGithub size={18} />
      </ActionIcon>
    </Tooltip>
  )
}

function YtdlpVersion({ className }: { className?: string }): JSX.Element | null {
  const { data } = useYtdlpStatus()
  if (!data) return null
  return (
    <Text fz="sm" c="var(--app-color-muted)" className={className}>
      yt-dlp {data.version}
    </Text>
  )
}

function YtdlpUpdateButton({ compact = false }: { compact?: boolean }): JSX.Element | null {
  const status = useYtdlpStatus()
  const update = useUpdateYtdlp()
  const last = status.data?.lastUpdate

  if (!status.data) return null
  if (update.isSuccess && last && !last.error) {
    return (
      <Text fz="sm" c="var(--app-color-success)" fw={600}>
        {last.toVersion === last.fromVersion ? 'Up to date' : `Updated to ${last.toVersion}`}
      </Text>
    )
  }
  const alreadyRunning = update.error instanceof ApiError && update.error.code === 'conflict'
  const error = alreadyRunning
    ? null
    : (update.error?.message ?? (update.isSuccess ? last?.error : null))
  const updating = update.isPending || status.data?.updating
  if (!error && !updating && status.data?.updateAvailable === false) {
    return (
      <Text fz="sm" c="dimmed">
        Up to date
      </Text>
    )
  }
  const latest = status.data?.latestVersion
  const label = compact ? 'Update' : latest ? `Update to ${latest}` : 'Update yt-dlp'
  return (
    <Tooltip label={error} disabled={!error} multiline w={280}>
      <Button
        variant="light"
        size="xs"
        color={error ? 'red' : undefined}
        loading={updating}
        onClick={(): void => update.mutate()}
      >
        {error ? 'Update failed — retry' : label}
      </Button>
    </Tooltip>
  )
}
