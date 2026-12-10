# 0017 — Colour schemes

## Context

The UI is used at all hours, often beside other apps in a dark theme, so it offers a light and a dark colour scheme. Mantine (ADR 0002) supports both, but its scheme switch only covers its own components: any colour fixed to one palette shade, such as `c="gray.7"` or `var(--mantine-color-gray-0)`, keeps its light value in the dark scheme and becomes unreadable there.

## Decision

**Choosing the scheme**

- The header has a Theme menu with System, Light and Dark (see `docs/design/README.md`). System is the default and follows the device's setting, including changes while the app is open.
- The choice is stored per browser by Mantine's local-storage manager (`mantine-color-scheme-value`). There is no server setting.
- An inline script in `src/web/index.html` applies the stored choice before the first paint, as Mantine's `ColorSchemeScript` does, so a dark page never flashes light on load. Mantine sets `color-scheme` on the root, so native scrollbars and form controls follow.

**Colours**

- Every colour in the web UI comes from a role variable that has a value in each scheme:
  - Mantine's own scheme-aware variables where one fits: `--mantine-color-body` for surfaces, `--mantine-color-default-border` for input borders, `--mantine-color-blue-light` for selected items, and Mantine's component colours.
  - Otherwise an app role, `--app-color-<role>`, defined for both schemes by `cssVariablesResolver` in `src/web/theme.ts`: page and inset backgrounds, muted and strong text, accent, error, success and teal text, accent icons, borders and dividers, hover backgrounds, the selection bar, the empty-state icon, the job state borders and the playlist placement chart's "Unavailable" segment.
- The dark values come from Mantine's dark scale: page `dark.8`, surfaces `dark.7`, inset boxes `dark.6` and `dark.5`, secondary text `dark.1`. Text in a status colour moves from shade 9 to shade 4, and job borders from shade 3 to shade 9. Mantine's dark grey light variant is raised to `dark.5`, so grey badges and chips sit above the surface rather than below it.
- Filled buttons keep one fill in both schemes so white text stays above 4.5:1: primary buttons are blue shade 8 (about 5:1), and the filled Delete buttons in confirmation dialogs are red shade 9 (about 5.4:1).
- Colours that sit on images keep one value in both schemes: thumbnail backdrops and scrims, folder pills, duration and resolution badges, selection checkboxes and rings on thumbnails, the drag image and the player. So do the missing-thumbnail stand-in, the progress fills, the other placement chart colours, and the drop-target outlines and resize bar of the folder column, which read on both backgrounds.
- `test/conventions/colourRoles.spec.ts` fails on any fixed palette shade or colour literal in `src/web` beyond a list of these exceptions, each counted per file and given its reason.

**Screenshots**

- `npm run screenshots` renders every README image and the demo in both schemes; dark files carry a `-dark` suffix. The README picks one with `<picture>` and `prefers-color-scheme` (ADR 0012, ADR 0013).

## Consequences

- A new colour means picking a role, or adding one to `theme.ts` with a value for each scheme. The guard spec catches a fixed shade.
- Role variables are plain CSS, so they work in CSS modules and in Mantine style props (`c="var(--app-color-muted)"`) alike.
- The screenshot run and the CI screenshot job take about twice as long, and the README carries two sets of images.
