// Pure helpers for the "Katalog" screen (components/CatalogView.tsx): every FEL course from
// Bílá kniha's list (GET /api/catalogue) joined with the BIO 2018 plan and the student's own
// study, so each row says whether and where it fits ("Pro mě"), plus the filters, chips,
// sorting and the "Do semestru" menu. Nothing here writes data.

import {
  activePlan, completedCodes, repeatingCodes, SEMESTERS, semesterLabel, successfulEnrollments,
  type Course, type Enrollment, type Group, type Role, type Season, type StudyState,
} from './model.ts'
import { CURRENT_SEMESTER, isWinter, plural, SEMESTER_MAXIMUM, semesterLoad } from './insights.ts'
import { groupStatuses, THESIS_SEMESTER, type GroupStatus } from './plan.ts'
import { planPlacement } from './sources.ts'
import type { CatalogueEntry, SourceCourse, SourcePlan } from './sourceTypes.ts'

// ---- Rows ------------------------------------------------------------------------------

/** "Role v plánu" as the filter offers it; 'outside' = not in the BIO 2018 plan. */
export type CatalogueRole = 'P' | 'electiveCore' | 'programming' | 'introduction' | 'V' | 'outside'

export const ROLE_FILTERS: { id: CatalogueRole; label: string; chip: Role | null }[] = [
  { id: 'P', label: 'Povinné', chip: 'P' },
  { id: 'electiveCore', label: 'Odborné PV', chip: 'PV' },
  { id: 'programming', label: 'Programování', chip: null },
  { id: 'introduction', label: 'Úvod do inženýrství', chip: null },
  { id: 'V', label: 'Volitelné', chip: 'V' },
  { id: 'outside', label: 'Mimo plán', chip: null },
]

/** Short group names for the "Započítá se" line. */
const GROUP_SHORT: Record<Group, string> = {
  core: 'Povinné', electiveCore: 'Odborné PV', programming: 'Programování', introduction: 'Úvod do inženýrství',
  english: 'Angličtina', thesis: 'Bakalářská práce', other: 'Volitelné',
}

export interface CatalogueRow {
  code: string
  name: string
  nameEn: string
  /** Bílá kniha's course id; null for a course the FEL list does not have. */
  kosId: string | null
  department: string
  language: string
  completion: string
  credits: number
  /** The extent as KOS writes it, "" when unknown. */
  range: string
  /** Weekly teaching in real hours; null when the extent gives no weekly hours. */
  hours: number | null
  season: Season
  /** KOS semesters it is offered in now ("B262"), newest first. */
  offered: string[]
  /** Role in the BIO 2018 plan; null outside it. */
  role: Role | null
  group: Group | null
  filterRole: CatalogueRole
  /** Bachelor's level by code, or a course of the plan or the study. */
  bachelor: boolean
  /** In the BIO 2018 plan or the student's own study ("Můj plán BIO"). */
  mine: boolean
  /** The study's own record, if any. */
  course: Course | null
  /** The study has it but the FEL list does not (another faculty, an old code). */
  outsideFel: boolean
}

const FOLD = /\p{M}/gu
export const fold = (value: string) => value.normalize('NFD').replace(FOLD, '').toLowerCase()

/** Weekly teaching hours from a KOS extent like "2P+2C+4D" (homework "D" is not teaching). */
export function extentHours(range: string, lessonMinutes: number): number | null {
  const raw = range.trim()
  if (!raw) return null
  let lessons = 0
  for (const part of raw.split('+')) {
    const m = part.trim().match(/^(\d+(?:[.,]\d+)?)\s*([PCSLD])$/)
    if (!m) return null
    if (m[2] !== 'D') lessons += Number(m[1].replace(',', '.'))
  }
  return (lessons * lessonMinutes) / 60
}

/** Bachelor's courses by code: "B0B01LAGA", "BAB31GEN", "BE5B33ALG", "BD6B36DBS", old "A4B36…". */
export function isBachelorCode(code: string) {
  return /^(?:B|BE|BD|A|AE|AD)[0-9A-Z]?B\d/.test(code)
}

function filterRoleOf(role: Role | null, group: Group | null): CatalogueRole {
  if (!role) return 'outside'
  if (group === 'electiveCore' || group === 'programming' || group === 'introduction') return group
  return role === 'P' ? 'P' : role === 'PV' ? 'electiveCore' : 'V'
}

