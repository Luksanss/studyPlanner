import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeIcs, parseIcs } from '../server/ics.ts'

// Synthetic calendars in the shapes the HUB FEL timetable and the Moodle FEL export use. No real
// tokens, people or rooms beyond generic FEL-style names.

const DAY = 24 * 3600_000
const DEC = { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 1) + 60 * DAY }
const cal = (...events: string[][]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...events.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')
const starts = (ics: string, window = DEC) => parseIcs(ics, window).map(e => e.start)

test('A moved or cancelled class replaces its weekly occurrence (RECURRENCE-ID)', () => {
  const ics = cal(
    // The override comes before its series, as some exporters write it.
    ['UID:par-101@hub', 'RECURRENCE-ID;TZID=Europe/Prague:20261208T091500', 'SUMMARY:B0B01LAGA - Lineární algebra (přesunuto)',
      'DTSTART;TZID=Europe/Prague:20261209T121500', 'DTEND;TZID=Europe/Prague:20261209T134500', 'LOCATION:T2:D3-209'],
    ['UID:par-101@hub', 'SUMMARY:B0B01LAGA - Lineární algebra', 'DTSTART;TZID=Europe/Prague:20261201T091500',
      'DTEND;TZID=Europe/Prague:20261201T104500', 'RRULE:FREQ=WEEKLY;COUNT=4', 'LOCATION:T2:C3-1'],
    ['UID:par-101@hub', 'RECURRENCE-ID;TZID=Europe/Prague:20261215T091500', 'STATUS:CANCELLED', 'SUMMARY:B0B01LAGA - Lineární algebra',
      'DTSTART;TZID=Europe/Prague:20261215T091500', 'DTEND;TZID=Europe/Prague:20261215T104500'],
  )
  const events = parseIcs(ics, DEC)
  assert.deepEqual(events.map(e => e.start), ['2026-12-01T08:15:00.000Z', '2026-12-09T11:15:00.000Z', '2026-12-22T08:15:00.000Z'],
    'the 8th moved to the 9th at 12:15, the 15th was cancelled')
  assert.equal(events[1].location, 'T2:D3-209')
  assert.equal(events[1].end, '2026-12-09T12:45:00.000Z')
  assert.equal(new Set(events.map(e => e.uid)).size, 3)
})

test('Weekly rules: several days, a BYDAY that differs from DTSTART, every other week', () => {
  const lecture = (rule: string, start = '20261130T091500') =>
    cal(['UID:r', 'SUMMARY:B3B02FY2 přednáška', `DTSTART;TZID=Europe/Prague:${start}`, `DTEND;TZID=Europe/Prague:${start.slice(0, 9)}104500`, `RRULE:${rule}`])
  // Monday and Wednesday from Monday 30 Nov; the window starts on 1 Dec.
  assert.deepEqual(starts(lecture('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261210T000000Z')),
    ['2026-12-02T08:15:00.000Z', '2026-12-07T08:15:00.000Z', '2026-12-09T08:15:00.000Z'])
  // DTSTART is a Monday but the rule says Wednesday. DTSTART counts as the first of COUNT (RFC 5545).
  assert.deepEqual(starts(lecture('FREQ=WEEKLY;BYDAY=WE;COUNT=3')), ['2026-12-02T08:15:00.000Z', '2026-12-09T08:15:00.000Z'])
  // A lab every other week (odd weeks), Tuesday and Thursday, from Tuesday 1 Dec.
  assert.deepEqual(starts(lecture('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=5', '20261201T091500')),
    ['2026-12-01T08:15:00.000Z', '2026-12-03T08:15:00.000Z', '2026-12-15T08:15:00.000Z', '2026-12-17T08:15:00.000Z', '2026-12-29T08:15:00.000Z'])
  // Daily rules (block teaching) expand too.
  assert.deepEqual(starts(lecture('FREQ=DAILY;COUNT=3', '20261207T091500')),
    ['2026-12-07T08:15:00.000Z', '2026-12-08T08:15:00.000Z', '2026-12-09T08:15:00.000Z'])
})

test('A rule that began years ago still yields its current occurrences, quickly', () => {
  const since2019 = (rule: string, uid = 'old') => [`UID:${uid}`, 'SUMMARY:B0B01LAGA', 'DTSTART;TZID=Europe/Prague:20190107T091500',
    'DTEND;TZID=Europe/Prague:20190107T104500', `RRULE:${rule}`]
  const window = { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 22) }
  assert.deepEqual(starts(cal(since2019('FREQ=WEEKLY')), window), ['2026-12-07T08:15:00.000Z', '2026-12-14T08:15:00.000Z', '2026-12-21T08:15:00.000Z'])
  // 14 Dec 2026 is the 415th Monday from 7 Jan 2019.
  assert.deepEqual(starts(cal(since2019('FREQ=WEEKLY;COUNT=415')), window), ['2026-12-07T08:15:00.000Z', '2026-12-14T08:15:00.000Z'])
  const many = cal(...Array.from({ length: 300 }, (_, i) => since2019('FREQ=WEEKLY', `r${i}`)))
  const t = performance.now()
  assert.equal(parseIcs(many, window).length, 900)
  assert.ok(performance.now() - t < 1500, `300 old weekly rules took ${Math.round(performance.now() - t)} ms`)
})

