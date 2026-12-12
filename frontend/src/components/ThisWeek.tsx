import { useEffect, useState } from 'react'
import { CalendarClock, MapPin, RefreshCw } from 'lucide-react'
import { fetchFeed, loadFeedUrls, timetableSummary, upcomingDeadlines, type FeedKind } from '../lib/feeds'
import type { FeedEvent } from '../lib/sourceTypes'
import type { StudyState } from '../lib/model'

type Loaded = { events: FeedEvent[]; fetchedAt: string } | { error: string } | 'loading'

const time = (iso: string) => new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })
const when = (iso: string) => new Date(iso).toLocaleString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Today's classes from the HUB timetable and the next deadlines from Moodle. Rendered only
 * when at least one feed URL is set in settings; `version` changes when those URLs change.
 */
export default function ThisWeek({ state: s, version, onCourse }: { state: StudyState; version: number; onCourse: (code: string) => void }) {
  const [urls, setUrls] = useState(loadFeedUrls)
  const [feeds, setFeeds] = useState<Partial<Record<FeedKind, Loaded>>>({})
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const next = loadFeedUrls()
    setUrls(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
  }, [version])

  useEffect(() => {
    let cancelled = false
    for (const kind of ['timetable', 'deadlines'] as const) {
      const url = urls[kind]
      if (!url) continue
      setFeeds(f => ({ ...f, [kind]: 'loading' }))
      fetchFeed(kind, url)
        .then(r => !cancelled && setFeeds(f => ({ ...f, [kind]: { events: r.events, fetchedAt: r.fetchedAt } })))
        .catch(e => !cancelled && setFeeds(f => ({ ...f, [kind]: { error: e instanceof Error ? e.message : 'Kalendář se nepodařilo načíst.' } })))
    }
    return () => { cancelled = true }
  }, [urls, reload])

  if (!urls.timetable && !urls.deadlines) return null
  const known = new Set(s.courses.map(c => c.code))
  const courseButton = (code: string | null) => code && known.has(code)
    ? <button type="button" className="feed-code" onClick={() => onCourse(code)}>{code}</button>
    : code ? <span className="feed-code">{code}</span> : null

  const timetable = feeds.timetable
  const deadlines = feeds.deadlines
  const summary = timetable && typeof timetable === 'object' && 'events' in timetable ? timetableSummary(timetable.events) : null
  const upcoming = deadlines && typeof deadlines === 'object' && 'events' in deadlines ? upcomingDeadlines(deadlines.events).slice(0, 6) : null

  return <section className="surface this-week">
    <div className="section-title">
      <h2>Tento týden</h2>
      <button type="button" className="text-button" onClick={() => setReload(n => n + 1)}><RefreshCw size={14} />Obnovit</button>
    </div>
    <div className="this-week-body">
      {urls.timetable && <div className="feed-column">
        <h3>Dnes{summary && <span className="small muted"> · {Math.round(summary.weekHours)} h výuky za 7 dní</span>}</h3>
        {timetable === 'loading' && <p className="small muted">Načítám rozvrh…</p>}
        {timetable && typeof timetable === 'object' && 'error' in timetable && <p className="small feed-error">{timetable.error}</p>}
        {summary && !summary.todays.length && <p className="small muted">Dnes žádná výuka.{summary.next && ` Další: ${when(summary.next.start)}, ${summary.next.summary}.`}</p>}
        {summary?.todays.map(e => <div className="feed-event" key={e.uid}>
          <span className="feed-time">{time(e.start)}{e.end && `–${time(e.end)}`}</span>
          <span className="feed-summary">{e.summary}{e.location && <small><MapPin size={11} />{e.location}</small>}</span>
          {courseButton(e.courseCode)}
        </div>)}
      </div>}
      {urls.deadlines && <div className="feed-column">
        <h3>Termíny na 14 dní</h3>
        {deadlines === 'loading' && <p className="small muted">Načítám termíny…</p>}
        {deadlines && typeof deadlines === 'object' && 'error' in deadlines && <p className="small feed-error">{deadlines.error}</p>}
        {upcoming && !upcoming.length && <p className="small muted">Žádné termíny v nejbližších dvou týdnech.</p>}
        {upcoming?.map(e => <div className="feed-event" key={e.uid}>
          <span className="feed-time"><CalendarClock size={12} />{when(e.start)}</span>
          <span className="feed-summary">{e.summary}</span>
          {courseButton(e.courseCode)}
        </div>)}
      </div>}
    </div>
  </section>
}