/** The role and group of a code: from the plan if loaded, else from the study's synced record. */
function placementOf(plan: SourcePlan | null, course: Course | undefined, code: string): { role: Role; group: Group } | null {
  const fromPlan = plan ? planPlacement(plan, code) : null
  if (fromPlan) return fromPlan
  if (plan || !course) return null
  // Without the plan, only a synced compulsory or compulsory-elective course is known to be in it.
  return course.group !== 'other' ? { role: course.role, group: course.group } : null
}

function courseHours(c: Course, lessonMinutes: number) {
  return c.hoursKnown === false ? null : ((c.lectures + c.practices + c.labs) * lessonMinutes) / 60
}

/**
 * Every course the Katalog can show: the FEL list (when loaded), the plan's courses and the
 * study's own courses, once per code. Without the list ("Katalog nedostupný") only the plan's
 * and the study's courses remain.
 */
export function catalogueRows(s: StudyState, entries: CatalogueEntry[] | null, plan: SourcePlan | null): CatalogueRow[] {
  const minutes = s.settings.lessonMinutes
  const own = new Map(s.courses.map(c => [c.code, c]))
  const planned = new Map((plan?.courses ?? []).map(c => [c.code, c]))
  const rows: CatalogueRow[] = []
  const seen = new Set<string>()

  function push(base: Omit<CatalogueRow, 'role' | 'group' | 'filterRole' | 'bachelor' | 'mine' | 'course' | 'outsideFel'>, outsideFel: boolean) {
    const course = own.get(base.code) ?? null
    const placed = placementOf(plan, course ?? undefined, base.code)
    const mine = !!placed || !!course
    seen.add(base.code)
    rows.push({
      ...base,
      role: placed?.role ?? null,
      group: placed?.group ?? null,
      filterRole: filterRoleOf(placed?.role ?? null, placed?.group ?? null),
      bachelor: mine || isBachelorCode(base.code),
      mine,
      course,
      outsideFel,
    })
  }

  for (const e of entries ?? []) {
    if (seen.has(e.code)) continue
    const course = own.get(e.code)
    push({
      code: e.code, name: e.name, nameEn: course?.nameEn ?? planned.get(e.code)?.nameEn ?? '', kosId: e.id,
      department: e.department, language: e.language, completion: e.completion, credits: e.credits, range: e.range,
      hours: extentHours(e.range, minutes) ?? (course ? courseHours(course, minutes) : null),
      season: e.season, offered: e.offered,
    }, false)
  }
  for (const src of planned.values()) {
    if (seen.has(src.code)) continue
    push(fromSource(src, minutes, own.get(src.code)), false)
  }
  for (const c of s.courses) {
    if (seen.has(c.code)) continue
    push({
      code: c.code, name: c.name, nameEn: c.nameEn ?? '', kosId: null, department: '', language: '',
      completion: c.completion ?? '', credits: c.credits, range: c.range ?? '', hours: courseHours(c, minutes),
      season: c.season, offered: (c.offered ?? []).filter(id => id >= CURRENT_SEMESTER),
    }, entries !== null)
  }
  return rows
}

function fromSource(src: SourceCourse, minutes: number, course: Course | undefined) {
  return {
    code: src.code, name: src.name, nameEn: src.nameEn, kosId: src.id || null, department: '', language: src.language,
    completion: src.completion, credits: src.credits, range: src.extent.raw,
    hours: src.extent.known ? ((src.extent.lectures + src.extent.practices + src.extent.labs) * minutes) / 60 : course ? courseHours(course, minutes) : null,
    season: src.season, offered: src.semesters.filter(id => id >= CURRENT_SEMESTER),
  }
}

// ---- What the study says about a row ------------------------------------------------------

/** The plan's numbers each row is measured against, computed once per study. */
export interface PlanContext {
  done: Map<string, Enrollment>
  placements: Record<string, string | null>
  repeating: Set<string>
  /** Credits and the known weekly load already planned per semester. */
  semesters: Record<string, { credits: number; load: number }>
  limit: number | null
  groups: Map<Group, GroupStatus>
}

