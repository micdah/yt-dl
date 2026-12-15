import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { PlaylistEntry, PlaylistProbe } from '../../shared/schemas/index.ts'
import { ApiError } from '../data/client.ts'
import { PlaylistPicker } from './PlaylistPicker.tsx'

// A small batch limit, so the over-the-limit test renders a handful of rows rather than a thousand.
vi.mock('../../shared/constants.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/constants.ts')>()),
  MAX_BATCH_JOBS: 3,
}))

const entry = (videoId: string, extra: Partial<PlaylistEntry> = {}): PlaylistEntry => ({
  videoId,
  url: `https://www.youtube.com/watch?v=${videoId}`,
  title: `Title ${videoId}`,
  uploader: 'Blender',
  durationSec: 90,
  thumbnailUrl: null,
  suggestedName: `Blender - Title ${videoId}`,
  suffix: ` [${videoId}].mp4`,
  suggestedFolder: 'Blender',
  existingFile: null,
  unavailable: null,
  ...extra,
})

const PLAYLIST: PlaylistProbe = {
  kind: 'playlist',
  playlistId: 'PL1',
  title: 'My list',
  uploader: 'Blender',
  linkable: false,
  suggestedFolder: 'Blender',
  entries: [
    entry('aaa'),
    entry('bbb', { existingFile: { folder: 'Archive', name: 'Mine [bbb].mp4' } }),
    entry('ccc'),
    entry('mmm', { title: 'Members stream', unavailable: 'Members only' }),
  ],
}

function setup() {
  const client = createMockClient()
  const createJobs = vi.spyOn(client, 'createJobs')
  const onQueued = vi.fn()
  renderWithProviders(
    <PlaylistPicker
      playlist={PLAYLIST}
      folder="Blender"
      folderText="Blender"
      folderChoice={{ kind: 'existing', name: 'Blender', playlistId: null }}
      onQueued={onQueued}
    />,
    client,
  )
  return { createJobs, onQueued, user: userEvent.setup() }
}

const checkbox = (name: string) => screen.getByRole('checkbox', { name })
const downloadButton = () => screen.getByRole('button', { name: /^Download/ })

