// Pure helpers for the course detail panel (components/CoursePanel.tsx): the header meta
// line, catalogue rows, enrolment-condition rows, history lines, links, the "poslední pokus"
// rule and the manual form for courses outside the FEL catalogue. Nothing here writes data.

import { CATALOGUE } from './catalogue.ts'
import { CURRENT_SEMESTER, type RequisiteCheck } from './insights.ts'
import {
  isPassed, safeUrl, SEMESTERS, semesterLabel,
  type Course, type Enrollment, type Group, type Role, type Season, type StudyState,
} from './model.ts'
import { anketaLink, kosLink } from './sources.ts'
import type { FeedEvent } from './sourceTypes.ts'

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,29}$/

const hoursFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 })

/** "4,5" */
export const formatHours = (n: number) => hoursFormat.format(n)

// ---- Header ---------------------------------------------------------------------------

/** "zima i léto", "jen zima", "jen léto" or "období ?" */
export function seasonText(season: Season) {
  if (season === 'both') return 'zima i léto'
  if (season === 'winter') return 'jen zima'
  if (season === 'summer') return 'jen léto'
  return 'období ?'
}

/**
 * Weekly teaching in real hours, or null when the extent is unknown. Where KOS gives no weekly
 * hours ("4s"), only hours the user typed count, not e.g. the 0 h an old V1 import carries.
 */
export function weeklyHours(course: Course, lessonMinutes: number): number | null {
  if (course.hoursKnown === false || (hoursUserOwned(course) && !hoursByHand(course))) return null
  return ((course.lectures + course.practices + course.labs) * lessonMinutes) / 60
}

export interface Meta {
  credits: string
  hours: string
  rest: string
}

/** The header line in parts, so the numbers can be bold: "7 kr." · "4,5 h" + " týdně · zima i léto". */
export function courseMeta(course: Course, lessonMinutes: number): Meta {
  const hours = weeklyHours(course, lessonMinutes)
  return {
    credits: `${course.credits} kr.`,
    hours: hours === null ? '? h' : `${formatHours(hours)} h`,
    rest: ` týdně · ${seasonText(course.season)}`,
  }
}

export const metaText = (m: Meta) => `${m.credits} · ${m.hours}${m.rest}`

/**
 * A course is outside the FEL catalogue when the catalogue has been synced but this course
 * got no catalogue data, or, before any sync, when the bundled BIO catalogue does not know it.
 * Only such courses get the manual form; catalogue fields are otherwise read-only.
 */
export function isOffCatalogue(state: StudyState, course: Course) {
  if (course.syncedAt) return false
  return !!state.catalogue || !CATALOGUE.some(c => c.code === course.code)
}

// ---- Rows ------------------------------------------------------------------------------

/** "Z,ZK" → "Z, ZK" */
export const completionText = (completion?: string) => (completion ? completion.split(',').map(s => s.trim()).join(', ') : '')

/** Extent from the manual hour fields, in KOS notation: "2P+2C+1L". Empty when unknown. */
export function manualRange(course: Course) {
  if (course.hoursKnown === false) return ''
  const parts = [[course.lectures, 'P'], [course.practices, 'C'], [course.labs, 'L']] as const
  const range = parts.filter(([n]) => n > 0).map(([n, unit]) => `${formatHours(n)}${unit}`).join('+')
  return range || '0'
}

/** "4. semestr", or '' when the plan does not recommend one. */
export const recommendedText = (course: Course) => (course.recommendedSemester ? `${course.recommendedSemester}. semestr` : '')

/** "zima 2026/27", or '' when the catalogue lists no offering. */
export const lastOfferedText = (course: Course) => (course.offered?.[0] ? semesterLabel(course.offered[0]).toLowerCase() : '')

export interface PlacementOption {
  value: string
  label: string
}

/** "Nezařazeno" plus the planned semesters, the current one marked " · probíhá". */
export function placementOptions(): PlacementOption[] {
  return [
    { value: '', label: 'Nezařazeno' },
    ...SEMESTERS.map(s => ({ value: s.id, label: s.id === CURRENT_SEMESTER ? `${s.name} · probíhá` : s.name })),
  ]
}

/** Value of the self-study input: '' is unknown (null), never 0. */
export function parseSelfStudy(value: string): number | null | undefined {
  const v = value.trim().replace(',', '.')
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n <= 168 ? n : undefined
}

/** What the self-study field shows: '' for unknown, Czech decimal comma ("3,5"). */
export const selfStudyInput = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

