import { useMemo, useSyncExternalStore } from 'react'

export type Route = 'downloads' | 'library'

/** What the Library shows: every file, the files outside any folder, or one folder (ADR 0015). */
export type FolderView = { kind: 'all' } | { kind: 'root' } | { kind: 'folder'; name: string }

const LIBRARY = '#/library'
const NO_FOLDER = `${LIBRARY}/no-folder`
const FOLDER = `${LIBRARY}/folder/`

const currentHash = (): string => window.location.hash

function routeOf(hash: string): Route {
  return hash === LIBRARY || hash.startsWith(`${LIBRARY}/`) ? 'library' : 'downloads'
}

function folderViewOf(hash: string): FolderView {
  if (hash === NO_FOLDER) return { kind: 'root' }
  if (hash.startsWith(FOLDER)) {
    try {
      const name = decodeURIComponent(hash.slice(FOLDER.length))
      if (name) return { kind: 'folder', name }
    } catch {
      // A hand-edited, badly encoded hash shows every file.
    }
  }
  return { kind: 'all' }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return (): void => window.removeEventListener('hashchange', onChange)
}

export function routeHref(route: Route): string {
  return route === 'library' ? LIBRARY : '#/'
}

export function libraryHref(view: FolderView): string {
  if (view.kind === 'root') return NO_FOLDER
  if (view.kind === 'folder') return FOLDER + encodeURIComponent(view.name)
  return LIBRARY
}

export function useRoute(): [Route, (route: Route) => void] {
  const route = routeOf(useSyncExternalStore(subscribe, currentHash))
  return [route, (next: Route) => window.location.assign(routeHref(next))]
}

/** The Library's folder selection, kept in the URL so reload and Back keep it. */
export function useFolderView(): [FolderView, (view: FolderView, replace?: boolean) => void] {
  const hash = useSyncExternalStore(subscribe, currentHash)
  const view = useMemo(() => folderViewOf(hash), [hash])
  return [
    view,
    (next: FolderView, replace = false): void => {
      const href = libraryHref(next)
      if (replace) window.location.replace(href)
      else window.location.assign(href)
    },
  ]
}
