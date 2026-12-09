import type {
  CreateJobRequest,
  CreateJobsRequest,
  CreateJobsResponse,
  ErrorCode,
  ErrorResponse,
  Job,
  JobsResponse,
  LibraryFile,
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
  renameFile(name: string, baseName: string): Promise<LibraryFile>
  deleteFile(name: string): Promise<void>
  fileUrl(name: string, options?: { download?: boolean }): string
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
  const file = (name: string) => `/library/${encodeURIComponent(name)}`

  return {
    listJobs: () => request('/jobs'),
    createJob: (body) => post('/jobs', body),
    createJobs: (body) => post('/jobs/batch', body),
    cancelJob: (id) => post(`/jobs/${id}/cancel`),
    retryJob: (id) => post(`/jobs/${id}/retry`),
    dismissJob: (id) => request(`/jobs/${id}`, { method: 'DELETE' }),
    probe: (url, signal) => post('/probe', { url }, signal),
    listLibrary: () => request('/library'),
    renameFile: (name, baseName) =>
      request(file(name), { method: 'PATCH', body: JSON.stringify({ baseName }) }),
    deleteFile: (name) => request(file(name), { method: 'DELETE' }),
    fileUrl: (name, options) =>
      `${baseUrl}${file(name)}/file${options?.download ? '?download=1' : ''}`,
    ytdlpStatus: () => request('/ytdlp'),
    updateYtdlp: () => post('/ytdlp/update'),
  }
}
