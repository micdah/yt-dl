# Architecture Decision Records

Each ADR records one decision: context, decision, consequences. Research backing them is in `docs/research/`.

**Coherence rule.** Whenever an ADR is added, changed or deleted:

1. Re-read all ADRs and fix any that contradict each other.
2. Check research notes, design docs, the API contract and the code against the change. Raise any discrepancy and decide how to resolve it (update the work, amend the ADR, or accept and note it). Never fix it silently.

| #    | Title                                                                | Status   |
| ---- | -------------------------------------------------------------------- | -------- |
| 0001 | [yt-dlp as the download engine](0001-yt-dlp-download-engine.md)      | Accepted |
| 0002 | [Tech stack and project layout](0002-tech-stack.md)                  | Accepted |
| 0003 | [Adaptive polling for job updates](0003-adaptive-polling.md)         | Accepted |
| 0004 | [Container image, runtime user and paths](0004-container-runtime.md) | Accepted |
| 0005 | [Keeping yt-dlp up to date](0005-yt-dlp-updates.md)                  | Accepted |
| 0006 | [Download format and post-processing](0006-download-format.md)       | Accepted |
| 0007 | [File naming](0007-file-naming.md)                                   | Accepted |
| 0008 | [URL handling and playlists](0008-urls-and-playlists.md)             | Accepted |
| 0009 | [Job lifecycle, concurrency and persistence](0009-job-lifecycle.md)  | Accepted |
| 0010 | [Library](0010-library.md)                                           | Accepted |
| 0011 | [Security posture](0011-security.md)                                 | Accepted |
| 0012 | [Testing strategy](0012-testing.md)                                  | Accepted |
| 0013 | [CI and releases](0013-ci-and-releases.md)                           | Accepted |
| 0014 | [Dependency updates](0014-dependency-updates.md)                     | Accepted |
| 0015 | [Library folders](0015-library-folders.md)                           | Accepted |
| 0016 | [Playlist-linked folders](0016-playlist-linked-folders.md)           | Accepted |
| 0017 | [Colour schemes](0017-colour-schemes.md)                             | Accepted |
| 0018 | [Schema-first HTTP API](0018-schema-first-api.md)                    | Accepted |
| 0019 | [Server logging](0019-server-logging.md)                             | Accepted |
