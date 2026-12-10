import {
  ActionIcon,
  Box,
  Button,
  CloseButton,
  Drawer,
  Group,
  NativeSelect,
  Paper,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import {
  IconFolder,
  IconFolderOff,
  IconFolders,
  IconLayoutSidebarLeftExpand,
  IconRefresh,
  IconSearch,
  IconTrash,
} from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import type { LibraryFile, LibraryFolder } from '../../shared/api.ts'
import { useFolders, useLibrary } from '../data/queries.ts'
import { formatBytes } from '../lib/format.ts'
import {
  filterFiles,
  type LibrarySort,
  SORT_OPTIONS,
  sortFiles,
  sortFolderNames,
  totalSize,
} from '../lib/library.ts'
import { type FolderView, useFolderView } from '../useRoute.ts'
import { DeleteModal, MoveModal, PlayerModal, RenameModal } from './FileModals.tsx'
import { DeleteFolderModal, NewFolderModal, RenameFolderModal } from './FolderModals.tsx'
import { FolderSidebar } from './FolderSidebar.tsx'
import { Tile, type TileAction } from './Tile.tsx'

const GRID = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
  columnGap: 16,
  rowGap: 24,
} as const

const SIDEBAR_WIDTH = 240
const HIDDEN_KEY = 'yt-dl.library.foldersHidden'

type FolderDialog = { kind: 'new' } | { kind: 'rename' | 'delete'; folder: string } | null

// Remembered per browser; storage can be unavailable (private windows, blocked site data).
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

