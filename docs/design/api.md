# HTTP API

JSON over HTTP, all under `/api`. The UI addresses everything relative to its own URL (`api/…`, `./assets/…`), so the app can run behind a reverse proxy under a path prefix (ADR 0004). No authentication (ADR 0010).

Endpoints, request and response bodies, and the errors each endpoint returns are defined by the zod schemas in `src/shared/schemas/` and the routes in `src/server/http/routes/` (ADR 0015). Read them as:

- [`openapi.json`](openapi.json): the generated OpenAPI 3.1 document (`npm run openapi`);
- `/api/openapi.json` and the Swagger UI at `/api/docs` on a running server.

This page covers what doesn't belong to a single endpoint.

## Conventions

- Request and response bodies are JSON unless noted. **Request** bodies are capped at 16 KiB: they only ever carry a URL, a name or a folder (ADR 0010). The exception is `POST /api/jobs/batch`, capped at 512 KiB. Responses are not capped.
- JSON responses are gzip-compressed when the client accepts it. The library listing is about 1 kB per file before compression (most of it media details, which compress well), so even tens of thousands of files fit in one response; it is not paginated. The one paginated endpoint is the server log (`GET /api/logs`, ADR 0016): it pages with opaque cursors, `before` for older entries and `after` for new ones.
- Timestamps are ISO 8601 strings in UTC. Sizes are bytes, durations are seconds.
- Errors use a non-2xx status and `{ "error": { "code": ErrorCode, "message": string } }`. `message` is human-readable and shown as is.

| `code`            | Status | Meaning                                                      |
| ----------------- | ------ | ------------------------------------------------------------ |
| `invalid_request` | 400    | Body or parameter missing or malformed                       |
| `invalid_url`     | 400    | Not an `http:`/`https:` URL                                  |
| `invalid_name`    | 400    | Name empty after sanitising (ADR 0006, 0009)                 |
| `not_found`       | 404    | Job, file or folder doesn't exist                            |
| `conflict`        | 409    | State doesn't allow the action, or the name is taken         |
| `probe_failed`    | 422    | yt-dlp couldn't read the URL; `message` is its `ERROR:` line |
| `unsupported`     | 422    | Live stream, multi-part video, or playlist without videos    |
| `internal`        | 500    | Unexpected server error                                      |

`invalid_request` also covers a body that isn't JSON or is sent without a JSON content type, and any value of the wrong type; in a batch request the message names the item ("Video 3: …").

## Paths

In paths, `:name` is the full file name, URL-encoded with `encodeURIComponent`. File names may contain any character the filesystem allows except `/` (spaces, `#`, `?`, `%`, full-width look-alikes), so encoding is required. A file in a folder adds `?folder=<folder>` (URL-encoded) to every file route; without it the file is in the root. The folder is a query parameter rather than a path segment because a reverse proxy that strips a path prefix may decode an encoded `/` (ADR 0004). The server decodes both and runs the ADR 0010 path checks before touching any file; a name or folder that fails them is `404 not_found`.

In paths, `:folder` is the folder name, URL-encoded the same way and checked the same way. Folders are one level deep, and names in requests are sanitised like file names and compared case-insensitively (ADR 0009). A folder linked to a playlist (ADR 0013) is always addressed by its full name; linking, unlinking and renaming it are plain renames.

## Job states

The job states and their transitions are defined in [ADR 0008](../adr/0008-job-lifecycle.md). The API reports every state except `cancelled`, which is internal to the server: a cancelled job is removed once its process has closed.

## Web app

Outside `/api`, the server serves the built UI: `/` (and `/index.html`) with `Cache-Control: no-cache`, so an upgrade is picked up at once, and the content-hashed `/assets/*` as immutable. The UI routes on the URL hash, so any other path is a plain `404`.
