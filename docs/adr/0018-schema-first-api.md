# 0018 — Schema-first HTTP API

## Context

The API has three readers: the server, which must reject malformed input before acting on it; the web client, which must call it with the right paths and bodies; and people, who need a contract to read. Hand-written checks, hand-written types and prose docs drift apart. The same problem applies to the JSON the server reads from yt-dlp and ffprobe, which can change shape between versions.

## Decision

- **zod schemas are the contract.** `src/shared/schemas/` holds one module per domain (`jobs`, `probe`, `library`, `folders`, `ytdlp`, `logs`, `errors`) with every request, response, path and query schema. Request and response bodies are registered as named OpenAPI components, and fields and parameters carry descriptions. Each module declares the wire type beside its schema with `z.infer` (`Job` is both the schema and its type), and `src/shared/schemas/index.ts` re-exports them all. The web app imports them with `import type` only, so its bundle never contains zod; a convention test enforces this. Runtime constants used by both sides (`MAX_BATCH_JOBS`, the job-state lists) live in `src/shared/constants.ts`.
- **One router per domain.** `src/server/http/routes/` has a file per domain. Each declares its routes with `@hono/zod-openapi`'s `createRoute` beside their handlers and returns an `OpenAPIHono` router from `createRouter()` (`src/server/http/router.ts`). `src/server/http/app.ts` mounts them under `/api` and keeps the cross-cutting parts: request logging (ADR 0019), compression, body limits (ADR 0011), the `/api` 404 fallback, static SPA serving and the error envelope.
- **Request validation** runs before any handler. A schema failure is `400 invalid_request` with the schema's message. In the batch request the message names the item ("Video 3: …"). Malformed JSON and a body without a JSON content type are `400 invalid_request` too. Domain checks stay where they are: `http(s)` URLs (`invalid_url`), names empty after sanitising (`invalid_name`), and the ADR 0011 path checks (`404 not_found`).
- **Responses are typed, not validated at runtime.** `createRoute` types each handler's `c.json(...)` against the route's response schema at compile time. Tests check the bodies at runtime (see Testing).
- **Typed client.** `src/web/data/client.ts` is built on Hono's `hc<ApiType>` (`ApiType` is exported from `app.ts`), so paths, params and bodies are checked against the routes at compile time. `hc` puts path parameters into the URL as given and encodes query spaces as `+`. The client therefore passes `encodeURIComponent`-encoded path parameters and rewrites `+` to `%20` in the query (ADR 0015). The `ApiClient` interface and its in-memory mock (ADR 0012) are unchanged. `apiRoutes` and the domain route builders keep their inferred return types, since `ApiType` is derived from them; each suppresses Biome's `useExplicitType` (ADR 0002).
- **Published contract:**
  - `GET /api/openapi.json` serves the OpenAPI 3.1 document generated from the routes. Its server URL is `..`, relative to the document, so "Try it out" works under a path prefix (ADR 0004). `info.version` is the contract's version (`1`), not the app's.
  - `GET /api/docs` serves Swagger UI (`@hono/swagger-ui`). Its assets come from jsDelivr, pinned to one `swagger-ui-dist` version.
  - `docs/design/openapi.json` is the same document, committed so the contract can be read without running the server. `npm run openapi` regenerates it; Biome leaves it unformatted.
  - `docs/design/api.md` keeps only what doesn't belong to one route: conventions, error codes, path encoding, the job state machine and the web app.
- **yt-dlp and ffprobe output** are read through lenient zod schemas (`src/server/ytdlp/probe.ts`, `src/server/library/media.ts`): a field of an unexpected type reads as missing instead of failing the probe. yt-dlp's progress lines (the app's own output template) and JSON the app stores itself are read without schemas.

## Consequences

- One edit to a schema updates the server's validation, the shared types, the client's compile-time checks and the published document. `npm run openapi` must be rerun after a route or schema change; a test fails until it is.
- Testing (ADR 0012): the API integration test checks every response from a documented route against the schema its route declares for that status, and fails on an undocumented status. A spec checks the mock client's answers against the same schemas.
- The Swagger UI page needs internet access in the browser. The rest of the app doesn't.
- A shape error is always `invalid_request`: in a batch, a non-text `url` or `customName` is `invalid_request`, not `invalid_url` or `invalid_name`.
- The server's runtime dependencies grow by `zod`, `@hono/zod-openapi` and `@hono/swagger-ui`. They are kept current like the others (ADR 0014).
