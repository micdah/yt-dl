import { notifications } from '@mantine/notifications'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { ApiError } from '../data/client.ts'
import { LibraryPage } from './LibraryPage.tsx'

const SINTEL = 'Blender - Sintel [eRsGyueVLvQ].mp4'

/** Sets whether the screen is wide enough for the folder column, and whether it has a mouse. */
function setWide(wide: boolean, hover = true) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches:
          (wide && query.includes('min-width: 48em')) || (hover && query.includes('hover: hover')),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )
}

beforeEach(() => {
  window.location.hash = '#/library'
  localStorage.clear()
  setWide(true)
})
afterEach(() => {
  vi.restoreAllMocks()
  notifications.clean()
})

async function setup() {
  const client = createMockClient({ seed: true })
  renderWithProviders(<LibraryPage />, client)
  await screen.findByRole('article', { name: SINTEL })
  return { client, user: userEvent.setup() }
}

const tileNames = () =>
  screen.getAllByRole('article').map((tile) => tile.getAttribute('aria-label'))

async function openAction(user: ReturnType<typeof userEvent.setup>, file: string, item: string) {
  const tile = screen.getByRole('article', { name: file })
  await user.click(within(tile).getByRole('button', { name: /^Actions for/ }))
  await user.click(await screen.findByRole('menuitem', { name: item }))
}

