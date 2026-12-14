import { notifications } from '@mantine/notifications'
import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import type { CheckFolderResponse, PlaylistEntry } from '../../shared/schemas/index.ts'
import { ApiError } from '../data/client.ts'
import { CheckPlaylistsModal } from './CheckModal.tsx'

// A small batch limit, so the over-the-limit cases render a handful of rows.
vi.mock('../../shared/constants.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/constants.ts')>()),
  MAX_BATCH_JOBS: 3,
}))

const A = 'Shorts [PLshortsBlender01]'
const B = 'Talks [PLtalksBlender002]'

const entry = (videoId: string): PlaylistEntry => ({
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
})

const preview = (
  title: string,
  entries: PlaylistEntry[],
  extra: Partial<CheckFolderResponse> = {},
): CheckFolderResponse => ({
  playlistId: 'PL1',
  title,
  uploader: 'Blender',
  entries,
  inLibrary: 3,
  pending: 0,
  unavailable: 0,
  ...extra,
})

function setup(
  folders: string[],
  answers: Record<string, () => Promise<CheckFolderResponse>>,
  all = folders.length > 1,
) {
  const client = createMockClient()
  const checkFolder = vi
    .spyOn(client, 'checkFolder')
    .mockImplementation((folder: string) =>
      (answers[folder] as () => Promise<CheckFolderResponse>)(),
    )
  const createJobs = vi.spyOn(client, 'createJobs')
  const onClose = vi.fn()
  renderWithProviders(<CheckPlaylistsModal folders={folders} all={all} onClose={onClose} />, client)
  return { user: userEvent.setup(), createJobs, onClose, checkFolder }
}

afterEach(() => notifications.clean())

