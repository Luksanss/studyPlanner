// Pure helpers for the "Plán semestrů" screen (components/PlanView.tsx): the pool of unplaced
// courses and its tabs, local search, the requirement groups after this plan, the shortfall
// banner, the semester with room for the missing credits, the weekly-load bar on one shared
// scale, the flags on a course card, and what a drag-and-drop move asks for. Nothing here
// writes data.

import {
  activePlan, completedCodes, groupProgress, plannedCourses, repeatingCodes, SEMESTERS, semesterLabel,
  type Course, type Group, type Season, type StudyState,
} from './model.ts'
import {
  CURRENT_SEMESTER, isWinter, plural, progress, requisitesBroken, seasonMismatch, semesterLoad, zPrep,
  type Load,
} from './insights.ts'

export type PoolFilter = 'PV' | 'repeat' | 'all'

/** The last planned semester, kept for the bachelor's thesis and state exams. */
export const THESIS_SEMESTER = SEMESTERS[SEMESTERS.length - 1].id

const ROLE_ORDER = { P: 0, PV: 1, V: 2 }

const sum = (cs: { credits: number }[]) => cs.reduce((n, c) => n + c.credits, 0)

const hourFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 })
const hours = (n: number) => hourFormat.format(n)

/** A course the study has although the synced FEL catalogue does not know it. */
export function outsideCatalogue(s: StudyState, c: Course) {
  return !!s.catalogue && !c.syncedAt
}

/** Repeats first, then compulsory before compulsory-elective before elective; otherwise keeps the order. */
function byUrgency(repeating: Set<string>) {
  return (a: Course, b: Course) =>
    Number(repeating.has(b.code)) - Number(repeating.has(a.code)) || ROLE_ORDER[a.role] - ROLE_ORDER[b.role]
}

/** The courses the active plan places in one semester, in card order. */
export function semesterCourses(s: StudyState, id: string, repeating = repeatingCodes(s)) {
  return plannedCourses(s, id).sort(byUrgency(repeating))
}

// ---- Pool ---------------------------------------------------------------------------

/**
 * "Zásobník": every course that is neither passed nor placed in the active plan. Repeats
 * first, then by role; courses outside the catalogue sink to the end, the rest go by name.
 */
export function poolCourses(s: StudyState, repeating = repeatingCodes(s)): Course[] {
  const done = completedCodes(s)
  const placements = activePlan(s).placements
  const urgency = byUrgency(repeating)
  return s.courses
    .filter(c => !done.has(c.code) && !placements[c.code])
    .sort((a, b) =>
      urgency(a, b)
      || Number(outsideCatalogue(s, a)) - Number(outsideCatalogue(s, b))
      || a.name.localeCompare(b.name, 'cs'))
}

export function filterPool(pool: Course[], filter: PoolFilter, repeating: Set<string>) {
  if (filter === 'PV') return pool.filter(c => c.role === 'PV')
  if (filter === 'repeat') return pool.filter(c => repeating.has(c.code))
  return pool
}

export function poolCounts(pool: Course[], repeating: Set<string>): Record<PoolFilter, number> {
  return {
    PV: filterPool(pool, 'PV', repeating).length,
    repeat: filterPool(pool, 'repeat', repeating).length,
    all: pool.length,
  }
}

/** The tab the pool opens on: compulsory electives, unless there are none left. */
export function defaultPoolFilter(pool: Course[], repeating: Set<string>): PoolFilter {
  return poolCounts(pool, repeating).PV ? 'PV' : 'all'
}

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Code or name (Czech or English), ignoring case and diacritics. */
export function matchesQuery(c: Course, query: string) {
  const q = fold(query.trim())
  if (!q) return false
  return [c.code, c.name, c.nameEn ?? ''].some(v => fold(v).includes(q))
}

