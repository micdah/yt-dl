import { screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { DownloadForm } from './DownloadForm.tsx'

const BUNNY = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const ZOO = 'https://youtu.be/jNQXAC9IVRw'
const BUNNY_NAME = 'Blender - Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film'

function setup() {
  const client = createMockClient()
  const createJob = vi.spyOn(client, 'createJob')
  renderWithProviders(<DownloadForm />, client)
  return { createJob, user: userEvent.setup() }
}

const urlInput = () => screen.getByLabelText('Video URL')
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
})