// ---- Enrolment conditions --------------------------------------------------------------

export type RequisiteSummary =
  | { kind: 'none'; label: '—' }
  | { kind: 'ok'; label: 'splněno' }
  | { kind: 'broken'; label: 'nesplněno' }
  | { kind: 'unknown'; label: 'nelze ověřit' }

/**
 * "splněno" needs at least one condition actually checked: a course whose only condition names
 * a group the study does not contain (e.g. "ze skupiny BEZBM") reads "nelze ověřit", not "splněno".
 */
export function requisiteSummary(checks: RequisiteCheck[]): RequisiteSummary {
  if (!checks.length) return { kind: 'none', label: '—' }
  if (checks.some(c => !c.ok)) return { kind: 'broken', label: 'nesplněno' }
  return checks.some(c => c.status !== 'unknown') ? { kind: 'ok', label: 'splněno' } : { kind: 'unknown', label: 'nelze ověřit' }
}

/** "Lineární algebra (B0B01LAGA) · splněno 30. 1. 2025", "… · v plánu Léto 2026/27", "… · chybí" */
export function requisiteText(check: RequisiteCheck) {
  const subject = check.name && check.code
    ? `${check.name} (${check.code})`
    : check.code ?? (check.requisite.group ? `ze skupiny ${check.requisite.group}` : 'podmínka')
  const when = check.when ? ` ${check.when}` : ''
  const status = {
    passed: `splněno${when}`,
    credit: `zápočet${when}`,
    enrolled: `zapsáno${when}`,
    planned: `v plánu${when}`,
    missing: 'chybí',
    unknown: 'nelze ověřit',
  }[check.status]
  return `${subject} · ${status}`
}

// ---- History ---------------------------------------------------------------------------

export interface HistoryLine {
  semester: string
  result: string
  tone: 'ok' | 'bad' | ''
}

/** "Zima 2025/26" + "zápočet N", "Léto 2025/26" + "E · 19. 6. 2026", "Léto 2026/27" + "zapsáno" (pre-enrolled) */
export function historyLine(e: Enrollment): HistoryLine {
  const date = e.date ? ` · ${e.date}` : ''
  const pending = e.semester === CURRENT_SEMESTER ? 'probíhá' : e.semester > CURRENT_SEMESTER ? 'zapsáno' : 'bez výsledku'
  const result = e.grade ? `${e.grade}${date}` : e.assessment ? `zápočet ${e.assessment}${date}` : pending
  const tone = isPassed(e) ? 'ok' : e.grade === 'F' || e.assessment === 'N' ? 'bad' : ''
  return { semester: semesterLabel(e.semester), result, tone }
}

export const historyText = (l: HistoryLine) => `${l.semester} · ${l.result}`

/** Newest first. */
export const courseHistory = (state: StudyState, code: string) =>
  state.enrollments.filter(e => e.code === code).sort((a, b) => b.semester.localeCompare(a.semester) || b.id.localeCompare(a.id))

/** "Minule" for a single finished enrollment, otherwise "Historie". */
export const historyTitle = (history: Enrollment[]) => (history.length === 1 && history[0].semester < CURRENT_SEMESTER ? 'Minule' : 'Historie')

// ---- Attempts --------------------------------------------------------------------------

/**
 * An enrollment that has used up one of the two allowed: not passed, and either from a past
 * semester (finished without a pass, even with no F or N, e.g. zápočet Z but no exam grade) or
 * already failed (F, or zápočet N). A running enrollment without a result has not used one yet.
 */
const usedUp = (e: Enrollment) => !isPassed(e) && (e.semester < CURRENT_SEMESTER || e.grade === 'F' || e.assessment === 'N')

/**
 * SZŘ ČVUT čl. 6 odst. 3–5: a course not passed may be enrolled a second time, and each course
 * at most twice. So once a course has an enrollment that ended without a pass and it is still
 * not passed, the next enrollment (or the one running now) is the last one allowed ("last").
 * Two such enrollments leave none ("none"). Equivalent or substitute courses also count as a
 * second enrollment; that is not tracked here.
 */
export function attemptState(history: Enrollment[]): 'last' | 'none' | null {
  if (history.some(isPassed)) return null
  const n = history.filter(usedUp).length
  return n >= 2 ? 'none' : n === 1 ? 'last' : null
}

