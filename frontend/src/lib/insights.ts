// Derived views for the redesigned screens: the semester timeline, the credit breakdown,
// the "Co řešit" list, weekly load against the optional limit, and enrolment conditions
// (prerequisites) parsed from the Bílá kniha texts stored on each course. Pure functions over
// StudyState; nothing here writes data.

import {
  activePlan, completedCodes, earnedCredits, groupProgress, isPassed, plannedCourses, SEMESTERS,
  semesterLabel, successfulEnrollments, workload, type Course, type StudyState,
} from './model.ts'

export const CURRENT_SEMESTER = SEMESTERS[0].id

/** Study semester number counted from the 2024 start: B241 → 1, B261 → 5. */
export function semesterNumber(id: string) {
  const m = id.match(/^B(\d{2})([12])$/)
  return m ? (Number(m[1]) - 24) * 2 + Number(m[2]) : 0
}

export const isWinter = (id: string) => id.endsWith('1')

export function plural(n: number, one: string, few: string, many: string) {
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many
}

const credits = (cs: { credits: number }[]) => cs.reduce((n, c) => n + c.credits, 0)

export interface TimelineSemester {
  id: string
  number: number
  name: string
  kind: 'past' | 'current' | 'future'
  /** Credits passed in this semester (past semesters). */
  earned: number
  /** Credits enrolled in KOS in this semester (past and current). */
  enrolled: number
  /** Credits placed here by the active plan (current and future). */
  planned: number
  courseCount: number
  noResultCredits: number
  passedLater: number
  toRepeat: number
}

export function timeline(s: StudyState): TimelineSemester[] {
  const done = completedCodes(s)
  const pastIds = [...new Set(s.enrollments.map(e => e.semester))].filter(id => id < CURRENT_SEMESTER).sort()
  const past: TimelineSemester[] = pastIds.map(id => {
    const es = s.enrollments.filter(e => e.semester === id)
    const failed = es.filter(e => !isPassed(e) && (e.grade === 'F' || e.assessment === 'N'))
    return {
      id, number: semesterNumber(id), name: semesterLabel(id), kind: 'past',
      earned: credits(es.filter(isPassed)), enrolled: credits(es), planned: 0, courseCount: es.length,
      noResultCredits: credits(es.filter(e => !isPassed(e) && e.grade !== 'F' && e.assessment !== 'N')),
      passedLater: failed.filter(e => done.has(e.code)).length,
      toRepeat: failed.filter(e => !done.has(e.code)).length,
    }
  })
  const future: TimelineSemester[] = SEMESTERS.map(sem => {
    const cs = plannedCourses(s, sem.id)
    return {
      id: sem.id, number: sem.index, name: sem.name, kind: sem.id === CURRENT_SEMESTER ? 'current' : 'future',
      earned: 0, enrolled: credits(s.enrollments.filter(e => e.semester === sem.id)), planned: credits(cs), courseCount: cs.length,
      noResultCredits: 0, passedLater: 0, toRepeat: 0,
    }
  })
  return [...past, ...future]
}

export interface Progress {
  earned: number
  inProgress: number
  planned: number
  target: number
  total: number
  missing: number
  /** Name of the last semester the plan uses, or null when nothing is planned. */
  endsIn: string | null
}

export function progress(s: StudyState): Progress {
  const earned = earnedCredits(s)
  const inProgress = credits(plannedCourses(s, CURRENT_SEMESTER))
  const planned = credits(SEMESTERS.slice(1).flatMap(sem => plannedCourses(s, sem.id)))
  const total = earned + inProgress + planned
  const last = [...SEMESTERS].reverse().find(sem => plannedCourses(s, sem.id).length)
  return { earned, inProgress, planned, target: s.settings.targetCredits, total, missing: Math.max(0, s.settings.targetCredits - total), endsIn: last?.name ?? null }
}

export interface Load {
  /** Teaching in real hours (lesson hours × lessonMinutes). */
  teaching: number
  work: number
  /** Self-study the user estimated, in hours. */
  selfStudy: number
  unknownSelfStudy: number
  unknownTeaching: number
  known: number
  limit: number | null
  over: number
}

