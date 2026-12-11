// Error envelope shared by every endpoint.
import { z } from '@hono/zod-openapi'

export const ErrorCode = z
  .enum([
    'invalid_request',
    'invalid_url',
    'invalid_name',
    'not_found',
    'conflict',
    'probe_failed',
    'unsupported',
    'internal',
  ])
  .openapi('ErrorCode', { description: 'See the error codes table in docs/design/api.md.' })
export type ErrorCode = z.infer<typeof ErrorCode>

export const ErrorResponse = z
  .object({
    error: z.object({
      code: ErrorCode,
      message: z.string().openapi({ description: 'Human-readable; shown to the user as is.' }),
    }),
  })
  .openapi('ErrorResponse')
export type ErrorResponse = z.infer<typeof ErrorResponse>
