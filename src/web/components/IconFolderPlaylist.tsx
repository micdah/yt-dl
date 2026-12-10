import { createReactComponent } from '@tabler/icons-react'

/** A folder linked to a playlist (ADR 0016): Tabler's folder with a play mark. */
export const IconFolderPlaylist = createReactComponent(
  'outline',
  'folder-playlist',
  'FolderPlaylist',
  [
    [
      'path',
      {
        d: 'M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2',
        key: 'svg-0',
      },
    ],
    ['path', { d: 'M10.5 10.2v5.6l4.4 -2.8z', fill: 'currentColor', key: 'svg-1' }],
  ],
)
