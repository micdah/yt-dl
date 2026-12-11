# 0013 — CI and releases

## Context

Every change should pass the same checks before it reaches `master`, and every merge should produce an image users can pull instead of building it themselves. The real-download smoke test depends on YouTube, which often blocks GitHub-hosted runner IPs.

## Decision

- **GitHub Actions, two workflows** in `.github/workflows/`:
  - `pr.yml` (CI Test) runs on pull requests to `master`:
    - job `checks`: `npm ci`, `npm run check`, `npm test`;
    - job `smoke`: `test/smoke/smoke.sh --skip-download` (builds the image, checks that it refuses a root-owned `/downloads`, starts it, checks that it runs as the owner of `/downloads` and serves relative asset URLs), then the full `test/smoke/smoke.sh` as a **non-blocking** step (`continue-on-error`). A YouTube block on the runner shows as a failed step but doesn't fail the PR. A broken image or server does;
    - job `screenshots`: `npm run screenshots` (ADR 0012), so every PR, Renovate's included, shows how the UI looks. Each image is uploaded as its own unzipped artifact (`archive: false`), kept 14 days, and linked from the job summary. The summary links rather than embeds them: artifact downloads need a signed-in GitHub session, which image embeds don't have. Adding an image to the script, a screenshot or the demo, also means adding its upload step and summary link.
  - `build.yml` (CI Build) runs on pushes to `master` (and by hand, on `master` only): a `test` job repeats `check` and `test` (not smoke) with a read-only token, then a `release` job builds and pushes the image and tags the commit. Only `release` gets write permissions, so dependency install scripts never see a write token.
- **Version:** `<major>.<minor>.<run>`. Major and minor come from `version` in `package.json`; the patch is the `build.yml` run number. Bump major or minor by editing `package.json`. Run numbers count every run, so patch numbers can have gaps.
- **Git tag:** `v<version>` on the built commit, pushed only after the image push succeeds.
- **Image:** `ghcr.io/micdah/yt-dl`, tagged `<version>` and `latest`, with OCI labels from `docker/metadata-action` (source, revision, version, license). The source label links the package to the repository.
- **Platform:** `linux/amd64` only, since the Dockerfile pins the x86_64 `yt-dlp_musllinux` binary (ADR 0004, 0005).
- `build.yml` runs one at a time (`concurrency`), so versions and tags are created in order. A newer run cancels one still waiting, so a merge followed quickly by another may get no image or tag of its own; `latest` still ends up on the newest commit.
- Third-party actions are pinned to a release's commit SHA with the version in a trailing comment; Renovate keeps them current (ADR 0014).

## Consequences

- Required status checks (`checks`, `smoke`) and the package's visibility are set in the GitHub settings, not in the repo. `screenshots` isn't required: it depends on picsum.photos for the mock's thumbnails, and its output is for review, not a pass/fail check.
- CI renders with the runner's fonts, so its screenshots can differ slightly from the committed ones, which are rendered locally.
- Re-running an older `build.yml` run moves `latest` back to that run's version.
- The real download is only verified when it isn't blocked; a failing non-blocking step needs a look, since it can also mean a broken yt-dlp invocation.