export function planContext(s: StudyState): PlanContext {
  const placements = activePlan(s).placements
  const done = completedCodes(s)
  const semesters: PlanContext['semesters'] = {}
  for (const sem of SEMESTERS) {
    const credits = s.courses.filter(c => !done.has(c.code) && placements[c.code] === sem.id).reduce((n, c) => n + c.credits, 0)
    semesters[sem.id] = { credits, load: semesterLoad(s, sem.id).known }
  }
  return {
    done: successfulEnrollments(s),
    placements,
    repeating: repeatingCodes(s),
    semesters,
    limit: s.settings.weekBudget,
    groups: new Map(groupStatuses(s).map(g => [g.id, g])),
  }
}

/** Semesters a new course can go to: not the current one (already enrolled), not the thesis one. */
export const OPEN_SEMESTERS = SEMESTERS.filter(sem => sem.id !== CURRENT_SEMESTER && sem.id !== THESIS_SEMESTER).map(sem => sem.id)

/** Whether a course of this season is taught in the semester; an unknown season fits nowhere. */
function seasonFits(season: Season, id: string) {
  if (season === 'both') return true
  if (season === 'unknown') return false
  return (season === 'winter') === isWinter(id)
}

/** Room under the 40-credit enrolment maximum before the course is added. */
export const roomIn = (ctx: PlanContext, id: string) => SEMESTER_MAXIMUM - ctx.semesters[id].credits

/**
 * Where the course fits: a semester it is taught in (winter/summer), with room under the
 * 40-credit maximum and, with a weekly limit set, without going over it.
 */
export function fitsIn(ctx: PlanContext, row: Pick<CatalogueRow, 'season' | 'credits' | 'hours'>): string[] {
  return OPEN_SEMESTERS.filter(id =>
    seasonFits(row.season, id)
    && row.credits <= roomIn(ctx, id)
    && (ctx.limit === null || row.hours === null || ctx.semesters[id].load + row.hours <= ctx.limit))
}

/** Why a course fits nowhere, in a few words. */
export function nowhereReason(ctx: PlanContext, row: Pick<CatalogueRow, 'season' | 'credits' | 'hours' | 'offered'>) {
  if (row.season === 'unknown') return row.offered.length ? 'období ?' : 'nevypisuje se'
  const taught = OPEN_SEMESTERS.filter(id => seasonFits(row.season, id))
  if (taught.every(id => row.credits > roomIn(ctx, id))) return 'v semestru není místo'
  return 'přes týdenní limit'
}

/** "Odborné PV · chybí 4 kr.", "Odborné PV", "Volitelné". */
export function countsToward(ctx: PlanContext, row: Pick<CatalogueRow, 'group' | 'role'>): { text: string; short: boolean } {
  const g = row.group && row.group !== 'other' ? ctx.groups.get(row.group) : undefined
  if (!g) return { text: GROUP_SHORT.other, short: false }
  const name = GROUP_SHORT[g.id]
  if (g.status !== 'short') return { text: name, short: false }
  const credits = g.credits - g.have
  const count = g.count - g.haveCount
  if (credits > 0) return { text: `${name} · chybí ${credits} kr.`, short: true }
  return { text: `${name} · chybí ${count} ${plural(count, 'předmět', 'předměty', 'předmětů')}`, short: true }
}

export type ForMe =
  | { kind: 'passed'; detail: string }
  | { kind: 'placed'; semester: string }
  | { kind: 'outside'; detail: string }
  | { kind: 'fits'; semesters: string[]; offeredNow: boolean; counts: { text: string; short: boolean }; repeat: boolean }
  | { kind: 'nowhere'; reason: string; repeat: boolean }

const SHORT_NAMES = Object.fromEntries(SEMESTERS.map(sem => [sem.id, sem.short])) as Record<string, string>
export const shortName = (id: string) => SHORT_NAMES[id] ?? semesterLabel(id)

/** The "Pro mě" cell: passed, already planned, outside the FEL list, where it fits, or nowhere. */
export function forMe(ctx: PlanContext, row: CatalogueRow): ForMe {
  const passed = ctx.done.get(row.code)
  if (passed) return { kind: 'passed', detail: [passed.grade || passed.assessment, semesterLabel(passed.semester).toLowerCase()].filter(Boolean).join(' · ') }
  const placed = ctx.placements[row.code]
  if (row.course && placed) return { kind: 'placed', semester: shortName(placed) }
  if (row.outsideFel) return { kind: 'outside', detail: row.course?.hoursKnown === false ? 'údaje doplň ručně' : '' }
  const repeat = ctx.repeating.has(row.code)
  const semesters = fitsIn(ctx, row)
  if (!semesters.length) return { kind: 'nowhere', reason: nowhereReason(ctx, row), repeat }
  return { kind: 'fits', semesters, offeredNow: row.offered.length > 0, counts: countsToward(ctx, row), repeat }
}

