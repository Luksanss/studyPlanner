// Derived views for the redesigned screens: the semester timeline, the credit breakdown,
// the "Co řešit" list, weekly load against the optional limit, and enrolment conditions
// (prerequisites) parsed from the Bílá kniha texts stored on each course. Pure functions over
// StudyState; nothing here writes data.

import {
  activePlan, completedCodes, earnedCredits, groupProgress, isPassed, plannedCourses, SEMESTERS,
  semesterLabel, successfulEnrollments, workload, type Course, type Group, type StudyState,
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

/**
 * Czech "z" / "ze" before a number, decided by how the number is spoken: "ze 3", "ze 14",
 * "ze 126" (sto…), but "z 5", "z 25", "z 1".
 */
export function zPrep(n: number) {
  const k = Math.abs(Math.round(n))
  if (k >= 100 && k < 1000) return [1, 2, 3, 4, 6, 7].includes(Math.floor(k / 100)) ? 'ze' : 'z'
  if (k >= 20 && k < 100) return [3, 4, 6, 7].includes(Math.floor(k / 10)) ? 'ze' : 'z'
  return [2, 3, 4, 6, 7, 13, 14, 16, 17].includes(k) ? 'ze' : 'z'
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
  /** Courses without a result (past semesters); counts 0-credit ones that noResultCredits cannot show. */
  noResultCount: number
  passedLater: number
  toRepeat: number
}

export function timeline(s: StudyState): TimelineSemester[] {
  const done = completedCodes(s)
  const pastIds = [...new Set(s.enrollments.map(e => e.semester))].filter(id => id < CURRENT_SEMESTER).sort()
  const past: TimelineSemester[] = pastIds.map(id => {
    const es = s.enrollments.filter(e => e.semester === id)
    const failed = es.filter(e => !isPassed(e) && (e.grade === 'F' || e.assessment === 'N'))
    const noResult = es.filter(e => !isPassed(e) && e.grade !== 'F' && e.assessment !== 'N')
    return {
      id, number: semesterNumber(id), name: semesterLabel(id), kind: 'past',
      earned: credits(es.filter(isPassed)), enrolled: credits(es), planned: 0, courseCount: es.length,
      noResultCredits: credits(noResult), noResultCount: noResult.length,
      passedLater: failed.filter(e => done.has(e.code)).length,
      toRepeat: failed.filter(e => !done.has(e.code)).length,
    }
  })
  const future: TimelineSemester[] = SEMESTERS.map(sem => {
    const cs = plannedCourses(s, sem.id)
    return {
      id: sem.id, number: sem.index, name: sem.name, kind: sem.id === CURRENT_SEMESTER ? 'current' : 'future',
      earned: 0, enrolled: credits(s.enrollments.filter(e => e.semester === sem.id)), planned: credits(cs), courseCount: cs.length,
      noResultCredits: 0, noResultCount: 0, passedLater: 0, toRepeat: 0,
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
    // "…zapsal předmět X", or for credit conditions "…zápočet z předmětu X" / "zápočet z X".
    const code = group ? null : text.match(/(?:zapsal\s+předmět|zápočet\s+z(?:\s+předmětu)?)\s+([A-Z0-9][A-Z0-9-]+)/)?.[1] ?? null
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
 * semester when unplaced). A course already passed has nothing left to check, and neither has
 * one KOS has already enrolled in that semester: KOS checked the conditions when it did.
 */
export function checkRequisites(s: StudyState, course: Course, target?: string | null): RequisiteCheck[] {
  if (completedCodes(s).has(course.code)) return []
  const sem = target ?? activePlan(s).placements[course.code] ?? CURRENT_SEMESTER
  if (s.enrollments.some(e => e.code === course.code && e.semester === sem)) return []
  return parseRequisites(course).map(req => {
    const candidates = req.code ? [req.code] : groupMembers(s, req.group!)
    if (!candidates.length) return { requisite: req, code: null, name: null, status: 'unknown', when: null, ok: true }
    const checks = candidates.map(code => checkOne(s, req, code, sem))
    return { requisite: req, ...(checks.find(c => c.ok) ?? checks[0]) }
  })
}

export const requisitesBroken = (s: StudyState, course: Course, target?: string | null) => checkRequisites(s, course, target).filter(c => !c.ok)

// ---- "Co řešit" ----------------------------------------------------------------------

/** Where an issue's button leads. 'catalogue' opens the Katalog filtered to the group's courses. */
export type IssueAction = { to: 'plan' } | { to: 'pool' } | { to: 'catalogue'; group: Group } | { to: 'course'; code: string } | { to: 'settings' }

/** Groups the student fills by choosing among several courses, in the Katalog rather than the pool. */
export const CHOICE_GROUPS: Group[] = ['electiveCore', 'programming', 'introduction']

export interface Issue {
  kind: 'risk' | 'data'
  title: string
  detail: string
  action: IssueAction & { label: string }
}

const seasonWord = (id: string) => (isWinter(id) ? 'v zimě' : 'v létě')

/**
 * Credit rules from the regulations (texts of 12 Dec 2026, see docs/data-sources.md):
 * - SZŘ ČVUT čl. 14 odst. 4: at least 40 credits in every academic year after the first;
 *   missing it ends the study (odst. 7). Odst. 5: the dean MAY set another number when the
 *   student lacks fewer than 40 credits to the 180 total. Not automatic.
 * - FEL notice 4/2016 bod 2: with only the thesis and courses of at most 30 credits left, 2/3
 *   of the credits enrolled that year are enough when that is below 40.
 * - FEL SD_2026_04 čl. 2.1.2: enrol at least 20 credits each semester; čl. 2.1.4 and notice
 *   13/2026: at most 40.
 */
export const YEAR_MINIMUM = 40
export const SEMESTER_MINIMUM = 20
export const SEMESTER_MAXIMUM = 40

export interface YearCheck {
  /** "2026/27" */
  year: string
  semesters: string[]
  credits: number
  /** Credits still missing to the total when the year starts. */
  remainingAtStart: number
  /** Only the thesis and at most 30 credits of other courses are left at the start. */
  finalStretch: boolean
}

/** Credits the plan expects to earn in each planned academic year (passed + planned there). */
export function yearChecks(s: StudyState): YearCheck[] {
  const done = successfulEnrollments(s)
  const years = new Map<string, string[]>()
  for (const sem of SEMESTERS) {
    // B261 and B262 are both academic year 2026/27.
    const y = 2000 + Number(sem.id.slice(1, 3))
    const key = `${y}/${String(y + 1).slice(2)}`
    years.set(key, [...(years.get(key) ?? []), sem.id])
  }
  return [...years.entries()].map(([year, semesters]) => {
    const passedHere = [...done.values()].filter(e => semesters.includes(e.semester))
    const plannedHere = semesters.flatMap(id => plannedCourses(s, id))
    // What the plan expects to be done when the year starts: passed credits plus earlier planned semesters.
    const earnedBefore = [...done.values()].filter(e => e.semester < semesters[0]).reduce((n, e) => n + e.credits, 0)
      + credits(SEMESTERS.filter(sem => sem.id < semesters[0]).flatMap(sem => plannedCourses(s, sem.id)))
    const remainingAtStart = Math.max(0, s.settings.targetCredits - earnedBefore)
    const thesisLeft = plannedHere.some(c => c.group === 'thesis')
    const otherLeft = remainingAtStart - (thesisLeft ? plannedHere.filter(c => c.group === 'thesis').reduce((n, c) => n + c.credits, 0) : 0)
    return { year, semesters, credits: credits(passedHere) + credits(plannedHere), remainingAtStart, finalStretch: thesisLeft && otherLeft <= 30 }
  })
}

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
    result.push({ kind: 'risk', title: `Plán končí na ${p.total} ${zPrep(p.target)} ${p.target} kr.`, detail: `chybí ${p.missing} kr.`, action: { to: 'plan', label: 'Doplnit plán' } })
  }
  for (const g of groupProgress(s)) {
    const have = g.earned + g.planned
    const count = g.passedCount + g.plannedCount
    if (have >= g.credits && count >= g.count) continue
    const short = g.count - count
    const title = short > 0 ? `${g.name}: chybí ${short} ${plural(short, 'předmět', 'předměty', 'předmětů')}` : `${g.name}: chybí ${g.credits - have} kr.`
    const courses = `${count} ${zPrep(g.count)} ${g.count} ${plural(g.count, 'předmětu', 'předmětů', 'předmětů')}`
    const detail = g.credits ? `${have} ${zPrep(g.credits)} ${g.credits} kr. · ${courses}` : courses
    // A group to choose from opens the Katalog; compulsory, thesis and English courses wait in the pool.
    result.push({ kind: 'risk', title, detail, action: CHOICE_GROUPS.includes(g.id) ? { to: 'catalogue', group: g.id, label: 'Vybrat předmět' } : { to: 'pool', label: 'Naplánovat' } })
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
  for (const y of yearChecks(s)) {
    // In the final stretch (thesis + at most 30 credits) 2/3 of the enrolled credits are enough,
    // and a plan always earns what it enrols, so that year is not at risk.
    if (y.credits >= YEAR_MINIMUM || y.credits === 0 || y.finalStretch) continue
    const detail = y.remainingAtStart < YEAR_MINIMUM
        ? `do ${p.target} kr. ti chybí méně než 40, děkan může stanovit jiný počet (SZŘ čl. 14 odst. 5), ověř na studijním`
        : 'bez 40 kr. za rok studium končí (SZŘ čl. 14 odst. 4)'
    result.push({ kind: 'risk', title: `Rok ${y.year}: v plánu ${y.credits} kr., minimum je ${YEAR_MINIMUM}`, detail, action: { to: 'plan', label: 'Otevřít plán' } })
  }
  const lastUsed = [...SEMESTERS].reverse().find(sem => plannedCourses(s, sem.id).length)?.id
  for (const sem of SEMESTERS) {
    if (sem.id === CURRENT_SEMESTER || !lastUsed || sem.id > lastUsed) continue
    const n = credits(plannedCourses(s, sem.id))
    const onlyRemainder = sem.id === lastUsed && p.missing === 0 && n < SEMESTER_MINIMUM
    if (n < SEMESTER_MINIMUM && !onlyRemainder) {
      result.push({ kind: 'risk', title: `${sem.name}: zapisuješ ${n} kr., minimum zápisu je ${SEMESTER_MINIMUM}`, detail: 'FEL SD_2026_04 čl. 2.1.2', action: { to: 'plan', label: 'Otevřít plán' } })
    } else if (n > SEMESTER_MAXIMUM) {
      result.push({ kind: 'risk', title: `${sem.name}: ${n} kr. je nad limitem zápisu ${SEMESTER_MAXIMUM}`, detail: 'FEL SD_2026_04 čl. 2.1.4, vyhláška 13/2026', action: { to: 'plan', label: 'Otevřít plán' } })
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
