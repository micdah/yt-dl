import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import type { Job } from '../../shared/schemas/index.ts'
import { ApiError } from '../data/client.ts'
import { JobCard } from './JobCard.tsx'

const baseJob: Job = {
  id: 'job-1',
  url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
  customName: null,
  playlistTitle: null,
  videoId: 'eRsGyueVLvQ',
  name: 'Blender - Sintel [eRsGyueVLvQ]',
  fileName: null,
  sourceUrl: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
  state: 'queued',
  progress: null,
  error: null,
  createdAt: '2026-12-09T12:00:00.000Z',
  updatedAt: '2026-12-09T12:00:00.000Z',
  finishedAt: null,
  folder: null,
  folderFromUploader: true,
}

function renderJob(overrides: Partial<Job>, client = createMockClient()) {
  renderWithProviders(<JobCard job={{ ...baseJob, ...overrides }} />, client)
  return client
}

const buttonNames = () =>
  screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)

describe('JobCard', () => {
  it('queued: can be removed from the queue', () => {
    renderJob({ state: 'queued', videoId: null, name: null })
    expect(screen.getByText('Queued')).toBeInTheDocument()
    expect(screen.getByText('youtube.com/watch?v=eRsGyueVLvQ')).toBeInTheDocument()
    expect(buttonNames()).toEqual(['Remove from queue'])
  })

  it('downloading: shows overall progress, speed, time left and part', () => {
    renderJob({
      state: 'downloading',
      progress: {
        percent: 46.2,
        downloadedBytes: 512_000_000,
        totalBytes: 1_100_000_000,
        speedBps: 8_400_000,
        etaSec: 72,
        part: { index: 1, count: 2 },
        postprocessor: null,
      },
    })
    expect(screen.getByText('46%')).toBeInTheDocument()
    expect(screen.getByText('512 MB of 1.1 GB')).toBeInTheDocument()
    expect(screen.getByText('8.4 MB/s')).toBeInTheDocument()
    expect(screen.getByText('1:12 left')).toBeInTheDocument()
    expect(screen.getByText('Part 1 of 2')).toBeInTheDocument()
    expect(buttonNames()).toEqual(['Cancel download'])
  })

  it('downloading with unknown size: no percentage', () => {
    renderJob({
      state: 'downloading',
      progress: {
        percent: null,
        downloadedBytes: 214_000_000,
        totalBytes: null,
        speedBps: null,
        etaSec: null,
        part: null,
        postprocessor: null,
      },
    })
    expect(screen.getByText('214 MB so far')).toBeInTheDocument()
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument()
  })

  it('processing: names the postprocessor step', () => {
    renderJob({
      state: 'processing',
      progress: {
        percent: 100,
        downloadedBytes: 1,
        totalBytes: 1,
        speedBps: null,
        etaSec: null,
        part: null,
        postprocessor: 'Merger',
      },
    })
    expect(screen.getByText('Merging video and audio…')).toBeInTheDocument()
  })

  it('cancelling: offers no actions', () => {
    renderJob({ state: 'cancelling' })
    expect(screen.getByText('Cancelling')).toBeInTheDocument()
    expect(buttonNames()).toEqual([])
  })

  it('done: links to the library and notes a numbered name', () => {
    renderJob({
      state: 'done',
      fileName: 'Blender - Sintel (2) [eRsGyueVLvQ].mp4',
    })
    expect(screen.getByRole('link', { name: 'Show in Library' })).toHaveAttribute(
      'href',
      '#/library/no-folder',
    )
    expect(screen.getByText(/saved with a number/)).toBeInTheDocument()
    expect(buttonNames()).toEqual([])
  })

  it('skipped: says the video was already in the library', () => {
    renderJob({ state: 'skipped', fileName: 'My Sintel [eRsGyueVLvQ].mp4' })
    expect(screen.getByText('Already in library')).toBeInTheDocument()
    expect(screen.getByText(/Not downloaded again/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Show in Library' })).toBeInTheDocument()
    expect(buttonNames()).toEqual([])
  })

  it('queued: says which folder it goes into', () => {
    renderJob({ name: null, videoId: null })
    expect(screen.getByText(/Into the uploader's folder/)).toBeInTheDocument()
    renderJob({ name: null, videoId: null, folder: 'Mix', folderFromUploader: false })
    expect(screen.getByText(/Into “Mix”/)).toBeInTheDocument()
  })

  it('prefixes the title with the folder and links to it in the library', () => {
    renderJob({
      state: 'done',
      folder: 'Blender Studio',
      fileName: 'Blender - Sintel [eRsGyueVLvQ].mp4',
    })
    expect(screen.getByText('Blender Studio /', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Show in Library' })).toHaveAttribute(
      'href',
      '#/library/folder/Blender%20Studio',
    )
  })

  it('shows a playlist-linked folder by its label', () => {
    const folder = 'Blender Open Movies [PLblenderOpenMovies]'
    renderJob({ state: 'queued', folder, folderFromUploader: false })
    expect(screen.getByText(/^Into “Blender Open Movies” ·/)).toBeInTheDocument()
  })

  it('names the playlist a job came from', () => {
    renderJob({ playlistTitle: 'Blender Open Movies' })
    expect(screen.getByText('From playlist “Blender Open Movies”')).toBeInTheDocument()
  })

  it('failed and interrupted: show the reason with Retry and Dismiss', () => {
    renderJob({ state: 'failed', error: 'ERROR: Video unavailable' })
    expect(screen.getByText('ERROR: Video unavailable')).toBeInTheDocument()
    expect(buttonNames()).toEqual(['Retry', 'Dismiss'])
  })

  it('shows why an action was refused', async () => {
    const client = createMockClient()
    vi.spyOn(client, 'cancelJob').mockRejectedValue(
      new ApiError('conflict', 'This download is already finishing.', 409),
    )
    renderJob({ state: 'processing' }, client)

    await userEvent.click(screen.getByRole('button', { name: 'Cancel download' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This download is already finishing.',
    )
  })
})
