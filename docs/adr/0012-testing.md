# 0012 — Testing strategy

## Context

Tests should be fast, just enough to validate the important parts, and need no network, yt-dlp or ffmpeg on the host. A maintainer must be able to tell test code from production code at a glance, and the production image must not ship test code.

## Decision

**Layout:**

- **Unit tests** live beside the file they test, named `<file>.spec.ts` (or `.spec.tsx` for React components), e.g. `src/server/naming.ts` → `src/server/naming.spec.ts`.
- **Everything else that is test code** lives under `test/` at the repo root:
  - `test/integration/`: the API integration test(s), also named `*.spec.ts`;
  - `test/fakes/`: executable stand-ins: the fake yt-dlp script and a process-tree script for kill tests;
  - `test/support/`: shared helpers (temp dirs, the fake media prober/thumbnailer, the mock API for UI tests, the fake yt-dlp's path, the API response checks and the OpenAPI document generator, ADR 0018) and the Vitest setup file;
  - `test/smoke/`: the smoke script;
  - `test/screenshots/`: the script that renders the README screenshots and animated demo;
  - `test/openapi/`: the script behind `npm run openapi`, which writes `docs/design/openapi.json` (ADR 0018);
  - `test/conventions/`: checks over the source tree, such as the colour-role guard (ADR 0017) the check that `docs/design/openapi.json` matches the routes, and the check that the web app imports API schemas for their types only (ADR 0018).
- `src/` contains only production code plus `*.spec.ts(x)` files. Production code never imports from `test/` or from a `*.spec.*` file.
- Vitest includes `src/**/*.spec.{ts,tsx}` and `test/**/*.spec.ts`. `vitest.config.ts` stays at the root next to the other tool configs.
- The container image excludes `test/` and `**/*.spec.*` via `.dockerignore` (ADR 0004). Vite's bundle only contains imported files, so spec files never reach the web build.

**What is tested:**

- **Vitest** for everything. Server tests run in the `node` environment, web tests in `jsdom` with React Testing Library.
- **Unit tests:**
  - name sanitiser, `%` escaping for `-o`, and collision suffixing;
  - path-safety helper;
  - yt-dlp version comparison, the working-copy install decision, and the latest-release check with its caching (ADR 0005);
  - yt-dlp output parser (progress, FORMATS including empty or size-less lists, FINAL, PP, ERROR lines);
  - the web client's URLs for names and folders that need encoding (ADR 0015, 0018);
  - job manager state machine, using a **fake yt-dlp** (a small Node script emitting recorded lines, honouring SIGTERM);
  - library reconcile against temp dirs (added, removed, changed and renamed-outside files; pruning), using a **fake media prober and thumbnailer** adapter;
  - the serial mutation queue: a rename or finalise during a rescan is never pruned;
  - the server log (ADR 0019): the logger's lines, sequence numbers across runs and rotation, SQL statements at debug level and failed ones as warnings, the job manager's warning and error levels, and reading the log back page by page.
- **One API integration test:** Hono app + fake yt-dlp + temp dirs (create → progress → done → file appears in library; cancel removes temp), plus request logging and `GET /api/logs` with a real logger (ADR 0019). Its `app.request` is wrapped (`test/support/schemas.ts`) so every response from a documented route must have a documented status and, for JSON, match that status's schema (ADR 0018).
- **Mock API:** `test/support/mockClient.ts` implements the client interface in memory and simulates the job lifecycle on a clock. UI tests use it, and `npm run dev:mock` swaps it in through a Vite plugin so the UI runs without a server. A spec beside it checks its answers against the API schemas (ADR 0018). Its thumbnails are fixed photos from picsum.photos, so `dev:mock` needs network access to show them; jsdom doesn't load images, so tests stay offline. Production code never imports it.
- **UI tests:** a few RTL tests with a mocked API:
  - submit form;
  - name prefill: a new URL replaces an edited name with the new suggestion, and a stale preview response is ignored;
  - job card states;
  - rename/delete flow;
  - yt-dlp update button: shown only when a newer release exists or the check failed;
  - theme menu: System by default, and a choice is applied and stored (ADR 0017);
  - server logs drawer: newest entries, level filter, details and copy, Load older, pause and resume, and a server that can't be reached (ADR 0019).
- **Smoke:** `test/smoke/smoke.sh` builds the image and does a real download in a container; `--skip-download` stops after checking that the server starts as the owner of `/downloads` (and refuses a root-owned one) and serves relative asset URLs. It is not part of `npm test`. It runs by hand and on every PR, where only the `--skip-download` run blocks (ADR 0013).
- **Screenshots:** `npm run screenshots` serves the UI with the mock API (as `dev:mock` does), drives it with Playwright on a fixed fake clock, waits for the thumbnails to load, and writes the README images to `docs/screenshots/`, in the light and the dark colour scheme (dark files end in `-dark`, ADR 0017). It also records the README's animated demo, `demo.webp` and `demo-dark.webp`: screenshots at 1x taken as the fake clock advances, each with its own display time, joined into a looping animated WebP with sharp. It is not a test and not part of `npm test`. CI runs it on every PR and links the images and demo from the job summary for review (ADR 0013). The committed images are regenerated with any change that alters what they show.
- **Dev environment:** a dev container (compose service with the repo mounted) for running the real server with yt-dlp and ffmpeg. `npm test` and `npm run check` also run on the host.

## Consequences

- The suite runs in seconds with no network. Real yt-dlp behaviour is covered by the research notes, the fake yt-dlp (which mirrors the output format the research recorded) and the smoke script's download, which CI runs but can't require.
