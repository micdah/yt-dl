import {
  ActionIcon,
  Box,
  CloseButton,
  Group,
  NativeSelect,
  Skeleton,
  Stack,
  Text,
  TextInput,
} from '@mantine/core'
import { IconRefresh, IconSearch } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import type { LibraryFile } from '../../shared/api.ts'
import { useLibrary } from '../data/queries.ts'
import { formatBytes } from '../lib/format.ts'
import {
  filterFiles,
  type LibrarySort,
  SORT_OPTIONS,
  sortFiles,
  totalSize,
} from '../lib/library.ts'
import { DeleteModal, PlayerModal, RenameModal } from './FileModals.tsx'
import { Tile, type TileAction } from './Tile.tsx'

const GRID = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
  columnGap: 16,
  rowGap: 24,
} as const

export function LibraryPage() {
  const { data, error, isFetching, refetch } = useLibrary()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<LibrarySort>('name-asc')
  const [open, setOpen] = useState<{ action: TileAction; file: LibraryFile } | null>(null)

  const allFiles = data?.files ?? []
  const files = useMemo(
    () => sortFiles(filterFiles(data?.files ?? [], query), sort),
    [data, query, sort],
  )
  const close = () => setOpen(null)

  return (
    <Stack gap="md" maw={1232} mx="auto">
      <Group gap="xs" wrap="wrap">
        <TextInput
          aria-label="Filter by file name"
          placeholder="Filter by file name"
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          rightSectionPointerEvents="all"
          rightSection={
            query && <CloseButton aria-label="Clear filter" onClick={() => setQuery('')} />
          }
          style={{ flex: '1 1 260px', maxWidth: 400 }}
        />
        <NativeSelect
          aria-label="Sort"
          data={SORT_OPTIONS}
          value={sort}
          onChange={(event) => setSort(event.currentTarget.value as LibrarySort)}
        />
        <ActionIcon
          variant="default"
          size="input-sm"
          aria-label="Rescan download folder"
          loading={isFetching}
          onClick={() => void refetch()}
        >
          <IconRefresh size={18} />
        </ActionIcon>
        <Box style={{ flex: 1 }} />
        {data && (
          <Text fz="sm" c="gray.7">
            {`${query ? `${files.length} of ${allFiles.length}` : allFiles.length} files · ${formatBytes(totalSize(files))}`}
          </Text>
        )}
      </Group>

      {error && (
        <Text c="red.9" fz="sm">
          Couldn't load the library: {error.message}
        </Text>
      )}
      {!data && !error && (
        <div style={GRID}>
          {Array.from({ length: 8 }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
            <div key={index}>
              <Skeleton style={{ aspectRatio: '16 / 9' }} radius={6} />
              <Skeleton height={12} width="90%" mt={10} />
              <Skeleton height={12} width="60%" mt={6} />
            </div>
          ))}
        </div>
      )}
      {data && files.length === 0 && (
        <Text c="gray.7" ta="center" py="xl">
          {query ? `No files match “${query}”.` : 'No media files in the download folder yet.'}
        </Text>
      )}
      <div style={GRID}>
        {files.map((file) => (
          <Tile
            key={`${file.name}\n${file.thumbnailUrl}`}
            file={file}
            onAction={(action) => setOpen({ action, file })}
          />
        ))}
      </div>

      {open?.action === 'play' && (
        // The latest copy, so details probed while the modal is open show up.
        <PlayerModal
          file={allFiles.find((file) => file.name === open.file.name) ?? open.file}
          onClose={close}
        />
      )}
      {open?.action === 'rename' && <RenameModal file={open.file} onClose={close} />}
      {open?.action === 'delete' && <DeleteModal file={open.file} onClose={close} />}
    </Stack>
  )
}
