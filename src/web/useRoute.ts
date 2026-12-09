import { useSyncExternalStore } from 'react'

export type Route = 'downloads' | 'library'

function currentRoute(): Route {
  return window.location.hash === '#/library' ? 'library' : 'downloads'
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export function routeHref(route: Route): string {
  return route === 'library' ? '#/library' : '#/'
}

export function useRoute(): [Route, (route: Route) => void] {
  const route = useSyncExternalStore(subscribe, currentRoute)
  return [route, (next) => window.location.assign(routeHref(next))]
}