function writeHidden(hidden: boolean) {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0')
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

function inView(file: LibraryFile, view: FolderView): boolean {
  if (view.kind === 'all') return true
  if (view.kind === 'root') return file.folder === null
  return file.folder === view.name
}

function viewLabel(view: FolderView): string {
  if (view.kind === 'all') return 'All folders'
  return view.kind === 'root' ? 'No folder' : view.name
}

export function LibraryPage() {
  const { data, error, isFetching, refetch } = useLibrary()
  const foldersQuery = useFolders()
  const [selected, select] = useFolderView()
  // The app header's breakpoint; below it the folders open in a drawer.
  const wide = useMediaQuery('(min-width: 48em)', true)
  const [hidden, setHiddenState] = useState(readHidden)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<LibrarySort>('name-asc')
  const [open, setOpen] = useState<{ action: TileAction; file: LibraryFile } | null>(null)
  const [folderDialog, setFolderDialog] = useState<FolderDialog>(null)

  const folders = useMemo(() => {
    const byName = new Map((foldersQuery.data?.folders ?? []).map((f) => [f.name, f]))
    return sortFolderNames([...byName.keys()]).map((name) => byName.get(name) as LibraryFolder)
  }, [foldersQuery.data])
  const current =
    selected.kind === 'folder' ? folders.find((folder) => folder.name === selected.name) : null
  // A folder that vanished (deleted or renamed elsewhere) falls back to every file.
  const missing = selected.kind === 'folder' && foldersQuery.isSuccess && !current
  const view: FolderView = missing ? { kind: 'all' } : selected
  useEffect(() => {
    if (missing) select({ kind: 'all' }, true)
  }, [missing, select])

  const allFiles = data?.files ?? []
  const counts = useMemo(() => {
    const byFolder = new Map<string | null, number>()
    for (const file of data?.files ?? []) {
      byFolder.set(file.folder, (byFolder.get(file.folder) ?? 0) + 1)
    }
    return byFolder
  }, [data])
  const files = useMemo(() => {
    const shown = (data?.files ?? []).filter((file) => inView(file, view))
    return sortFiles(filterFiles(shown, query), sort)
  }, [data, view, query, sort])
  const filtering = query !== '' || view.kind !== 'all'
  const close = () => setOpen(null)
  const setHidden = (next: boolean) => {
    setHiddenState(next)
    writeHidden(next)
  }

  const sidebarInline = wide && !hidden
  const ViewIcon =
    view.kind === 'all' ? IconFolders : view.kind === 'root' ? IconFolderOff : IconFolder
  const sidebar = (inDrawer: boolean) => (
    <FolderSidebar
      folders={folders}
      counts={counts}
      total={allFiles.length}
      view={view}
      onSelect={(next) => {
        select(next)
        if (inDrawer) setDrawerOpen(false)
      }}
      onNew={() => setFolderDialog({ kind: 'new' })}
      onRename={(folder) => setFolderDialog({ kind: 'rename', folder })}
      onDelete={(folder) => setFolderDialog({ kind: 'delete', folder })}
      onCollapse={inDrawer ? undefined : () => setHidden(true)}
      onClose={inDrawer ? () => setDrawerOpen(false) : undefined}
    />
  )

  return (
    <Box
      maw={1232 + SIDEBAR_WIDTH + 16}
      mx="auto"
      style={{
        display: 'grid',
        gridTemplateColumns: sidebarInline ? `${SIDEBAR_WIDTH}px minmax(0, 1fr)` : 'minmax(0, 1fr)',
        gap: 16,
        alignItems: 'start',
      }}
    >
      {sidebarInline && (
        <Paper
          withBorder
          radius="md"
          p={6}
          pt={10}
          style={{
            position: 'sticky',
            top: 'calc(var(--app-shell-header-offset, 60px) + var(--mantine-spacing-md))',
            maxHeight:
              'calc(100dvh - var(--app-shell-header-offset, 60px) - 2 * var(--mantine-spacing-md))',
            overflowY: 'auto',
          }}
        >
          {sidebar(false)}
        </Paper>
      )}

      <Stack gap="md" miw={0}>
        <Group gap="xs" wrap="wrap">
          {!sidebarInline && (
            <Tooltip label="Show folders" disabled={!wide}>
              <Button
                variant="default"
                leftSection={
                  wide ? <IconLayoutSidebarLeftExpand size={18} /> : <ViewIcon size={18} />
                }
                onClick={() => (wide ? setHidden(false) : setDrawerOpen(true))}
                aria-label={`Folders: ${viewLabel(view)}`}
                justify={wide ? undefined : 'flex-start'}
                styles={{ label: { overflow: 'hidden', textOverflow: 'ellipsis' } }}
                style={{ flex: wide ? 'none' : '1 1 100%', maxWidth: wide ? 220 : undefined }}
              >
                {viewLabel(view)}
              </Button>
            </Tooltip>
          )}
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
            style={{ flex: '1 1 150px', maxWidth: 400 }}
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
            onClick={() => {
              void refetch()
              void foldersQuery.refetch()
            }}
          >
            <IconRefresh size={18} />
          </ActionIcon>
          <Box style={{ flex: 1 }} />
          {data && (
            <Text fz="sm" c="gray.7">
              {`${filtering ? `${files.length} of ${allFiles.length}` : allFiles.length} files · ${formatBytes(totalSize(files))}`}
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
          <Stack align="center" gap="sm" py="xl">
            <Text c="gray.7" ta="center">
              {query
                ? `No files match “${query}”.`
                : current
                  ? current.empty
                    ? `“${current.name}” is empty. Use Move to folder… in a file’s menu to put files here.`
                    : `No media files in “${current.name}”.`
                  : view.kind === 'root'
                    ? 'Every file is in a folder.'
                    : 'No media files in the download folder yet.'}
            </Text>
            {!query && current?.empty && (
              <Button
                variant="outline"
                color="red.9"
                leftSection={<IconTrash size={16} />}
                onClick={() => setFolderDialog({ kind: 'delete', folder: current.name })}
              >
                Delete folder
              </Button>
            )}
          </Stack>
        )}
        <div style={GRID}>
          {files.map((file) => (
            <Tile
              key={`${file.folder}\n${file.name}\n${file.thumbnailUrl}`}
              file={file}
              showFolder={view.kind === 'all'}
              onAction={(action) => setOpen({ action, file })}
            />
          ))}
        </div>
      </Stack>

      <Drawer
        opened={!wide && drawerOpen}
        onClose={() => setDrawerOpen(false)}
        withCloseButton={false}
        size={300}
        aria-label="Folders"
      >
        {sidebar(true)}
      </Drawer>

      {open?.action === 'play' && (
        // The latest copy, so details probed while the modal is open show up.
        <PlayerModal
          file={
            allFiles.find(
              (file) => file.name === open.file.name && file.folder === open.file.folder,
            ) ?? open.file
          }
          onClose={close}
        />
      )}
      {open?.action === 'rename' && <RenameModal file={open.file} onClose={close} />}
      {open?.action === 'move' && <MoveModal file={open.file} onClose={close} />}
      {open?.action === 'delete' && <DeleteModal file={open.file} onClose={close} />}
      {folderDialog?.kind === 'new' && (
        <NewFolderModal
          onClose={() => setFolderDialog(null)}
          onCreated={(name) => select({ kind: 'folder', name })}
        />
      )}
      {folderDialog?.kind === 'rename' && (
        <RenameFolderModal
          folder={folderDialog.folder}
          onClose={() => setFolderDialog(null)}
          onRenamed={(name) => {
            if (view.kind === 'folder' && view.name === folderDialog.folder) {
              select({ kind: 'folder', name }, true)
            }
          }}
        />
      )}
      {folderDialog?.kind === 'delete' && (
        <DeleteFolderModal
          folder={folderDialog.folder}
          onClose={() => setFolderDialog(null)}
          onDeleted={() => {
            if (view.kind === 'folder' && view.name === folderDialog.folder) {
              select({ kind: 'all' }, true)
            }
          }}
        />
      )}
    </Box>
  )
}
