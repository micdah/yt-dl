import {
  ActionIcon,
  Anchor,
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
import { notifications } from '@mantine/notifications'
import {
  IconExternalLink,
  IconFolder,
  IconFolderOff,
  IconFolders,
  IconLayoutSidebarLeftExpand,
  IconPlaylistAdd,
  IconRefresh,
  IconSearch,
  IconTrash,
} from '@tabler/icons-react'
import {
  type ChangeEvent,
  type DragEvent,
  type JSX,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { folderLabel, splitPlaylistSuffix, youtubePlaylistUrl } from '../../shared/names.ts'
import type { CheckFolderResponse, LibraryFile, LibraryFolder } from '../../shared/schemas/index.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { ResizeHandle } from '../components/ResizeHandle.tsx'
import {
  type BulkFailure,
  type BulkResult,
  useCheckFolder,
  useFolders,
  useLibrary,
  useMoveFiles,
  useRenameFolder,
} from '../data/queries.ts'
import { formatBytes } from '../lib/format.ts'
import {
  displayPath,
  fileKey,
  filesToMove,
  filterFiles,
  type LibrarySort,
  SORT_OPTIONS,
  sortFiles,
  sortFolderNames,
  totalSize,
} from '../lib/library.ts'
import { type FolderView, routeHref, useFolderView } from '../useRoute.ts'
import { DeleteModal, MoveModal, PlayerModal, RenameModal } from './FileModals.tsx'
import {
  DeleteFolderModal,
  LinkFolderModal,
  NewFolderModal,
  RenameFolderModal,
} from './FolderModals.tsx'
import { FolderSidebar } from './FolderSidebar.tsx'
import classes from './LibraryPage.module.css'
import { SelectionBar } from './SelectionBar.tsx'
import { type SelectGesture, Tile, type TileAction } from './Tile.tsx'
import { useSelection } from './useSelection.ts'

const GRID = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
  columnGap: 16,
  rowGap: 24,
} as const

const GRID_MAX_WIDTH = 1232
const GAP = 16
const FOLDERS_MIN_WIDTH = 240
const FOLDERS_MAX_WIDTH = 360
const HIDDEN_KEY = 'yt-dl.library.foldersHidden'
const WIDTH_KEY = 'yt-dl.library.foldersWidth'
const SORT_KEY = 'yt-dl.library.sort'

type FolderDialog = { kind: 'new' } | { kind: 'rename' | 'delete' | 'link'; folder: string } | null
type BulkDialog = {
  action: 'move' | 'delete'
  files: LibraryFile[]
  /** Opened from the selection bar, so success clears the selection. */
  fromSelection: boolean
} | null

/** Drag data for other apps; Firefox only starts a drag that carries some. */
const DRAG_TYPE = 'application/x-yt-dl-files'

// Remembered per browser; storage can be unavailable (private windows, blocked site data).
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

function writeHidden(hidden: boolean): void {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0')
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

function readWidth(): number {
  try {
    const stored = Number.parseInt(localStorage.getItem(WIDTH_KEY) ?? '', 10)
    if (Number.isNaN(stored)) return FOLDERS_MIN_WIDTH
    return Math.min(FOLDERS_MAX_WIDTH, Math.max(FOLDERS_MIN_WIDTH, stored))
  } catch {
    return FOLDERS_MIN_WIDTH
  }
}

function writeWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(width))
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

function readSort(): LibrarySort {
  try {
    const stored = localStorage.getItem(SORT_KEY)
    return SORT_OPTIONS.find((option) => option.value === stored)?.value ?? 'name-asc'
  } catch {
    return 'name-asc'
  }
}

function writeSort(sort: LibrarySort): void {
  try {
    localStorage.setItem(SORT_KEY, sort)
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
  return view.kind === 'root' ? 'No folder' : folderLabel(view.name)
}

function viewKey(view: FolderView): string {
  return view.kind === 'folder' ? `folder:${view.name}` : view.kind
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
  )
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

function movedTo(folder: string | null): string {
  return folder === null ? 'out of any folder' : `to “${folderLabel(folder)}”`
}

/** What checking a playlist-linked folder did (ADR 0013). */
function notifyChecked(folder: string, result: CheckFolderResponse): void {
  const label = folderLabel(folder)
  const queued = result.queued.length
  const message =
    queued > 0
      ? `Queued ${plural(queued, 'new video', 'new videos')} into “${label}”.${
          result.remaining > 0
            ? ` ${result.remaining} more ${result.remaining === 1 ? 'is' : 'are'} waiting: check again when these are done.`
            : ''
        }`
      : result.pending > 0
        ? `No new videos for “${label}”. ${plural(result.pending, 'video', 'videos')} from an earlier check ${result.pending === 1 ? 'is' : 'are'} still downloading.`
        : `“${label}” is up to date: every video in the playlist is in the library.`
  notifications.show({
    color: queued > 0 ? 'blue' : 'teal',
    message:
      queued > 0 ? (
        <>
          {message} <Anchor href={routeHref('downloads')}>View downloads</Anchor>
        </>
      ) : (
        message
      ),
  })
}

function notifyDone(action: 'move' | 'delete', count: number, folder: string | null): void {
  notifications.show({
    color: 'teal',
    message:
      action === 'move'
        ? `Moved ${plural(count, 'file', 'files')} ${movedTo(folder)}.`
        : `Deleted ${plural(count, 'file', 'files')}.`,
  })
}

/** A drop shows its outcome in a notification, since it has no dialog to report in. */
function notifyDropFailure(
  done: number,
  failed: readonly BulkFailure[],
  folder: string | null,
  stillSelected: boolean,
): void {
  const one = failed.length === 1
  const reasons = new Set(failed.map((failure) => failure.message))
  const reason = reasons.size === 1 ? ` ${failed[0]?.message}` : ''
  const selected = stillSelected ? ` ${one ? 'It stays' : 'They stay'} selected.` : ''
  notifications.show({
    color: 'red',
    autoClose: 10_000,
    message: `Moved ${done} of ${plural(done + failed.length, 'file', 'files')} ${movedTo(folder)}. ${
      one ? '1 wasn’t moved.' : `${failed.length} weren’t moved.`
    }${reason}${selected}`,
  })
}

/** The drag image: up to three stacked thumbnails and a count. */
function paintDragImage(element: HTMLElement, files: readonly LibraryFile[]): void {
  const cards = files.slice(0, 3).map((file, index) => {
    const image = document.createElement('img')
    image.src = file.thumbnailUrl
    image.alt = ''
    image.className = classes.ghostCard ?? ''
    image.dataset.layer = String(index)
    return image
  })
  const badge = document.createElement('span')
  badge.className = classes.ghostCount ?? ''
  badge.textContent = plural(files.length, 'file', 'files')
  element.replaceChildren(...cards, badge)
}

export function LibraryPage(): JSX.Element {
  const { data, error, isFetching, refetch } = useLibrary()
  const foldersQuery = useFolders()
  const [selected, select] = useFolderView()
  // The app header's breakpoint; below it the folders open in a drawer.
  const wide = useMediaQuery('(min-width: 48em)', true)
  const [hidden, setHiddenState] = useState(readHidden)
  const [width, setWidth] = useState(readWidth)
  const layout = useRef<HTMLDivElement>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSortState] = useState(readSort)
  const [open, setOpen] = useState<{ action: 'play' | 'rename'; file: LibraryFile } | null>(null)
  const [bulk, setBulk] = useState<BulkDialog>(null)
  const [folderDialog, setFolderDialog] = useState<FolderDialog>(null)
  // Drag-and-drop and Shift's range preview need a mouse or trackpad. `any-hover` also finds one
  // on touch-first devices, like an iPad with a Magic Keyboard, whose `hover` reports touch.
  const hasPointer = useMediaQuery('(any-hover: hover)', true)
  const [dragged, setDragged] = useState<LibraryFile[] | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const hovered = useRef<LibraryFile | null>(null)
  const shiftDown = useRef(false)
  const [rangeEnd, setRangeEnd] = useState<LibraryFile | null>(null)
  const moveFiles = useMoveFiles()
  const check = useCheckFolder()
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set())
  const renameFolder = useRenameFolder()
  const filterInput = useRef<HTMLInputElement>(null)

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
  const close = (): void => setOpen(null)
  const folderNames = useMemo(() => folders.map((folder) => folder.name), [folders])

  const selection = useSelection(files)
  const selecting = selection.files.length > 0
  // Switching folders starts a fresh selection, so actions only touch files in view.
  const [selectedView, setSelectedView] = useState(viewKey(view))
  if (selectedView !== viewKey(view)) {
    setSelectedView(viewKey(view))
    selection.clear()
  }
  const range = useMemo(() => {
    if (!rangeEnd || !selecting) return null
    return {
      keys: new Set(selection.rangeKeys(rangeEnd)),
      mode: selection.has(rangeEnd) ? ('remove' as const) : ('add' as const),
    }
  }, [rangeEnd, selecting, selection])

  const dialogOpen =
    open !== null || bulk !== null || folderDialog !== null || (!wide && drawerOpen)
  useEffect(() => {
    function keyDown(event: KeyboardEvent): void {
      if (event.key === 'Shift') {
        shiftDown.current = true
        setRangeEnd(hovered.current)
      }
      // Menus close on Escape without stopping it, and their items take Delete as typing would.
      const inMenu = event.target instanceof Element && event.target.closest('[role="menu"]')
      if (dialogOpen || inMenu || event.defaultPrevented || isTyping(event.target)) return
      if (event.key === 'Escape' && selecting) {
        selection.clear()
      } else if (event.key.toLowerCase() === 'a' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        selection.selectAll()
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selecting) {
        event.preventDefault()
        setBulk({ action: 'delete', files: selection.files, fromSelection: true })
      }
    }
    function shiftUp(event: KeyboardEvent): void {
      if (event.key !== 'Shift') return
      shiftDown.current = false
      setRangeEnd(null)
    }
    function blur(): void {
      shiftDown.current = false
      setRangeEnd(null)
    }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', shiftUp)
    window.addEventListener('blur', blur)
    return (): void => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', shiftUp)
      window.removeEventListener('blur', blur)
    }
  }, [dialogOpen, selecting, selection])

  // No pointer goes down during a native drag, so the next one means any drag is over.
  const dragging = dragged !== null
  useEffect(() => {
    if (!dragging) return
    const end = (): void => setDragged(null)
    window.addEventListener('pointerdown', end, true)
    return (): void => window.removeEventListener('pointerdown', end, true)
  }, [dragging])

  // The bar that held focus is gone once the selection clears, so focus moves to the toolbar.
  // A count rather than a flag, since a refetch may already have emptied the selection.
  const [refocusRequests, setRefocusRequests] = useState(0)
  const refocusHandled = useRef(0)
  function clearAndRefocus(): void {
    selection.clear()
    setRefocusRequests((count) => count + 1)
  }
  useEffect(() => {
    if (selecting || refocusHandled.current === refocusRequests) return
    refocusHandled.current = refocusRequests
    filterInput.current?.focus()
  }, [selecting, refocusRequests])

  function selectFile(file: LibraryFile, gesture: SelectGesture): void {
    if (gesture === 'range') selection.selectRange(file)
    else selection.toggle(file)
  }

  function hover(file: LibraryFile | null): void {
    hovered.current = file
    if (shiftDown.current) setRangeEnd(file)
  }

  function tileAction(action: TileAction, file: LibraryFile): void {
    if (action === 'move' || action === 'delete') {
      setBulk({ action, files: [file], fromSelection: false })
    } else {
      setOpen({ action, file })
    }
  }

  function dragStart(file: LibraryFile, event: DragEvent): void {
    // A selected card carries the whole selection; any other card only itself.
    const carried = selection.has(file) ? selection.files : [file]
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(DRAG_TYPE, carried.map(displayPath).join('\n'))
    if (ghost.current) {
      paintDragImage(ghost.current, carried)
      event.dataTransfer.setDragImage(ghost.current, 24, 40)
    }
    setDragged(carried)
    // A card a refetch removes mid-drag gets its dragend while detached, where React never sees it.
    event.currentTarget.addEventListener('dragend', () => setDragged(null), { once: true })
  }

  function dropFiles(folder: string | null): void {
    const moving = filesToMove(dragged ?? [], folder, folderNames)
    const wasSelected = moving.some((file) => selection.has(file))
    setDragged(null)
    if (moving.length === 0) return
    moveFiles.mutate(
      { files: moving, folder },
      {
        onSuccess: ({ done, failed }: BulkResult): void => {
          if (failed.length === 0) {
            if (wasSelected) selection.clear()
            notifyDone('move', done, folder)
            return
          }
          // A card dragged on its own leaves the selection as it was.
          if (wasSelected) selection.replace(failed.map(({ file }) => file))
          notifyDropFailure(done, failed, folder, wasSelected)
        },
      },
    )
  }
  const setHidden = (next: boolean): void => {
    setHiddenState(next)
    writeHidden(next)
  }
  const setSort = (next: LibrarySort): void => {
    setSortState(next)
    writeSort(next)
  }

  const sidebarInline = wide && !hidden
  const linkedPlaylist = current ? splitPlaylistSuffix(current.name).playlistId : null
  const ViewIcon =
    view.kind === 'all'
      ? IconFolders
      : view.kind === 'root'
        ? IconFolderOff
        : linkedPlaylist
          ? IconFolderPlaylist
          : IconFolder

  // Per call rather than mutate's callbacks, which a second call would replace.
  function checkFolder(folder: string): void {
    if (checking.has(folder)) return
    setChecking((current) => new Set(current).add(folder))
    check
      .mutateAsync(folder)
      .then(
        (result) => notifyChecked(folder, result),
        (error: Error) =>
          notifications.show({
            color: 'red',
            autoClose: 10_000,
            message: `Couldn’t check “${folderLabel(folder)}” for new videos. ${error.message}`,
          }),
      )
      .finally(() =>
        setChecking((current) => {
          const next = new Set(current)
          next.delete(folder)
          return next
        }),
      )
  }

  /** Renames a folder for Link, Unlink and Undo, keeping it selected if it was. */
  function followRename(from: string, to: string): void {
    if (view.kind === 'folder' && view.name === from) select({ kind: 'folder', name: to }, true)
  }

  function unlink(folder: string): void {
    const label = folderLabel(folder)
    renameFolder.mutateAsync({ folder, name: label }).then(
      (renamed) => {
        followRename(folder, renamed.name)
        const id = `unlink-${folder}`
        notifications.show({
          id,
          color: 'teal',
          message: (
            <>
              “{label}” is no longer linked to its playlist. Its files stay where they are.{' '}
              <Anchor
                component="button"
                type="button"
                fz="sm"
                onClick={() => {
                  notifications.hide(id)
                  renameFolder.mutateAsync({ folder: renamed.name, name: folder }).then(
                    (restored) => followRename(renamed.name, restored.name),
                    (error: Error) => notifications.show({ color: 'red', message: error.message }),
                  )
                }}
              >
                Undo
              </Anchor>
            </>
          ),
        })
      },
      (error: Error) => notifications.show({ color: 'red', message: error.message }),
    )
  }
  const sidebar = (inDrawer: boolean): JSX.Element => (
    <FolderSidebar
      folders={folders}
      counts={counts}
      total={allFiles.length}
      view={view}
      onSelect={(next: FolderView): void => {
        select(next)
        if (inDrawer) setDrawerOpen(false)
      }}
      onNew={(): void => setFolderDialog({ kind: 'new' })}
      onRename={(folder: string): void => setFolderDialog({ kind: 'rename', folder })}
      onDelete={(folder: string): void => setFolderDialog({ kind: 'delete', folder })}
      onCheck={(folder: string): void => {
        if (inDrawer) setDrawerOpen(false)
        checkFolder(folder)
      }}
      onLink={(folder: string): void => setFolderDialog({ kind: 'link', folder })}
      onUnlink={unlink}
      onCollapse={inDrawer ? undefined : (): void => setHidden(true)}
      onClose={inDrawer ? (): void => setDrawerOpen(false) : undefined}
      dragging={inDrawer ? null : dragged}
      onDropFiles={inDrawer ? undefined : dropFiles}
    />
  )

  const commitWidth = (next: number): void => {
    setWidth(next)
    writeWidth(next)
  }

  // The page is centred and grows with the column, so the column's edge can move by half as much.
  const measureFolderEdge = (): ((columnWidth: number) => number) => {
    const parent = layout.current?.parentElement
    const style = parent && getComputedStyle(parent)
    const available =
      parent && style
        ? parent.clientWidth -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight)
        : Number.NaN
    if (!(available > 0)) return (columnWidth: number): number => columnWidth
    return (columnWidth: number): number =>
      columnWidth - Math.min(available, GRID_MAX_WIDTH + columnWidth + GAP) / 2
  }

  return (
    <Box
      ref={layout}
      mx="auto"
      // A drag sets the variable directly, so the grid reflows without re-rendering the page.
      __vars={{ '--folders-width': `${width}px` }}
      style={{
        maxWidth: sidebarInline
          ? `calc(${GRID_MAX_WIDTH + GAP}px + var(--folders-width))`
          : GRID_MAX_WIDTH + FOLDERS_MIN_WIDTH + GAP,
        display: 'grid',
        gridTemplateColumns: sidebarInline
          ? 'var(--folders-width) minmax(0, 1fr)'
          : 'minmax(0, 1fr)',
        gap: GAP,
        alignItems: 'start',
      }}
    >
      {sidebarInline && (
        <div className={classes.folderColumn}>
          <Paper
            withBorder
            radius="md"
            p={6}
            pt={10}
            style={{
              maxHeight:
                'calc(100dvh - var(--app-shell-header-offset, 60px) - 2 * var(--mantine-spacing-md))',
              overflowY: 'auto',
            }}
          >
            {sidebar(false)}
          </Paper>
          <ResizeHandle
            label="Resize folders"
            edge="right"
            width={width}
            min={FOLDERS_MIN_WIDTH}
            max={FOLDERS_MAX_WIDTH}
            measureEdge={measureFolderEdge}
            onResize={(next: number): void =>
              layout.current?.style.setProperty('--folders-width', `${next}px`)
            }
            onCommit={commitWidth}
            onReset={(): void => commitWidth(FOLDERS_MIN_WIDTH)}
          />
        </div>
      )}

      <Stack gap="md" miw={0}>
        {selecting ? (
          <div className={classes.barSlot}>
            <SelectionBar
              count={selection.files.length}
              size={totalSize(selection.files)}
              shown={files.length}
              query={query}
              compact={!wide}
              onClear={clearAndRefocus}
              onSelectAll={selection.selectAll}
              onMove={(): void =>
                setBulk({ action: 'move', files: selection.files, fromSelection: true })
              }
              onDelete={(): void =>
                setBulk({ action: 'delete', files: selection.files, fromSelection: true })
              }
            />
          </div>
        ) : (
          <Group gap="xs" wrap="wrap">
            {!sidebarInline && (
              <Tooltip label="Show folders" disabled={!wide}>
                <Button
                  variant="default"
                  leftSection={
                    wide ? <IconLayoutSidebarLeftExpand size={18} /> : <ViewIcon size={18} />
                  }
                  onClick={(): void => (wide ? setHidden(false) : setDrawerOpen(true))}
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
              ref={filterInput}
              aria-label="Filter by file name"
              placeholder="Filter by file name"
              leftSection={<IconSearch size={16} />}
              value={query}
              onChange={(event: ChangeEvent<HTMLInputElement>): void =>
                setQuery(event.currentTarget.value)
              }
              rightSectionPointerEvents="all"
              rightSection={
                query && (
                  <CloseButton aria-label="Clear filter" onClick={(): void => setQuery('')} />
                )
              }
              style={{ flex: '1 1 150px', maxWidth: 400 }}
            />
            <NativeSelect
              aria-label="Sort"
              data={SORT_OPTIONS}
              value={sort}
              onChange={(event: ChangeEvent<HTMLSelectElement>): void =>
                setSort(event.currentTarget.value as LibrarySort)
              }
            />
            <ActionIcon
              variant="default"
              size="input-sm"
              aria-label="Rescan download folder"
              loading={isFetching}
              onClick={(): void => {
                void refetch()
                void foldersQuery.refetch()
              }}
            >
              <IconRefresh size={18} />
            </ActionIcon>
            {current && linkedPlaylist && (
              <Button
                variant="default"
                leftSection={<IconPlaylistAdd size={18} />}
                loading={checking.has(current.name)}
                onClick={(): void => checkFolder(current.name)}
                style={{ flex: wide ? 'none' : '1 1 auto' }}
              >
                Check for new videos
              </Button>
            )}
            <Box style={{ flex: 1 }} />
            {data && (
              <Text fz="sm" c="var(--app-color-muted)">
                {`${filtering ? `${files.length} of ${allFiles.length}` : allFiles.length} files · ${formatBytes(totalSize(files))}`}
              </Text>
            )}
          </Group>
        )}

        {current && linkedPlaylist && !selecting && (
          <Group gap={6} c="var(--app-color-muted)" fz="sm" mt={-6}>
            <IconFolderPlaylist size={16} color="var(--app-color-accent-icon)" aria-hidden />
            <Text fz="sm" c="var(--app-color-muted)">
              Linked to a YouTube playlist ·
            </Text>
            <Anchor
              href={youtubePlaylistUrl(linkedPlaylist)}
              target="_blank"
              rel="noreferrer"
              fz="sm"
            >
              Open on YouTube <IconExternalLink size={13} style={{ verticalAlign: -1 }} />
            </Anchor>
          </Group>
        )}
        {error && (
          <Text c="var(--app-color-error)" fz="sm">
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
            <Text c="var(--app-color-muted)" ta="center">
              {query
                ? `No files match “${query}”.`
                : current
                  ? current.empty
                    ? `“${folderLabel(current.name)}” is empty. ${
                        linkedPlaylist
                          ? 'Check for new videos to download its playlist, or move'
                          : 'Move'
                      } files here with Move to…${
                        sidebarInline && hasPointer ? ', or by dragging them onto the folder' : ''
                      }.`
                    : `No media files in “${folderLabel(current.name)}”.`
                  : view.kind === 'root'
                    ? 'Every file is in a folder.'
                    : 'No media files in the download folder yet.'}
            </Text>
            {!query && current?.empty && (
              <Group gap="xs" justify="center">
                {linkedPlaylist && (
                  <Button
                    leftSection={<IconPlaylistAdd size={16} />}
                    loading={checking.has(current.name)}
                    onClick={(): void => checkFolder(current.name)}
                  >
                    Check for new videos
                  </Button>
                )}
                <Button
                  variant="outline"
                  color="var(--app-color-error)"
                  leftSection={<IconTrash size={16} />}
                  onClick={(): void => setFolderDialog({ kind: 'delete', folder: current.name })}
                >
                  Delete folder
                </Button>
              </Group>
            )}
          </Stack>
        )}
        <div style={GRID}>
          {files.map((file) => (
            <Tile
              key={`${file.folder}\n${file.name}\n${file.thumbnailUrl}`}
              file={file}
              showFolder={view.kind === 'all'}
              selecting={selecting}
              selected={selection.has(file)}
              preview={range?.keys.has(fileKey(file)) ? range.mode : undefined}
              dragged={dragged?.includes(file)}
              // One drop at a time, so each reports its own outcome.
              draggable={sidebarInline && hasPointer && !moveFiles.isPending}
              onAction={tileAction}
              onSelect={selectFile}
              onHover={hasPointer ? hover : undefined}
              onDragStart={dragStart}
              onDragEnd={(): void => setDragged(null)}
            />
          ))}
        </div>
      </Stack>

      <Drawer
        opened={!wide && drawerOpen}
        onClose={(): void => setDrawerOpen(false)}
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
      {bulk?.action === 'move' && (
        <MoveModal
          files={bulk.files}
          onClose={(): void => setBulk(null)}
          onSuccess={(count: number, folder: string | null): void => {
            if (bulk.fromSelection) clearAndRefocus()
            notifyDone('move', count, folder)
          }}
          onPartialFailure={selection.replace}
        />
      )}
      {bulk?.action === 'delete' && (
        <DeleteModal
          files={bulk.files}
          onClose={(): void => setBulk(null)}
          onSuccess={(count: number): void => {
            if (bulk.fromSelection) clearAndRefocus()
            notifyDone('delete', count, null)
          }}
          onPartialFailure={selection.replace}
        />
      )}
      <div ref={ghost} className={classes.ghost} aria-hidden />
      {folderDialog?.kind === 'new' && (
        <NewFolderModal
          onClose={(): void => setFolderDialog(null)}
          onCreated={(name: string): void => select({ kind: 'folder', name })}
        />
      )}
      {folderDialog?.kind === 'rename' && (
        <RenameFolderModal
          folder={folderDialog.folder}
          onClose={(): void => setFolderDialog(null)}
          onRenamed={(name: string): void => {
            if (view.kind === 'folder' && view.name === folderDialog.folder) {
              select({ kind: 'folder', name }, true)
            }
          }}
        />
      )}
      {folderDialog?.kind === 'link' && (
        <LinkFolderModal
          folder={folderDialog.folder}
          folderFiles={data ? (counts.get(folderDialog.folder) ?? 0) : undefined}
          onClose={(): void => setFolderDialog(null)}
          onLinked={(name: string, playlistTitle: string | null): void => {
            followRename(folderDialog.folder, name)
            notifications.show({
              color: 'teal',
              message: (
                <>
                  “{folderLabel(name)}” is linked to “{playlistTitle ?? 'the playlist'}”.{' '}
                  <Anchor
                    component="button"
                    type="button"
                    fz="sm"
                    onClick={() => checkFolder(name)}
                  >
                    Check for new videos
                  </Anchor>
                </>
              ),
            })
          }}
        />
      )}
      {folderDialog?.kind === 'delete' && (
        <DeleteFolderModal
          folder={folderDialog.folder}
          onClose={(): void => setFolderDialog(null)}
          onDeleted={(): void => {
            if (view.kind === 'folder' && view.name === folderDialog.folder) {
              select({ kind: 'all' }, true)
            }
          }}
        />
      )}
    </Box>
  )
}
