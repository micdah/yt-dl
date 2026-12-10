import { screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { DownloadForm } from './DownloadForm.tsx'

const BUNNY = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const ZOO = 'https://youtu.be/jNQXAC9IVRw'
const BUNNY_NAME = 'Blender - Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film'

function setup(client = createMockClient()) {
  const createJob = vi.spyOn(client, 'createJob')
  renderWithProviders(<DownloadForm />, client)
  return { createJob, user: userEvent.setup() }
}

const urlInput = () => screen.getByLabelText('Video or playlist URL')
const nameInput = () => screen.getByRole('textbox', { name: /file name/i })
const folderInput = () => screen.getByRole('combobox', { name: /^Folder/ })

describe('DownloadForm', () => {
  it('pasting a new URL replaces an edited name with the new suggestion', async () => {
    const { user } = setup()

    await user.click(urlInput())
    await user.paste(BUNNY)
    await waitFor(() => expect(nameInput()).toHaveValue(BUNNY_NAME))

    await user.clear(nameInput())
    await user.type(nameInput(), 'My edit')
    expect(screen.getByText('· edited')).toBeInTheDocument()

    await user.clear(urlInput())
    await user.paste(ZOO)
    await waitFor(() => expect(nameInput()).toHaveValue('jawed - Me at the zoo'))
    expect(screen.queryByText('· edited')).not.toBeInTheDocument()
  })

  it('submits without a custom name when the suggestion is unchanged', async () => {
    const { user, createJob } = setup()

    await user.click(urlInput())
    await user.paste(BUNNY)
    await waitFor(() => expect(nameInput()).toHaveValue(BUNNY_NAME))
    await user.click(screen.getByRole('button', { name: 'Download' }))

    await waitFor(() =>
      expect(createJob).toHaveBeenCalledWith({ url: BUNNY, customName: undefined }),
    )
    await waitFor(() => expect(urlInput()).toHaveValue(''))
  })

  it('submits the edited name as the custom name', async () => {
    const { user, createJob } = setup()

    await user.click(urlInput())
    await user.paste(BUNNY)
    await waitFor(() => expect(nameInput()).toHaveValue(BUNNY_NAME))
    await user.clear(nameInput())
    await user.type(nameInput(), 'Big Buck Bunny 4K')
    await user.click(screen.getByRole('button', { name: 'Download' }))

    await waitFor(() =>
      expect(createJob).toHaveBeenCalledWith({ url: BUNNY, customName: 'Big Buck Bunny 4K' }),
    )
  })

  it('flags a link without a scheme and blocks submitting', async () => {
    const { user } = setup()

    await user.type(urlInput(), 'www.youtube.com/watch?v=x')

    expect(screen.getByText('Enter a full link starting with https://')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled()
  })

  it('says when the video is already in the library and blocks downloading it again', async () => {
    const { user } = setup(createMockClient({ seed: true }))

    await user.click(urlInput())
    await user.paste(BUNNY)

    expect(
      await screen.findByText(
        `Already in your library as “Blender / ${BUNNY_NAME} [aqz-KE-bpKQ].mp4”.`,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled()
  })

  it('offers the whole playlist for a video opened from one', async () => {
    const { user } = setup()

    await user.click(urlInput())
    await user.paste(`${BUNNY}&list=PL1`)
    await user.click(await screen.findByRole('button', { name: 'Load the whole playlist instead' }))

    expect(urlInput()).toHaveValue('https://www.youtube.com/playlist?list=PL1')
    expect(await screen.findByRole('list', { name: 'Videos' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load the whole playlist instead' })).toBeNull()
  })

  it('resets picks when the URL changes to another playlist', async () => {
    const { user } = setup()

    await user.click(urlInput())
    await user.paste('https://www.youtube.com/playlist?list=PL1')
    const first = await screen.findByRole('checkbox', { name: /^Blender Conference talk 01/ })
    await user.click(first)
    expect(first).not.toBeChecked()

    await user.clear(urlInput())
    await user.paste('https://www.youtube.com/playlist?list=PL2')
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: /^Blender Conference talk 01/ })).toBeChecked(),
    )
  })

  describe('folder', () => {
    it('follows the uploader and is left to the server while untouched', async () => {
      const { user, createJob } = setup()

      await user.click(urlInput())
      await user.paste(BUNNY)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender'))
      await user.click(screen.getByRole('button', { name: 'Download' }))

      await waitFor(() =>
        expect(createJob).toHaveBeenCalledWith({
          url: BUNNY,
          customName: undefined,
          folder: undefined,
        }),
      )
    })

    it('is left to the server when Download is pressed before the preview arrives', async () => {
      const { user, createJob } = setup(createMockClient({ probeDelayMs: 60_000 }))

      await user.click(urlInput())
      await user.paste(BUNNY)
      expect(folderInput()).toHaveAttribute('placeholder', "Uploader's folder")
      await user.click(screen.getByRole('button', { name: 'Download' }))

      await waitFor(() =>
        expect(createJob).toHaveBeenCalledWith(expect.objectContaining({ folder: undefined })),
      )
    })

    it('sends an edited folder, and null when cleared', async () => {
      const { user, createJob } = setup()

      await user.click(urlInput())
      await user.paste(BUNNY)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender'))
      await user.clear(folderInput())
      await user.type(folderInput(), 'Shorts')
      expect(screen.getByText('New folder')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Download' }))
      await waitFor(() =>
        expect(createJob).toHaveBeenLastCalledWith(expect.objectContaining({ folder: 'Shorts' })),
      )
      await waitFor(() => expect(urlInput()).toHaveValue(''))

      await user.click(urlInput())
      await user.paste(ZOO)
      await waitFor(() => expect(folderInput()).toHaveValue('jawed'))
      await user.clear(folderInput())
      expect(folderInput()).toHaveAttribute('placeholder', 'No folder')
      await user.click(screen.getByRole('button', { name: 'Download' }))
      await waitFor(() =>
        expect(createJob).toHaveBeenLastCalledWith(expect.objectContaining({ folder: null })),
      )
    })

    it('resets to the new uploader on a URL change, and back on reset', async () => {
      const { user } = setup()

      await user.click(urlInput())
      await user.paste(BUNNY)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender'))
      await user.clear(folderInput())
      await user.type(folderInput(), 'Mine')
      await user.click(screen.getByRole('button', { name: "Reset to the uploader's folder" }))
      expect(folderInput()).toHaveValue('Blender')

      await user.clear(folderInput())
      await user.type(folderInput(), 'Mine')
      await user.clear(urlInput())
      await user.paste(ZOO)
      await waitFor(() => expect(folderInput()).toHaveValue('jawed'))
    })

    it('sends no folder when the field is cleared before the preview arrives', async () => {
      const { user, createJob } = setup(createMockClient({ probeDelayMs: 60_000 }))

      await user.click(urlInput())
      await user.paste(BUNNY)
      await user.type(folderInput(), 'x')
      await user.clear(folderInput())
      expect(folderInput()).toHaveAttribute('placeholder', 'No folder')
      await user.click(screen.getByRole('button', { name: 'Download' }))

      await waitFor(() =>
        expect(createJob).toHaveBeenCalledWith(expect.objectContaining({ folder: null })),
      )
    })

    it('blocks a folder name that is only dots', async () => {
      const { user } = setup()

      await user.click(urlInput())
      await user.paste(BUNNY)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender'))
      await user.clear(folderInput())
      await user.type(folderInput(), '..')
      expect(screen.getByText("The folder name can't be only dots.")).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled()
    })

    it('keeps a folder typed before the preview arrives', async () => {
      const { user } = setup(createMockClient({ probeDelayMs: 300 }))

      await user.click(urlInput())
      await user.paste(BUNNY)
      await user.type(folderInput(), 'Early pick')
      await waitFor(() => expect(nameInput()).toHaveValue(BUNNY_NAME))
      expect(folderInput()).toHaveValue('Early pick')
    })
  })

  describe('playlist-linked folders', () => {
    const NEW_LIST = 'https://www.youtube.com/playlist?list=PLnewList0000001'
    const CONFERENCE = 'https://www.youtube.com/playlist?list=PLblenderConference2026'

    function setupPlaylist() {
      const client = createMockClient({ seed: true })
      const createJobs = vi.spyOn(client, 'createJobs')
      renderWithProviders(<DownloadForm />, client)
      return { createJobs, user: userEvent.setup() }
    }

    const sentFolders = (spy: ReturnType<typeof setupPlaylist>['createJobs']) =>
      new Set(spy.mock.calls[0]?.[0].jobs.map((job) => job.folder))

    it('defaults to a new folder named after the playlist, linked to it', async () => {
      const { user, createJobs } = setupPlaylist()
      await user.click(urlInput())
      await user.paste(NEW_LIST)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender Open Movies'))
      expect(screen.getByText('New folder')).toBeInTheDocument()
      expect(screen.getByText('Linked')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /^Download \d+ videos$/ }))
      await waitFor(() => expect(createJobs).toHaveBeenCalled())
      expect(sentFolders(createJobs)).toEqual(new Set(['Blender Open Movies [PLnewList0000001]']))
    })

    it('links a new name too, but not an existing folder', async () => {
      const { user, createJobs } = setupPlaylist()
      await user.click(urlInput())
      await user.paste(NEW_LIST)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender Open Movies'))

      await user.clear(folderInput())
      await user.type(folderInput(), 'Family')
      expect(screen.queryByText('Linked')).toBeNull()
      expect(screen.getByText(/An existing folder, so it isn’t linked/)).toBeInTheDocument()

      await user.clear(folderInput())
      await user.type(folderInput(), 'Films')
      expect(screen.getByText('Linked')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /^Download \d+ videos$/ }))
      await waitFor(() => expect(createJobs).toHaveBeenCalled())
      expect(sentFolders(createJobs)).toEqual(new Set(['Films [PLnewList0000001]']))
    })

    it('defaults to the folder already linked to the playlist, shown by its label', async () => {
      const { user, createJobs } = setupPlaylist()
      await user.click(urlInput())
      await user.paste(CONFERENCE)
      await waitFor(() => expect(folderInput()).toHaveValue('Blender Conference 2026'))
      expect(screen.getByText('This folder is linked to this playlist.', { exact: false }))
      expect(screen.queryByText('New folder')).toBeNull()

      await user.click(screen.getByRole('button', { name: /^Download \d+ videos?$/ }))
      await waitFor(() => expect(createJobs).toHaveBeenCalled())
      expect(sentFolders(createJobs)).toEqual(
        new Set(['Blender Conference 2026 [PLblenderConference2026]']),
      )
    })
  })
})