/** Whether the row can still be added to a semester: not passed and not planned yet. */
export const isOpen = (ctx: PlanContext, row: CatalogueRow) => !ctx.done.has(row.code) && !(row.course && ctx.placements[row.code])

// ---- "Do semestru ▾" ---------------------------------------------------------------------

export interface SemesterOption {
  id: string
  label: string
  /** The current semester is enrolled in KOS already. */
  current: boolean
  from: number
  to: number
  warning: string | null
}

/** All four semesters with their credits before → after, and what speaks against each. */
export function semesterOptions(ctx: PlanContext, row: Pick<CatalogueRow, 'season' | 'credits' | 'hours'>): SemesterOption[] {
  return SEMESTERS.map(sem => {
    const from = ctx.semesters[sem.id].credits
    const to = from + row.credits
    let warning: string | null = null
    if (row.season !== 'both' && row.season !== 'unknown' && !seasonFits(row.season, sem.id)) warning = isWinter(sem.id) ? 'v zimě nebývá vypsán' : 'v létě nebývá vypsán'
    else if (to > SEMESTER_MAXIMUM) warning = `nad ${SEMESTER_MAXIMUM} kr. zápisu`
    else if (ctx.limit !== null && row.hours !== null && ctx.semesters[sem.id].load + row.hours > ctx.limit) warning = 'přes týdenní limit'
    return { id: sem.id, label: sem.short, current: sem.id === CURRENT_SEMESTER, from, to, warning }
  })
}

// ---- Filters -----------------------------------------------------------------------------

export type Scope = 'plan' | 'bachelor' | 'all'
export type SeasonFilter = 'winter' | 'summer' | 'both'
export type CreditBand = '1-3' | '4-5' | '6+'
export type HourBand = '0-2' | '3-4' | '5+'
export type CatalogueSort = 'relevance' | 'credits' | 'hoursPerCredit' | 'name' | 'code'

export interface CatalogueFilters {
  query: string
  scope: Scope
  starredOnly: boolean
  roles: CatalogueRole[]
  seasons: SeasonFilter[]
  offeredNow: boolean
  credits: CreditBand[]
  hours: HourBand[]
  completion: string[]
  languages: string[]
  department: string
  hideTaken: boolean
}

export const DEFAULT_FILTERS: CatalogueFilters = {
  query: '', scope: 'plan', starredOnly: false, roles: [], seasons: [], offeredNow: false, credits: [], hours: [],
  completion: [], languages: [], department: '', hideTaken: false,
}

export const SCOPES: { id: Scope; label: string }[] = [
  { id: 'plan', label: 'Můj plán BIO' },
  { id: 'bachelor', label: 'Bakalářské FEL' },
  { id: 'all', label: 'Celá FEL' },
]
export const SEASON_FILTERS: { id: SeasonFilter; label: string }[] = [
  { id: 'winter', label: 'zima' }, { id: 'summer', label: 'léto' }, { id: 'both', label: 'obojí' },
]
export const CREDIT_BANDS: { id: CreditBand; label: string }[] = [
  { id: '1-3', label: '1–3' }, { id: '4-5', label: '4–5' }, { id: '6+', label: '6+' },
]
export const HOUR_BANDS: { id: HourBand; label: string }[] = [
  { id: '0-2', label: 'do 2' }, { id: '3-4', label: '3–4' }, { id: '5+', label: '5+' },
]
export const COMPLETIONS = ['Z', 'KZ', 'ZK', 'Z,ZK']
export const LANGUAGES = ['česky', 'anglicky']
export const SORTS: { id: CatalogueSort; label: string }[] = [
  { id: 'relevance', label: 'relevance' }, { id: 'credits', label: 'kredity' }, { id: 'hoursPerCredit', label: 'hodiny na kredit' },
  { id: 'name', label: 'název' }, { id: 'code', label: 'kód' },
]

function creditBand(n: number): CreditBand | null {
  if (n >= 6) return '6+'
  if (n >= 4) return '4-5'
  return n >= 1 ? '1-3' : null
}

