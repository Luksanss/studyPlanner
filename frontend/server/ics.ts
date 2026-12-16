// A small iCalendar (RFC 5545) reader for the two personal feeds the app accepts: the HUB FEL
// timetable and the Moodle FEL calendar export. It handles line folding (also inside a
// multi-byte character, see decodeIcs), escaped text, TZID / UTC / floating / all-day times,
// DURATION, daily and weekly RRULEs (BYDAY, INTERVAL, COUNT, UNTIL, WKST) with EXDATE, and
// RECURRENCE-ID overrides, so a moved or cancelled class replaces its weekly slot. A timetable
// may also list every class as its own event; that needs nothing special. Rules this reader
// does not understand (monthly, yearly, BYMONTH, …) keep only their first occurrence.
//
// Work is bounded: lines are parsed in linear time, and a rule is expanded only around the
// requested window, however long ago it began.

import type { FeedEvent } from '../src/lib/sourceTypes.ts'
import { redactEmails } from './bilakniha.ts'

export type { FeedEvent }

interface Prop {
  name: string
  params: Record<string, string>
  value: string
}

interface IcsDate {
  ms: number
  allDay: boolean
  /** The wall-clock date as days since 1970-01-01. */
  day: number
  /** Seconds since wall-clock midnight. */
  time: number
  /** The zone whose wall clock a recurrence keeps. */
  zone: string
}

const DEFAULT_TZ = 'Europe/Prague'
const DAY = 24 * 3600_000
// FEL codes: B0B01LAGA, B3B02FY2, BAB31AF2, A0B04AJA2, BBAP20, BBPROJ4. A code always holds a
// digit, so Czech words such as "Abstrakt" or "Balík" are not taken for one. Underscores count
// as separators ("B261_B0B01LAGA").
const COURSE_CODE = /(?<![A-Z0-9])(?:[AB][0-9A-Z]{1,3}[0-9]{2}[A-Z0-9]{2,7}|(?=[A-Z]{2,9}[0-9])[AB]{2}[0-9A-Z]{2,8})(?![A-Z0-9])/
const LIMITS = { summary: 300, location: 200, description: 500, category: 100, categories: 10 }

/**
 * Turns the raw bytes of a feed into text. Lines are unfolded before decoding, because a
 * producer that folds every 75 octets may split a multi-byte character, and RFC 5545 asks
 * readers to restore it. A byte-order mark is dropped.
 */
export function decodeIcs(bytes: Uint8Array): string {
  const out = new Uint8Array(bytes.length)
  let n = 0
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x0d || b === 0x0a) {
      const next = b === 0x0d && bytes[i + 1] === 0x0a ? i + 2 : i + 1
      if (bytes[next] === 0x20 || bytes[next] === 0x09) {
        i = next
        continue
      }
    }
    out[n++] = b
  }
  return new TextDecoder('utf-8').decode(out.subarray(0, n))
}

function unfold(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

/** Splits "NAME;PARAM=a;PARAM2="x:y":value" in one pass; colons inside quoted parameters are not the separator. */
function parseLine(line: string): Prop | null {
  let quoted = false
  let colon = -1
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') quoted = !quoted
    else if (c === ':' && !quoted) {
      colon = i
      break
    }
  }
  if (colon < 0) return null
  const head = line.slice(0, colon)
  const parts: string[] = []
  let start = 0
  quoted = false
  for (let i = 0; i < head.length; i++) {
    if (head[i] === '"') quoted = !quoted
    else if (head[i] === ';' && !quoted) {
      parts.push(head.slice(start, i))
      start = i + 1
    }
  }
  parts.push(head.slice(start))
  const params: Record<string, string> = {}
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=')
    if (eq > 0) params[p.slice(0, eq).trim().toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name: parts[0].trim().toUpperCase(), params, value: line.slice(colon + 1) }
}

/** RFC 5545 TEXT: \n or \N is a newline, \\ \; \, are the characters themselves. One pass, so "\\n" stays a backslash and an "n". */
function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c)).trim()
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

const formatters = new Map<string, Intl.DateTimeFormat>()

/** A cached formatter for a time zone; throws a RangeError for a zone the platform does not know. */
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formatters.set(timeZone, f)
  }
  return f
}

/** The zone itself if the platform knows it, else Prague (also for Windows names and custom VTIMEZONE ids). */
function knownZone(timeZone: string | undefined): string {
  if (!timeZone) return DEFAULT_TZ
  try {
    formatter(timeZone)
    return timeZone
  } catch {
    return DEFAULT_TZ
  }
}

/** Offset in minutes of a time zone at a given UTC instant, using the platform's tz database. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const parts = formatter(timeZone).formatToParts(new Date(utcMs))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return (asUtc - utcMs) / 60000
}

/** The instant a wall-clock time (given as if it were UTC) has in a zone. */
function wallToUtc(wall: number, timeZone: string): number {
  const first = wall - zoneOffset(wall, timeZone) * 60000
  return wall - zoneOffset(first, timeZone) * 60000
}