describe('LibraryPage', () => {
  it('sorts by name, case-insensitively, by default', async () => {
    await setup()
    const names = tileNames()
    expect(names[0]).toBe(
      'Blender - Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film [aqz-KE-bpKQ].mp4',
    )
    expect(names.at(-1)).toBe('Old clip.avi')
  })

  it('remembers the chosen sort', async () => {
    const { user } = await setup()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'name-desc')
    expect(localStorage.getItem('yt-dl.library.sort')).toBe('name-desc')
  })

  it('applies a remembered sort', async () => {
    localStorage.setItem('yt-dl.library.sort', 'name-desc')
    await setup()
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveValue('name-desc')
    expect(tileNames()[0]).toBe('Old clip.avi')
  })

  it('falls back to name ascending for an unknown remembered sort', async () => {
    localStorage.setItem('yt-dl.library.sort', 'size')
    await setup()
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveValue('name-asc')
    expect(tileNames().at(-1)).toBe('Old clip.avi')
  })

  it('sorts newest first by upload date, falling back to the Added date', async () => {
    const { user } = await setup()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'newest')
    const names = tileNames()
    // Uploaded in October 2026, then files without an upload date, added in 2025.
    expect(names.slice(0, 4)).toEqual([
      'Blender - Grease Pencil in production [Kc0nf26Grs2].mp4',
      'Blender - Blender Conference 2026 keynote [Kc0nf26Key1].mp4',
      'Holiday 2025.mkv',
      'Interview recording.mp3',
    ])
    expect(names.at(-1)).toBe('jawed - Me at the zoo [jNQXAC9IVRw].mp4')
  })

  it('filters by name and clears the filter', async () => {
    const { user } = await setup()
    expect(screen.getByText('12 files · 11.1 GB')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Filter by file name'), 'zoo')
    expect(tileNames()).toEqual(['jawed - Me at the zoo [jNQXAC9IVRw].mp4'])
    expect(screen.getByText('1 of 12 files · 953 MB')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filter' }))
    expect(tileNames()).toHaveLength(12)
    expect(screen.getByText('12 files · 11.1 GB')).toBeInTheDocument()
  })

  it('renames a file, keeping the protected suffix', async () => {
    const { user } = await setup()

    await openAction(user, SINTEL, 'Rename…')
    const input = await screen.findByLabelText('New name')
    await user.clear(input)
    await user.type(input, 'Sintel')
    await user.click(screen.getByRole('button', { name: 'Rename' }))

    expect(
      await screen.findByRole('article', { name: 'Sintel [eRsGyueVLvQ].mp4' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: SINTEL })).not.toBeInTheDocument()
  })

  it("shows the server's message when the new name is taken", async () => {
    const { client, user } = await setup()
    vi.spyOn(client, 'renameFile').mockRejectedValue(
      new ApiError('conflict', 'A file named "Sintel [eRsGyueVLvQ].mp4" already exists.', 409),
    )

    await openAction(user, SINTEL, 'Rename…')
    const input = await screen.findByLabelText('New name')
    await user.clear(input)
    await user.type(input, 'Sintel')
    await user.click(screen.getByRole('button', { name: 'Rename' }))

    expect(
      await screen.findByText('A file named "Sintel [eRsGyueVLvQ].mp4" already exists.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('New name')).toBeInTheDocument()
  })

  it('deletes a file after confirmation', async () => {
    const { user } = await setup()

    await openAction(user, SINTEL, 'Delete…')
    const dialog = await screen.findByRole('dialog', { name: 'Delete file?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() =>
      expect(screen.queryByRole('article', { name: SINTEL })).not.toBeInTheDocument(),
    )
    expect(tileNames()).toHaveLength(11)
  })

  it('shows resolution and codecs on tiles, and the extension when a file has no details', async () => {
    await setup()
    const bunny = screen.getByRole('article', { name: /Big Buck Bunny/ })
    expect(within(bunny).getByText('4K')).toBeInTheDocument()
    expect(within(bunny).getByText(/^AV1 · Opus · /)).toBeInTheDocument()

    const old = screen.getByRole('article', { name: 'Old clip.avi' })
    expect(within(old).getByText(/^AVI · /)).toBeInTheDocument()
  })

  it('shows the title on the card and opens the player from its play button', async () => {
    const { user } = await setup()
    const sintel = screen.getByRole('article', { name: SINTEL })
    expect(within(sintel).getByText('Blender - Sintel')).toBeInTheDocument()

    const play = within(sintel).getByRole('button', { name: 'Play Blender - Sintel' })
    expect(play).toHaveAttribute('title', 'Blender - Sintel')
    await user.click(play)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('opens the player paused, with summary chips and collapsed details', async () => {
    const { user } = await setup()

    await openAction(user, SINTEL, 'Play')
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelector('video')).not.toHaveAttribute('autoplay')
    expect(within(dialog).getByText('1080p')).toBeInTheDocument()
    expect(within(dialog).getByText('Opus · Stereo')).toBeInTheDocument()

    const toggle = within(dialog).getByRole('button', { name: 'Show all details' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(within(dialog).getByRole('button', { name: 'Hide details' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    // Collapse reveals its content through React's Activity, which can settle after the click.
    const video = await within(dialog).findByRole('region', { name: 'Video' })
    expect(within(video).getByText('1920 × 1080')).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'Audio' })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'File' })).toBeInTheDocument()
  })

  it('shows the upload date, else the Added date, with a tooltip saying which', async () => {
    const { user } = await setup()

    await openAction(user, SINTEL, 'Play')
    // ICU spells September "Sep" or "Sept" depending on its version.
    // The details line comes before the collapsed details list, which also has the date.
    const [date] = within(await screen.findByRole('dialog')).getAllByText(/^27 Sept? 2010$/)
    await user.hover(date as HTMLElement)
    expect(await screen.findByText(/^Uploaded 27 Sept? 2010$/)).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await openAction(user, 'Old clip.avi', 'Play')
    // Added is a moment, shown in the local zone: noon UTC on 3 Jan is 4 Jan east of UTC+12.
    await user.hover(within(await screen.findByRole('dialog')).getByText(/^[34] Jan 2019$/))
    expect(await screen.findByText(/^Added [34] Jan 2019$/)).toBeInTheDocument()
  })

  it("opens the player from the card's date, which sits above the play button", async () => {
    const { user } = await setup()
    await user.click(
      within(screen.getByRole('article', { name: SINTEL })).getByText(/^27 Sept? 2010$/),
    )
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('shows no chips or details toggle for a file without details', async () => {
    const { user } = await setup()

    await openAction(user, 'Old clip.avi', 'Play')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/^AVI · /)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Show all details' })).toBeNull()
  })

  describe('folders', () => {
    const folders = () => screen.getByRole('navigation', { name: 'Folders' })
    const row = (name: RegExp) => within(folders()).getByRole('button', { name })

    it('lists All folders, No folder, then folders A–Z with counts', async () => {
      await setup()
      const names = within(folders())
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((text) => text && /\d$/.test(text))
      expect(names).toEqual([
        'All folders12',
        'No folder3',
        'Blender5',
        'Blender Conference 20262',
        'Blender Studio1',
        'Family1',
        'Watch later0',
      ])
      expect(row(/^All folders/)).toHaveAttribute('aria-current', 'true')
    })

    it('shows each card’s folder on its thumbnail in All folders only', async () => {
      const { user } = await setup()
      const sintel = () => screen.getByRole('article', { name: SINTEL })
      expect(within(sintel()).getByText('Blender')).toBeInTheDocument()
      expect(
        within(screen.getByRole('article', { name: 'Old clip.avi' })).queryByText('Blender'),
      ).toBeNull()

      await user.click(row(/^Blender5/))
      expect(within(sintel()).queryByText('Blender')).toBeNull()
    })

    it('filters by folder and keeps the folder in the URL', async () => {
      const { user } = await setup()
      await user.click(row(/^Blender5/))
      expect(tileNames()).toHaveLength(5)
      expect(window.location.hash).toBe('#/library/folder/Blender')
      expect(screen.getByText(/^5 of 12 files · /)).toBeInTheDocument()

      await user.click(row(/^No folder/))
      expect(tileNames()).toEqual([
        'Interview recording.mp3',
        'jawed - Me at the zoo [jNQXAC9IVRw].mp4',
        'Old clip.avi',
      ])
      expect(window.location.hash).toBe('#/library/no-folder')
    })

    it('opens the folder named in the URL', async () => {
      window.location.hash = '#/library/folder/Blender%20Studio'
      renderWithProviders(<LibraryPage />, createMockClient({ seed: true }))
      expect(await screen.findByRole('article', { name: /Sprite Fright/ })).toBeInTheDocument()
      await waitFor(() => expect(tileNames()).toHaveLength(1))
    })

    it('falls back to all files when the folder in the URL does not exist', async () => {
      window.location.hash = '#/library/folder/Gone'
      renderWithProviders(<LibraryPage />, createMockClient({ seed: true }))
      await waitFor(() => expect(window.location.hash).toBe('#/library'))
      await waitFor(() => expect(tileNames()).toHaveLength(12))
    })

    it('moves a file into a new folder', async () => {
      const { user } = await setup()
      await openAction(user, SINTEL, 'Move to folder…')
      const dialog = await screen.findByRole('dialog', { name: 'Move to folder' })
      const input = within(dialog).getByRole('combobox', { name: /^Folder/ })
      expect(input).toHaveValue('Blender')
      await user.clear(input)
      await user.type(input, 'Shorts')
      expect(within(dialog).getByText('New folder')).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Move' }))

      await waitFor(() => expect(row(/^Shorts1/)).toBeInTheDocument())
      expect(
        within(screen.getByRole('article', { name: SINTEL })).getByText('Shorts'),
      ).toBeVisible()
    })

    it('creates, renames and deletes a folder, following it in the URL', async () => {
      const { user } = await setup()
      await user.click(within(folders()).getByRole('button', { name: 'New folder' }))
      await user.type(await screen.findByLabelText('Folder name'), 'Music')
      await user.click(screen.getByRole('button', { name: 'Create' }))
      await waitFor(() => expect(window.location.hash).toBe('#/library/folder/Music'))
      expect(await screen.findByText(/“Music” is empty/)).toBeInTheDocument()

      await user.click(within(folders()).getByRole('button', { name: 'Actions for folder Music' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Rename folder…' }))
      const name = await screen.findByLabelText('New name')
      await user.clear(name)
      await user.type(name, 'Songs')
      await user.click(screen.getByRole('button', { name: 'Rename' }))
      await waitFor(() => expect(window.location.hash).toBe('#/library/folder/Songs'))

      await user.click(screen.getByRole('button', { name: 'Delete folder' }))
      const dialog = await screen.findByRole('dialog', { name: 'Delete folder?' })
      await user.click(within(dialog).getByRole('button', { name: 'Delete folder' }))
      await waitFor(() => expect(window.location.hash).toBe('#/library'))
      expect(within(folders()).queryByRole('button', { name: /^Songs/ })).toBeNull()
    })

    it('explains why a folder with files can’t be deleted', async () => {
      const { user } = await setup()
      await user.click(
        within(folders()).getByRole('button', { name: 'Actions for folder Blender' }),
      )
      const item = await screen.findByRole('menuitem', { name: /Delete folder/ })
      expect(item).toBeDisabled()
      expect(screen.getByRole('menu')).toHaveTextContent('Only empty folders can be deleted')
    })

    it('hides the column and brings it back, remembering the choice', async () => {
      const { user } = await setup()
      await user.click(screen.getByRole('button', { name: 'Hide folders' }))
      expect(screen.queryByRole('navigation', { name: 'Folders' })).toBeNull()
      expect(localStorage.getItem('yt-dl.library.foldersHidden')).toBe('1')

      await user.click(screen.getByRole('button', { name: 'Folders: All folders' }))
      expect(folders()).toBeInTheDocument()
    })

    describe('column width', () => {
      const handle = () => screen.getByRole('separator', { name: 'Resize folders' })
      const columnWidth = () =>
        folders()
          .closest<HTMLElement>('[style*="--folders-width"]')
          ?.style.getPropertyValue('--folders-width')
      const savedWidth = () => localStorage.getItem('yt-dl.library.foldersWidth')
      const pointer = { pointerId: 1, isPrimary: true }
      const press = (init = {}) =>
        fireEvent.pointerDown(handle(), { ...pointer, button: 0, clientX: 500, ...init })
      const moveBy = (dx: number, init = {}) =>
        fireEvent.pointerMove(handle(), { ...pointer, clientX: 500 + dx, ...init })
      const release = () => fireEvent.pointerUp(handle(), pointer)
      const selectStartPrevented = () =>
        !document.dispatchEvent(new Event('selectstart', { cancelable: true }))

      it('starts at 240 px', async () => {
        await setup()
        expect(columnWidth()).toBe('240px')
      })

      it.each([
        ['300', '300px'],
        ['abc', '240px'],
        ['100', '240px'],
        ['900', '360px'],
      ])('reads a remembered %s as %s', async (stored, expected) => {
        localStorage.setItem('yt-dl.library.foldersWidth', stored)
        await setup()
        expect(columnWidth()).toBe(expected)
      })

      it('resizes by dragging its edge and remembers the width', async () => {
        await setup()
        press()
        moveBy(60)
        expect(columnWidth()).toBe('300px')
        expect(savedWidth()).toBeNull()
        release()
        expect(columnWidth()).toBe('300px')
        expect(savedWidth()).toBe('300')
      })

      it('stops at 240 and 360 px when dragged past them', async () => {
        await setup()
        press()
        moveBy(500)
        expect(columnWidth()).toBe('360px')
        moveBy(-500)
        expect(columnWidth()).toBe('240px')
        moveBy(500)
        release()
        expect(savedWidth()).toBe('360')
      })

      it('remembers the width when the drag is cancelled', async () => {
        await setup()
        press()
        moveBy(60)
        fireEvent.pointerCancel(handle(), pointer)
        expect(document.documentElement).not.toHaveAttribute('data-resizing')
        expect(savedWidth()).toBe('300')
      })

      it('ignores other buttons and a second pointer', async () => {
        await setup()
        press({ button: 2 })
        expect(document.documentElement).not.toHaveAttribute('data-resizing')

        press()
        press({ pointerId: 2, isPrimary: false, clientX: 100 })
        moveBy(-400, { pointerId: 2 })
        expect(columnWidth()).toBe('240px')
        moveBy(40)
        expect(columnWidth()).toBe('280px')
        fireEvent.pointerUp(handle(), { pointerId: 2, isPrimary: false })
        expect(document.documentElement).toHaveAttribute('data-resizing')
        release()
        expect(document.documentElement).not.toHaveAttribute('data-resizing')
        expect(selectStartPrevented()).toBe(false)
      })

      it('cleans up and remembers the width when the column goes away mid-drag', async () => {
        await setup()
        press()
        moveBy(40)
        fireEvent.click(screen.getByRole('button', { name: 'Hide folders' }))
        expect(screen.queryByRole('separator', { name: 'Resize folders' })).toBeNull()
        expect(document.documentElement).not.toHaveAttribute('data-resizing')
        expect(selectStartPrevented()).toBe(false)
        expect(savedWidth()).toBe('280')
      })

      it('selects no text while dragging', async () => {
        await setup()
        press()
        expect(document.documentElement).toHaveAttribute('data-resizing')
        expect(selectStartPrevented()).toBe(true)
        release()
        expect(document.documentElement).not.toHaveAttribute('data-resizing')
        expect(selectStartPrevented()).toBe(false)
      })

      it('resets to 240 px on double-click', async () => {
        localStorage.setItem('yt-dl.library.foldersWidth', '320')
        await setup()
        fireEvent.doubleClick(handle())
        expect(columnWidth()).toBe('240px')
        expect(savedWidth()).toBe('240')
      })

      it('keeps the width when the column is hidden and shown again', async () => {
        localStorage.setItem('yt-dl.library.foldersWidth', '320')
        const { user } = await setup()
        await user.click(screen.getByRole('button', { name: 'Hide folders' }))
        await user.click(screen.getByRole('button', { name: 'Folders: All folders' }))
        expect(columnWidth()).toBe('320px')
      })

      it('has no resize handle in the narrow-screen drawer', async () => {
        setWide(false)
        const { user } = await setup()
        await user.click(screen.getByRole('button', { name: 'Folders: All folders' }))
        await screen.findByRole('navigation', { name: 'Folders' })
        expect(screen.queryByRole('separator', { name: 'Resize folders' })).toBeNull()
      })
    })

    it('opens the folders in a drawer on a narrow screen', async () => {
      setWide(false)
      const { user } = await setup()
      expect(screen.queryByRole('navigation', { name: 'Folders' })).toBeNull()

      await user.click(screen.getByRole('button', { name: 'Folders: All folders' }))
      await user.click(row(/^Family1/))
      await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Folders' })).toBeNull())
      expect(screen.getByRole('button', { name: 'Folders: Family' })).toBeInTheDocument()
      expect(tileNames()).toEqual(['Holiday 2025.mkv'])
    })
  })

  describe('selection', () => {
    const TEARS = 'Blender - Tears of Steel [R6MlUcmOul8].mp4'
    const HOLIDAY = 'Holiday 2025.mkv'
    const tile = (name: string) => screen.getByRole('article', { name })
    const checkbox = (name: string) => within(tile(name)).getByRole('button', { name: /^Select / })
    /** The card-wide button, which plays or, while selecting, toggles. */
    const card = (name: string) => within(tile(name)).getByTitle(/./)
    const bar = () => screen.getByRole('toolbar', { name: 'Selection' })
    const folderRow = (name: RegExp) =>
      within(screen.getByRole('navigation', { name: 'Folders' })).getByRole('button', { name })

    function dataTransfer() {
      return { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' }
    }

    function touch(element: Element, type: 'pointerdown' | 'pointerup') {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerType: 'touch', clientX: 10, clientY: 10 })
      fireEvent(element, event)
    }

    it('selects with the checkbox and swaps the toolbar for the selection bar', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))

      expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
      expect(screen.queryByLabelText('Filter by file name')).toBeNull()
      expect(checkbox(SINTEL)).toHaveAttribute('aria-pressed', 'true')

      // While selecting, a click on a card selects it instead of playing.
      await user.click(card(TEARS))
      expect(within(bar()).getByText('2 selected')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull()

      // The date sits above the card-wide button and passes its click on.
      await user.click(within(tile(SINTEL)).getByText(/^27 Sept? 2010$/))
      expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('selects a range with Shift-click and toggles one with Ctrl-click', async () => {
      const { user } = await setup()
      const names = tileNames() as string[]
      await user.click(checkbox(names[0] as string))
      await user.keyboard('{Shift>}')
      await user.click(card(names[3] as string))
      await user.keyboard('{/Shift}')
      expect(within(bar()).getByText('4 selected')).toBeInTheDocument()

      await user.keyboard('{Control>}')
      await user.click(card(names[1] as string))
      await user.keyboard('{/Control}')
      expect(within(bar()).getByText('3 selected')).toBeInTheDocument()
      expect(checkbox(names[1] as string)).toHaveAttribute('aria-pressed', 'false')
    })

    it('selects only the filtered files with Select all, showing the filter', async () => {
      const { user } = await setup()
      await user.type(screen.getByLabelText('Filter by file name'), 'blender')
      await user.click(checkbox(SINTEL))

      expect(within(bar()).getByText('“blender”')).toBeInTheDocument()
      await user.click(within(bar()).getByRole('button', { name: 'Select all 8' }))
      expect(within(bar()).getByText('8 selected')).toBeInTheDocument()
      expect(within(bar()).getByText('All 8 shown')).toBeInTheDocument()
    })

    it('clears the selection with Escape, the clear button and a folder change', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
      expect(screen.getByLabelText('Filter by file name')).toBeInTheDocument()

      await user.click(checkbox(SINTEL))
      await user.click(within(bar()).getByRole('button', { name: 'Clear selection' }))
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()

      await user.click(checkbox(SINTEL))
      await user.click(folderRow(/^Blender5/))
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
    })

    it('selects every shown file with Ctrl+A and opens Delete with the Delete key', async () => {
      const { user } = await setup()
      await user.keyboard('{Control>}a{/Control}')
      expect(within(bar()).getByText('12 selected')).toBeInTheDocument()

      await user.keyboard('{Delete}')
      expect(await screen.findByRole('dialog', { name: 'Delete 12 files?' })).toBeInTheDocument()
    })

    it('starts selecting from the card menu', async () => {
      const { user } = await setup()
      await openAction(user, SINTEL, 'Select')
      expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
    })

    it('moves the selected files into a new folder', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(HOLIDAY))
      await user.click(within(bar()).getByRole('button', { name: 'Move to…' }))

      const dialog = await screen.findByRole('dialog', { name: 'Move 2 files' })
      expect(within(dialog).getByText('From “Blender” (1) and “Family” (1).')).toBeInTheDocument()
      await user.type(within(dialog).getByRole('combobox', { name: /^Folder/ }), 'Shorts')
      expect(
        within(dialog).getByText('2 files will move to the new folder “Shorts”.'),
      ).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Move 2 files' }))

      expect(await screen.findByText('Moved 2 files to “Shorts”.')).toBeInTheDocument()
      expect(folderRow(/^Shorts2/)).toBeInTheDocument()
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
    })

    it('counts only the files a move changes', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(TEARS))
      await user.click(checkbox(HOLIDAY))
      await user.click(within(bar()).getByRole('button', { name: 'Move to…' }))

      const dialog = await screen.findByRole('dialog', { name: 'Move 3 files' })
      await user.type(within(dialog).getByRole('combobox', { name: /^Folder/ }), 'blender')
      expect(
        within(dialog).getByText(
          '1 file will move to “Blender”. 2 are already there and stay put.',
        ),
      ).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'Move' })).toBeEnabled()
    })

    it('deletes the selected files after confirmation', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(TEARS))
      await user.click(within(bar()).getByRole('button', { name: 'Delete…' }))

      const dialog = await screen.findByRole('dialog', { name: 'Delete 2 files?' })
      expect(within(dialog).getByText(SINTEL)).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Delete 2 files' }))

      expect(await screen.findByText('Deleted 2 files.')).toBeInTheDocument()
      expect(tileNames()).toHaveLength(10)
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
    })

    it('keeps the files that failed selected and says why', async () => {
      const { client, user } = await setup()
      const move = client.moveFile.bind(client)
      vi.spyOn(client, 'moveFile').mockImplementation((file, folder) =>
        file.name === SINTEL
          ? Promise.reject(new ApiError('conflict', '“Family” already has that name.', 409))
          : move(file, folder),
      )
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(TEARS))
      await user.click(within(bar()).getByRole('button', { name: 'Move to…' }))
      const dialog = await screen.findByRole('dialog', { name: 'Move 2 files' })
      const input = within(dialog).getByRole('combobox', { name: /^Folder/ })
      expect(input).toHaveValue('Blender')
      await user.clear(input)
      await user.type(input, 'Family')
      await user.click(within(dialog).getByRole('button', { name: 'Move 2 files' }))

      const result = await screen.findByRole('dialog', { name: 'Moved 1 of 2 files' })
      expect(within(result).getByText('“Family” already has that name.')).toBeInTheDocument()
      await user.click(within(result).getByRole('button', { name: 'Close' }))
      expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
      expect(checkbox(SINTEL)).toHaveAttribute('aria-pressed', 'true')
    })

    it('drags the selection onto a folder', async () => {
      const { user } = await setup()
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(TEARS))

      const transfer = dataTransfer()
      fireEvent.dragStart(tile(SINTEL), { dataTransfer: transfer })
      expect(transfer.setDragImage).toHaveBeenCalled()
      expect(await screen.findByText('Drop on a folder')).toBeInTheDocument()
      fireEvent.dragOver(folderRow(/^Family1/), { dataTransfer: transfer })
      expect(within(folderRow(/^Family/)).getByText('Move here')).toBeInTheDocument()
      fireEvent.drop(folderRow(/^Family/), { dataTransfer: transfer })
      fireEvent.dragEnd(tile(SINTEL), { dataTransfer: transfer })

      expect(await screen.findByText('Moved 2 files to “Family”.')).toBeInTheDocument()
      await waitFor(() => expect(folderRow(/^Family3/)).toBeInTheDocument())
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
    })

    it('drags an unselected card on its own, but not into its own folder', async () => {
      await setup()
      const transfer = dataTransfer()
      fireEvent.dragStart(tile(SINTEL), { dataTransfer: transfer })
      await screen.findByText('Drop on a folder')
      fireEvent.dragOver(folderRow(/^Blender5/), { dataTransfer: transfer })
      expect(within(folderRow(/^Blender5/)).queryByText('Move here')).toBeNull()

      fireEvent.dragOver(folderRow(/^No folder/), { dataTransfer: transfer })
      fireEvent.drop(folderRow(/^No folder/), { dataTransfer: transfer })
      expect(await screen.findByText('Moved 1 file out of any folder.')).toBeInTheDocument()
    })

    it('leaves the selection alone when a card dragged on its own fails to move', async () => {
      const { client, user } = await setup()
      vi.spyOn(client, 'moveFile').mockRejectedValue(
        new ApiError('conflict', '“Family” already has that name.', 409),
      )
      await user.click(checkbox(TEARS))

      const transfer = dataTransfer()
      fireEvent.dragStart(tile(SINTEL), { dataTransfer: transfer })
      await screen.findByText('Drop on a folder')
      fireEvent.dragOver(folderRow(/^Family1/), { dataTransfer: transfer })
      fireEvent.drop(folderRow(/^Family/), { dataTransfer: transfer })

      expect(
        await screen.findByText(
          'Moved 0 of 1 file to “Family”. 1 wasn’t moved. “Family” already has that name.',
        ),
      ).toBeInTheDocument()
      expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
      expect(checkbox(TEARS)).toHaveAttribute('aria-pressed', 'true')
      expect(checkbox(SINTEL)).toHaveAttribute('aria-pressed', 'false')
    })

    it('offers another folder for the files a move couldn’t handle', async () => {
      const { client, user } = await setup()
      const move = client.moveFile.bind(client)
      vi.spyOn(client, 'moveFile').mockImplementation((file, folder) =>
        file.name === SINTEL && folder === 'Family'
          ? Promise.reject(new ApiError('conflict', '“Family” already has that name.', 409))
          : move(file, folder),
      )
      await user.click(checkbox(SINTEL))
      await user.click(checkbox(TEARS))
      await user.click(within(bar()).getByRole('button', { name: 'Move to…' }))
      const dialog = await screen.findByRole('dialog', { name: 'Move 2 files' })
      const input = within(dialog).getByRole('combobox', { name: /^Folder/ })
      expect(input).toHaveValue('Blender')
      await user.clear(input)
      await user.type(input, 'Family')
      await user.click(within(dialog).getByRole('button', { name: 'Move 2 files' }))

      const result = await screen.findByRole('dialog', { name: 'Moved 1 of 2 files' })
      await user.click(within(result).getByRole('button', { name: 'Pick another folder' }))
      const retry = await screen.findByRole('dialog', { name: 'Move to folder' })
      await user.type(within(retry).getByRole('combobox', { name: /^Folder/ }), 'Shorts')
      await user.click(within(retry).getByRole('button', { name: 'Move' }))

      expect(await screen.findByText('Moved 1 file to “Shorts”.')).toBeInTheDocument()
      expect(screen.queryByRole('toolbar', { name: 'Selection' })).toBeNull()
      expect(screen.getByLabelText('Filter by file name')).toHaveFocus()
    })

    it('drags with a trackpad but not with a finger on a device that has both', async () => {
      await setup()
      touch(card(SINTEL), 'pointerdown')
      touch(card(SINTEL), 'pointerup')
      expect(fireEvent.dragStart(tile(SINTEL), { dataTransfer: dataTransfer() })).toBe(false)
      expect(screen.queryByText('Drop on a folder')).toBeNull()

      const mouse = new Event('pointerdown', { bubbles: true })
      Object.assign(mouse, { pointerType: 'mouse' })
      fireEvent(card(SINTEL), mouse)
      fireEvent.dragStart(tile(SINTEL), { dataTransfer: dataTransfer() })
      expect(await screen.findByText('Drop on a folder')).toBeInTheDocument()
    })

    it('doesn’t offer dragging without a mouse', async () => {
      setWide(true, false)
      await setup()
      expect(tile(SINTEL)).toHaveAttribute('draggable', 'false')
    })

    it('starts selecting with a long-press on touch, then selects a range', async () => {
      setWide(false, false)
      await setup()
      const names = tileNames() as string[]
      touch(card(names[0] as string), 'pointerdown')
      expect(await screen.findByText('1 selected')).toBeInTheDocument()
      touch(card(names[0] as string), 'pointerup')
      // The click that ends the long-press doesn't toggle the card back.
      fireEvent.click(card(names[0] as string))
      expect(screen.getByText('1 selected')).toBeInTheDocument()

      touch(card(names[2] as string), 'pointerdown')
      expect(await screen.findByText('3 selected')).toBeInTheDocument()
    })
  })

  describe('playlist-linked folders', () => {
    const LINKED = 'Blender Conference 2026 [PLblenderConference2026]'
    const folders = () => screen.getByRole('navigation', { name: 'Folders' })
    const row = (name: RegExp) => within(folders()).getByRole('button', { name })
    const menuOf = async (user: ReturnType<typeof userEvent.setup>, label: string) =>
      user.click(within(folders()).getByRole('button', { name: `Actions for folder ${label}` }))

    it('shows a linked folder by its label and lists its new videos before queueing them', async () => {
      const { user, client } = await setup()
      const checkFolder = vi.spyOn(client, 'checkFolder')
      const createJobs = vi.spyOn(client, 'createJobs')
      await user.click(row(/^Blender Conference 20262/))
      expect(window.location.hash).toBe(`#/library/folder/${encodeURIComponent(LINKED)}`)
      expect(screen.getByText('Linked to a YouTube playlist ·')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Check all playlists' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Check for new videos' }))
      const dialog = await screen.findByRole('dialog', {
        name: 'New videos for “Blender Conference 2026”',
      })
      expect(checkFolder).toHaveBeenCalledWith(LINKED)
      const download = await within(dialog).findByRole('button', { name: 'Download 2 videos' })
      expect(createJobs).not.toHaveBeenCalled()
      await user.click(download)
      expect(
        await screen.findByText(/^Queued 2 new videos into “Blender Conference 2026”\./),
      ).toBeInTheDocument()
      expect(createJobs).toHaveBeenCalledWith({
        playlistTitle: 'Blender Conference 2026',
        jobs: [
          expect.objectContaining({ folder: LINKED }),
          expect.objectContaining({ folder: LINKED }),
        ],
      })

      await menuOf(user, 'Blender Conference 2026 (linked to a playlist)')
      await user.click(await screen.findByRole('menuitem', { name: 'Check for new videos' }))
      const again = await screen.findByRole('dialog', {
        name: 'New videos for “Blender Conference 2026”',
      })
      expect(
        await within(again).findByText('No new videos for “Blender Conference 2026”'),
      ).toBeInTheDocument()
      expect(
        within(again).getByText('2 videos from an earlier check are still downloading.'),
      ).toBeInTheDocument()
      await user.click(within(again).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('checks every linked folder from All folders', async () => {
      const { user, client } = await setup()
      await client.createFolder('Open Movies [PLblenderOpenMovies]')
      await user.click(screen.getByRole('button', { name: 'Rescan download folder' }))
      await user.click(await screen.findByRole('button', { name: 'Check all playlists' }))
      const dialog = await screen.findByRole('dialog', { name: 'New videos in linked folders' })
      expect(
        await within(dialog).findByText(/^2 playlists checked · \d+ new videos in 2 folders$/),
      ).toBeInTheDocument()
      expect(
        within(dialog).getByRole('checkbox', { name: 'Select all new in Open Movies' }),
      ).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: /^Download \d+ videos$/ })).toBeEnabled()
    })

    it('unlinks a folder, with an undo, unless its label is taken', async () => {
      const { user, client } = await setup()
      await menuOf(user, 'Blender Conference 2026 (linked to a playlist)')
      await user.click(await screen.findByRole('menuitem', { name: 'Unlink from playlist' }))
      expect(await screen.findByText(/is no longer linked to its playlist/)).toBeInTheDocument()
      await waitFor(async () =>
        expect((await client.listFolders()).folders.map((f) => f.name)).toContain(
          'Blender Conference 2026',
        ),
      )

      await user.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(async () =>
        expect((await client.listFolders()).folders.map((f) => f.name)).toContain(LINKED),
      )

      await client.createFolder('Blender Conference 2026')
      await user.click(screen.getByRole('button', { name: 'Rescan download folder' }))
      await waitFor(() => expect(row(/^Blender Conference 20260/)).toBeInTheDocument())
      await menuOf(user, 'Blender Conference 2026 (linked to a playlist)')
      expect(await screen.findByRole('menuitem', { name: 'Unlink from playlist' })).toBeDisabled()
      expect(screen.getByText(/Another folder is called “Blender Conference 2026”/)).toBeVisible()
    })

    it('shows a folder that already holds most of the playlist without a warning', async () => {
      const { user } = await setup()
      await menuOf(user, 'Blender')
      await user.click(await screen.findByRole('menuitem', { name: 'Link to playlist…' }))
      const dialog = await screen.findByRole('dialog', { name: 'Link “Blender” to a playlist' })
      await user.type(
        within(dialog).getByLabelText(/YouTube playlist link/),
        'https://www.youtube.com/playlist?list=PLblenderOpenMovies',
      )

      expect(
        await within(dialog).findByText('“Blender” has 5 files, all 5 from this playlist.'),
      ).toBeInTheDocument()
      expect(within(dialog).getByText('“Blender Studio” 1')).toBeInTheDocument()
      expect(
        within(dialog).getByText(
          'The folder keeps its name. Check for new videos then lists the 7 to download into this folder. The 1 in another folder is skipped and stays where it is.',
        ),
      ).toBeInTheDocument()
      expect(within(dialog).queryByText('This may be the wrong folder')).not.toBeInTheDocument()
    })

    it('links a plain folder to a playlist, refusing one linked elsewhere', async () => {
      const { user, client } = await setup()
      await menuOf(user, 'Family')
      await user.click(await screen.findByRole('menuitem', { name: 'Link to playlist…' }))
      const dialog = await screen.findByRole('dialog', { name: 'Link “Family” to a playlist' })
      const input = within(dialog).getByLabelText(/YouTube playlist link/)

      await user.type(input, 'https://www.youtube.com/playlist?list=PLblenderConference2026')
      expect(
        await within(dialog).findByText(
          'This playlist is already linked to “Blender Conference 2026”.',
        ),
      ).toBeInTheDocument()

      await user.clear(input)
      await user.type(input, 'https://www.youtube.com/playlist?list=PLblenderOpenMovies')
      expect(await within(dialog).findByText('Blender Open Movies')).toBeInTheDocument()
      expect(within(dialog).getByText('“Blender” 5 · “Blender Studio” 1')).toBeInTheDocument()
      expect(
        within(dialog).getByText('“Family” has 1 file, none from this playlist.'),
      ).toBeInTheDocument()
      expect(within(dialog).getByText('This may be the wrong folder')).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Link folder' }))

      expect(
        await screen.findByText(/“Family” is linked to “Blender Open Movies”/),
      ).toBeInTheDocument()
      expect((await client.listFolders()).folders.map((f) => f.name)).toContain(
        'Family [PLblenderOpenMovies]',
      )
    })
  })
})