/** The study's own courses that match: unplaced first, then placed, then passed ones. */
export function searchStudy(s: StudyState, query: string, limit = 20): Course[] {
  const done = completedCodes(s)
  const placements = activePlan(s).placements
  const rank = (c: Course) => (done.has(c.code) ? 2 : placements[c.code] ? 1 : 0)
  return s.courses
    .filter(c => matchesQuery(c, query))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'cs'))
    .slice(0, limit)
}

/** Catalogue hits the study does not already have. */
export function newCatalogueHits<T extends { code: string }>(s: StudyState, hits: T[]): T[] {
  const known = new Set(s.courses.map(c => c.code))
  return hits.filter(h => !known.has(h.code))
}

export const SEASON_WORDS: Record<Season, string> = { winter: 'zima', summer: 'léto', both: 'zima i léto', unknown: 'období ?' }

// ---- Requirement groups -------------------------------------------------------------

export interface GroupStatus {
  id: Group
  name: string
  credits: number
  count: number
  earned: number
  planned: number
  passedCount: number
  /** Earned plus planned. */
  have: number
  haveCount: number
  /** done: met by passed courses alone; met: met once the plan is done; short: not met. */
  status: 'done' | 'met' | 'short'
}

export function groupStatuses(s: StudyState): GroupStatus[] {
  return groupProgress(s).map(g => {
    const have = g.earned + g.planned
    const haveCount = g.passedCount + g.plannedCount
    const status = g.earned >= g.credits && g.passedCount >= g.count ? 'done'
      : have >= g.credits && haveCount >= g.count ? 'met' : 'short'
    return {
      id: g.id, name: g.name, credits: g.credits, count: g.count, earned: g.earned, planned: g.planned,
      passedCount: g.passedCount, have, haveCount, status,
    }
  })
}

/** "10 / 14 kr.", or "1 / 2 př." for a group that counts courses only (English). */
export function groupValue(g: GroupStatus) {
  return g.credits ? `${g.have} / ${g.credits} kr.` : `${g.haveCount} / ${g.count} př.`
}

/** The line under an unmet group: "2 ze 3 předmětů", or the missing credits. */
export function groupNote(g: GroupStatus) {
  if (g.haveCount < g.count) return `${g.haveCount} ${zPrep(g.count)} ${g.count} ${plural(g.count, 'předmětu', 'předmětů', 'předmětů')}`
  return `chybí ${g.credits - g.have} kr.`
}

