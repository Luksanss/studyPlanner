import test from 'node:test'
import assert from 'node:assert/strict'
import { parseIcs } from '../server/ics.ts'
import { checkFeedUrl } from '../server/feeds.ts'

const DAY = 24 * 3600_000
const window = { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 1) + 60 * DAY }

// Synthetic feeds in the shape Moodle and timetable exports use; no real tokens or people.
const MOODLE = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Moodle//NONSGML//EN',
  'BEGIN:VEVENT', 'UID:1@moodle', 'SUMMARY:Domácí úkol 3 je k odevzdání', 'DESCRIPTION:Odevzdej\\, prosím\\, PDF.\\nDíky',
  'DTSTART:20261215T225900Z', 'DTEND:20261215T225900Z', 'CATEGORIES:B3B02FY2', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:2@moodle', 'SUMMARY:Starý termín', 'DTSTART:20261001T100000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:3@moodle', 'SUMMARY:Zrušeno', 'STATUS:CANCELLED', 'DTSTART:20261216T100000Z', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

const TIMETABLE = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:lab-1', 'SUMMARY:B0B01LAGA - Lineární algebra (přednáška)',
  'DTSTART;TZID=Europe/Prague:20261201T091500', 'DTEND;TZID=Europe/Prague:20261201T104500',
  'RRULE:FREQ=WEEKLY;UNTIL=20261222T235959Z', 'EXDATE;TZID=Europe/Prague:20261208T091500',
  'LOCATION:T2:C3-1', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:all-day', 'SUMMARY:Rektorský den', 'DTSTART;VALUE=DATE:20261210', 'END:VEVENT',
  'END:VCALENDAR',
].join('\n')

test('Moodle export: escaped text, UTC times, course code from categories, cancelled and old events dropped', () => {
  const events = parseIcs(MOODLE, window)
  assert.equal(events.length, 1)
  const [e] = events
  assert.equal(e.summary, 'Domácí úkol 3 je k odevzdání')
  assert.equal(e.description, 'Odevzdej, prosím, PDF.\nDíky')
  assert.equal(e.start, '2026-12-15T22:59:00.000Z')
  assert.equal(e.courseCode, 'B3B02FY2')
})

test('Timetable: Prague local times, weekly recurrence with EXDATE and UNTIL, all-day events', () => {
  const events = parseIcs(TIMETABLE, window)
  const lectures = events.filter(e => e.courseCode === 'B0B01LAGA')
  // 1, 15 and 22 Dec; the 8th is excluded. 09:15 in Prague in winter is 08:15 UTC.
  assert.deepEqual(lectures.map(e => e.start), ['2026-12-01T08:15:00.000Z', '2026-12-15T08:15:00.000Z', '2026-12-22T08:15:00.000Z'])
  assert.equal(lectures[0].end, '2026-12-01T09:45:00.000Z')
  assert.equal(lectures[0].location, 'T2:C3-1')
  assert.equal(new Set(lectures.map(e => e.uid)).size, 3, 'each occurrence has its own id')
  const holiday = events.find(e => e.summary === 'Rektorský den')!
  assert.equal(holiday.allDay, true)
  assert.equal(holiday.start, '2026-12-10T00:00:00.000Z')
})

test('A weekly class keeps its local hour across the daylight-saving change', () => {
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', 'SUMMARY:BAB31AF2 cvičení', 'DTSTART;TZID=Europe/Prague:20270319T100000', 'RRULE:FREQ=WEEKLY;COUNT=3', 'END:VEVENT', 'END:VCALENDAR'].join('\n')
  const starts = parseIcs(ics, { from: Date.UTC(2027, 2, 1), to: Date.UTC(2027, 4, 1) }).map(e => e.start)
  assert.deepEqual(starts, ['2027-03-19T09:00:00.000Z', '2027-03-26T09:00:00.000Z', '2027-04-02T08:00:00.000Z'])
})

test('Feed URLs are limited to the HUB timetable and the Moodle calendar export', () => {
  assert.equal(checkFeedUrl('timetable', 'https://hub.fel.cvut.cz/security-gateway/api/timetable/my?token=abc').hostname, 'hub.fel.cvut.cz')
  assert.equal(checkFeedUrl('deadlines', 'webcal://moodle.fel.cvut.cz/calendar/export_execute.php?userid=1&authtoken=x').protocol, 'https:')
  for (const [kind, url] of [
    ['timetable', 'http://hub.fel.cvut.cz/security-gateway/api/timetable/my?token=abc'],
    ['timetable', 'https://hub.fel.cvut.cz.evil.test/security-gateway/api/timetable/my'],
    ['timetable', 'https://moodle.fel.cvut.cz/calendar/export_execute.php'],
    ['deadlines', 'https://moodle.fel.cvut.cz/admin/'],
    ['deadlines', 'https://user:pw@moodle.fel.cvut.cz/calendar/export_execute.php'],
    ['deadlines', 'https://127.0.0.1/calendar/export_execute.php'],
  ] as const) assert.throws(() => checkFeedUrl(kind, url), undefined, url)
})
