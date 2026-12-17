# 0002 — Tech stack and project layout

## Context

The project should be simple and easy to maintain, with one language and one toolchain for the server, the web app and the tests.

## Decision

- **One npm package**, no monorepo: the server, the web app, the code both share (the API schemas, ADR 0015) and the test code (ADR 0011) live side by side under `src/` and `test/`. Exact versions are pinned in `package.json` (ADR 0012).
- **Server:** Node and TypeScript. Node runs the `.ts` files directly through its built-in type stripping, so the server has no build step. Only erasable TypeScript syntax is allowed, imports are relative paths with `.ts` extensions and no aliases, and type-only imports use `import type`, because a type imported as a value crashes at runtime. The compiler and linter configuration enforce both; `tsc` only type-checks.
- **HTTP:** Hono. Static serving is used for the built web app only; media has its own route (ADR 0009, 0010).
- **API contract:** zod schemas with Hono's OpenAPI integration and typed client (ADR 0015).
- **Storage:** Node's built-in SQLite, one database file in `/config` for the app's state: jobs, the library index and settings. Plain SQL with a small migration list, no ORM.
- **Logging:** pino (ADR 0016).
- **Web app:** React with Mantine and Tabler icons (the set Mantine's docs use), built by Vite. TanStack Query does the data fetching, polling and cache invalidation instead of hand-written code.
- **Tooling:** Biome for linting and formatting, Vitest for tests.
- **Explicit types:** all code except tests declares its types (functions, members, parameters, module-level values) rather than relying on inference. The one exception is the Hono route builders, whose inferred types the typed client is derived from (ADR 0015).
- **Configurable paths:** the download and config directories and the bundled yt-dlp default to the container's paths (ADR 0004) and can be overridden, so tests and development use temporary directories and a fake yt-dlp.

## Consequences

- One language everywhere, and the server needs no build step.
- Type stripping rules out enums, namespaces and parameter properties.
- The explicit-type rule is a Biome nursery rule, outside Biome's semantic versioning, so a Biome update can need code fixes (ADR 0012).
- Node's SQLite is synchronous. That's fine at this scale: a single user and small tables.
