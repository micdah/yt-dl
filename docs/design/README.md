# Design

The HTTP API contract is in [`api.md`](api.md).

## Design decisions

- **Name preview:** pasting a URL shows title, uploader and duration, with a fixed `[<id>].mp4` suffix next to the file name (ADR 0008, `POST /api/probe`).
- **No Video/Audio switch:** every download is the best video + audio (ADR 0006).
- **File name prefilled** with the suggestion, so you can tweak it. A reset button appears once it's edited, and `customName` is sent only when it differs from the suggestion (ADR 0007). Changing the URL always replaces the name with the new video's suggestion (ADR 0008).
- **Library gallery:** the thumbnail fills the whole tile. Title and duration overlay it; details and the `⋯` menu show on hover/focus, and always on touch. Tight 8 px grid, 16:9 tiles. The `[id].ext` suffix shows in rename and player, not on tiles.
- **Library defaults:** sort by name ascending; the search field has an inline clear button (ADR 0010).
- **Library counter:** file count and summed size of the shown files, e.g. `10 files · 9.8 GB`, or `1 of 10 files · 953 MB` while filtering.
- **Header source link:** a small GitHub icon links to the source code (`repository.url` in `package.json`), as the AGPL-3.0 asks of hosted versions.
- **Light theme only.** Dark mode can be added with Mantine's `defaultColorScheme="auto"`.
- **Colour contrast:** primary filled buttons use Mantine blue shade 8 (`primaryShade: 8` in `src/web/theme.ts`), because shade 6 fails 4.5:1 with white text.
