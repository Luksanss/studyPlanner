// Rows, filters and per-semester summaries for the "Výsledky a historie" screen. Pure
// functions over StudyState; the enrollments come only from the imported KOS PDF transcript.

import { completedCodes, isPassed, semesterLabel, type Enrollment, type StudyState } from './model.ts'
import { CURRENT_SEMESTER, plural } from './insights.ts'

/**
 * - passed: A–E, or a Z/KZ course credited without a grade
 * - failed: F or N, and the course has not been passed since
 * - passed-later: F or N, but another enrollment of the course passed
 * - enrolled: no result yet in the current (or a later) semester
 * - no-result: no result in a semester that is over
 */
export type RowStatus = 'passed' | 'failed' | 'passed-later' | 'enrolled' | 'no-result'

export const STATUS_LABELS: Record<RowStatus, string> = {
  'passed': 'splněno',
  'failed': 'nesplněno',
  'passed-later': 'později splněno',
  'enrolled': 'zapsáno',
  'no-result': 'bez výsledku',
}

export type ResultFilter = 'all' | 'passed' | 'failed' | 'none'

export interface ResultRow {
  enrollment: Enrollment
  /** Course name from the catalogue, or the code when the catalogue does not know it. */
  name: string
  status: RowStatus
}

export function rowStatus(e: Enrollment, passedCodes: Set<string>): RowStatus {
  if (isPassed(e)) return 'passed'
  if (e.grade === 'F' || e.assessment === 'N') return passedCodes.has(e.code) ? 'passed-later' : 'failed'
  return e.semester >= CURRENT_SEMESTER ? 'enrolled' : 'no-result'
}

/** The filter segment a row belongs to. Enrolled rows count as "Bez výsledku", as in the design. */
export function filterOf(status: RowStatus): Exclude<ResultFilter, 'all'> {
  if (status === 'passed') return 'passed'
  if (status === 'failed' || status === 'passed-later') return 'failed'
  return 'none'
}

/** Every enrollment, newest semester first and by code within a semester. */
export function resultRows(s: StudyState): ResultRow[] {
  const done = completedCodes(s)
  const names = new Map(s.courses.map(c => [c.code, c.name]))
  return [...s.enrollments]
    .sort((a, b) => b.semester.localeCompare(a.semester) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id))
    .map(e => ({ enrollment: e, name: names.get(e.code) ?? e.code, status: rowStatus(e, done) }))
}

/**
 * Accessible name of a clickable row. The row is a button, so screen readers do not read its
 * cells; the name carries the result: "Statistika…, B0B01STP, známka F, nesplněno: otevřít detail".
 */
export function rowLabel(row: ResultRow) {
  const e = row.enrollment
  const grade = e.grade ? `, známka ${e.grade}` : ''
  return `${row.name}, ${e.code}${grade}, ${STATUS_LABELS[row.status]}: otevřít detail`
}

/** Lower case without diacritics, so "zaklady" finds "Základy". */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word of the query must appear in the course name, code or teacher. */
export function matchesQuery(row: ResultRow, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = fold(`${row.name} ${row.enrollment.code} ${row.enrollment.teacher}`)
  return words.every(w => haystack.includes(w))
}

export function filterRows(rows: ResultRow[], query: string, filter: ResultFilter) {
  return rows.filter(r => (filter === 'all' || filterOf(r.status) === filter) && matchesQuery(r, query))
}

export type FilterCounts = Record<ResultFilter, number>

/** Counts for the filter segments, live with the search query. */
export function filterCounts(rows: ResultRow[], query: string): FilterCounts {
  const counts: FilterCounts = { all: 0, passed: 0, failed: 0, none: 0 }
  for (const row of rows) {
    if (!matchesQuery(row, query)) continue
    counts.all++
    counts[filterOf(row.status)]++
  }
  return counts
}

export interface SemesterSummary {
  id: string
  name: string
  kind: 'past' | 'current' | 'future'
  /** Credits passed in this semester. */
  earned: number
  /** Credits of every enrollment in this semester. */
  enrolled: number
  toRepeat: number
  passedLater: number
  noResultCount: number
  noResultCredits: number
}

/** One summary per semester that has enrollments, newest first. Pass all rows, not filtered ones. */
export function semesterSummaries(rows: ResultRow[]): SemesterSummary[] {
  const ids = [...new Set(rows.map(r => r.enrollment.semester))].sort().reverse()
  return ids.map(id => {
    const rs = rows.filter(r => r.enrollment.semester === id)
    const of = (status: RowStatus) => rs.filter(r => r.status === status)
    const credits = (list: ResultRow[]) => list.reduce((n, r) => n + r.enrollment.credits, 0)
    return {
      id,
      name: semesterLabel(id),
      kind: id < CURRENT_SEMESTER ? 'past' : id === CURRENT_SEMESTER ? 'current' : 'future',
      earned: credits(of('passed')),
      enrolled: credits(rs),
      toRepeat: of('failed').length,
      passedLater: of('passed-later').length,
      noResultCount: of('no-result').length,
      noResultCredits: credits(of('no-result')),
    }
  })
}

export interface SemesterNote {
  text: string
  tone: 'blue' | 'warn' | 'muted'
}

/** The status next to a semester heading: "probíhá", "2 nesplněné", "1 nesplněný, opraven"… */
export function semesterNote(t: SemesterSummary): SemesterNote {
  if (t.kind === 'current') return { text: 'probíhá', tone: 'blue' }
  if (t.kind === 'future') return { text: 'zapsáno', tone: 'blue' }
  const failed = (n: number) => `${n} ${plural(n, 'nesplněný', 'nesplněné', 'nesplněných')}`
  if (t.toRepeat) return { text: failed(t.toRepeat), tone: 'warn' }
  if (t.passedLater) return { text: `${failed(t.passedLater)}, ${plural(t.passedLater, 'opraven', 'opraveny', 'opraveno')}`, tone: 'muted' }
  if (t.noResultCredits) return { text: `${t.noResultCredits} kr. bez výsledku`, tone: 'muted' }
  if (t.noResultCount) return { text: `${t.noResultCount} ${plural(t.noResultCount, 'předmět', 'předměty', 'předmětů')} bez výsledku`, tone: 'muted' }
  return { text: 'vše splněno', tone: 'muted' }
}

/** "Z,ZK" → "Z, ZK" */
export const completionLabel = (completion: string) => completion.split(',').map(p => p.trim()).join(', ')

/** Days whose spoken form starts with s, š, z, ž or a cluster like tř or čt take "ze". */
const ZE_DAYS = new Set([3, 4, 6, 7, 13, 14, 16, 17, 30, 31])

/** "ze 7. 9. 2026", "z 1. 10. 2026"; without the year "ze 7. 9." (the phone header line). */
export function fromDate(iso: string, withYear = true) {
  const d = new Date(iso)
  const day = d.getDate()
  return `${ZE_DAYS.has(day) ? 'ze' : 'z'} ${day}. ${d.getMonth() + 1}.${withYear ? ` ${d.getFullYear()}` : ''}`
}
