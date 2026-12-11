# 0011 — Testing strategy

## Context

Tests should be fast, just enough to validate the important parts, and need no network, yt-dlp or ffmpeg on the host. A maintainer must be able to tell test code from production code at a glance, and the production image must not ship test code. YouTube often blocks the IPs of hosted CI runners, so no required check can depend on a real download.

## Decision

**Layout**

- Unit tests live beside the file they test, as `<file>.spec.ts` (`.spec.tsx` for components).
- All other test code (integration tests, fakes, shared helpers, the mock API, convention checks, and scripts such as smoke, screenshots and the OpenAPI generator) lives under `test/` at the repo root.
- `src/` contains only production code and spec files. Production code never imports from `test/` or a spec file.
- The container image excludes `test/` and spec files (ADR 0004), and the web bundle only holds imported files, so test code never ships.

**What is tested**

- Vitest runs everything: server code in Node, web code in jsdom with React Testing Library.
- **Unit tests** cover the logic where mistakes are costly or subtle.
- **Fakes at process boundaries,** not mocks of internals: a fake yt-dlp script that replays recorded output and honours signals, and a fake media prober and thumbnailer. Real temporary directories stand in for the volumes.
- **One API integration test** runs the real app with the fake yt-dlp and temporary directories through a download's whole life. Every response from a documented route must have a documented status and match its schema (ADR 0015).
- **An in-memory mock API** implements the web client's interface and simulates the job lifecycle on a clock. UI tests use it, the mock-only dev mode runs the UI against it without a server, and a spec checks its answers against the API schemas. Production code never imports it.
- **UI tests** are a few React Testing Library tests of the flows that matter.
- **Convention tests** check repo-wide rules over the source tree, such as colour roles (ADR 0014), type-only schema imports in the web app and a fresh OpenAPI document (ADR 0015).

**Outside `npm test`**

- **Smoke:** a script builds the image and starts it. One mode stops after checking that the image refuses a root-owned `/downloads`, that the server starts as the folder's owner, and that it serves relative asset URLs; the full mode also does a real download. CI requires the first and runs the second without requiring it (ADR 0012).
- **Screenshots:** the README images and animated demo are rendered from the mock UI on a fixed fake clock, in both colour schemes (ADR 0014), so they are reproducible. Committed images are regenerated with any change that alters what they show. CI renders them on every PR for review (ADR 0012).

## Consequences

- The suite runs in seconds with no network. Real yt-dlp behaviour is covered by the research notes, the fake yt-dlp (which mirrors the output the research recorded) and the smoke script's download, which CI runs but can't require.
- The mock API must keep up with the real client: its schema check fails when it drifts.