describe('CheckPlaylistsModal, one folder', () => {
  it('lists the new videos ticked, and queues the picks with their edits', async () => {
    const { user, createJobs, onClose } = setup([A], {
      [A]: async () => preview('Blender Shorts', [entry('a'), entry('b')]),
    })
    const dialog = await screen.findByRole('dialog', { name: 'New videos for “Shorts”' })
    expect(await within(dialog).findByText('2 new · 3 already in library')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Title a' })).toBeChecked()

    await user.click(within(dialog).getByRole('checkbox', { name: 'Title b' }))
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit folder and file name for Title a' }),
    )
    const name = within(dialog).getByRole('textbox', { name: 'File name for Title a' })
    await user.clear(name)
    await user.type(name, '..')
    expect(within(dialog).getByRole('button', { name: 'Download 1 video' })).toBeDisabled()
    await user.clear(name)
    await user.type(name, 'Mine')

    await user.click(within(dialog).getByRole('button', { name: 'Download 1 video' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(createJobs).toHaveBeenCalledWith({
      playlistTitle: 'Blender Shorts',
      jobs: [{ url: 'https://www.youtube.com/watch?v=a', customName: 'Mine', folder: A }],
    })
    expect(await screen.findByText(/^Queued 1 new video into “Shorts”\./)).toBeInTheDocument()
  })

  it('says when there is nothing new', async () => {
    setup([A], { [A]: async () => preview('Blender Shorts', [], { pending: 2 }) })
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('No new videos for “Shorts”')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /^Download/ })).not.toBeInTheDocument()
  })

  it('shows the check loading, then that the folder is up to date', async () => {
    const check = Promise.withResolvers<CheckFolderResponse>()
    setup([A], { [A]: () => check.promise })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Checking the playlist…')).toBeInTheDocument()
    check.resolve(preview('Blender Shorts', []))
    expect(await within(dialog).findByText('“Shorts” is up to date')).toBeInTheDocument()
    expect(
      within(dialog).getByText('Every video in the playlist is in the library.'),
    ).toBeInTheDocument()
  })

  it('ticks one batch and says the rest wait for a later check', async () => {
    const { user, createJobs, onClose } = setup([A], {
      [A]: async () => preview('Blender Shorts', ['a', 'b', 'c', 'd', 'e'].map(entry)),
    })
    const dialog = await screen.findByRole('dialog')
    expect(
      await within(dialog).findByRole('checkbox', { name: 'Select the first 3 new (of 5)' }),
    ).toBeChecked()
    expect(
      within(dialog).getByText(/Check again when these are done to get the other 2\./),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Title d' })).not.toBeChecked()

    await user.click(within(dialog).getByRole('checkbox', { name: 'Title d' }))
    expect(
      within(dialog).getByText('Pick at most 3 videos per playlist at a time.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Download 4 videos' })).toBeDisabled()

    await user.click(within(dialog).getByRole('checkbox', { name: 'Title d' }))
    await user.click(within(dialog).getByRole('button', { name: 'Download 3 videos' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(createJobs).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByText(
        /^Queued 3 new videos into “Shorts”\. 2 more are waiting: check again when these are done\./,
      ),
    ).toBeInTheDocument()
  })

  it('shows a failed check with Retry', async () => {
    let fail = true
    const { user } = setup([A], {
      [A]: async () => {
        if (fail) throw new ApiError('probe_failed', 'ERROR: playlist gone', 502)
        return preview('Blender Shorts', [entry('a')])
      },
    })
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('ERROR: playlist gone')).toBeInTheDocument()
    fail = false
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(
      await within(dialog).findByRole('button', { name: 'Download 1 video' }),
    ).toBeInTheDocument()
  })
})

describe('CheckPlaylistsModal, several folders', () => {
  it('ticks a shared video once, waits for every check, and queues a batch per playlist', async () => {
    const talks = Promise.withResolvers<CheckFolderResponse>()
    const { user, createJobs, onClose } = setup([A, B], {
      [A]: async () => preview('Blender Shorts', [entry('a'), entry('shared')]),
      [B]: () => talks.promise,
    })
    const dialog = await screen.findByRole('dialog', { name: 'New videos in linked folders' })
    expect(
      await within(dialog).findByText('Checking 2 playlists · 1 of 2 done'),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Download 2 videos' })).toBeDisabled()

    talks.resolve(preview('Blender Talks', [entry('shared'), entry('t')]))
    expect(
      await within(dialog).findByText('2 playlists checked · 3 new videos in 2 folders'),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('Also new in “Shorts”: it downloads there')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Download 3 videos' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(createJobs.mock.calls.map(([request]) => request)).toEqual([
      {
        playlistTitle: 'Blender Shorts',
        jobs: [
          expect.objectContaining({ url: entry('a').url, folder: A }),
          expect.objectContaining({ url: entry('shared').url, folder: A }),
        ],
      },
      { playlistTitle: 'Blender Talks', jobs: [expect.objectContaining({ folder: B })] },
    ])
    expect(await screen.findByText(/^Queued 3 new videos into 2 folders\./)).toBeInTheDocument()
  })

  it('shows a section even for a single linked folder', async () => {
    setup([A], { [A]: async () => preview('Blender Shorts', [entry('a')]) }, true)
    const dialog = await screen.findByRole('dialog', { name: 'New videos in linked folders' })
    expect(
      await within(dialog).findByText('1 playlist checked · 1 new video in 1 folder'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('checkbox', { name: 'Select all new in Shorts' }),
    ).toBeInTheDocument()
  })

  it('frees a shared video when it is unticked in the first folder', async () => {
    const { user } = setup([A, B], {
      [A]: async () => preview('Blender Shorts', [entry('shared')]),
      [B]: async () => preview('Blender Talks', [entry('shared')]),
    })
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('Also new in “Shorts”: it downloads there')
    const [first, second] = within(dialog).getAllByRole('checkbox', { name: 'Title shared' })
    expect(second).toBeDisabled()
    await user.click(first as HTMLElement)
    expect(second).toBeEnabled()
    expect(second).not.toBeChecked()
  })

  it('leaves out a playlist that couldn’t be checked', async () => {
    const { user, createJobs } = setup([A, B], {
      [A]: async () => preview('Blender Shorts', [entry('a')]),
      [B]: async () => {
        throw new ApiError('probe_failed', 'ERROR: playlist gone', 502)
      },
    })
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('ERROR: playlist gone')).toBeInTheDocument()
    expect(
      within(dialog).getByText('“Talks” couldn’t be checked and is left out.'),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Download 1 video' }))
    await waitFor(() => expect(createJobs).toHaveBeenCalledTimes(1))
  })

  it('keeps the dialog open when a batch fails, without queueing the others twice', async () => {
    const { user, createJobs, onClose } = setup([A, B], {
      [A]: async () => preview('Blender Shorts', [entry('a')]),
      [B]: async () => preview('Blender Talks', [entry('t')]),
    })
    createJobs
      .mockImplementationOnce(async () => ({ jobs: [] }))
      .mockImplementationOnce(() =>
        Promise.reject(new ApiError('invalid_name', 'Video 1: Bad name.', 400)),
      )
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: 'Download 2 videos' }))
    expect(await within(dialog).findByText('“Talks”: “Title t”: Bad name.')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(within(dialog).getByText('Queued')).toBeInTheDocument()
    expect(await screen.findByText(/^Queued 1 new video into “Shorts”\./)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Download 1 video' }))
    await waitFor(() => expect(createJobs).toHaveBeenCalledTimes(3))
    expect(createJobs.mock.calls[2]?.[0]).toMatchObject({ playlistTitle: 'Blender Talks' })
  })
})
