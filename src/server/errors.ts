import type { ErrorCode } from '../shared/schemas/index.ts'

export const ERROR_STATUS = {
  invalid_request: 400,
  invalid_url: 400,
  invalid_name: 400,
  not_found: 404,
  conflict: 409,
  probe_failed: 422,
  unsupported: 422,
  internal: 500,
} as const satisfies Record<ErrorCode, number>

/** An error with a contract error code (ADR 0018); its message is shown to the user. */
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
