# 0012 — Testing strategy

## Context
Tests should be fast, just enough to validate the important parts, and need no network, yt-dlp or ffmpeg on the host.

## Decision
- **Vitest** for everything. Server tests run in the `node` environment, web tests in `jsdom` with React Testing Library.
- **Unit tests:**
  - name sanitiser, `%` escaping for `-o`, and collision suffixing;
  - path-safety helper;
  - yt-dlp output parser (progress, FORMATS including empty or size-less lists, FINAL, PP, ERROR lines);
  - job manager state machine, using a **fake yt-dlp** (a small Node script emitting recorded lines, honouring SIGTERM);
  - library reconcile against temp dirs (added, removed, changed and renamed-outside files; pruning), using a **fake media prober and thumbnailer** adapter;
  - the serial mutation queue: a rename or finalise during a rescan is never pruned.
- **One API integration test:** Hono app + fake yt-dlp + temp dirs (create → progress → done → file appears in library; cancel removes temp).
- **UI tests:** a few RTL tests (submit form, job card states, rename/delete flow) with a mocked API.
- **Manual smoke:** `scripts/smoke.sh` builds the image and does a real download in a container. It is not part of `npm test`.
- **Dev environment:** a dev container (compose service with the repo mounted) for running the real server with yt-dlp and ffmpeg. `npm test` and `npm run check` also run on the host.

## Consequences
- The suite runs in seconds with no network. Real yt-dlp behaviour is covered by the research notes, the recorded fixtures and the smoke script.
