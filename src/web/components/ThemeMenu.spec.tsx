import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import { ThemeMenu } from './ThemeMenu.tsx'

const STORAGE_KEY = 'mantine-color-scheme-value'

function setDeviceDark(dark: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: dark && query.includes('prefers-color-scheme: dark'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  )
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-mantine-color-scheme')
})

afterEach(() => vi.restoreAllMocks())

describe('ThemeMenu', () => {
  it('starts on System and follows the device', async () => {
    setDeviceDark(true)
    const user = userEvent.setup()
    renderWithProviders(<ThemeMenu />, createMockClient())

    await user.click(screen.getByRole('button', { name: 'Theme: System' }))

    expect(screen.getByRole('menuitem', { name: /System/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByText('· dark')).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'dark')
  })

  it('applies and remembers an explicit choice', async () => {
    setDeviceDark(false)
    const user = userEvent.setup()
    renderWithProviders(<ThemeMenu />, createMockClient())

    await user.click(screen.getByRole('button', { name: 'Theme: System' }))
    await user.click(screen.getByRole('menuitem', { name: 'Dark' }))

    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'dark')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark')
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument()
  })

  it('starts on the stored choice', () => {
    setDeviceDark(true)
    localStorage.setItem(STORAGE_KEY, 'light')
    renderWithProviders(<ThemeMenu />, createMockClient())

    expect(screen.getByRole('button', { name: 'Theme: Light' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'light')
  })
})
