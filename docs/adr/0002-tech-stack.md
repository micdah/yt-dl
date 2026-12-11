# 0002 — Tech stack and project layout

## Context

Simple, easy to maintain, one toolchain. Exact versions are pinned in `package.json`.

## Decision

- **Single npm package**, no monorepo:
  - `src/server/` Node 26 + TypeScript.
  - `src/web/` React 19 + Mantine 9, built by Vite 8.
  - `src/shared/` the API schemas and the types derived from them, used by both sides (ADR 0018).
  - `test/`: all test code other than unit tests, which sit beside their source as `*.spec.ts(x)` (ADR 0012).
- **Server runtime:** Node runs the `.ts` files directly via built-in type stripping, so there is no server build step. Requirements:
  - `"type": "module"`;
  - tsconfig with `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions` and `noEmit`, and no `paths` aliases;
  - Biome `useImportType`, because a type imported without `import type` crashes at runtime.

  `tsc --noEmit` (TypeScript 7) type-checks everything.
- **HTTP:** Hono 5 + `@hono/node-server`. `serveStatic` is used for the built SPA only. Media is served by a dedicated route (ADR 0010, 0011).
- **API contract:** zod 4 schemas, with routes declared through `@hono/zod-openapi`, which validates requests and generates the OpenAPI document; `@hono/swagger-ui` serves its viewer. The web client is Hono's typed `hc` client (ADR 0018).
- **Logging:** pino 10, writing rotated files with pino-roll and readable stdout with pino-pretty; `@hono/structured-logger` logs requests (ADR 0019).
- **Configurable paths:** env vars `DOWNLOADS_DIR`, `CONFIG_DIR` and `YTDLP_BUNDLED`, defaulting to the container paths (ADR 0004). The working yt-dlp copy is always `<CONFIG_DIR>/bin/yt-dlp` (ADR 0005). This lets tests and dev use temp dirs and a fake yt-dlp.
- **Storage:** built-in `node:sqlite` (`DatabaseSync`), one DB file `/config/yt-dl.db` for jobs and the library index. No ORM; plain SQL with a tiny migration list.
- **Icons:** `@tabler/icons-react` (the set Mantine's docs use).
- **Client data fetching:** TanStack Query (adaptive `refetchInterval`, focus refetch, mutation invalidation). This replaces hand-written polling and cache code.
- **Tooling:** Biome 2 (lint + format), Vitest 5 (+ React Testing Library, jsdom).
- **Explicit types:** Biome's `useExplicitType` is an error everywhere except tests (`*.spec.ts(x)`, `test/`). Functions, members, parameters and module-level values declare their types instead of relying on inference; React components return `JSX.Element` (or `JSX.Element | null`). The Hono route builders are the exception: they suppress the rule because `ApiType` is inferred from them (ADR 0018).
- **npm scripts:** `dev` (Vite dev server, proxying `/api` to the server on port 8080), `dev:server` (`node --watch src/server/main.ts`), `dev:mock` (UI only, against the in-memory mock API, ADR 0012), `build` (Vite), `start`, `test`, `test:watch`, `check` (Biome + tsc), `format`, `openapi` (writes `docs/design/openapi.json` from the routes, ADR 0018), `screenshots` (README screenshots and demo from the mock UI, ADR 0012).

## Consequences

- One language everywhere, and the server needs no build step.
- Type stripping forbids enums, namespaces and parameter properties. Biome/tsc config enforces this.
- `useExplicitType` is a nursery rule, outside Biome's semantic versioning: any Biome update can change what it reports and need code fixes in its PR (ADR 0014). Promotion out of nursery renames it, so the `biome.json` key, the test override and the `lint/nursery/useExplicitType` suppressions are renamed with it.
- `node:sqlite` is synchronous. That's fine at this scale (single user, small tables).
