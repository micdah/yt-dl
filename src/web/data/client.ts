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
  ProbeResponse,
  YtdlpStatus,
} from '../../shared/api.ts'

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

// Relative, so the app works under any path prefix behind a reverse proxy (ADR 0004).
export function createHttpClient(baseUrl = 'api'): ApiClient {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as ErrorResponse | null
      throw new ApiError(
        body?.error?.code ?? 'internal',
        body?.error?.message ?? `Request failed (${response.status})`,
        response.status,
      )
    }
    return (response.status === 204 ? undefined : await response.json()) as T
  }

  const post = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    request<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  const send = <T>(method: string, path: string, body: unknown) =>
    request<T>(path, { method, body: JSON.stringify(body) })
  // The folder is a query parameter: a proxy that strips a path prefix may decode "%2F" (ADR 0015).
  const file = ({ folder, name }: FileRef, rest = '', query = new URLSearchParams()) => {
    if (folder !== null) query.set('folder', folder)
    const search = query.toString().replaceAll('+', '%20')
    return `/library/${encodeURIComponent(name)}${rest}${search ? `?${search}` : ''}`
  }
  const folderPath = (folder: string) => `/folders/${encodeURIComponent(folder)}`

  return {
    listJobs: () => request('/jobs'),
    createJob: (body) => post('/jobs', body),
    createJobs: (body) => post('/jobs/batch', body),
    cancelJob: (id) => post(`/jobs/${id}/cancel`),
    retryJob: (id) => post(`/jobs/${id}/retry`),
    dismissJob: (id) => request(`/jobs/${id}`, { method: 'DELETE' }),
    probe: (url, signal) => post('/probe', { url }, signal),
    listLibrary: () => request('/library'),
    renameFile: (ref, baseName) => send('PATCH', file(ref), { baseName }),
    moveFile: (ref, folder) => send('POST', file(ref, '/move'), { folder }),
    deleteFile: (ref) => request(file(ref), { method: 'DELETE' }),
    fileUrl: (ref, options) =>
      `${baseUrl}${file(ref, '/file', new URLSearchParams(options?.download ? { download: '1' } : {}))}`,
    listFolders: () => request('/folders'),
    createFolder: (name) => send('POST', '/folders', { name }),
    renameFolder: (folder, name) => send('PATCH', folderPath(folder), { name }),
    deleteFolder: (folder) => request(folderPath(folder), { method: 'DELETE' }),
    checkFolder: (folder) => post(`${folderPath(folder)}/check`),
    ytdlpStatus: () => request('/ytdlp'),
    updateYtdlp: () => post('/ytdlp/update'),
  }
}
