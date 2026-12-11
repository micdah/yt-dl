import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'

const AT_BOTTOM_PX = 24

export interface FollowBottom {
  following: boolean
  /** After new rows: stays at the bottom while following. */
  afterAppend: () => void
  /** After a row opens or closes: the list stays put, and follows only if still at the bottom. */
  afterToggle: () => void
  jumpToBottom: () => void
}

/**
 * Keeps a scrolling list pinned to its bottom while the user is there, as a terminal does.
 * Only the user's own scrolling turns following on or off: scroll events arrive a frame late, so
 * the list's own jumps are recognised by their position. While following, the list is re-pinned
 * whenever its box changes size (status line, a resize re-wrapping rows), not only on new rows.
 */
export function useFollowBottom(list: RefObject<HTMLElement | null>): FollowBottom {
  const followingRef = useRef(true)
  const [following, setFollowing] = useState(true)
  const pinnedTop = useRef(-1)

  const setFollowingTo = useCallback((value: boolean) => {
    followingRef.current = value
    setFollowing(value)
  }, [])

  const pin = useCallback(() => {
    const element = list.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    pinnedTop.current = element.scrollTop
  }, [list])

  const atBottom = useCallback(() => {
    const element = list.current
    if (!element) return true
    return element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_PX
  }, [list])

  useEffect(() => {
    const element = list.current
    if (!element) return
    const onScroll = (): void => {
      // A late event from our own pin never stops following, but the user landing there resumes it.
      if (element.scrollTop === pinnedTop.current) {
        if (!followingRef.current && atBottom()) setFollowingTo(true)
        return
      }
      setFollowingTo(atBottom())
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    const observer = new ResizeObserver(() => {
      if (followingRef.current) pin()
    })
    observer.observe(element)
    return (): void => {
      element.removeEventListener('scroll', onScroll)
      observer.disconnect()
    }
  }, [list, pin, atBottom, setFollowingTo])

  return useMemo(
    () => ({
      following,
      afterAppend: (): void => {
        if (followingRef.current) pin()
      },
      afterToggle: (): void => setFollowingTo(atBottom()),
      jumpToBottom: (): void => {
        setFollowingTo(true)
        pin()
      },
    }),
    [following, pin, atBottom, setFollowingTo],
  )
}