function hourBand(h: number | null): HourBand | null {
  if (h === null) return null
  const n = Math.round(h)
  return n <= 2 ? '0-2' : n <= 4 ? '3-4' : '5+'
}

/** A season chip: "zima" holds what is taught in winter (also both), "obojí" only both. */
const seasonMatches = (season: Season, f: SeasonFilter) => (f === 'both' ? season === 'both' : season === 'both' || season === f)

/** Code (anywhere), or every word in the Czech or English name; case and accents ignored. */
export function matchesText(row: Pick<CatalogueRow, 'code' | 'name' | 'nameEn'>, query: string) {
  const q = fold(query.trim())
  if (!q) return true
  if (fold(row.code).includes(q.replace(/\s+/g, ''))) return true
  const words = q.split(/\s+/)
  const name = fold(row.name)
  const en = fold(row.nameEn)
  return words.every(w => name.includes(w)) || (!!en && words.every(w => en.includes(w)))
}

export function matchesFilters(ctx: PlanContext, row: CatalogueRow, f: CatalogueFilters) {
  if (f.scope === 'plan' && !row.mine) return false
  if (f.scope === 'bachelor' && !row.bachelor) return false
  if (f.starredOnly && !row.course?.starred) return false
  if (f.roles.length && !f.roles.includes(row.filterRole)) return false
  if (f.seasons.length && !f.seasons.some(x => seasonMatches(row.season, x))) return false
  if (f.offeredNow && !row.offered.length) return false
  if (f.credits.length && !f.credits.includes(creditBand(row.credits)!)) return false
  if (f.hours.length && !f.hours.includes(hourBand(row.hours)!)) return false
  if (f.completion.length && !f.completion.includes(row.completion.replace(/\s+/g, ''))) return false
  if (f.languages.length && !f.languages.includes(row.language)) return false
  if (f.department && row.department !== f.department) return false
  if (f.hideTaken && !isOpen(ctx, row)) return false
  return matchesText(row, f.query)
}

export const filterRows = (ctx: PlanContext, rows: CatalogueRow[], f: CatalogueFilters) => rows.filter(r => matchesFilters(ctx, r, f))

/** How many filters are on, for the phone's "Filtry · 1" (scope, search and sort not counted). */
export function filterCount(f: CatalogueFilters) {
  return chips(f).length
}

export interface FilterChip {
  key: string
  label: string
  without: (f: CatalogueFilters) => CatalogueFilters
}

const without = <T,>(list: T[], value: T) => list.filter(v => v !== value)

/** The active filters as removable chips, in the sidebar's order. */
export function chips(f: CatalogueFilters): FilterChip[] {
  const out: FilterChip[] = []
  if (f.starredOnly) out.push({ key: 'starred', label: 'Jen vybrané', without: x => ({ ...x, starredOnly: false }) })
  for (const r of f.roles) out.push({ key: `role:${r}`, label: ROLE_FILTERS.find(x => x.id === r)!.label, without: x => ({ ...x, roles: without(x.roles, r) }) })
  for (const v of f.seasons) out.push({ key: `season:${v}`, label: `Semestr: ${SEASON_FILTERS.find(x => x.id === v)!.label}`, without: x => ({ ...x, seasons: without(x.seasons, v) }) })
  if (f.offeredNow) out.push({ key: 'offered', label: 'Vypsáno teď', without: x => ({ ...x, offeredNow: false }) })
  for (const v of f.credits) out.push({ key: `credits:${v}`, label: `${CREDIT_BANDS.find(x => x.id === v)!.label} kr.`, without: x => ({ ...x, credits: without(x.credits, v) }) })
  for (const v of f.hours) out.push({ key: `hours:${v}`, label: `${HOUR_BANDS.find(x => x.id === v)!.label} h týdně`, without: x => ({ ...x, hours: without(x.hours, v) }) })
  for (const v of f.completion) out.push({ key: `completion:${v}`, label: v, without: x => ({ ...x, completion: without(x.completion, v) }) })
  for (const v of f.languages) out.push({ key: `language:${v}`, label: v, without: x => ({ ...x, languages: without(x.languages, v) }) })
  if (f.department) out.push({ key: 'department', label: f.department, without: x => ({ ...x, department: '' }) })
  if (f.hideTaken) out.push({ key: 'hideTaken', label: 'Bez splněných a naplánovaných', without: x => ({ ...x, hideTaken: false }) })
  return out
}

