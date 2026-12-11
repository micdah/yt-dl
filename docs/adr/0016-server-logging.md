# 0016 — Server logging

## Context

Debugging the server needs a record of what it did: each API call, each job's lifecycle, and what went wrong outside the app (YouTube, the network, ffprobe) or inside it. That record has to survive the container, must not fill the disk, and should be readable from the app itself, without a shell on the host. Logging is a solved problem, so the app follows established libraries and their patterns rather than its own.

## Decision

- **pino** writes the log, with pino-roll for rotation and pino-pretty for readable stdout. pino was chosen over winston and log4js because it is the maintained standard for Node, buffers and writes asynchronously, and flushes on exit. With pino-roll it covers levels, output and rotation. A hand-rolled writer was rejected for the same reason.
- **Where it goes:** rotated JSON files in `/config`, bounded to a few files of a few megabytes, and readable lines on stdout so `docker logs` keeps working.
- **pino's own patterns, with no wrapper:**
  - a child logger per area of the server and per request;
  - fields in pino's calling convention, with errors under pino's error key so its serializer applies. Field names and bindings are fixed in the code, never taken from user input, and never collide with pino's or the app's own keys;
  - an increasing sequence number on every entry, continuing across restarts, so entries stay ordered;
  - every class that logs takes its logger as a required dependency, with no fallback. Tests pass a silent logger explicitly.
- **Levels mean:**
  - **Debug:** detail for development: every SQL statement, spawned commands, tool output, progress, routine polled requests. Written only in development (ADR 0004).
  - **Info:** the server's and jobs' lifecycle and every user action.
  - **Warn:** failures outside the app's control (yt-dlp, the network, ffprobe, 4xx responses), and failed SQL statements.
  - **Error:** what shouldn't happen: unexpected exceptions and failures the app can't explain.
- **SQL:** every statement is logged once with its values filled in: at Debug when it succeeds, and as a warning when it fails, in every environment. The error is rethrown unchanged, and the caller logs what it was doing.
- **Requests** log a start and an end entry, tied by a request number the server assigns. A client-supplied request id is never used. Errors are logged once, on the end entry. Polled and streaming routes log at Debug, except server errors.
- **Reading the log back** is the app's own code, since pino has no reader. The API (ADR 0015) pages through entries by sequence number, older or newer. Level filtering happens on the server, because filtering in the browser would leave pages of Debug lines with nothing to show at a higher level. The newest entries are kept in memory, so polls never wait for the file writer.
- **The viewer** is part of the web app (`docs/design/README.md`) and polls like other live views (ADR 0003).

## Consequences

- Logs survive the container in `/config` and take a bounded amount of space.
- The log holds URLs, names, tool output and SQL values (ADR 0010).
- When more entries are written between two polls than are kept in memory, the viewer skips the ones in between until it is reopened.
- Logging writes asynchronously, so the last entries before a crash that kills the process outright can be lost. A normal stop or exit flushes them.
