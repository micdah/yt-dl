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
      await screen.findByText(`Already in your library as “${BUNNY_NAME} [aqz-KE-bpKQ].mp4”.`),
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
})