/** Parses a DATE or DATE-TIME value. UTC times recur on Prague's wall clock, like the classes they describe. */
export function parseIcsDate(prop: Prop): IcsDate | null {
  const m = prop.value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  const day = Date.UTC(+y, +mo - 1, +d) / DAY
  if (!Number.isFinite(day)) return null
  if (h === undefined) return { ms: day * DAY, allDay: true, day, time: 0, zone: DEFAULT_TZ }
  const time = +h * 3600 + +mi * 60 + +(s || 0)
  if (z) {
    const ms = day * DAY + time * 1000
    const wall = ms + zoneOffset(ms, DEFAULT_TZ) * 60000
    const wallDay = Math.floor(wall / DAY)
    return { ms, allDay: false, day: wallDay, time: (wall - wallDay * DAY) / 1000, zone: DEFAULT_TZ }
  }
  const zone = knownZone(prop.params.TZID)
  return { ms: wallToUtc(day * DAY + time * 1000, zone), allDay: false, day, time, zone }
}

/** "PT1H30M", "P1D", "P2W" → milliseconds; null if it is not a duration. */
function parseDuration(value: string): number | null {
  const m = value.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/)
  if (!m || value.trim().replace(/^[+-]/, '') === 'P') return null
  const [, sign, w, d, h, mi, s] = m
  const ms = ((+(w || 0) * 7 + +(d || 0)) * 24 * 3600 + +(h || 0) * 3600 + +(mi || 0) * 60 + +(s || 0)) * 1000
  return sign === '-' ? -ms : ms
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
/** 0 = Sunday … 6 = Saturday; day 0 (1 Jan 1970) was a Thursday. */
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7
const RULE_PARTS = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'WKST'])
const MAX_DAYS_SCANNED = 20_000

function parseRule(value: string): Record<string, string> {
  const rule: Record<string, string> = {}
  for (const part of value.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) rule[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim().toUpperCase()
  }
  return rule
}

interface Occurrence {
  ms: number
  day: number
}

/**
 * Occurrences of a daily or weekly rule that can touch [from, to]. DTSTART is always the first
 * occurrence (RFC 5545), even when it does not match BYDAY. Rules this reader does not
 * understand yield only DTSTART.
 */
function occurrences(start: IcsDate, rule: Record<string, string> | null, from: number, to: number): Occurrence[] {
  const first = [{ ms: start.ms, day: start.day }]
  if (!rule || (rule.FREQ !== 'WEEKLY' && rule.FREQ !== 'DAILY') || Object.keys(rule).some(k => !RULE_PARTS.has(k))) return first
  const byday = rule.BYDAY ? rule.BYDAY.split(',').map(d => WEEKDAYS.indexOf(d.trim())) : null
  if (byday?.some(d => d < 0)) return first // "1MO" and the like belong to monthly rules
  const interval = Math.min(Math.max(1, Math.floor(Number(rule.INTERVAL)) || 1), 1000)
  const count = rule.COUNT ? Math.max(0, Math.floor(Number(rule.COUNT)) || 0) : Infinity
  if (count === 0) return []
  const until = rule.UNTIL ? parseIcsDate({ name: 'UNTIL', params: {}, value: rule.UNTIL }) : null

  const days = new Set(byday ?? (rule.FREQ === 'WEEKLY' ? [weekday(start.day)] : [0, 1, 2, 3, 4, 5, 6]))
  const wkst = Math.max(0, WEEKDAYS.indexOf(rule.WKST || 'MO'))
  const firstWeek = start.day - ((weekday(start.day) - wkst + 7) % 7)
  const matches = rule.FREQ === 'WEEKLY'
    ? (d: number) => days.has(weekday(d)) && Math.floor((d - firstWeek) / 7) % interval === 0
    : (d: number) => (d - start.day) % interval === 0 && days.has(weekday(d))

  // The pattern repeats every `period` days from DTSTART, so whole periods before the window
  // can be skipped and counted without visiting them.
  const period = 7 * interval
  let perPeriod = 0
  for (let d = start.day; d < start.day + period; d++) if (matches(d)) perPeriod++
  const result: Occurrence[] = []
  let produced = 0
  if (!matches(start.day)) {
    result.push(first[0])
    produced = 1
  }
  if (!perPeriod) return result
  const fromDay = Math.floor(from / DAY) - 1
  const toDay = Math.floor(to / DAY) + 1
  const skip = Math.max(0, Math.floor((fromDay - start.day) / period))
  produced += skip * perPeriod
  for (let d = start.day + skip * period, scanned = 0; d <= toDay && produced < count && scanned < MAX_DAYS_SCANNED; d++, scanned++) {
    if (until?.allDay && d > until.day) break
    if (!matches(d)) continue
    produced++
    const ms = start.allDay ? d * DAY : wallToUtc(d * DAY + start.time * 1000, start.zone)
    if (until && !until.allDay && ms > until.ms) break
    result.push({ ms, day: d })
  }
  return result
}

