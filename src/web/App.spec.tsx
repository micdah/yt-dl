import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockClient } from '../../test/support/mockClient.ts'
import { renderWithProviders } from '../../test/support/render.tsx'
import type { YtdlpStatus } from '../shared/schemas/index.ts'
import { App } from './App.tsx'

function renderWithYtdlp(status: Partial<YtdlpStatus>) {
  const client = createMockClient()
  renderWithProviders(<App />, {
    ...client,
    ytdlpStatus: async () => ({ ...(await client.ytdlpStatus()), ...status }),
  })
}

// The header renders a desktop and a compact (mobile) variant.
describe('yt-dlp update button', () => {
  it('names the newer release when one is available', async () => {
    renderWithYtdlp({ latestVersion: '2027.01.15', updateAvailable: true })
    expect(await screen.findByRole('button', { name: 'Update to 2027.01.15' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument()
  })

  it('shows "Up to date" instead of the button when there is no newer release', async () => {
    renderWithYtdlp({ latestVersion: '2026.12.06', updateAvailable: false })
    expect(await screen.findAllByText('Up to date')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
  })

  it('still offers the update when the latest release is unknown', async () => {
    renderWithYtdlp({ latestVersion: null, updateAvailable: null })
    expect(await screen.findByRole('button', { name: 'Update yt-dlp' })).toBeVisible()
  })
})
