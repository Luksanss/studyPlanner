import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment, StudyState } from '../src/lib/model.ts'
import { timeline } from '../src/lib/insights.ts'
import {
  completionLabel, filterCounts, filterRows, fromDate, matchesQuery, resultRows, rowLabel, rowStatus, semesterNote, semesterSummaries,
  type SemesterSummary,
} from '../src/lib/results.ts'

function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z', teacher = 'Novák'): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date: grade ? '30. 1. 2025' : '', teacher: grade ? teacher : '', source: 'synthetic test' }
}

function study(): StudyState {
  const s = initialState()
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7, 'Z,ZK', 'Z', 'Čížková'),
    enrollment('B0B01MA1A', 'B241', 'D', 6),
    enrollment('B2B31ZEOA', 'B242', 'F', 5), // failed, passed later
    enrollment('B2B31ZEOA', 'B252', 'E', 5),
    enrollment('B0B01STP', 'B252', 'F', 5), // failed, still to repeat
    enrollment('B3B02FY2', 'B251', '', 6, 'Z,ZK', 'N'), // no credit, still to repeat
    enrollment('B2B38EMBA', 'B251', '', 5, 'Z,ZK', ''), // no result, semester over
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''), // current semester
    enrollment('B0B33OPT', 'B261', '', 7, 'Z,ZK', ''),
  ]
  return s
}

test('Row status: passed, failed, passed later, enrolled and no result', () => {
  const rows = resultRows(study())
  const status = (id: string) => rows.find(r => r.enrollment.id === id)?.status
  assert.equal(status('B241:B0B01LAGA'), 'passed')
  assert.equal(status('B242:B2B31ZEOA'), 'passed-later', 'F in B242, E in B252')
  assert.equal(status('B252:B2B31ZEOA'), 'passed')
  assert.equal(status('B252:B0B01STP'), 'failed')
  assert.equal(status('B251:B3B02FY2'), 'failed', 'N with no grade fails too')
  assert.equal(status('B251:B2B38EMBA'), 'no-result')
  assert.equal(status('B261:BAB31GEN'), 'enrolled')
})

test('Row status: a Z or KZ course credited without a grade is passed', () => {
  assert.equal(rowStatus(enrollment('BEZB', 'B241', '', 0, 'Z', 'Z'), new Set()), 'passed')
  assert.equal(rowStatus(enrollment('BEZB', 'B241', '', 0, 'Z', ''), new Set()), 'no-result')
})

test('Rows run newest semester first, by code within one, with catalogue names', () => {
  const s = study()
  s.enrollments.push(enrollment('XX0UNKNOWN', 'B241', 'A', 2))
  const rows = resultRows(s)
  assert.deepEqual(rows.map(r => r.enrollment.id), [
    'B261:B0B33OPT', 'B261:BAB31GEN',
    'B252:B0B01STP', 'B252:B2B31ZEOA',
    'B251:B2B38EMBA', 'B251:B3B02FY2',
    'B242:B2B31ZEOA',
    'B241:B0B01LAGA', 'B241:B0B01MA1A', 'B241:XX0UNKNOWN',
  ])
  assert.equal(rows.find(r => r.enrollment.code === 'B0B01STP')?.name, 'Statistika a pravděpodobnost')
  assert.equal(rows.find(r => r.enrollment.code === 'XX0UNKNOWN')?.name, 'XX0UNKNOWN', 'unknown codes fall back to the code')
})

test('Search ignores accents and case and looks at name, code and teacher', () => {
  const rows = resultRows(study())
  const found = (query: string) => rows.filter(r => matchesQuery(r, query)).map(r => r.enrollment.id)
  assert.deepEqual(found('zaklady obvodu'), ['B252:B2B31ZEOA', 'B242:B2B31ZEOA'])
  assert.deepEqual(found('STATISTIKA'), ['B252:B0B01STP'])
  assert.deepEqual(found('b0b01lag'), ['B241:B0B01LAGA'])
  assert.deepEqual(found('cizkova'), ['B241:B0B01LAGA'])
  assert.equal(found('  ').length, rows.length, 'an empty query matches everything')
  assert.deepEqual(found('fyzika nikdo'), [], 'every word must match')
})

