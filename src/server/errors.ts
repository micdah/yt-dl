import type { ErrorCode } from '../shared/schemas/index.ts'

/** Every HTTP status an error response can have. */
export type ErrorStatus = 400 | 404 | 409 | 422 | 500

export const ERROR_STATUS: Readonly<Record<ErrorCode, ErrorStatus>> = {
  invalid_request: 400,
  invalid_url: 400,
  invalid_name: 400,
  not_found: 404,
  conflict: 409,
  probe_failed: 422,
  unsupported: 422,
  internal: 500,
}

/** An error with a contract error code (ADR 0015); its message is shown to the user. */
export class AppError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }

  get status(): number {
    return ERROR_STATUS[this.code]
  }
}
