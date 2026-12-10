# yt-dl

## Docs

- `docs/adr/` is the source of truth for how and why things work. Read the relevant ADR before changing behaviour, and follow the coherence rule in `docs/adr/README.md`.
- HTTP API contract: `docs/design/api.md`. Keep it in sync with `src/shared/api.ts`, the server routes, `src/web/data/client.ts` and its in-memory mock `test/support/mockClient.ts`.
- UI decisions: `docs/design/README.md`. yt-dlp findings behind the ADRs: `docs/research/`.

## Code

- Node runs the server's `.ts` files directly via type stripping (ADR 0002): no enums, namespaces or parameter properties, and type-only imports must use `import type`.
- Unit tests sit beside their source as `*.spec.ts(x)`; all other test code lives in `test/` (ADR 0012). Production code never imports from `test/` or a spec file.
- Web colours come from scheme-aware role variables (`--app-color-*` in `src/web/theme.ts`, or Mantine's own), never fixed palette shades like `gray.7` (ADR 0017).

## Commands

- `npm run check`: Biome + tsc. `npm run format` applies Biome fixes.
- `npm test`: the whole suite, no network, yt-dlp or ffmpeg needed.
- `npm run dev:mock`: UI against the in-memory mock API, no server.
- `npm run screenshots`: regenerates the README screenshots and animated demo (`demo.webp`) in `docs/screenshots/` from the mock UI, in the light and dark colour schemes (`*-dark.*`). Run it whenever a change alters what the Downloads, playlist, Library, linked-folder or player screenshots or the demo show (layout, styling, wording, mock seed data), look at the result, and include the new images in the same change.
- The real server needs yt-dlp and ffmpeg, so it runs only in the container (`compose.dev.yaml`; see README "Development").