test('Filter counts follow the search, and the three segments add up to all', () => {
  const rows = resultRows(study())
  assert.deepEqual(filterCounts(rows, ''), { all: 9, passed: 3, failed: 3, none: 3 })
  assert.deepEqual(filterCounts(rows, 'obvodu'), { all: 2, passed: 1, failed: 1, none: 0 })
  assert.deepEqual(filterRows(rows, '', 'none').map(r => r.status), ['enrolled', 'enrolled', 'no-result'], 'enrolled rows count as no result')
  assert.deepEqual(filterRows(rows, 'obvodu', 'failed').map(r => r.enrollment.id), ['B242:B2B31ZEOA'])
})

test('Semester summaries: earned of enrolled credits and the heading note', () => {
  const sums = semesterSummaries(resultRows(study()))
  assert.deepEqual(sums.map(t => `${t.id}:${t.kind}:${t.earned}/${t.enrolled}`), ['B261:current:0/10', 'B252:past:5/10', 'B251:past:0/11', 'B242:past:0/5', 'B241:past:13/13'])
  assert.deepEqual(sums.map(semesterNote), [
    { text: 'probíhá', tone: 'blue' },
    { text: '1 nesplněný', tone: 'warn' },
    { text: '1 nesplněný', tone: 'warn' },
    { text: '1 nesplněný, opraven', tone: 'muted' },
    { text: 'vše splněno', tone: 'muted' },
  ])
})

test('Semester summaries agree with the overview timeline for past semesters', () => {
  const s = study()
  const sums = semesterSummaries(resultRows(s))
  for (const t of timeline(s).filter(t => t.kind === 'past')) {
    const sum = sums.find(x => x.id === t.id)!
    assert.deepEqual([sum.earned, sum.enrolled, sum.toRepeat, sum.passedLater, sum.noResultCredits], [t.earned, t.enrolled, t.toRepeat, t.passedLater, t.noResultCredits], t.id)
  }
})

test('Semester notes use Czech plural forms', () => {
  const base: SemesterSummary = { id: 'B251', name: 'Zima 2025/26', kind: 'past', earned: 0, enrolled: 0, toRepeat: 0, passedLater: 0, noResultCount: 0, noResultCredits: 0 }
  const note = (patch: Partial<SemesterSummary>) => semesterNote({ ...base, ...patch }).text
  assert.equal(note({ toRepeat: 2 }), '2 nesplněné')
  assert.equal(note({ toRepeat: 5 }), '5 nesplněných')
  assert.equal(note({ passedLater: 2 }), '2 nesplněné, opraveny')
  assert.equal(note({ noResultCount: 2, noResultCredits: 2 }), '2 kr. bez výsledku')
  assert.equal(note({ noResultCount: 1 }), '1 předmět bez výsledku', '0-credit courses still count')
  assert.equal(note({ toRepeat: 1, passedLater: 1 }), '1 nesplněný', 'courses to repeat win')
  assert.equal(note({ kind: 'future' }), 'zapsáno')
})

test('Completion and import date labels', () => {
  assert.equal(completionLabel('Z,ZK'), 'Z, ZK')
  assert.equal(completionLabel('KZ'), 'KZ')
  const at = (day: number, month: number) => new Date(2026, month - 1, day, 12).toISOString()
  assert.equal(fromDate(at(7, 9)), 'ze 7. 9. 2026')
  assert.equal(fromDate(at(1, 10)), 'z 1. 10. 2026')
  assert.equal(fromDate(at(3, 2)), 'ze 3. 2. 2026')
  assert.equal(fromDate(at(25, 12)), 'z 25. 12. 2026')
  assert.equal(fromDate(at(7, 9), false), 'ze 7. 9.')
  assert.equal(fromDate(at(1, 10), false), 'z 1. 10.')
})

test('Row label names the course and carries the result for screen readers', () => {
  const rows = resultRows(study())
  const label = (id: string) => rowLabel(rows.find(r => r.enrollment.id === id)!)
  assert.equal(label('B252:B0B01STP'), 'Statistika a pravděpodobnost, B0B01STP, známka F, nesplněno: otevřít detail')
  assert.match(label('B261:BAB31GEN'), /^[^,]+, BAB31GEN, zapsáno: otevřít detail$/, 'no grade, no "známka"')
})
