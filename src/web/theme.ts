import { createTheme } from '@mantine/core'

export const theme = createTheme({
  primaryColor: 'blue',
  // Shade 6 fails 4.5:1 contrast with white text on filled buttons.
  primaryShade: 8,
  defaultRadius: 'sm',
})
