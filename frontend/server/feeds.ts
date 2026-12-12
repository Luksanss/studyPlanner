// Fetches the student's personal calendar feeds. The URLs carry a personal token, so the
// client sends them in a POST body (never in a query string that ends up in logs), and the
// server only ever requests the two allowed endpoints. Nothing is cached server-side.

import { parseIcs, type FeedEvent } from './ics.ts'
import { HttpError } from './bilakniha.ts'

export type FeedKind = 'timetable' | 'deadlines'

const ALLOWED: Record<FeedKind, (url: URL) => boolean> = {
  // HUB FEL personal timetable, e.g. https://hub.fel.cvut.cz/security-gateway/api/timetable/my?token=…
  timetable: url => url.hostname === 'hub.fel.cvut.cz' && url.pathname.startsWith('/security-gateway/api/timetable/'),
  // Moodle FEL calendar export, e.g. https://moodle.fel.cvut.cz/calendar/export_execute.php?userid=…&authtoken=…
  deadlines: url => url.hostname === 'moodle.fel.cvut.cz' && url.pathname === '/calendar/export_execute.php',
}

const DAY = 24 * 3600_000
const WINDOWS: Record<FeedKind, { back: number; ahead: number }> = {
  timetable: { back: DAY, ahead: 21 * DAY },
  deadlines: { back: DAY, ahead: 120 * DAY },
}
const MAX_BYTES = 3_000_000

export function isFeedKind(value: unknown): value is FeedKind {
  return value === 'timetable' || value === 'deadlines'
}

/** Accepts only https URLs on the allowed host and path for that feed kind. */
export function checkFeedUrl(kind: FeedKind, raw: string): URL {
  let url: URL
  try {
    url = new URL(raw.trim().replace(/^webcal:/i, 'https:'))
  } catch {
    throw new HttpError(400, 'Neplatná adresa kalendáře.')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !ALLOWED[kind](url)) {
    throw new HttpError(400, kind === 'timetable'
      ? 'Rozvrh musí být iCal odkaz z hub.fel.cvut.cz.'
      : 'Termíny musí být odkaz na export kalendáře z moodle.fel.cvut.cz.')
  }
  return url
}

export async function fetchFeed(kind: FeedKind, raw: string, now = Date.now()): Promise<FeedEvent[]> {
  let url = checkFeedUrl(kind, raw)
  for (let hop = 0; hop < 3; hop++) {
    const response = await fetch(url, { redirect: 'manual', headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(20_000) })
    if (response.status >= 300 && response.status < 400) {
      // Follow a redirect only if it stays on an allowed endpoint.
      url = checkFeedUrl(kind, new URL(response.headers.get('location') || '', url).href)
      continue
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(403, 'Kalendář odmítl přístup. Odkaz už možná neplatí; vygeneruj nový.')
    if (!response.ok) throw new HttpError(502, `Kalendář vrátil chybu ${response.status}.`)
    const text = await response.text()
    if (text.length > MAX_BYTES) throw new HttpError(502, 'Kalendář je příliš velký.')
    if (!text.includes('BEGIN:VCALENDAR')) throw new HttpError(502, 'Odkaz nevrací kalendář ve formátu iCal.')
    const { back, ahead } = WINDOWS[kind]
    return parseIcs(text, { from: now - back, to: now + ahead })
  }
  throw new HttpError(502, 'Kalendář přesměrovává příliš mnohokrát.')
}
