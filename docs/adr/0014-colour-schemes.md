# 0014 — Colour schemes

## Context

The UI is used at all hours, often beside other apps in a dark theme, so it offers a light and a dark colour scheme. Mantine (ADR 0002) supports both, but its scheme switch only covers its own components. Any colour fixed to one palette shade keeps its light value in the dark scheme and becomes unreadable there.

## Decision

**Choosing the scheme**

- The user picks System, Light or Dark. System is the default and follows the device's setting, including changes while the app is open.
- The choice is stored per browser. There is no server setting.
- The stored choice is applied before the first paint, so a dark page never flashes light on load. Native scrollbars and form controls follow the scheme.

**Colours**

- **Every colour in the web UI comes from a role that has a value in each scheme:** Mantine's own scheme-aware variables where one fits, otherwise an app role defined for both schemes in the theme. Code never uses a fixed palette shade or colour literal.
- **The only fixed colours** are ones that read the same on both backgrounds, mainly colours on top of images (thumbnail overlays, badges, the player), plus a few deliberate exceptions. A convention test fails on any fixed colour that isn't on its list of exceptions, each with its reason.
- Dark values come from Mantine's dark scale.
- Text roles keep a contrast of at least 4.5:1 in both schemes; Mantine's dimmed description text is the known exception. Filled buttons keep one fill in both schemes, dark enough for white text.

## Consequences

- A new colour means picking a role, or adding one with a value for each scheme. The convention test catches a fixed shade.
- Roles are plain CSS variables, so they work in CSS modules and in Mantine style props alike.
- Screenshots and the demo are rendered in both schemes (ADR 0011), which doubles the time the screenshot run takes. The README carries both sets and picks one by the reader's scheme.
