# 0014 — Dependency updates

## Context

Versions are pinned exactly: npm packages in `package.json`, GitHub Actions by commit SHA (ADR 0013), the yt-dlp baseline in the Dockerfile (ADR 0005). Pins only stay safe if something keeps bumping them, and every merge to `master` publishes an image (ADR 0013).

## Decision

- **Renovate**, run by the Mend Renovate GitHub App, configured in `renovate.json`. Its PRs go through the same required checks as any other PR (ADR 0013).
- **What it updates:**
  - npm dependencies and devDependencies;
  - GitHub Actions, keeping the SHA pins and their `# vX.Y.Z` comments (`helpers:pinGitHubActionDigests`), and setup-node's `node-version`;
  - the `node:26-alpine` base image tag. The tag isn't digest-pinned, so each image build picks up Alpine and Node patch releases without a PR;
  - the yt-dlp baseline (`YTDLP_VERSION` in the Dockerfile) through a regex custom manager on GitHub releases. The build checks the binary against that release's `SHA2-256SUMS`, so a bump needs no other change.
  - the Swagger UI version that `/api/docs` loads from jsDelivr (`SWAGGER_UI_VERSION` in `src/server/http/routes/docs.ts`, ADR 0018), through a regex custom manager on the `swagger-ui-dist` npm package.
  - `docs/` is ignored; its scratch Dockerfile is never built.
- **Batching:** updates are opened early on Mondays (00:00–06:00 UTC). Non-major updates share one PR (`group:allNonMajor`), except yt-dlp, which always gets one PR of its own (also across a year boundary, which its date versions make a major) because it changes download behaviour. Majors get a PR per package or per monorepo group (`group:monorepos`, e.g. React or Mantine). Security updates, found through the OSV database (`osvVulnerabilityAlerts`), ignore the schedule.
- **Node majors** (the image, `node-version` in CI and `@types/node`, matched by dependency name) are grouped and only opened after approval on the Dependency Dashboard issue. A Node major also means updating the README, ADR 0002 and ADR 0004, and `engines` if the minimum changes. Renovate offers the image and CI majors only once the release is LTS, while `@types/node` majors appear on release, so approve the group only when it holds the runtime major too.
- **No automerge.** Every Renovate PR is merged by hand.
- Commit messages use conventional prefixes (`semanticCommits`): `fix(deps):` for production `dependencies`, `chore(deps):` for everything else.

## Consequences

- Each merged Renovate PR publishes a new image version.
- A major update of a package whose major ADR 0002 names (React, Mantine, Vite, TypeScript, Hono, zod, pino, Biome, Vitest) updates ADR 0002 in the same PR.
- An update of `zod` or `@hono/zod-openapi` can change the generated OpenAPI document; its PR then fails the `docs/design/openapi.json` check until `npm run openapi` is run on the branch and committed by hand (ADR 0018). CI doesn't regenerate it: that would need a write token in a job that runs the updated dependencies, which ADR 0013 avoids.
- A Biome update, even a patch in the grouped non-major PR, can change what the nursery rule `useExplicitType` reports (ADR 0002); the PR then fails `npm run check` until the new diagnostics are fixed on the branch.
- The yt-dlp checksum comes from the same release as the binary, so it catches a corrupt download but not a tampered release.
- A yt-dlp PR's real-download smoke step is non-blocking (ADR 0013), so check that step before merging.
