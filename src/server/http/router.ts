// Shared setup for every OpenAPI router (ADR 0018).
import type { StructuredLoggerEnv } from '@hono/structured-logger'
import { type Hook, OpenAPIHono } from '@hono/zod-openapi'
import type { ErrorCode } from '../../shared/schemas/index.ts'
import { ErrorResponse } from '../../shared/schemas/index.ts'
import { AppError, ERROR_STATUS, type ErrorStatus } from '../errors.ts'
import type { Logger } from '../logging/logger.ts'

/** Every router's context: the request's logger, and a summary a handler adds to its log entry. */
export type AppEnv = StructuredLoggerEnv<Logger> & { Variables: { logResult?: string } }

type DefaultHook = Hook<unknown, AppEnv, string, unknown>

/** Turns the first schema issue into the contract's `invalid_request` error. */
const defaultHook: DefaultHook = (result: Parameters<DefaultHook>[0]): void => {
  if (result.success) return
  const issue = result.error.issues[0]
  // A body that isn't an object at all; item-level messages only apply inside the batch.
  if (issue?.path.length === 0 && issue.code === 'invalid_type') {
    throw new AppError('invalid_request', 'Expected a JSON object.')
  }
  // Only the batch request has an array of items; its errors name the item (docs/design/api.md).
  const index = issue?.path.find((segment) => typeof segment === 'number')
  const prefix = index === undefined ? '' : `Video ${index + 1}: `
  throw new AppError('invalid_request', `${prefix}${issue?.message ?? 'Invalid request.'}`)
}

export function createRouter(): OpenAPIHono<AppEnv> {
  return new OpenAPIHono<AppEnv>({ defaultHook })
}

// The same table as docs/design/api.md, which explains the codes for readers of the conventions.
const DESCRIPTIONS: Record<ErrorCode, string> = {
  invalid_request: 'Body or parameter missing or malformed',
  invalid_url: 'Not an `http:`/`https:` URL',
  invalid_name: 'Name empty after sanitising (ADR 0007, 0015)',
  not_found: "Job, file or folder doesn't exist",
  conflict: "State doesn't allow the action, or the name is taken",
  probe_failed: "yt-dlp couldn't read the URL; `message` is its `ERROR:` line",
  unsupported: 'Live stream, multi-part video, or playlist without videos',
  internal: 'Unexpected server error',
}

interface ErrorResponseSpec {
  description: string
  content: { 'application/json': { schema: typeof ErrorResponse } }
}

/** OpenAPI error responses for the codes a route can return, grouped by status. */
export function errorResponses(
  ...codes: ErrorCode[]
): Partial<Record<ErrorStatus, ErrorResponseSpec>> {
  const byStatus = new Map<ErrorStatus, ErrorCode[]>()
  for (const code of codes) {
    const status = ERROR_STATUS[code]
    byStatus.set(status, [...(byStatus.get(status) ?? []), code])
  }
  return Object.fromEntries(
    [...byStatus].map(([status, group]) => [
      status,
      {
        description: group.map((code) => `\`${code}\`: ${DESCRIPTIONS[code]}`).join('; '),
        content: { 'application/json': { schema: ErrorResponse } },
      },
    ]),
  )
}

/** A JSON request or response body. */
export const json = <T>(schema: T): { 'application/json': { schema: T } } => ({
  'application/json': { schema },
})
