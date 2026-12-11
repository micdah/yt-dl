# 0003 — Adaptive polling for job updates

## Context

The UI must show live job progress and survive reloads or tabs closing. SSE would need an event bus and is sensitive to reverse-proxy buffering. Only the job list changes continuously; the library doesn't.

## Decision

- **Jobs:** the UI polls `GET /api/jobs` (full list, small payload):
  - about every **1 s** while any job is queued or active;
  - about every **10 s** when nothing is active, which still catches jobs started from another device;
  - **paused** while the tab is hidden, with an immediate refetch on focus or visibility.

  The initial load and reloads use the same endpoint.
- `GET /api/jobs` returns `{ jobs, slots, libraryRev }` (`JobsResponse`, ADR 0018). `libraryRev` is a counter the server bumps whenever the library index changes (ADR 0010). It is seeded from the clock at start, so a restarted server never reports a revision a client already holds.
- **Library:** no live updates. It is fetched when the Library view opens (which triggers a rescan, ADR 0010), after a rename, move, delete or folder change made in the UI, and whenever a polled `libraryRev` differs from the one the client last saw. The folder list (ADR 0015) is fetched with it, and again whenever the polled `libraryRev` changes. That catches finished downloads even if the 10 s `done` state was never observed (ADR 0009). There is also a manual refresh button.
- **Server log:** the log viewer polls `GET /api/logs` for entries written since its last cursor, about every **2 s** while it is open (every 5 s after a failed poll), paused while the tab is hidden; closed, it doesn't poll (ADR 0019).
- Mutations (create, cancel, retry, dismiss, rename, move, delete, and folder create, rename and delete) are regular REST calls, followed by a refetch.

## Consequences

- No server push machinery. The server just answers GETs from in-memory and DB state.
- Progress granularity is about 1 s, which is plenty.
- Changes made outside the app to the download dir appear the next time the Library is opened or refreshed.
