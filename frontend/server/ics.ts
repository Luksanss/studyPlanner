// A small iCalendar (RFC 5545) reader for the two personal feeds the app accepts: the HUB FEL
// timetable and the Moodle FEL calendar export. It handles line folding, escaped text,
// TZID / UTC / floating / all-day times and weekly RRULEs (with EXDATE), which is what
// timetable feeds use. Anything fancier keeps only its first occurrence.

import type { FeedEvent } from '../src/lib/sourceTypes.ts'

export type { FeedEvent }

interface Prop {
  name: string
  params: Record<string, string>
  value: string
}

const DEFAULT_TZ = 'Europe/Prague'
const COURSE_CODE = /\b(?:[AB][0-9A-Z]{1,3}[0-9]{2}[A-Z0-9]{2,7}|[AB]{2}[0-9A-Z]{2,8})\b/

function unfold(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

function parseLine(line: string): Prop | null {
  const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (colon < 0) return null
  const [name, ...rawParams] = line.slice(0, colon).split(';')
  const params: Record<string, string> = {}
  for (const p of rawParams) {
    const eq = p.indexOf('=')
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) }
}

function unescapeText(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim()
}

/** Offset in minutes of a time zone at a given UTC instant, using the platform's tz database. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return (asUtc - utcMs) / 60000
}

function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  let zone = timeZone
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
  } catch {
    zone = DEFAULT_TZ
  }
  const first = guess - zoneOffset(guess, zone) * 60000
  return guess - zoneOffset(first, zone) * 60000
}

/** Returns epoch milliseconds and whether the value is a date without a time. */
export function parseIcsDate(prop: Prop): { ms: number; allDay: boolean } | null {
  const m = prop.value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (h === undefined) return { ms: Date.UTC(+y, +mo - 1, +d), allDay: true }
  if (z) return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)), allDay: false }
  return { ms: zonedToUtc(+y, +mo, +d, +h, +mi, +(s || 0), prop.params.TZID || DEFAULT_TZ), allDay: false }
}

function rrule(value: string): Record<string, string> {
  return Object.fromEntries(value.split(';').map(part => part.split('=') as [string, string]).filter(([k, v]) => k && v))
}

const WEEK = 7 * 24 * 3600_000

/** Expands a weekly rule into occurrences inside [from, to]; other rules yield only the start. */
function occurrences(start: number, rule: Record<string, string> | null, exdates: Set<number>, from: number, to: number, allDay: boolean): number[] {
  if (!rule || rule.FREQ !== 'WEEKLY' || rule.BYDAY?.includes(',')) return [start]
  const interval = Math.max(1, Number(rule.INTERVAL) || 1)
  const count = rule.COUNT ? Number(rule.COUNT) : Infinity
  const untilProp = rule.UNTIL ? parseIcsDate({ name: 'UNTIL', params: {}, value: rule.UNTIL }) : null
  const until = untilProp ? untilProp.ms + (untilProp.allDay ? 24 * 3600_000 - 1 : 0) : Infinity
  const result: number[] = []
  for (let i = 0, t = start; i < count && t <= until && t <= to && i < 400; i++, t = shiftWeeks(start, i, interval, allDay)) {
    if (t >= from && !exdates.has(t)) result.push(t)
  }
  return result
}

/** Adds whole weeks in local Prague time so recurring classes keep their hour across DST. */
function shiftWeeks(start: number, n: number, interval: number, allDay: boolean): number {
  const naive = start + n * interval * WEEK
  if (allDay) return naive
  return naive + (zoneOffset(start, DEFAULT_TZ) - zoneOffset(naive, DEFAULT_TZ)) * 60000
}

export function parseIcs(text: string, window: { from: number; to: number }): FeedEvent[] {
  const events: FeedEvent[] = []
  let current: Prop[] | null = null
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') current = []
    else if (line === 'END:VEVENT' && current) {
      events.push(...expand(current, window))
      current = null
    } else if (current) {
      const prop = parseLine(line)
      if (prop) current.push(prop)
    }
  }
  return events.sort((a, b) => a.start.localeCompare(b.start))
}

function expand(props: Prop[], window: { from: number; to: number }): FeedEvent[] {
  const get = (name: string) => props.find(p => p.name === name)
  const startProp = get('DTSTART')
  const start = startProp && parseIcsDate(startProp)
  if (!start || get('STATUS')?.value === 'CANCELLED') return []
  const endProp = get('DTEND')
  const end = endProp && parseIcsDate(endProp)
  const duration = end ? end.ms - start.ms : 0
  const exdates = new Set(
    props.filter(p => p.name === 'EXDATE').flatMap(p => p.value.split(',').map(v => parseIcsDate({ ...p, value: v })?.ms ?? NaN)),
  )
  const ruleProp = get('RRULE')
  const summary = unescapeText(get('SUMMARY')?.value || '')
  const categories = props.filter(p => p.name === 'CATEGORIES').flatMap(p => p.value.split(',').map(unescapeText)).filter(Boolean)
  const courseCode = [summary, ...categories].map(t => t.toUpperCase().match(COURSE_CODE)?.[0]).find(Boolean) ?? null
  const base = {
    summary,
    allDay: start.allDay,
    location: unescapeText(get('LOCATION')?.value || ''),
    description: unescapeText(get('DESCRIPTION')?.value || '').slice(0, 500),
    categories,
    courseCode,
  }
  const uid = get('UID')?.value || `${summary}-${start.ms}`
  return occurrences(start.ms, ruleProp ? rrule(ruleProp.value) : null, exdates, window.from - duration, window.to, start.allDay)
    .filter(t => t + duration >= window.from && t <= window.to)
    .map(t => ({ ...base, uid: ruleProp ? `${uid}@${t}` : uid, start: new Date(t).toISOString(), end: duration ? new Date(t + duration).toISOString() : null }))
}
