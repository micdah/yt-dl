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
- **Fakes at process boundaries,** not mocks of internals: a fake yt-dlp script that replays recorded output and honours signals, and a fake media prober and thumbnailer. Real temporary directories stand in for the volumes. The one exception serves the next rule: where a test must fix the order of events, it may replace the yt-dlp adapter with an in-process fake, or hold a collaborator's asynchronous call, and settle each call itself.
- **The order of events is set by the test, never by timing.** When a test depends on one step happening before another, it holds that step until it releases it (a held call, or a fake process that waits until it is killed) and checks the state in between. No test relies on one process or timer being slower than another. Polling only waits for a state that is certain to arrive.
- **Two yt-dlp fakes, kept in step.** The fake script stays for what only a real process shows. Contract tests run the same job flows through the script and the in-process fake and expect the same results.
- **One API integration test** runs the real app with the fake yt-dlp and temporary directories through a download's whole life. Every response from a documented route must have a documented status and match its schema (ADR 0015).
- **An in-memory mock API** implements the web client's interface and simulates the job lifecycle on a clock. UI tests use it, the mock-only dev mode runs the UI against it without a server, and a spec checks its answers against the API schemas. Production code never imports it.
- **UI tests** are a few React Testing Library tests of the flows that matter.
- **Convention tests** check repo-wide rules over the source tree, such as colour roles (ADR 0014), type-only schema imports in the web app and a fresh OpenAPI document (ADR 0015).

**Outside `npm test`**

- **Smoke:** a script builds the image and runs it as a deployment would. One mode checks the container and server without downloading; the full mode also does a real download. CI requires the first and runs the second without requiring it (ADR 0012). The script and the README say what each mode checks.
- **Screenshots:** the README images and animated demo are rendered from the mock UI on a fixed fake clock, in both colour schemes (ADR 0014), so they are reproducible. Committed images are regenerated with any change that alters what they show. CI renders them on every PR for review (ADR 0012).

## Consequences

- The suite runs in seconds with no network. Real yt-dlp behaviour is covered by the fake yt-dlp, which replays output recorded from the real binary, and by the smoke script's download, which CI runs but can't require.
- The mock API must keep up with the real client: its schema check fails when it drifts.
- The in-process yt-dlp fake must keep up with the real adapter. The contract tests catch drift only in the flows they run, so a behaviour the lifecycle tests rely on belongs in a contract test too. Behaviour only a real process has, such as escalating a stop to a kill after a grace period, is tested against real processes.