export function semesterLoad(s: StudyState, id: string): Load {
  const w = workload(s, id)
  const limit = s.settings.weekBudget
  const known = w.school + w.self + s.settings.workHours
  return {
    teaching: w.school, work: s.settings.workHours, selfStudy: w.self, unknownSelfStudy: w.unknown,
    unknownTeaching: w.unknownContact, known, limit, over: limit !== null && known > limit ? known - limit : 0,
  }
}

// ---- Enrolment conditions -------------------------------------------------------------

export type RequisiteKind = 'enrolled-earlier' | 'enrolled-same' | 'credit-earlier'

export interface Requisite {
  kind: RequisiteKind
  /** A required course code, or null when the condition names a group of courses. */
  code: string | null
  /** For group conditions ("ze skupiny B3B02FY1X"): the group code. */
  group: string | null
  text: string
}

/**
 * Reads the "Podmínkou zápisu…" sentences Bílá kniha gives for a course. Other relation
 * types (exclusions, equivalences, "must precede" stated on the other course) are not
 * enrolment conditions for this course and are skipped.
 */
export function parseRequisites(course: Course): Requisite[] {
  const result: Requisite[] = []
  for (const text of course.requisites ?? []) {
    if (!/^Podmínkou zápisu/.test(text)) continue
    const kind: RequisiteKind = /zápočet/.test(text) ? 'credit-earlier' : /nejpozději ve stejném semestru/.test(text) ? 'enrolled-same' : 'enrolled-earlier'
    const group = text.match(/ze skupiny\s+([A-Z0-9][A-Z0-9-]+)/)?.[1] ?? null
    const code = group ? null : text.match(/zapsal\s+předmět\s+([A-Z0-9][A-Z0-9-]+)/)?.[1] ?? null
    if (group || code) result.push({ kind, code, group, text })
  }
  return result
}

export interface RequisiteCheck {
  requisite: Requisite
  /** The course that satisfies (or should satisfy) the condition, when it can be resolved. */
  code: string | null
  name: string | null
  status: 'passed' | 'credit' | 'enrolled' | 'planned' | 'missing' | 'unknown'
  /** Human-readable when: a date, a semester name, or null. */
  when: string | null
  ok: boolean
}

/** Resolves a group like "B3B02FY1X" to the study's courses whose code starts with "B3B02FY1". */
function groupMembers(s: StudyState, group: string) {
  const prefix = group.replace(/X$/, '')
  return prefix.length >= 5 ? s.courses.filter(c => c.code.startsWith(prefix)).map(c => c.code) : []
}

function checkOne(s: StudyState, req: Requisite, code: string, target: string): Omit<RequisiteCheck, 'requisite'> {
  const course = s.courses.find(c => c.code === code)
  const name = course?.name ?? null
  const earlier = (sem: string) => (req.kind === 'enrolled-same' ? sem <= target : sem < target)
  const passed = successfulEnrollments(s).get(code)
  if (passed && earlier(passed.semester)) return { code, name, status: 'passed', when: passed.date || semesterLabel(passed.semester), ok: true }
  const es = s.enrollments.filter(e => e.code === code && earlier(e.semester)).sort((a, b) => a.semester.localeCompare(b.semester))
  if (req.kind === 'credit-earlier') {
    const credit = es.find(e => e.assessment === 'Z')
    if (credit) return { code, name, status: 'credit', when: semesterLabel(credit.semester), ok: true }
  } else if (es.length) return { code, name, status: 'enrolled', when: semesterLabel(es[0].semester), ok: true }
  const placed = activePlan(s).placements[code]
  if (placed && earlier(placed)) return { code, name, status: 'planned', when: semesterLabel(placed), ok: true }
  return { code, name, status: 'missing', when: null, ok: false }
}

/**
 * Checks a course's enrolment conditions for the semester it is planned in (or the current
 * semester when unplaced). A course already passed has nothing left to check.
 */
export function checkRequisites(s: StudyState, course: Course, target?: string | null): RequisiteCheck[] {
  if (completedCodes(s).has(course.code)) return []
  const sem = target ?? activePlan(s).placements[course.code] ?? CURRENT_SEMESTER
  return parseRequisites(course).map(req => {
    const candidates = req.code ? [req.code] : groupMembers(s, req.group!)
    if (!candidates.length) return { requisite: req, code: null, name: null, status: 'unknown', when: null, ok: true }
    const checks = candidates.map(code => checkOne(s, req, code, sem))
    return { requisite: req, ...(checks.find(c => c.ok) ?? checks[0]) }
  })
}

