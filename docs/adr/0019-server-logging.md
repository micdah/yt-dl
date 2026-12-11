# 0019 — Server logging

## Context

Debugging the server needs a record of what it did: each API call, each job's lifecycle, and what went wrong outside the app (YouTube, the network, ffprobe) or inside it. That record has to survive the container, must not fill the disk, and should be readable from the app itself, without a shell on the host. Logging is a solved problem, so the app follows established libraries and their patterns rather than its own.

## Decision

- **pino** writes the log, through two transports in a worker thread:
  - **pino-roll** writes `/config/logs/yt-dl.<n>.log`, rotating at 5 MB and keeping the active file plus 4 (`limit.count` with `removeOtherLogFiles`, so files from earlier runs are pruned too). Numbering continues from the highest file, and a run appends to the newest one before rotating.
  - **pino-pretty** prints readable lines on stdout, so `docker logs` keeps working.

  pino was chosen over winston and log4js because it is the maintained standard for Node, buffers and writes asynchronously, and flushes on exit; with pino-roll it covers levels, output and rotation. A hand-rolled writer was rejected for the same reason.

- **pino's own patterns**, with no wrapper:
  - one child logger per area, `logger.child({ area })` with `server`, `http`, `jobs`, `ytdlp`, `library` and `db`, passed to the classes that log; and one per request (`req`), see below;
  - fields in pino's calling convention, `log.warn({ err, job, url }, 'message')`: errors under `err` (pino's serializer writes `type`, `message` and `stack`), yt-dlp and ffprobe output under `stderr`. Child bindings and field names are fixed keys in the code, never user input, and never pino's own (`level`, `time`, `msg`) or the app's (`seq`, `area`, `req`);
  - `mixin` adds `seq`, an increasing sequence number that continues from the newest file on start, so entries stay ordered across restarts;
  - every class and factory that logs takes its logger as a required dependency, with no fallback; tests pass `silentLogger` (`pino({ enabled: false })`) explicitly when they don't check the log.

  Lines are pino's JSON, with pino's numeric levels: multiple transport targets need them to route lines.

- **Levels:**

  | Level | What it covers                                                                                                                                                                                                               |
  | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Debug | Every SQL statement, spawned commands, yt-dlp's stderr lines, job progress (at most every 2 s per job), release-check details, polled and streaming requests                                                                 |
  | Info  | Start and stop, the yt-dlp version and updates, library scans that changed something, the job lifecycle, file and folder operations, playlist checks, every other API call's start and end                                   |
  | Warn  | Failures outside the app's control: a probe or download that yt-dlp couldn't do, a failed release check or update, ffprobe or thumbnail failures, 4xx responses; and failed SQL statements, which go with the caller's Error |
  | Error | What shouldn't happen: unexpected exceptions (500s), file-system failures when finishing a download, unexpected job errors, a failed start-up scan                                                                           |

  Debug is written only in development, when `NODE_ENV` isn't `production`. The image sets `production`; `compose.dev.yaml` sets `development`.

- **SQL statements** are each logged once under `db`, with the SQL and its bound values filled in: at Debug with their duration when they succeed, or as a Warn with the `err` when they fail, in every environment. A failed statement is never expected, and the code that ran it logs the Error that says what went wrong, which the warning helps diagnose; the error is rethrown unchanged. `openDatabase` wraps the database and its statements in a `Proxy` to do this, because `node:sqlite` reports no failures: its `sqlite.db.query` diagnostics channel carries no error, and a statement that fails to prepare isn't published. The values are only filled in when Debug is on or a statement fails.

- **Requests** are logged by `@hono/structured-logger` in `src/server/http/requestLog.ts`. It gives each request an `http` child logger with an increasing request number (`req`) on `c.var.logger`, and logs a start entry (`POST /api/probe`) and an end entry (`POST /api/probe -> 200 in 1.84 s`), both with that number. A handler can add a short result to the end entry (`c.var.logResult`, e.g. `video "Charge"`). An error's end entry carries its code and message, and an unexpected error its stack; `app.onError` only shapes the response, so nothing is logged twice. Polled and streaming routes (`GET /api/jobs`, `GET /api/logs`, thumbnails, media files) and the web app's own files log both entries at Debug, a 5xx still as Error. Hono's `requestId` middleware isn't used, as it takes a client-supplied `X-Request-Id`. pino-http was rejected because it works on Node's request and response objects, which `app.request()` in tests doesn't have.
- **Reading the log back** is the app's own code, as pino has no reader: `GET /api/logs` (ADR 0018).
  - Cursors are `seq` values. Without a cursor it returns the newest page, `before` pages back through the files, and `after` returns what was written since.
  - Polls are answered from the newest 2000 lines, kept in memory by a pino destination stream (`pino.multistream`), so they never wait for the file worker. Pages are read from the files, newest first, merged with those lines. Each file is streamed line by line, keeping only the lines a page needs, so a file is never held in memory whole; the sequence number on start comes from reading the newest file backwards in chunks.
  - Filtering by `minLevel` happens on the server: filtering in the browser would leave pages of Debug lines with nothing to show at a higher level.
- **The viewer** is a drawer in the web app (`docs/design/README.md`, "Server logs drawer"). It polls `after` every 2 s while open and the tab is visible, and every 5 s after a failed poll (ADR 0003).

## Consequences

- Logs survive the container in `/config` and take at most about 25 MB.
- The server's runtime dependencies grow by `pino`, `pino-roll`, `pino-pretty` and `@hono/structured-logger` (ADR 0004, 0014).
- `@hono/structured-logger` is tested upstream against Hono 4; the API integration test pins down its hook order, `c.error` and the final status under Hono 5.
- When more than 2000 entries are written between two polls, the viewer skips the ones in between until it is reopened.
- Logging writes asynchronously, so the last entries before a crash that kills the process outright can be lost; a normal stop or exit flushes them.