export function attemptTooltip(role: Role, state: 'last' | 'none') {
  const rule = state === 'last' ? 'Druhý zápis je poslední (SZŘ čl. 6 odst. 5).' : 'Předmět sis zapsal už dvakrát, víc zápisů SZŘ nedovoluje (čl. 6 odst. 5).'
  return role === 'V' ? rule : `${rule} Nesplnění povinného nebo povinně volitelného předmětu ukončí studium.`
}

// ---- Deadlines -------------------------------------------------------------------------

/** Moodle deadlines for one course that are still ahead, within `days`, soonest first. */
export function courseDeadlines(events: FeedEvent[], code: string, now = Date.now(), days = 60, limit = 5) {
  return events
    .filter(e => e.courseCode === code)
    .filter(e => {
      const t = Date.parse(e.start)
      return t >= now - 60_000 && t <= now + days * 24 * 3600_000
    })
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, limit)
}

// ---- Links -----------------------------------------------------------------------------

/** "Moodle" or "CourseWare" by host; anything else is the course website. */
export function webLinkLabel(url: string) {
  try {
    const host = new URL(url).hostname
    if (host === 'cw.fel.cvut.cz' || host.startsWith('cw.')) return 'CourseWare'
    if (host.includes('moodle')) return 'Moodle'
  } catch {
    // fall through
  }
  return 'Web předmětu'
}

export interface CourseLink {
  label: string
  href: string
  title?: string
}

/** KOS, Bílá kniha, Moodle/CourseWare and Anketa; only valid http(s) URLs. */
export function courseLinks(course: Course): CourseLink[] {
  const web = safeUrl(course.webLink ?? '')
  const links: CourseLink[] = [
    { label: 'KOS', href: safeUrl(course.kosLink) || kosLink(course.code) },
    { label: 'Bílá kniha', href: safeUrl(course.bkLink ?? '') },
    { label: web ? webLinkLabel(web) : '', href: web },
    { label: 'Anketa', href: safeUrl(course.surveyLink), title: 'Vyžaduje přihlášení ČVUT' },
  ]
  return links.filter(l => l.href)
}

// ---- Teaching hours the user enters ----------------------------------------------------

/**
 * Whether KOS's extent gives weekly hours: every part like "2P" or "1,5L". Mirrors parseExtent
 * in server/bilakniha.ts, so "4s", "2s", "14KP+6KC" and an empty extent do not.
 */
export function kosExtentKnown(range?: string) {
  const raw = (range ?? '').trim()
  return !!raw && raw.split('+').every(part => /^\d+(?:[.,]\d+)?[PCSLD]$/.test(part.trim()))
}

/**
 * A catalogue course whose KOS extent has no weekly hours (BBPROJ4 "4s", English "2s"). Only
 * for these may the user enter the teaching hours; the daily refresh keeps them (toCourse in
 * sources.ts). Every other catalogue field stays read-only.
 */
export const hoursUserOwned = (course: Course) => !!course.syncedAt && !kosExtentKnown(course.range)

/** Hours the user typed ("Doplnit hodiny" or the manual form), as opposed to KOS's or a legacy 0. */
export const hoursByHand = (course: Course) => course.hoursKnown !== false && course.hoursSource === 'user'

export interface HoursDraft {
  lectures: string
  practices: string
  labs: string
}

/** Unknown hours start empty, not 0. */
export function hoursDraft(course: Course): HoursDraft {
  const hour = (n: number) => (course.hoursKnown === false ? '' : String(n).replace('.', ','))
  return { lectures: hour(course.lectures), practices: hour(course.practices), labs: hour(course.labs) }
}

const num = (v: string) => Number(v.trim().replace(',', '.'))

export function hoursProblem(d: HoursDraft) {
  for (const v of [d.lectures, d.practices, d.labs]) {
    if (!v.trim()) continue
    const n = num(v)
    if (!Number.isFinite(n) || n < 0 || n > 80) return 'Hodiny výuky zadej od 0 do 80 týdně.'
  }
  return ''
}

/**
 * Hours count as known, and as typed by the user (hoursSource 'user', which the daily refresh
 * keeps), once any of the three is filled in. All three empty means unknown again.
 */
export function applyHours(course: Course, d: HoursDraft): Course {
  const entered = [d.lectures, d.practices, d.labs].some(v => v.trim())
  const hour = (v: string) => (v.trim() ? num(v) : 0)
  return {
    ...course,
    lectures: hour(d.lectures),
    practices: hour(d.practices),
    labs: hour(d.labs),
    hoursKnown: entered,
    hoursSource: entered ? 'user' : undefined,
  }
}

// ---- Manual form (courses outside the FEL catalogue) -----------------------------------