export const requisitesBroken = (s: StudyState, course: Course, target?: string | null) => checkRequisites(s, course, target).filter(c => !c.ok)

// ---- "Co řešit" ----------------------------------------------------------------------

export type IssueAction = { to: 'plan' } | { to: 'pool'; role: 'PV' | 'all' } | { to: 'course'; code: string } | { to: 'settings' }

export interface Issue {
  kind: 'risk' | 'data'
  title: string
  detail: string
  action: IssueAction & { label: string }
}

const seasonWord = (id: string) => (isWinter(id) ? 'v zimě' : 'v létě')

/** Whether a course's catalogue season rules out the semester it is placed in. */
export function seasonMismatch(course: Course, semester: string) {
  return course.season !== 'both' && course.season !== 'unknown' && (course.season === 'winter') !== isWinter(semester)
}

export function issues(s: StudyState): Issue[] {
  const result: Issue[] = []
  const p = progress(s)
  const plan = activePlan(s)
  const planned = SEMESTERS.flatMap(sem => plannedCourses(s, sem.id))
  if (p.missing > 0) {
    result.push({ kind: 'risk', title: `Plán končí na ${p.total} z ${p.target} kr.`, detail: `chybí ${p.missing} kr.`, action: { to: 'plan', label: 'Doplnit plán' } })
  }
  for (const g of groupProgress(s)) {
    const have = g.earned + g.planned
    const count = g.passedCount + g.plannedCount
    if (have >= g.credits && count >= g.count) continue
    const short = g.count - count
    const title = short > 0 ? `${g.name}: chybí ${short} ${plural(short, 'předmět', 'předměty', 'předmětů')}` : `${g.name}: chybí ${g.credits - have} kr.`
    const detail = `${have} z ${g.credits} kr. · ${count} ${count === 1 ? 'z' : 'ze'} ${g.count} ${plural(g.count, 'předmětu', 'předmětů', 'předmětů')}`
    result.push({ kind: 'risk', title, detail, action: g.id === 'electiveCore' ? { to: 'pool', role: 'PV', label: 'Vybrat předmět' } : { to: 'plan', label: 'Otevřít plán' } })
  }
  for (const c of planned) {
    const sem = plan.placements[c.code]!
    if (sem !== CURRENT_SEMESTER && seasonMismatch(c, sem)) {
      result.push({ kind: 'risk', title: `${c.name}: ${seasonWord(sem)} nebývá vypsán`, detail: c.offered?.[0] ? `naposledy ${semesterLabel(c.offered[0]).toLowerCase()}` : 'podle katalogu', action: { to: 'course', code: c.code, label: 'Přesunout' } })
    }
    const broken = requisitesBroken(s, c, sem)
    if (broken.length) {
      const first = broken[0]
      result.push({ kind: 'risk', title: `${c.name}: porušuje návaznost`, detail: `nejdřív ${first.name ?? first.code ?? 'podmínku zápisu'}`, action: { to: 'course', code: c.code, label: 'Zobrazit' } })
    }
  }
  const noSelf = planned.filter(c => c.selfStudy === null)
  if (noSelf.length) {
    result.push({ kind: 'data', title: `Odhad samostudia chybí u ${noSelf.length} ${plural(noSelf.length, 'předmětu', 'předmětů', 'předmětů')}`, detail: 'bez něj nevidíš celou zátěž', action: { to: 'course', code: noSelf[0].code, label: 'Doplnit' } })
  }
  for (const c of planned.filter(c => c.hoursKnown === false)) {
    result.push({ kind: 'data', title: `${c.name}: KOS neuvádí rozsah výuky`, detail: c.offered?.[0] ? `naposledy vypsán ${seasonWord(c.offered[0])} ${semesterLabel(c.offered[0]).split(' ')[1]}` : 'údaje doplň ručně', action: { to: 'course', code: c.code, label: 'Doplnit ručně' } })
  }
  return result
}
