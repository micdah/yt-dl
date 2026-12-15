# Contributing

Setup, commands and the smoke test are in the README's [Development](README.md#development) section. Decisions and the rules changes must keep are in [`docs/adr/`](docs/adr/).

## Dependency updates

Renovate opens the update PRs ([ADR 0012](docs/adr/0012-ci-releases-and-dependencies.md)); its schedule and grouping are in [`renovate.json`](renovate.json). Nothing merges on its own, so a maintainer reviews each PR:

- **yt-dlp:** before merging, check the PR's real-download smoke step. It can't fail the PR, because YouTube often blocks CI runners, so a failure there needs a look: it can also mean the new release broke how the app calls yt-dlp.
- **Node major:** Renovate groups the Docker base image, CI's `node-version` and `@types/node`, and opens the group only once it is approved on the dependency dashboard. Approve it only when it holds the runtime major, not just the type definitions. Before merging, update the Node version the README's Development section asks for, and `engines` in `package.json` when the minimum changes.
