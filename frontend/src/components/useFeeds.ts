import { useCallback, useEffect, useState } from 'react'
import { fetchFeed, loadFeedUrls, type FeedKind, type FeedUrls } from '../lib/feeds'
import type { FeedEvent } from '../lib/sourceTypes'

export type FeedState =
  | { status: 'loading' }
  | { status: 'ok'; events: FeedEvent[]; fetchedAt: string }
  | { status: 'error'; error: string }

export interface Feeds {
  urls: FeedUrls
  timetable?: FeedState
  deadlines?: FeedState
  reload: () => void
}

/**
 * Loads the personal calendar feeds once per page load (and when `version` changes after the
 * links are edited). Shared by the overview, the course panel and settings.
 */
export function useFeeds(version: number): Feeds {
  const [urls, setUrls] = useState<FeedUrls>(loadFeedUrls)
  const [state, setState] = useState<Partial<Record<FeedKind, FeedState>>>({})
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const next = loadFeedUrls()
    setUrls(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
  }, [version])

  useEffect(() => {
    let cancelled = false
    const next: Partial<Record<FeedKind, FeedState>> = {}
    for (const kind of ['timetable', 'deadlines'] as const) {
      const url = urls[kind]
      if (!url) continue
      next[kind] = { status: 'loading' }
      fetchFeed(kind, url)
        .then(r => { if (!cancelled) setState(s => ({ ...s, [kind]: { status: 'ok', events: r.events, fetchedAt: r.fetchedAt } })) })
        .catch(e => { if (!cancelled) setState(s => ({ ...s, [kind]: { status: 'error', error: e instanceof Error ? e.message : 'Kalendář se nepodařilo načíst.' } })) })
    }
    setState(next)
    return () => { cancelled = true }
  }, [urls, tick])

  const reload = useCallback(() => setTick(n => n + 1), [])
  return { urls, timetable: state.timetable, deadlines: state.deadlines, reload }
}
