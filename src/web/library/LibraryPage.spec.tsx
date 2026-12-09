import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { ApiError } from '../data/client.ts'
import { LibraryPage } from './LibraryPage.tsx'

const SINTEL = 'Blender - Sintel [eRsGyueVLvQ].mp4'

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

  it('filters by name and clears the filter', async () => {
    const { user } = await setup()
    expect(screen.getByText('10 files · 9.8 GB')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Filter by file name'), 'zoo')
    expect(tileNames()).toEqual(['jawed - Me at the zoo [jNQXAC9IVRw].mp4'])
    expect(screen.getByText('1 of 10 files · 953 MB')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filter' }))
    expect(tileNames()).toHaveLength(10)
    expect(screen.getByText('10 files · 9.8 GB')).toBeInTheDocument()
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
      new ApiError('conflict', 'A file named “Sintel [eRsGyueVLvQ].mp4” already exists.', 409),
    )

    await openAction(user, SINTEL, 'Rename…')
    const input = await screen.findByLabelText('New name')
    await user.clear(input)
    await user.type(input, 'Sintel')
    await user.click(screen.getByRole('button', { name: 'Rename' }))

    expect(
      await screen.findByText('A file named “Sintel [eRsGyueVLvQ].mp4” already exists.'),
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
    expect(tileNames()).toHaveLength(9)
  })
})