describe('PlaylistPicker', () => {
  it('ticks every new video and disables those in the library or unavailable', () => {
    setup()
    expect(checkbox('Select all new (2)')).toBeChecked()
    expect(checkbox('Title aaa')).toBeChecked()
    expect(checkbox('Title ccc')).toBeChecked()
    expect(checkbox('Title bbb')).not.toBeChecked()
    expect(checkbox('Title bbb')).toBeDisabled()
    expect(checkbox('Members stream')).toBeDisabled()
    expect(screen.getByText('In library as “Archive / Mine [bbb].mp4”')).toBeInTheDocument()
    expect(screen.getByText('Members only')).toBeInTheDocument()
    expect(downloadButton()).toHaveTextContent('Download 2 videos')
  })

  it('selects all or none, with the count following the ticks', async () => {
    const { user } = setup()
    await user.click(checkbox('Title aaa'))
    expect(downloadButton()).toHaveTextContent('Download 1 video')
    expect(checkbox('Select all new (2)')).toHaveAttribute('data-indeterminate', 'true')

    await user.click(checkbox('Select all new (2)'))
    expect(downloadButton()).toHaveTextContent('Download 2 videos')
    await user.click(checkbox('Select all new (2)'))
    expect(downloadButton()).toHaveTextContent('Download 0 videos')
    expect(downloadButton()).toBeDisabled()
  })

  it('queues the ticked videos in order, sending only changed names', async () => {
    const { user, createJobs, onQueued } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title ccc' }),
    )
    const input = screen.getByRole('textbox', { name: 'File name for Title ccc' })
    expect(input).toHaveValue('Blender - Title ccc')
    await user.clear(input)
    await user.type(input, 'Third one')
    expect(within(screen.getByRole('list', { name: 'Videos' })).getByText('· edited')).toBeVisible()

    await user.click(downloadButton())

    await waitFor(() =>
      expect(createJobs).toHaveBeenCalledWith({
        playlistTitle: 'My list',
        jobs: [
          { url: 'https://www.youtube.com/watch?v=aaa', customName: undefined, folder: 'Blender' },
          {
            url: 'https://www.youtube.com/watch?v=ccc',
            customName: 'Third one',
            folder: 'Blender',
          },
        ],
      }),
    )
    await waitFor(() => expect(onQueued).toHaveBeenCalled())
  })

  it('resets an edited name to the suggestion', async () => {
    const { user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title aaa' }),
    )
    const input = screen.getByRole('textbox', { name: 'File name for Title aaa' })
    await user.type(input, ' extra')
    await user.click(screen.getByRole('button', { name: 'Reset to suggested name' }))
    expect(input).toHaveValue('Blender - Title aaa')
    expect(screen.queryByText('· edited')).toBeNull()
  })

  it('blocks a name that is only dots, on its row', async () => {
    const { user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title aaa' }),
    )
    const input = screen.getByRole('textbox', { name: 'File name for Title aaa' })
    await user.clear(input)
    await user.type(input, '..')
    expect(screen.getByText("The file name can't be only dots.")).toBeInTheDocument()
    expect(downloadButton()).toBeDisabled()
  })

  it('names the video when the server rejects one in the batch', async () => {
    const { user, createJobs } = setup()
    createJobs.mockRejectedValue(new ApiError('invalid_name', 'Video 2: Bad name.', 400))
    await user.click(downloadButton())
    expect(await screen.findByText('“Title ccc”: Bad name.')).toBeInTheDocument()
  })

  it('starts with one batch ticked when a list has more new videos than fit', async () => {
    const big: PlaylistProbe = {
      ...PLAYLIST,
      entries: Array.from({ length: MAX_BATCH_JOBS + 2 }, (_, index) => entry(`v${index}`)),
    }
    const user = userEvent.setup()
    renderWithProviders(
      <PlaylistPicker
        playlist={big}
        folder={null}
        folderText=""
        folderChoice={{ kind: 'root' }}
        onQueued={() => {}}
      />,
      createMockClient(),
    )
    const selectAll = checkbox(`Select the first ${MAX_BATCH_JOBS} new (of ${MAX_BATCH_JOBS + 2})`)
    expect(selectAll).toBeChecked()
    expect(downloadButton()).toHaveTextContent(`Download ${MAX_BATCH_JOBS} videos`)

    await user.click(checkbox(`Title v${MAX_BATCH_JOBS}`))
    expect(screen.getByText(`Pick at most ${MAX_BATCH_JOBS} videos at a time.`)).toBeInTheDocument()
    expect(downloadButton()).toBeDisabled()
  })

  it('sends each video to the batch folder unless its row picks another', async () => {
    const { user, createJobs } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title ccc' }),
    )
    const folder = screen.getByRole('combobox', { name: 'Folder for Title ccc' })
    expect(folder).toHaveValue('Blender')
    await user.clear(folder)
    await user.type(folder, 'Shorts')
    expect(within(screen.getByRole('list', { name: 'Videos' })).getByText('· edited')).toBeVisible()
    expect(screen.getByText('New folder')).toBeInTheDocument()

    await user.click(downloadButton())
    await waitFor(() =>
      expect(createJobs).toHaveBeenCalledWith(
        expect.objectContaining({
          jobs: [
            expect.objectContaining({
              url: 'https://www.youtube.com/watch?v=aaa',
              folder: 'Blender',
            }),
            expect.objectContaining({
              url: 'https://www.youtube.com/watch?v=ccc',
              folder: 'Shorts',
            }),
          ],
        }),
      ),
    )
  })

  it('blocks a row folder that is only dots', async () => {
    const { user } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title aaa' }),
    )
    const folder = screen.getByRole('combobox', { name: 'Folder for Title aaa' })
    await user.clear(folder)
    await user.type(folder, '...')
    expect(screen.getByText("The folder name can't be only dots.")).toBeInTheDocument()
    expect(downloadButton()).toBeDisabled()
  })

  it('puts a row back in the batch folder, and an empty folder means none', async () => {
    const { user, createJobs } = setup()
    await user.click(
      screen.getByRole('button', { name: 'Edit folder and file name for Title aaa' }),
    )
    const folder = screen.getByRole('combobox', { name: 'Folder for Title aaa' })
    await user.clear(folder)
    await user.click(screen.getByRole('button', { name: "Use the playlist's folder" }))
    expect(folder).toHaveValue('Blender')
    await user.clear(folder)

    await user.click(downloadButton())
    await waitFor(() =>
      expect(createJobs).toHaveBeenCalledWith(
        expect.objectContaining({
          jobs: [
            expect.objectContaining({ folder: null }),
            expect.objectContaining({ folder: 'Blender' }),
          ],
        }),
      ),
    )
  })
})
