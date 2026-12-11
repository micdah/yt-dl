import { type ClientResponse, hc, type parseResponse } from 'hono/client'
import type { ApiType } from '../../server/http/app.ts'
import type {
  CheckFolderResponse,
  CreateJobRequest,
  CreateJobsRequest,
  CreateJobsResponse,
  ErrorCode,
  ErrorResponse,
  FileRef,
  FoldersResponse,
  Job,
  JobsResponse,
  LibraryFile,
  LibraryFolder,
  LibraryResponse,
  LogsQuery,
  LogsResponse,
  ProbeResponse,
  YtdlpStatus,
} from '../../shared/schemas/index.ts'

export interface ApiClient {
  listJobs(): Promise<JobsResponse>
  createJob(request: CreateJobRequest): Promise<Job>
  createJobs(request: CreateJobsRequest): Promise<CreateJobsResponse>
  cancelJob(id: string): Promise<void>
  retryJob(id: string): Promise<Job>
  dismissJob(id: string): Promise<void>
  probe(url: string, signal?: AbortSignal): Promise<ProbeResponse>
  listLibrary(): Promise<LibraryResponse>
  renameFile(file: FileRef, baseName: string): Promise<LibraryFile>
  moveFile(file: FileRef, folder: string | null): Promise<LibraryFile>
  deleteFile(file: FileRef): Promise<void>
  fileUrl(file: FileRef, options?: { download?: boolean }): string
  listFolders(): Promise<FoldersResponse>
  createFolder(name: string): Promise<LibraryFolder>
  renameFolder(folder: string, name: string): Promise<LibraryFolder>
  deleteFolder(folder: string): Promise<void>
  checkFolder(folder: string): Promise<CheckFolderResponse>
  ytdlpStatus(): Promise<YtdlpStatus>
  updateYtdlp(): Promise<YtdlpStatus>
  logs(query: LogsQuery): Promise<LogsResponse>
}

export class ApiError extends Error {
  readonly code: ErrorCode
  readonly status: number

  constructor(code: ErrorCode, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** The typed response body for a successful call, as `parseResponse` would infer it. */
type Body<T extends ClientResponse<unknown>> = Awaited<ReturnType<typeof parseResponse<T>>>

async function unwrap<T extends ClientResponse<unknown>>(call: Promise<T>): Promise<Body<T>> {
  const response = await call
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ErrorResponse | null
    throw new ApiError(
      body?.error?.code ?? 'internal',
      body?.error?.message ?? `Request failed (${response.status})`,
      response.status,
    )
  }
  return (response.status === 204 ? undefined : await response.json()) as Body<T>
}

// hc puts path params into the URL as given and encodes queries with `+` for spaces. The folder
// is a query parameter and must use %20: a proxy that strips a path prefix may decode it (docs/design/api.md, Paths).
const encodeQuerySpaces: typeof fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const url = String(input)
  const queryStart = url.indexOf('?')
  const fixed =
    queryStart === -1
      ? url
      : url.slice(0, queryStart) + url.slice(queryStart).replaceAll('+', '%20')
  return fetch(fixed, init)
}

// Relative, so the app works under any path prefix behind a reverse proxy (ADR 0004).
export function createHttpClient(baseUrl = 'api'): ApiClient {
  const api = hc<ApiType>(baseUrl, { fetch: encodeQuerySpaces })
  const file = (ref: FileRef): { param: { name: string }; query: { folder?: string } } => ({
    param: { name: encodeURIComponent(ref.name) },
    query: ref.folder === null ? {} : { folder: ref.folder },
  })
  const folder = (name: string): { param: { folder: string } } => ({
    param: { folder: encodeURIComponent(name) },
  })
  const job = (id: string): { param: { id: string } } => ({ param: { id: encodeURIComponent(id) } })
  const fileUrl = ({ folder, name }: FileRef, download: boolean): string => {
    const query = new URLSearchParams(download ? { download: '1' } : {})
    if (folder !== null) query.set('folder', folder)
    const search = query.toString().replaceAll('+', '%20')
    return `${baseUrl}/library/${encodeURIComponent(name)}/file${search ? `?${search}` : ''}`
  }

  return {
    listJobs: () => unwrap(api.jobs.$get()),
    createJob: (json: CreateJobRequest) => unwrap(api.jobs.$post({ json })),
    createJobs: (json: CreateJobsRequest) => unwrap(api.jobs.batch.$post({ json })),
    cancelJob: async (id: string) => {
      await unwrap(api.jobs[':id'].cancel.$post(job(id)))
    },
    retryJob: (id: string) => unwrap(api.jobs[':id'].retry.$post(job(id))),
    dismissJob: async (id: string) => {
      await unwrap(api.jobs[':id'].$delete(job(id)))
    },
    probe: (url: string, signal?: AbortSignal) =>
      unwrap(api.probe.$post({ json: { url } }, { init: { signal } })),
    listLibrary: () => unwrap(api.library.$get()),
    renameFile: (ref: FileRef, baseName: string) =>
      unwrap(api.library[':name'].$patch({ ...file(ref), json: { baseName } })),
    moveFile: (ref: FileRef, target: string | null) =>
      unwrap(api.library[':name'].move.$post({ ...file(ref), json: { folder: target } })),
    deleteFile: async (ref: FileRef) => {
      await unwrap(api.library[':name'].$delete(file(ref)))
    },
    fileUrl: (ref: FileRef, options?: { download?: boolean }) =>
      fileUrl(ref, options?.download ?? false),
    listFolders: () => unwrap(api.folders.$get()),
    createFolder: (name: string) => unwrap(api.folders.$post({ json: { name } })),
    renameFolder: (from: string, name: string) =>
      unwrap(api.folders[':folder'].$patch({ ...folder(from), json: { name } })),
    deleteFolder: async (name: string) => {
      await unwrap(api.folders[':folder'].$delete(folder(name)))
    },
    checkFolder: (name: string) => unwrap(api.folders[':folder'].check.$post(folder(name))),
    ytdlpStatus: () => unwrap(api.ytdlp.$get()),
    updateYtdlp: () => unwrap(api.ytdlp.update.$post()),
    logs: (query: LogsQuery) => unwrap(api.logs.$get({ query })),
  }
}
