import { type CSSVariablesResolver, createTheme, type MantineTheme } from '@mantine/core'

export const theme = createTheme({
  primaryColor: 'blue',
  // Shade 6 fails 4.5:1 contrast with white text on filled buttons.
  primaryShade: 8,
  defaultRadius: 'sm',
})

/**
 * Colour roles for both colour schemes (ADR 0014). Components use these, or Mantine's own
 * scheme-aware variables, instead of fixed palette shades.
 */
export const cssVariablesResolver: CSSVariablesResolver = (t: MantineTheme) => ({
  variables: {},
  light: {
    '--app-color-page': t.colors.gray[0],
    '--app-color-inset': t.colors.gray[0],
    '--app-color-inset-strong': t.colors.gray[1],
    '--app-color-muted': t.colors.gray[7],
    '--app-color-strong': t.colors.dark[9],
    '--app-color-accent': t.colors.blue[9],
    '--app-color-accent-icon': t.colors.blue[8],
    '--app-color-error': t.colors.red[9],
    '--app-color-success': t.colors.green[9],
    '--app-color-teal': t.colors.teal[9],
    '--app-color-border': t.colors.gray[3],
    '--app-color-divider': t.colors.gray[2],
    '--app-color-hover': t.colors.gray[1],
    '--app-color-card-hover': t.colors.gray[2],
    '--app-color-selection-bar': t.colors.blue[0],
    '--app-color-selection-bar-border': 'rgb(34 139 230 / 0.18)',
    '--app-color-empty-icon': t.colors.gray[5],
    '--app-color-chart-unavailable': t.colors.gray[3],
    '--app-color-job-done': t.colors.green[3],
    '--app-color-job-failed': t.colors.red[3],
    '--app-color-job-skipped': t.colors.teal[3],
    '--app-color-job-interrupted': t.colors.orange[3],
    '--app-color-log-warn-bg': 'rgb(253 126 20 / 0.07)',
    '--app-color-log-error-bg': 'rgb(250 82 82 / 0.07)',
  },
  dark: {
    '--app-color-page': t.colors.dark[8],
    '--app-color-inset': t.colors.dark[6],
    '--app-color-inset-strong': t.colors.dark[5],
    '--app-color-muted': t.colors.dark[1],
    '--app-color-strong': t.colors.dark[0],
    '--app-color-accent': t.colors.blue[4],
    '--app-color-accent-icon': t.colors.blue[4],
    '--app-color-error': t.colors.red[4],
    '--app-color-success': t.colors.green[4],
    '--app-color-teal': t.colors.teal[4],
    '--app-color-border': t.colors.dark[4],
    '--app-color-divider': t.colors.dark[4],
    '--app-color-hover': t.colors.dark[6],
    '--app-color-card-hover': t.colors.dark[6],
    '--app-color-selection-bar': '#142b40',
    '--app-color-selection-bar-border': 'rgb(77 171 247 / 0.28)',
    '--app-color-empty-icon': t.colors.dark[3],
    '--app-color-chart-unavailable': t.colors.dark[2],
    '--app-color-job-done': t.colors.green[9],
    '--app-color-job-failed': t.colors.red[9],
    '--app-color-job-skipped': t.colors.teal[9],
    '--app-color-job-interrupted': t.colors.orange[9],
    '--app-color-log-warn-bg': 'rgb(253 126 20 / 0.1)',
    '--app-color-log-error-bg': 'rgb(250 82 82 / 0.1)',
    // Mantine's dark grey light variant is darker than the surface; chips and badges read as holes.
    '--mantine-color-gray-light': t.colors.dark[5],
    '--mantine-color-gray-light-hover': t.colors.dark[4],
  },
})
