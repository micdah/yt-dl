# Architecture Decision Records

Each ADR records a decision: what was decided, why, and the rules that changes in its area must keep. Research backing them is in `docs/research/`.

## What an ADR holds

- **Context:** the forces and constraints behind the decision.
- **Decision:** the concept and its rules, stated as current fact. A rule is an invariant a future change must keep, such as "yt-dlp never sees user text except the URL after `--`".
- **Consequences:** the trade-offs accepted.

An ADR leaves out what the code, the schemas or another doc already say: field, type and response shapes, endpoint paths, CLI flags, source paths, configuration keys and defaults, package versions, tuning values, UI wording, lists of tests and npm scripts. An order of magnitude is fine where the magnitude is the decision ("about a second while jobs run"). These details live in the code, the zod schemas and OpenAPI document, the README (operator configuration), `docs/design/` (UI and API conventions) and `docs/research/` (findings).

Test for each sentence: if it changed, would that be a new decision? If not, it doesn't belong in an ADR.

## When to change an ADR

- A feature can grow within the existing rules without touching an ADR.
- Edit an ADR when a decision or one of its rules changes. ADRs are edited in place; git keeps their history.
- Add an ADR only for a new concept that no existing ADR covers.

**Coherence rule.** Whenever an ADR is added, changed or deleted:

1. Re-read all ADRs and fix any that contradict each other.
2. Check the governing docs (`docs/design/`, CLAUDE.md, the README's instructions) and the code against the change. Raise any discrepancy and decide how to resolve it (update the work, amend the ADR, or accept and note it). Never fix it silently.

Research notes are dated records of what was found. They don't change to follow the code.

## Index

| #    | Title                                                                       |
| ---- | --------------------------------------------------------------------------- |
| 0001 | [Downloading with yt-dlp](0001-downloading-with-yt-dlp.md)                  |
| 0002 | [Tech stack and project layout](0002-tech-stack.md)                         |
| 0003 | [Adaptive polling for live updates](0003-adaptive-polling.md)               |
| 0004 | [Container image, runtime user and paths](0004-container-runtime.md)        |
| 0005 | [Keeping yt-dlp up to date](0005-yt-dlp-updates.md)                         |
| 0006 | [File naming](0006-file-naming.md)                                          |
| 0007 | [URL handling and playlists](0007-urls-and-playlists.md)                    |
| 0008 | [Job lifecycle, concurrency and persistence](0008-job-lifecycle.md)         |
| 0009 | [Library](0009-library.md)                                                  |
| 0010 | [Security posture](0010-security.md)                                        |
| 0011 | [Testing strategy](0011-testing.md)                                         |
| 0012 | [CI, releases and dependency updates](0012-ci-releases-and-dependencies.md) |
| 0013 | [Playlist-linked folders](0013-playlist-linked-folders.md)                  |
| 0014 | [Colour schemes](0014-colour-schemes.md)                                    |
| 0015 | [Schema-first HTTP API](0015-schema-first-api.md)                           |
| 0016 | [Server logging](0016-server-logging.md)                                    |
