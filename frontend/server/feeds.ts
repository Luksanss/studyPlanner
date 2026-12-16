// Fetches the student's personal calendar feeds. The URLs carry a personal token, so the
// client sends them in a POST body (never in a query string that ends up in logs), and the
// server only ever requests the two allowed endpoints, redirects included. Nothing is cached
// server-side. Time (one deadline for all hops) and size (read in chunks, stopped at the
// limit) are bounded.

import { decodeIcs, parseIcs, type FeedEvent } from './ics.ts'
import { HttpError } from './bilakniha.ts'

export type FeedKind = 'timetable' | 'deadlines'

const ALLOWED: Record<FeedKind, (url: URL) => boolean> = {
  // HUB FEL personal timetable, e.g. https://hub.fel.cvut.cz/security-gateway/api/timetable/my?token=…
  timetable: url => url.hostname === 'hub.fel.cvut.cz' && url.pathname.startsWith('/security-gateway/api/timetable/'),
  // Moodle FEL calendar export, e.g. https://moodle.fel.cvut.cz/calendar/export_execute.php?userid=…&authtoken=…
  deadlines: url => url.hostname === 'moodle.fel.cvut.cz' && url.pathname === '/calendar/export_execute.php',
}

// Encoded slashes, backslashes and dots, NUL, and ";" path parameters could make the server
// behind the allowed prefix resolve a different path than the one checked here.
const PATH_TRICKS = /%2f|%5c|%2e|%00|;/i

const DAY = 24 * 3600_000
const WINDOWS: Record<FeedKind, { back: number; ahead: number }> = {
  timetable: { back: DAY, ahead: 21 * DAY },
  deadlines: { back: DAY, ahead: 120 * DAY },
}
const MAX_BYTES = 3_000_000
const MAX_EVENTS = 1000
const TIMEOUT_MS = 20_000
const MAX_FETCHES = 3

const EXPIRED = 'Odkaz už možná neplatí; vygeneruj nový.'

export function isFeedKind(value: unknown): value is FeedKind {
  return value === 'timetable' || value === 'deadlines'
}

function parseFeedUrl(raw: string, base?: URL): URL | null {
  try {
    return new URL(raw.trim().replace(/^webcals?:/i, 'https:'), base)
  } catch {
    return null
  }
}

function isAllowed(kind: FeedKind, url: URL): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && !PATH_TRICKS.test(url.pathname) && ALLOWED[kind](url)
}

/** Accepts only https URLs on the allowed host and path for that feed kind. */
export function checkFeedUrl(kind: FeedKind, raw: string): URL {
  const url = parseFeedUrl(raw)
  if (!url) throw new HttpError(400, 'Neplatná adresa kalendáře.')
  if (!isAllowed(kind, url)) {
    throw new HttpError(400, kind === 'timetable'
      ? 'Rozvrh musí být iCal odkaz z hub.fel.cvut.cz.'
      : 'Termíny musí být odkaz na export kalendáře z moodle.fel.cvut.cz.')
  }
  return url
}

/** Reads the body in chunks and stops as soon as it exceeds `max` bytes. */
async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  const tooBig = () => new HttpError(502, 'Kalendář je příliš velký.')
  if (Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel().catch(() => {})
    throw tooBig()
  }
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      throw tooBig()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

export async function fetchFeed(kind: FeedKind, raw: string, now = Date.now()): Promise<FeedEvent[]> {
  let url = checkFeedUrl(kind, raw)
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  for (let fetches = 0; fetches < MAX_FETCHES; fetches++) {
    const response = await fetch(url, { redirect: 'manual', headers: { Accept: 'text/calendar' }, signal })
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {})
      // Follow a redirect only if it stays on an allowed endpoint. Anywhere else is, in practice,
      // a login page after the token stopped working.
      const next = parseFeedUrl(response.headers.get('location') || '', url)
      if (!next || !isAllowed(kind, next)) throw new HttpError(403, `Kalendář přesměrovává jinam, nejspíš na přihlášení. ${EXPIRED}`)
      url = next
      continue
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      if (response.status === 401 || response.status === 403) throw new HttpError(403, `Kalendář odmítl přístup. ${EXPIRED}`)
      if (response.status === 404 || response.status === 410) throw new HttpError(502, 'Na tomhle odkazu kalendář není. Zkontroluj ho, nebo vygeneruj nový.')
      throw new HttpError(502, `Kalendář vrátil chybu ${response.status}. Zkus to později.`)
    }
    const text = decodeIcs(await readCapped(response, MAX_BYTES))
    // Moodle answers a wrong token with 200 and a line of plain text, not with an error status.
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new HttpError(502, `Odkaz nevrací kalendář. ${EXPIRED}`)
    const { back, ahead } = WINDOWS[kind]
    return parseIcs(text, { from: now - back, to: now + ahead }).slice(0, MAX_EVENTS)
  }
  throw new HttpError(502, 'Kalendář přesměrovává pořád dokola.')
}
