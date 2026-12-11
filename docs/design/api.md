# HTTP API

JSON over HTTP, all under `/api`. The UI addresses everything relative to its own URL (`api/…`, `./assets/…`), so the app can run behind a reverse proxy under a path prefix (ADR 0004). No authentication (ADR 0011).

Endpoints, request and response bodies, and the errors each endpoint returns are defined by the zod schemas in `src/shared/schemas/` and the routes in `src/server/http/routes/` (ADR 0018). Read them as:

- [`openapi.json`](openapi.json): the generated OpenAPI 3.1 document (`npm run openapi`);
- `/api/openapi.json` and the Swagger UI at `/api/docs` on a running server.

This page covers what doesn't belong to a single endpoint.

## Conventions

- Request and response bodies are JSON unless noted. **Request** bodies are capped at 16 KiB: they only ever carry a URL, a name or a folder (ADR 0011). The exception is `POST /api/jobs/batch`, capped at 512 KiB. Responses are not capped.
- JSON responses are gzip-compressed when the client accepts it. The library listing is about 1 kB per file before compression (most of it media details, which compress well), so even tens of thousands of files fit in one response; it is not paginated. The one paginated endpoint is the server log (`GET /api/logs`, ADR 0019): it pages with opaque cursors, `before` for older entries and `after` for new ones.
- Timestamps are ISO 8601 strings in UTC. Sizes are bytes, durations are seconds.
- Errors use a non-2xx status and `{ "error": { "code": ErrorCode, "message": string } }`. `message` is human-readable and shown as is.

| `code`            | Status | Meaning                                                      |
| ----------------- | ------ | ------------------------------------------------------------ |
| `invalid_request` | 400    | Body or parameter missing or malformed                       |
| `invalid_url`     | 400    | Not an `http:`/`https:` URL                                  |
| `invalid_name`    | 400    | Name empty after sanitising (ADR 0007, 0015)                 |
| `not_found`       | 404    | Job, file or folder doesn't exist                            |
| `conflict`        | 409    | State doesn't allow the action, or the name is taken         |
| `probe_failed`    | 422    | yt-dlp couldn't read the URL; `message` is its `ERROR:` line |
| `unsupported`     | 422    | Live stream, multi-part video, or playlist without videos    |
| `internal`        | 500    | Unexpected server error                                      |

`invalid_request` also covers a body that isn't JSON or is sent without a JSON content type, and any value of the wrong type; in a batch request the message names the item ("Video 3: …").

## Paths

In paths, `:name` is the full file name, URL-encoded with `encodeURIComponent`. File names may contain any character the filesystem allows except `/` (spaces, `#`, `?`, `%`, full-width look-alikes), so encoding is required. A file in a folder adds `?folder=<folder>` (URL-encoded) to every file route; without it the file is in the root. The folder is a query parameter rather than a path segment because a reverse proxy that strips a path prefix may decode an encoded `/` (ADR 0004). The server decodes both and runs the ADR 0011 path checks before touching any file; a name or folder that fails them is `404 not_found`.

Folders are one level deep inside the download folder (ADR 0015). In paths, `:folder` is the folder name, URL-encoded with `encodeURIComponent`, and goes through the ADR 0011 path checks; a folder that fails them is `404 not_found`. Names in requests are sanitised like file names (ADR 0007) and compared case-insensitively. Every change bumps `libraryRev`.

A folder whose name ends with ` [<playlistId>]` is linked to that YouTube playlist (ADR 0016). The API always uses the full name; clients show the label before the suffix. Linking, unlinking and renaming a linked folder are plain renames.

## Job states

```
            ┌──────────── cancel ───────────► (removed)
            │
 create ─► queued ─► probing ─► downloading ─► processing ─► done ──10 s──► (removed)
            ▲          │  │          │  │          │  │
            │          │  └── cancel ┴──┴── cancel ┘  └─► (finalise: cancel refused)
            │          ▼                  ▼
            │       failed ◄── error in any active state, or finalise failure
            │          │       cancelling ──close──► cancelled ─► (removed)
            │          │
            └─ retry ──┤       restart: probing/downloading/processing ─► interrupted
                       └─ dismiss ─► (removed)          interrupted ── retry ─► queued
                                                        interrupted ── dismiss ─► (removed)

 probing ───── video already in library ──► skipped ──10 s──► (removed)
 processing ── finalise finds a copy ─────► skipped
```

A job whose video is already in the library (ADR 0007) ends as `skipped` instead of downloading or keeping a second copy: checked after the probe, and again at finalise.

Rules (ADR 0009): at most `maxConcurrent` jobs hold a slot (`probing`, `downloading`, `processing`, `cancelling`). `done` and `skipped` jobs are removed 10 s after finishing; `cancelled` jobs immediately after cleanup, so `cancelled` is a server-internal state and never appears in responses.

## Web app

Outside `/api`, the server serves the built UI: `/` (and `/index.html`) with `Cache-Control: no-cache`, so an upgrade is picked up at once, and the content-hashed `/assets/*` as immutable. The UI routes on the URL hash, so any other path is a plain `404`.