/** "A", "A a B", "A, B a C". */
export function joinCs(items: string[]) {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} a ${items[items.length - 1]}`
}

/** One line for all groups already completed: "Programování, Úvod do inženýrství a Angličtina splněny". */
export function completedLine(groups: GroupStatus[]) {
  const done = groups.filter(g => g.status === 'done').map(g => g.name)
  if (!done.length) return null
  return done.length === 1 ? `${done[0]}: splněno` : `${joinCs(done)} splněny`
}

/** One sentence for the banner, e.g. "Chybí 1 povinně volitelný předmět." */
export function groupShortfall(g: GroupStatus): string | null {
  if (g.status !== 'short') return null
  const n = g.count - g.haveCount
  if (n <= 0) return `${g.name}: chybí ${g.credits - g.have} kr.`
  if (g.id === 'core') return `Chybí ${n} ${plural(n, 'povinný předmět', 'povinné předměty', 'povinných předmětů')}.`
  if (g.id === 'electiveCore') return `Chybí ${n} ${plural(n, 'povinně volitelný předmět', 'povinně volitelné předměty', 'povinně volitelných předmětů')}.`
  if (g.id === 'thesis') return 'Chybí bakalářská práce.'
  return `${g.name}: chybí ${n} ${plural(n, 'předmět', 'předměty', 'předmětů')}.`
}

/**
 * The orange banner, or null when the plan reaches the target and meets every group. It names
 * at most two group shortfalls; the requirements card lists the rest.
 */
export function planBanner(s: StudyState): { title: string; detail: string } | null {
  const p = progress(s)
  const short = groupStatuses(s).map(groupShortfall).filter((t): t is string => !!t)
  if (!p.missing && !short.length) return null
  const rest = short.length - 2
  const more = rest > 0 ? ` ${plural(rest, 'Nesplněná je ještě 1 další skupina.', `Nesplněné jsou ještě ${rest} další skupiny.`, `Nesplněno je ještě ${rest} dalších skupin.`)}` : ''
  return {
    title: p.missing ? `Plán končí na ${p.total} ${zPrep(p.target)} ${p.target} kr.` : 'Plán nesplňuje všechny skupiny předmětů.',
    detail: short.length ? short.slice(0, 2).join(' ') + more : `Chybí ${p.missing} kr.`,
  }
}

/**
 * Where the missing credits fit best: the semester with the fewest planned credits, never the
 * current one (already enrolled) or the thesis semester. Null when no credits are missing.
 */
export function roomSemester(s: StudyState): string | null {
  if (!progress(s).missing) return null
  let best: string | null = null
  let least = Infinity
  for (const sem of SEMESTERS) {
    if (sem.id === CURRENT_SEMESTER || sem.id === THESIS_SEMESTER) continue
    const credits = sum(plannedCourses(s, sem.id))
    if (credits < least) {
      best = sem.id
      least = credits
    }
  }
  return best
}

/** "Zobrazit další 3", "Zobrazit dalších 12" */
export function moreLabel(n: number) {
  return `Zobrazit ${plural(n, 'další', 'další', 'dalších')} ${n}`
}

/** The orange drop zone: "Místo pro chybějící 3 kr.", "Místo pro chybějících 7 kr." */
export function roomLabel(missing: number) {
  return `Místo pro ${plural(missing, 'chybějící', 'chybějící', 'chybějících')} ${missing} kr.`
}

// ---- Weekly load --------------------------------------------------------------------

export interface WeekPart {
  value: number
  className: 'seg-teach' | 'seg-work' | 'seg-self' | 'seg-over'
  /** Hover text when the drawn value is cut at the limit and so differs from the real one. */
  label?: string
}

const WEEK_PART_NAMES = { 'seg-teach': 'Výuka', 'seg-work': 'Práce', 'seg-self': 'Samostudium', 'seg-over': 'Přes limit' } as const

/** Teaching, work and self-study; with a limit, cut at it and the rest hatched as over. */
export function weekParts(load: Load): WeekPart[] {
  const parts: WeekPart[] = [
    { value: load.teaching, className: 'seg-teach' },
    { value: load.work, className: 'seg-work' },
    { value: load.selfStudy, className: 'seg-self' },
  ]
  if (load.limit === null || load.over <= 0) return parts
  let room = load.limit
  const clipped = parts.map(part => {
    const value = Math.min(part.value, Math.max(0, room))
    room -= part.value
    return value === part.value ? part : { ...part, value, label: `${WEEK_PART_NAMES[part.className]}: ${hours(part.value)} h` }
  })
  return [...clipped, { value: load.over, className: 'seg-over' }]
}

/** One scale for all four columns: the largest load or limit, rounded up to ten hours. */
export function weekScale(s: StudyState) {
  const top = Math.max(1, ...SEMESTERS.map(sem => {
    const load = semesterLoad(s, sem.id)
    return Math.max(load.known, load.limit ?? 0)
  }))
  return Math.ceil(top / 10) * 10
}

export function weekNotes(load: Load): { text: string; warn: boolean }[] {
  const notes: { text: string; warn: boolean }[] = []
  if (load.over > 0) notes.push({ text: `o ${hours(load.over)} h přes limit`, warn: true })
  if (load.unknownTeaching) {
    const n = load.unknownTeaching
    notes.push({ text: `u ${n} ${plural(n, 'předmětu', 'předmětů', 'předmětů')} chybí rozsah výuky`, warn: false })
  }
  return notes
}

// ---- Card flags ---------------------------------------------------------------------

export interface CardFlag {
  text: string
  tone: 'warn' | 'neutral'
  icon?: 'repeat' | 'alert'
}

/** Flags on a course card in a semester column (States board, "Karta předmětu v plánu"). */
export function courseFlags(s: StudyState, c: Course, semester: string, repeating = repeatingCodes(s)): CardFlag[] {
  const flags: CardFlag[] = []
  const outside = outsideCatalogue(s, c)
  if (repeating.has(c.code)) flags.push({ text: 'opakování', tone: 'warn', icon: 'repeat' })
  if (c.hoursKnown === false && !outside) flags.push({ text: 'doplň rozsah', tone: 'warn' })
  // The current semester is already enrolled in KOS, so its season is a fact, not a risk.
  if (semester !== CURRENT_SEMESTER && seasonMismatch(c, semester)) {
    flags.push({ text: isWinter(semester) ? 'v zimě nebývá' : 'v létě nebývá', tone: 'warn', icon: 'alert' })
    if (c.offered?.[0]) flags.push({ text: `naposledy ${semesterLabel(c.offered[0]).toLowerCase()}`, tone: 'neutral' })
  }
  const broken = requisitesBroken(s, c, semester)[0]
  if (broken) flags.push({ text: `nejdřív ${broken.name ?? broken.code ?? 'podmínka zápisu'}`, tone: 'warn', icon: 'alert' })
  if (outside) flags.push({ text: c.hoursKnown === false ? 'mimo katalog FEL · doplň údaje' : 'mimo katalog FEL', tone: 'neutral' })
  return flags
}

/** The shorter flags of a pool card; "? h" already says the extent is missing. */
export function poolFlags(s: StudyState, c: Course, repeating = repeatingCodes(s)): CardFlag[] {
  const flags: CardFlag[] = []
  if (repeating.has(c.code)) flags.push({ text: 'opakování', tone: 'warn', icon: 'repeat' })
  if (outsideCatalogue(s, c)) flags.push({ text: 'mimo katalog FEL', tone: 'neutral' })
  return flags
}

// ---- Moving courses -----------------------------------------------------------------

/** The pool as a drop target; a move there is stored as placement null. */
export const POOL_KEY = 'pool'

/** Every drop target in screen order: the four semesters, then the pool. */
export const DROP_KEYS = [...SEMESTERS.map(sem => sem.id), POOL_KEY]

/** Where a course sits in the active plan, as a drop target key. */
export function placementKey(s: StudyState, code: string) {
  return activePlan(s).placements[code] ?? POOL_KEY
}

/**
 * The move a drop asks for, or null when it changes nothing: an unknown or passed course, an
 * unknown target, or the place the course already has. target null = back to the pool.
 */
export function dropMove(s: StudyState, code: string, key: string | null | undefined): { code: string; target: string | null } | null {
  if (!key || !DROP_KEYS.includes(key)) return null
  if (!s.courses.some(c => c.code === code) || completedCodes(s).has(code)) return null
  if (placementKey(s, code) === key) return null
  return { code, target: key === POOL_KEY ? null : key }
}

/** The next target for the arrow keys while moving a course; it stops at both ends. */
export function stepTarget(from: string, step: 1 | -1) {
  const i = DROP_KEYS.indexOf(from)
  const at = i < 0 ? DROP_KEYS.length - 1 : i
  return DROP_KEYS[Math.min(DROP_KEYS.length - 1, Math.max(0, at + step))]
}

/** A drop target in the screen-reader announcements: "do semestru Léto 2026/27", "nad zásobníkem". */
export function targetWords(key: string): { to: string; over: string } {
  if (key === POOL_KEY) return { to: 'do zásobníku', over: 'nad zásobníkem' }
  const name = SEMESTERS.find(sem => sem.id === key)?.name ?? key
  return { to: `do semestru ${name}`, over: `nad semestrem ${name}` }
}