export const COMPLETION_OPTIONS: PlacementOption[] = [
  { value: '', label: 'nevím' },
  { value: 'Z,ZK', label: 'Z, ZK' },
  { value: 'KZ', label: 'KZ' },
  { value: 'Z', label: 'Z' },
  { value: 'ZK', label: 'ZK' },
]

export const SEASON_OPTIONS: { value: Season; label: string }[] = [
  { value: 'unknown', label: 'nevím' },
  { value: 'winter', label: 'zima' },
  { value: 'summer', label: 'léto' },
  { value: 'both', label: 'zima i léto' },
]

const GROUP_LABELS: Record<Group, string> = {
  electiveCore: 'Odborné povinně volitelné',
  other: 'Volitelné',
  core: 'Povinné předměty',
  thesis: 'Bakalářská práce',
  english: 'Angličtina',
  programming: 'Programování',
  introduction: 'Úvod do inženýrství',
}

/** The two groups a course outside the FEL catalogue can belong to, plus its current one. */
export function groupOptions(current: Group): { value: Group; label: string }[] {
  const ids: Group[] = ['electiveCore', 'other']
  if (!ids.includes(current)) ids.push(current)
  return ids.map(id => ({ value: id, label: GROUP_LABELS[id] }))
}

/** P/PV/V follows the plan group; groups outside the plan's P and PV ones are electives. */
export function roleForGroup(group: Group): Role {
  if (group === 'core' || group === 'thesis' || group === 'english') return 'P'
  if (group === 'electiveCore' || group === 'programming' || group === 'introduction') return 'PV'
  return 'V'
}

export interface ManualDraft extends HoursDraft {
  code: string
  name: string
  credits: string
  completion: string
  season: Season
  group: Group
}

export function manualDraft(course: Course): ManualDraft {
  return {
    code: course.code,
    name: course.name,
    // Only blankCourse() has no name (saved courses always do); its 0 credits is a placeholder.
    credits: course.name ? String(course.credits) : '',
    completion: course.completion ?? '',
    season: course.season,
    group: course.group,
    ...hoursDraft(course),
  }
}

/** The first problem in the form, or '' when it can be saved. Same limits as the old dialog. */
export function manualProblem(d: ManualDraft) {
  if (!CODE_PATTERN.test(d.code)) return 'Zadej platný kód předmětu, např. B0B36DBS.'
  if (!d.name.trim()) return 'Vyplň název předmětu.'
  if (d.name.trim().length > 200) return 'Název je moc dlouhý.'
  if (!d.credits.trim()) return 'Vyplň kredity.'
  const credits = num(d.credits)
  if (!Number.isInteger(credits) || credits < 0 || credits > 999) return 'Kredity zadej jako celé číslo od 0 do 999.'
  return hoursProblem(d)
}

/** Applies the form. Teaching hours count as known once any of the three is filled in. */
export function applyManual(base: Course, d: ManualDraft): Course {
  return {
    ...applyHours(base, d),
    code: d.code,
    name: d.name.trim(),
    credits: num(d.credits),
    completion: d.completion || undefined,
    season: d.season,
    group: d.group,
    role: roleForGroup(d.group),
  }
}

/** A new course outside the catalogue, before the form is filled in. */
export function blankCourse(code: string): Course {
  return {
    code, name: '', credits: 0, role: 'V', group: 'other', season: 'unknown',
    lectures: 0, practices: 0, labs: 0, selfStudy: null, hoursKnown: false,
    kosLink: kosLink(code), surveyLink: anketaLink(code),
  }
}

/** The bundled BIO 2018 data for a code, for when Bílá kniha cannot be reached. */
export function offlineCourse(code: string): Course | null {
  const hit = CATALOGUE.find(c => c.code === code)
  return hit ? { ...structuredClone(hit), surveyLink: hit.surveyLink || anketaLink(code, hit.offered) } : null
}

/** Where an existing course is: "v zásobníku", "v plánu na zimu 2026/27", "splněný". */
export function whereIs(state: StudyState, code: string, placement: string | null | undefined) {
  if (state.enrollments.some(e => e.code === code && isPassed(e))) return 'Máš ho splněný.'
  if (placement) return `Máš ho v plánu na ${/^B\d{2}[12]$/.test(placement) ? `${placement.endsWith('1') ? 'zimu' : 'léto'} ${semesterLabel(placement).split(' ')[1]}` : placement}.`
  return 'Máš ho v zásobníku.'
}