/** Everything off except the scope and the search. */
export const clearFilters = (f: CatalogueFilters): CatalogueFilters => ({ ...DEFAULT_FILTERS, scope: f.scope, query: f.query })

export interface Suggestion {
  label: string
  filters: CatalogueFilters
}

/**
 * For an empty result: up to two single filters whose removal finds something ("Bez filtru
 * Semestr: zima"), a wider scope that does ("Hledat v Bakalářských FEL"), and clearing all.
 */
export function emptySuggestions(ctx: PlanContext, rows: CatalogueRow[], f: CatalogueFilters): Suggestion[] {
  const found = (x: CatalogueFilters) => rows.some(r => matchesFilters(ctx, r, x))
  const out: Suggestion[] = []
  for (const chip of chips(f)) {
    if (out.length >= 2) break
    const next = chip.without(f)
    if (found(next)) out.push({ label: `Bez filtru ${chip.label}`, filters: next })
  }
  const wider = f.scope === 'plan' ? 'bachelor' : f.scope === 'bachelor' ? 'all' : null
  if (wider && found({ ...f, scope: wider })) out.push({ label: wider === 'bachelor' ? 'Hledat v Bakalářských FEL' : 'Hledat v celé FEL', filters: { ...f, scope: wider } })
  if (chips(f).length) out.push({ label: 'Zrušit filtry', filters: clearFilters(f) })
  return out
}

/**
 * The department under a row's code. A study course missing from the FEL list whose code starts
 * with a digit belongs to another faculty (FEL codes always start with a letter): "jiná fakulta".
 */
export function departmentLabel(row: Pick<CatalogueRow, 'code' | 'department' | 'outsideFel'>): string {
  return row.department || (row.outsideFel && /^\d/.test(row.code) ? 'jiná fakulta' : '')
}

/** The department names on the list, for the select. */
export function departments(rows: CatalogueRow[]) {
  return [...new Set(rows.map(r => r.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'cs'))
}

// ---- Sorting -----------------------------------------------------------------------------

/**
 * "relevance": open courses before planned before passed; starred first; the plan's courses
 * before others; ones that fill a missing group, are offered now and fit somewhere first; then
 * by name.
 */
export function sortRows(ctx: PlanContext, rows: CatalogueRow[], sort: CatalogueSort): CatalogueRow[] {
  const byName = (a: CatalogueRow, b: CatalogueRow) => a.name.localeCompare(b.name, 'cs') || a.code.localeCompare(b.code)
  const list = [...rows]
  if (sort === 'name') return list.sort(byName)
  if (sort === 'code') return list.sort((a, b) => a.code.localeCompare(b.code))
  if (sort === 'credits') return list.sort((a, b) => b.credits - a.credits || byName(a, b))
  if (sort === 'hoursPerCredit') {
    const ratio = (r: CatalogueRow) => (r.hours === null || !r.credits ? Infinity : r.hours / r.credits)
    return list.sort((a, b) => ratio(a) - ratio(b) || byName(a, b))
  }
  const keys = new Map(list.map(r => [r.code, relevanceKey(ctx, r)]))
  return list.sort((a, b) => {
    const x = keys.get(a.code)!
    const y = keys.get(b.code)!
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]
    return byName(a, b)
  })
}

function relevanceKey(ctx: PlanContext, r: CatalogueRow): number[] {
  const state = ctx.done.has(r.code) ? 2 : r.course && ctx.placements[r.code] ? 1 : 0
  const fits = state === 0 && !r.outsideFel ? fitsIn(ctx, r).length > 0 : false
  return [
    state,
    r.course?.starred ? 0 : 1,
    ctx.repeating.has(r.code) ? 0 : 1,
    r.mine ? 0 : 1,
    countsToward(ctx, r).short ? 0 : 1,
    r.offered.length ? 0 : 1,
    fits ? 0 : 1,
  ]
}

/** "20 předmětů" */
export const countLabel = (n: number) => `${n} ${plural(n, 'předmět', 'předměty', 'předmětů')}`

/** "zima", "léto", "zima i léto", "?" */
export const SEASON_SHORT: Record<Season, string> = { winter: 'zima', summer: 'léto', both: 'zima i léto', unknown: '?' }