test('EXDATE given as a date drops that day; DURATION gives the end', () => {
  assert.deepEqual(starts(cal(['UID:x', 'SUMMARY:B0B01LAGA', 'DTSTART;TZID=Europe/Prague:20261201T091500', 'RRULE:FREQ=WEEKLY;COUNT=3', 'EXDATE;VALUE=DATE:20261208'])),
    ['2026-12-01T08:15:00.000Z', '2026-12-15T08:15:00.000Z'])
  const [timed] = parseIcs(cal(['UID:d', 'SUMMARY:Konzultace', 'DTSTART:20261210T100000Z', 'DURATION:PT1H30M']), DEC)
  assert.equal(timed.end, '2026-12-10T11:30:00.000Z')
  const [allDay] = parseIcs(cal(['UID:a', 'SUMMARY:Děkanský den', 'DTSTART;VALUE=DATE:20261210', 'DURATION:P1D']), DEC)
  assert.equal(allDay.end, '2026-12-11T00:00:00.000Z')
})

test('Values with an odd number of quotes keep their text, and long lines parse in linear time', () => {
  const [e] = parseIcs(cal(['UID:q', 'DTSTART:20261210T100000Z', 'SUMMARY:Test 5" disketa: návod', 'DESCRIPTION:Odevzdej "uloha.pdf']), DEC)
  assert.equal(e.summary, 'Test 5" disketa: návod')
  assert.equal(e.description, 'Odevzdej "uloha.pdf')
  const [alt] = parseIcs(cal(['UID:p', 'DTSTART:20261210T100000Z', 'SUMMARY:x', 'DESCRIPTION;ALTREP="https://moodle.example.test/a:b":Text']), DEC)
  assert.equal(alt.description, 'Text', 'a colon inside a quoted parameter is not the value separator')
  const long = cal(['UID:c', 'DTSTART:20261210T100000Z', 'SUMMARY:x', `DESCRIPTION:${'a:'.repeat(200_000)}"`])
  const t = performance.now()
  assert.equal(parseIcs(long, DEC).length, 1)
  assert.ok(performance.now() - t < 1000, `a 400 kB line took ${Math.round(performance.now() - t)} ms`)
})

test('Escapes: an escaped backslash before "n" is not a newline', () => {
  const [e] = parseIcs(cal(['UID:b', 'DTSTART:20261210T100000Z', 'SUMMARY:Složka C:\\\\new\\, prosím', 'DESCRIPTION:Řádek 1\\nŘádek 2\\NŘádek 3\\; konec']), DEC)
  assert.equal(e.summary, 'Složka C:\\new, prosím')
  assert.equal(e.description, 'Řádek 1\nŘádek 2\nŘádek 3; konec')
})

test('Alarms inside an event do not leak into it; BEGIN/END are read case-insensitively', () => {
  const ics = ['BEGIN:VCALENDAR', 'begin:vevent ', 'UID:a', 'DTSTART:20261210T100000Z', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'SUMMARY:Alarm',
    'DESCRIPTION:Připomínka', 'TRIGGER:-PT15M', 'END:VALARM', 'SUMMARY:Test z B0B01LAGA', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  const [e] = parseIcs(ics, DEC)
  assert.equal(e.summary, 'Test z B0B01LAGA')
  assert.equal(e.description, '')
})

test('Course codes: categories come first, and ordinary words are not codes', () => {
  const code = (...props: string[]) => parseIcs(cal(['UID:c', 'DTSTART:20261210T100000Z', ...props]), DEC)[0].courseCode
  assert.equal(code('SUMMARY:Abstrakt bakalářské práce', 'CATEGORIES:BAB31GEN'), 'BAB31GEN')
  assert.equal(code('SUMMARY:Abstrakt bakalářské práce'), null)
  assert.equal(code('SUMMARY:Balík úloh k odevzdání'), null)
  assert.equal(code('SUMMARY:BBAP20 – odevzdání práce'), 'BBAP20')
  assert.equal(code('SUMMARY:B0B01LAGA - Lineární algebra (přednáška)'), 'B0B01LAGA')
  assert.equal(code('SUMMARY:Test', 'CATEGORIES:B261_B0B01LAGA'), 'B0B01LAGA', 'an underscore separates a semester prefix')
})

test('Every event gets a unique id, even when the feed repeats a UID', () => {
  const events = parseIcs(cal(['UID:same', 'DTSTART:20261210T100000Z', 'SUMMARY:A'], ['UID:same', 'DTSTART:20261211T100000Z', 'SUMMARY:B'],
    ['UID:same', 'DTSTART:20261211T100000Z', 'SUMMARY:C']), DEC)
  assert.equal(events.length, 3)
  assert.equal(new Set(events.map(e => e.uid)).size, 3)
})

test('E-mail addresses do not leave the server, long fields are clipped', () => {
  const [e] = parseIcs(cal(['UID:m', 'DTSTART:20261210T100000Z', `SUMMARY:${'Dlouhý název '.repeat(100)}`,
    'DESCRIPTION:Vyučující: Ing. Jan Testovací (jan.testovaci@example.test)\\, dotazy na podpora@moodle.example.test']), DEC)
  assert.doesNotMatch(e.description, /@/)
  assert.match(e.description, /^Vyučující: Ing\. Jan Testovací/)
  assert.ok(e.summary.length <= 300)
})

test('A fold inside a multi-byte character is restored before decoding', () => {
  const enc = new TextEncoder()
  const r = enc.encode('ř') // two bytes
  const bytes = new Uint8Array([
    ...enc.encode('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:f\r\nDTSTART:20261210T100000Z\r\nSUMMARY:P'),
    r[0], 0x0d, 0x0a, 0x20, r[1],
    ...enc.encode('ednáška\r\n\tz B0B01LAGA\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'),
  ])
  const [e] = parseIcs(decodeIcs(bytes), DEC)
  assert.equal(e.summary, 'Přednáškaz B0B01LAGA')
  assert.equal(decodeIcs(new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode('BEGIN:VCALENDAR')])), 'BEGIN:VCALENDAR', 'a BOM is dropped')
})
