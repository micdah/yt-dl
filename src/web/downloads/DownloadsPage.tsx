import { Anchor, Group, Paper, Stack, Text, Title } from '@mantine/core'
import { IconDownload } from '@tabler/icons-react'
import type { JSX } from 'react'
import { useJobs } from '../data/queries.ts'
import { routeHref } from '../useRoute.ts'
import { DownloadForm } from './DownloadForm.tsx'
import { JobCard } from './JobCard.tsx'

export function DownloadsPage(): JSX.Element {
  const { data, error } = useJobs()
  const jobs = data?.jobs ?? []
  const queued = jobs.filter((job) => job.state === 'queued').length

  return (
    <Stack gap="xl" maw={880} mx="auto">
      <DownloadForm />
      <Stack gap="sm" component="section" aria-labelledby="downloads-heading">
        <Group justify="space-between" align="baseline">
          <Title order={2} size="h4" id="downloads-heading">
            Downloads
          </Title>
          {data && jobs.length > 0 && (
            <Text fz="sm" c="var(--app-color-muted)">
              {data.slots.used} of {data.slots.max} slots in use
              {queued > 0 ? ` · ${queued} queued` : ''}
            </Text>
          )}
        </Group>
        {error && (
          <Text c="var(--app-color-error)" fz="sm">
            Couldn't load downloads: {error.message}
          </Text>
        )}
        {data && jobs.length === 0 && (
          <Paper withBorder radius="md" p="xl" style={{ borderStyle: 'dashed' }}>
            <Stack align="center" gap={6} c="var(--app-color-muted)" ta="center">
              <IconDownload size={32} color="var(--app-color-empty-icon)" aria-hidden />
              <Text fw={600} c="var(--app-color-strong)">
                Nothing downloading
              </Text>
              <Text fz="sm">
                Finished downloads go straight to the{' '}
                <Anchor href={routeHref('library')}>Library</Anchor>.
              </Text>
            </Stack>
          </Paper>
        )}
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </Stack>
    </Stack>
  )
}