/** Reads every VEVENT; properties of nested components (VALARM) are ignored. */
function readEvents(text: string): Prop[][] {
  const events: Prop[][] = []
  let current: Prop[] | null = null
  let nested = 0
  for (const line of unfold(text)) {
    const marker = line.trim().toUpperCase()
    if (marker.startsWith('BEGIN:')) {
      // A VEVENT never nests, so a new one also ends one whose END line is missing.
      if (marker === 'BEGIN:VEVENT') {
        current = []
        nested = 0
      } else if (current) nested++
      continue
    }
    if (marker.startsWith('END:')) {
      if (current && nested) nested--
      else if (current && marker === 'END:VEVENT') {
        events.push(current)
        current = null
      }
      continue
    }
    if (current && !nested) {
      const prop = parseLine(line)
      if (prop) current.push(prop)
    }
  }
  return events
}

const isCancelled = (props: Prop[]) => props.find(p => p.name === 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED'

export function parseIcs(text: string, window: { from: number; to: number }): FeedEvent[] {
  const events = readEvents(text)
  // Occurrences replaced by a RECURRENCE-ID event (moved or cancelled), per UID.
  const replaced = new Map<string, Set<number>>()
  for (const props of events) {
    const uid = props.find(p => p.name === 'UID')?.value.trim()
    const recurrenceId = props.find(p => p.name === 'RECURRENCE-ID')
    const id = recurrenceId && parseIcsDate(recurrenceId)
    if (!uid || !id) continue
    if (!replaced.has(uid)) replaced.set(uid, new Set())
    replaced.get(uid)!.add(id.ms)
  }
  const result: FeedEvent[] = []
  for (const props of events) result.push(...expand(props, window, replaced))
  result.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  // React keys on uid: a feed that repeats a UID must not produce two equal ids.
  const seen = new Map<string, number>()
  for (const e of result) {
    const n = seen.get(e.uid) ?? 0
    seen.set(e.uid, n + 1)
    if (n) e.uid = `${e.uid}#${n + 1}`
  }
  return result
}

function expand(props: Prop[], window: { from: number; to: number }, replaced: Map<string, Set<number>>): FeedEvent[] {
  const get = (name: string) => props.find(p => p.name === name)
  const startProp = get('DTSTART')
  const start = startProp && parseIcsDate(startProp)
  if (!start || isCancelled(props)) return []
  const endProp = get('DTEND')
  const end = endProp && parseIcsDate(endProp)
  const durationProp = get('DURATION')
  const duration = Math.max(0, end ? end.ms - start.ms : durationProp ? parseDuration(durationProp.value) ?? 0 : 0)
  const summary = clip(unescapeText((get('SUMMARY')?.value || '').slice(0, 4 * LIMITS.summary)), LIMITS.summary)
  const categories = props.filter(p => p.name === 'CATEGORIES')
    .flatMap(p => p.value.split(/(?<!\\),/).map(v => clip(unescapeText(v), LIMITS.category)))
    .filter(Boolean)
    .slice(0, LIMITS.categories)
  // Moodle puts the course's short name in CATEGORIES; the summary is free text.
  const courseCode = [...categories, summary].map(t => t.toUpperCase().match(COURSE_CODE)?.[0]).find(Boolean) ?? null
  const base = {
    summary,
    allDay: start.allDay,
    location: clip(unescapeText((get('LOCATION')?.value || '').slice(0, 4 * LIMITS.location)), LIMITS.location),
    // Not shown by the app today; teachers' e-mails in it stay on the server either way.
    description: clip(redactEmails(unescapeText((get('DESCRIPTION')?.value || '').slice(0, 4 * LIMITS.description))), LIMITS.description),
    categories,
    courseCode,
  }
  const uid = get('UID')?.value.trim() || `${summary}-${start.ms}`
  const at = (t: number) => ({ start: new Date(t).toISOString(), end: duration ? new Date(t + duration).toISOString() : null })
  const inWindow = (t: number) => t + duration >= window.from && t <= window.to

  const recurrenceId = get('RECURRENCE-ID')
  const replaces = recurrenceId && parseIcsDate(recurrenceId)
  if (replaces) return inWindow(start.ms) ? [{ ...base, uid: `${uid}@${replaces.ms}`, ...at(start.ms) }] : []

  const moved = replaced.get(uid)
  const ruleProp = get('RRULE')
  if (!ruleProp) return inWindow(start.ms) && !moved?.has(start.ms) ? [{ ...base, uid, ...at(start.ms) }] : []
  const excludedMs = new Set<number>()
  const excludedDays = new Set<number>()
  for (const p of props.filter(p => p.name === 'EXDATE')) {
    for (const value of p.value.split(',')) {
      const ex = parseIcsDate({ ...p, value })
      if (ex?.allDay) excludedDays.add(ex.day)
      else if (ex) excludedMs.add(ex.ms)
    }
  }
  return occurrences(start, parseRule(ruleProp.value), window.from - duration, window.to)
    .filter(o => inWindow(o.ms) && !excludedMs.has(o.ms) && !excludedDays.has(o.day) && !moved?.has(o.ms))
    .map(o => ({ ...base, uid: `${uid}@${o.ms}`, ...at(o.ms) }))
}
