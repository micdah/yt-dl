# 0003 — Adaptive polling for live updates

## Context

The UI must show live job progress and survive reloads or closed tabs. Server-sent events would need an event bus and are sensitive to reverse-proxy buffering. Only the job list changes continuously; the library doesn't.

## Decision

- **The UI polls; the server never pushes.** The server answers GETs from its in-memory and database state.
- **Jobs:** the UI polls the full job list, which is small. It polls about once a second while any job is queued or active, every several seconds when nothing is, which still catches jobs started from another device, and not at all while the tab is hidden, refetching at once when it becomes visible again. The initial load and reloads use the same request.
- **Library revision:** the job poll also carries the library's revision, a counter the server bumps whenever the library changes (ADR 0009). It starts from the clock, so a restarted server never reports a revision a client already holds.
- **Library:** no live updates. The library and its folders are fetched when the Library view opens (which rescans, ADR 0009), after a change made in the UI, and whenever the polled revision differs from the last one seen. That catches finished downloads even if the job's brief `done` state was never observed (ADR 0008). There is also a manual refresh.
- **Other live views,** such as the server log viewer (ADR 0016), follow the same pattern: poll only while open and the tab is visible, and back off after a failed poll.
- **Mutations** are regular REST calls, followed by a refetch.

## Consequences

- No server push machinery.
- Progress updates about once a second, which is plenty.
- Changes made to the download directory outside the app appear the next time the Library is opened or refreshed.
