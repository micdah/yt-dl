// The mock stands in for the server in UI tests and `npm run dev:mock`, so it must answer what
// the contract's schemas allow (ADR 0015).
import { describe, expect, it } from 'vitest'
import {
  CheckFolderResponse,
  CreateJobsResponse,
  FoldersResponse,
  Job,
  JobsResponse,
  LibraryFile,
  LibraryFolder,
  LibraryResponse,
  LogsResponse,
  ProbeResponse,
  YtdlpStatus,
} from '../../src/shared/schemas/index.ts'
import { createMockClient } from './mockClient.ts'
import { expectSchema } from './schemas.ts'

describe('the mock client answers within the contract', () => {
  it('for jobs', async () => {
    const client = createMockClient({ seed: true })
    const { jobs } = expectSchema(JobsResponse, await client.listJobs())
    expectSchema(Job, await client.createJob({ url: 'https://youtu.be/eRsGyueVLvQ', folder: null }))
    expectSchema(
      CreateJobsResponse,
      await client.createJobs({
        playlistTitle: 'Blender Open Movies',
        jobs: [{ url: 'https://youtu.be/R6MlUcmOul8', customName: 'Tears' }],
      }),
    )
    const failed = jobs.find((job) => job.state === 'failed')
    if (!failed) throw new Error('The seed has a failed job.')
    expectSchema(Job, await client.retryJob(failed.id))
    expectSchema(JobsResponse, await client.listJobs())
  })

  it('for probes', async () => {
    const client = createMockClient({ seed: true })
    expectSchema(ProbeResponse, await client.probe('https://youtu.be/aqz-KE-bpKQ'))
    expectSchema(
      ProbeResponse,
      await client.probe('https://www.youtube.com/playlist?list=PLblenderConference2026'),
    )
  })

  it('for the library and folders', async () => {
    const client = createMockClient({ seed: true })
    const { files } = expectSchema(LibraryResponse, await client.listLibrary())
    const [first, second] = files
    if (!first || !second) throw new Error('The seed has files.')
    expectSchema(LibraryFile, await client.renameFile(first, 'Renamed'))
    expectSchema(LibraryFile, await client.moveFile(second, 'Moved'))

    const { folders } = expectSchema(FoldersResponse, await client.listFolders())
    expectSchema(LibraryFolder, await client.createFolder('Music'))
    expectSchema(LibraryFolder, await client.renameFolder('Music', 'Songs'))
    const linked = folders.find((folder) => folder.name.endsWith(' [PLblenderConference2026]'))
    if (!linked) throw new Error('The seed has a linked folder.')
    const check = expectSchema(CheckFolderResponse, await client.checkFolder(linked.name))
    expect(check.entries.map((entry) => entry.videoId)).toEqual(['Kc0nf26Geo3', 'Kc0nf26Lgt4'])
    expect((await client.listJobs()).jobs.some((job) => job.folder === linked.name)).toBe(false)
  })

  it('for yt-dlp', async () => {
    const client = createMockClient({ seed: true })
    expectSchema(YtdlpStatus, await client.ytdlpStatus())
    expectSchema(YtdlpStatus, await client.updateYtdlp())
  })

  it('for the server log', async () => {
    const client = createMockClient({ seed: true })
    const latest = expectSchema(LogsResponse, await client.logs({ minLevel: 'debug', limit: 3 }))
    expectSchema(LogsResponse, await client.logs({ before: latest.older ?? undefined }))
    await client.probe('https://youtu.be/aqz-KE-bpKQ')
    const polled = expectSchema(LogsResponse, await client.logs({ after: latest.newer }))
    expect(polled.entries.map((entry) => entry.msg)).toEqual([
      'POST /api/probe',
      expect.stringMatching(/^POST \/api\/probe -> 200 in \d+ ms$/),
    ])
  })
})
