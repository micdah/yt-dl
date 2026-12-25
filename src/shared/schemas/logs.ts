// Server log entries for the in-app viewer (ADR 0016).
import { z } from '@hono/zod-openapi'

export const LogLevel = z
  .enum(['debug', 'info', 'warn', 'error'])
  .openapi('LogLevel', { description: 'Debug entries are only written in development.' })
export type LogLevel = z.infer<typeof LogLevel>

export const LogEntry = z
  .object({
    cursor: z.string().openapi({ description: 'Opaque; orders entries across restarts.' }),
    time: z.string(),
    level: LogLevel,
    msg: z.string(),
    area: z.string().optional().openapi({
      description: 'The part of the server: server, http, jobs, ytdlp, library, convert or db.',
    }),
    req: z.number().optional().openapi({
      description: "Request number; shared by an API call's start and end entries.",
    }),
    err: z
      .object({ type: z.string(), message: z.string(), stack: z.string().optional() })
      .optional(),
    fields: z.record(z.string(), z.unknown()).openapi({
      description: 'Any other context the entry carries, such as `job`, `url` or `stderr`.',
    }),
  })
  .openapi('LogEntry')
export type LogEntry = z.infer<typeof LogEntry>

export const LogsQuery = z
  .object({
    minLevel: LogLevel.default('info').openapi({
      param: { name: 'minLevel', in: 'query' },
      description: 'Only entries at this level or above.',
    }),
    after: z
      .string({ error: '"after" must be text.' })
      .regex(/^\d+$/, '"after" must be a cursor from an earlier answer.')
      .optional()
      .openapi({
        param: { name: 'after', in: 'query' },
        description: 'A `newer` cursor: entries written since (polling).',
      }),
    before: z
      .string({ error: '"before" must be text.' })
      .regex(/^\d+$/, '"before" must be a cursor from an earlier answer.')
      .optional()
      .openapi({
        param: { name: 'before', in: 'query' },
        description: 'An `older` cursor: the page before it (Load older).',
      }),
    limit: z.coerce
      .number({ error: '"limit" must be a number.' })
      .int('"limit" must be a whole number.')
      .min(1, '"limit" must be at least 1.')
      .max(500, '"limit" must be at most 500.')
      .default(200)
      .openapi({ param: { name: 'limit', in: 'query' }, description: 'Entries per page.' }),
  })
  .refine((query) => !(query.after && query.before), 'Use either "after" or "before", not both.')
export type LogsQuery = z.input<typeof LogsQuery>

export const LogsResponse = z
  .object({
    entries: z.array(LogEntry).openapi({ description: 'Oldest first.' }),
    older: z.string().nullable().openapi({
      description: 'Cursor for the page before these; null once the oldest kept entry is shown.',
    }),
    newer: z.string().openapi({ description: 'Cursor to poll with (`after`).' }),
    debug: z.boolean().openapi({ description: 'Debug entries are being written.' }),
  })
  .openapi('LogsResponse')
export type LogsResponse = z.infer<typeof LogsResponse>
