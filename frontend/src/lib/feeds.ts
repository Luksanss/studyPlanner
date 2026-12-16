// The student's personal calendar feeds: HUB FEL timetable and Moodle FEL deadlines. Their
// URLs contain personal tokens, so they live under their own storage key: outside StudyState,
// outside backups and exports. A reset clears them along with everything else.

import type { FeedEvent, FeedResponse } from './sourceTypes.ts'
import { apiUrl } from './api.ts'

export const FEEDS_KEY = 'semester-v2-feeds'
export type FeedKind = FeedResponse['kind']
export type FeedUrls = Partial<Record<FeedKind, string>>

export const FEED_LABELS: Record<FeedKind, string> = { timetable: 'Rozvrh z HUB FEL', deadlines: 'Termíny z Moodle FEL' }

export function loadFeedUrls(): FeedUrls {
  try {
    const value = JSON.parse(localStorage.getItem(FEEDS_KEY) || '{}') as FeedUrls
    return {
      timetable: typeof value.timetable === 'string' ? value.timetable : undefined,
      deadlines: typeof value.deadlines === 'string' ? value.deadlines : undefined,
    }
  } catch {
    return {}
  }
}

export function saveFeedUrls(urls: FeedUrls) {
  const clean: FeedUrls = {}
  for (const kind of ['timetable', 'deadlines'] as const) if (urls[kind]?.trim()) clean[kind] = urls[kind]!.trim()
  if (Object.keys(clean).length) localStorage.setItem(FEEDS_KEY, JSON.stringify(clean))
  else localStorage.removeItem(FEEDS_KEY)
}

export function clearFeedUrls() {
  localStorage.removeItem(FEEDS_KEY)
}

/** Quick client-side check so typos are caught before saving; the server enforces the rule. */
export function feedUrlProblem(kind: FeedKind, value: string): string {
  if (!value.trim()) return ''
  try {
    const url = new URL(value.trim().replace(/^webcals?:/i, 'https:'))
    const ok = kind === 'timetable'
      ? url.hostname === 'hub.fel.cvut.cz' && url.pathname.startsWith('/security-gateway/api/timetable/')
      : url.hostname === 'moodle.fel.cvut.cz' && url.pathname === '/calendar/export_execute.php'
    if (ok) return ''
  } catch {
    // fall through
  }
  return kind === 'timetable' ? 'Čekám iCal odkaz z hub.fel.cvut.cz.' : 'Čekám URL exportu kalendáře z moodle.fel.cvut.cz.'
}

export async function fetchFeed(kind: FeedKind, url: string): Promise<FeedResponse> {
  let response: Response
  try {
    response = await fetch(apiUrl('api/feed'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ kind, url }),
    })
  } catch {
    throw new Error('Kalendář není dostupný. Jsi online?')
  }
  const body = (await response.json().catch(() => null)) as (FeedResponse & { error?: string }) | null
  if (!body) throw new Error('Kalendářové API na této adrese neběží.')
  if (!response.ok) throw new Error(body.error || `Kalendář vrátil chybu ${response.status}.`)
  return body
}

const DAY = 24 * 3600_000

/** Start of the local day containing `ms`. */
function dayStart(ms: number) {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Deadlines that are still ahead, within the next `days` days. */
export function upcomingDeadlines(events: FeedEvent[], now = Date.now(), days = 14): FeedEvent[] {
  return events.filter(e => {
    const t = Date.parse(e.start)
    return t >= now - 60_000 && t <= now + days * DAY
  })
}

/** Today's timetable events (local day), plus the total scheduled hours in the next 7 days. */
export function timetableSummary(events: FeedEvent[], now = Date.now()) {
  const today = dayStart(now)
  const timed = events.filter(e => !e.allDay)
  const todays = timed.filter(e => dayStart(Date.parse(e.start)) === today)
  const week = timed.filter(e => {
    const t = Date.parse(e.start)
    return t >= today && t < today + 7 * DAY
  })
  const hours = week.reduce((sum, e) => sum + (e.end ? (Date.parse(e.end) - Date.parse(e.start)) / 3600_000 : 0), 0)
  const next = timed.find(e => Date.parse(e.start) >= now) ?? null
  return { todays, weekHours: hours, weekCount: week.length, next }
}
