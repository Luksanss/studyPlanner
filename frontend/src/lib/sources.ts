// Course data from the /api endpoints (Bílá kniha, see server/bilakniha.ts) mapped onto the
// app's Course records. Catalogue fields come from the source. Fields the user owns
// (self-study estimate, note, survey link, plan placements) are never touched.

import { anketaLink, isAutoAnketaLink, type Course, type Group, type Role, type StudyState } from './model.ts'
import type { CatalogueEntry, SourceCourse, SourcePlan, SourceResponse } from './sourceTypes.ts'
import { apiUrl } from './api.ts'
import { plural } from './insights.ts'

/** BIO 2018, the plan the app's group rules follow (model.ts PLAN_URL). */
export const DEFAULT_PLAN_ID = '30018325'
export const SYNC_MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_EXTRA_LOOKUPS = 40

/** Bílá kniha group codes → the app's groups. The year prefix differs between plans. */
const GROUP_BY_SUFFIX: [RegExp, Group][] = [
  [/_BBIOBAP$/, 'thesis'],
  [/_BBIOPV$/, 'electiveCore'],
  [/_BBIOPROG$/, 'programming'],
  [/_BBIOMP$/, 'introduction'],
  [/_BZAJ$/, 'english'],
  [/_BBIOP$/, 'core'],
]

export function kosLink(code: string) {
  return `https://kos.cvut.cz/course-syllabus/${encodeURIComponent(code)}`
}

/** Re-exported for callers that build courses; see model.ts. */
export { anketaLink }

export function planPlacement(plan: SourcePlan | undefined, code: string): { role: Role; group: Group } | null {
  const group = plan?.groups.find(g => g.courseCodes.includes(code))
  if (!group) return null
  return { role: group.role, group: GROUP_BY_SUFFIX.find(([pattern]) => pattern.test(group.code))?.[1] ?? 'other' }
}

export function toCourse(src: SourceCourse, options: { plan?: SourcePlan; existing?: Course; syncedAt: string }): Course {
  const { plan, existing, syncedAt } = options
  const placed = planPlacement(plan, src.code)
  const base: Course = existing ?? {
    code: src.code, name: src.name, credits: src.credits, role: 'V', group: 'other', season: 'unknown',
    lectures: 0, practices: 0, labs: 0, selfStudy: null, hoursKnown: false, kosLink: kosLink(src.code), surveyLink: '',
  }
  const hours = src.extent.known
    ? { lectures: src.extent.lectures, practices: src.extent.practices, labs: src.extent.labs, hoursKnown: true, hoursSource: undefined }
    // KOS gives no usable extent ("4s"): only hours the user typed by hand (hoursSource 'user',
    // CoursePanel "Doplnit hodiny") count as known. Anything else, e.g. a V1 import's 0 h, is unknown.
    : existing?.hoursSource === 'user'
      ? { lectures: base.lectures, practices: base.practices, labs: base.labs, hoursKnown: base.hoursKnown !== false, hoursSource: 'user' as const }
      : { lectures: base.lectures, practices: base.practices, labs: base.labs, hoursKnown: false, hoursSource: undefined }
  return {
    ...base,
    ...hours,
    name: src.name || base.name,
    nameEn: src.nameEn || undefined,
    credits: src.credits,
    role: placed?.role ?? base.role,
    group: placed?.group ?? base.group,
    season: src.season === 'unknown' ? base.season : src.season,
    range: src.extent.raw || undefined,
    completion: src.completion || undefined,
    webLink: src.webUrl || undefined,
    bkLink: src.bkUrl || undefined,
    requisites: src.requisites.length ? src.requisites.slice(0, 10) : undefined,
    recommendedSemester: plan?.recommendedSemester[src.code],
    offered: src.semesters.length ? src.semesters.slice(0, 6) : undefined,
    kosLink: base.kosLink || kosLink(src.code),
    // A link the user typed stays; generated ones follow the latest finished semester.
    surveyLink: !base.surveyLink || isAutoAnketaLink(base.surveyLink) ? anketaLink(src.code, src.semesters) : base.surveyLink,
    syncedAt,
  }
}

const TRACKED = {
  name: 'název', credits: 'kredity', role: 'role', group: 'skupina', season: 'období', completion: 'zakončení',
  range: 'rozsah', lectures: 'přednášky', practices: 'cvičení', labs: 'laboratoře', hoursKnown: 'ověření rozsahu',
} as const satisfies Partial<Record<keyof Course, string>>

type Tracked = keyof typeof TRACKED

function comparable(course: Course, key: Tracked) {
  if (key === 'hoursKnown') return course.hoursKnown !== false
  return course[key] ?? ''
}

/** True when the old value was missing or marked unverified, so the source only fills a gap. */
function wasUnknown(course: Course, key: Tracked) {
  if (key === 'completion' || key === 'range') return !course[key]
  if (key === 'season') return course.season === 'unknown'
  if (key === 'lectures' || key === 'practices' || key === 'labs' || key === 'hoursKnown') return course.hoursKnown === false
  return false
}

export interface CourseChange {
  code: string
  name: string
  /** added: new plan course; filled: only gaps were filled; updated: a known value changed. */
  kind: 'added' | 'filled' | 'updated'
  fields: string[]
}

/**
 * Applies a fresh plan (and individually fetched courses outside it) to the study. Existing
 * courses get the catalogue fields; compulsory and compulsory-elective plan courses that are
 * missing are added unplaced. Elective (V) plan courses are only added through lookup.
 */
export function syncCatalogue(
  state: StudyState,
  plan: SourcePlan,
  extra: SourceCourse[],
  meta: { generatedAt: string | null; syncedAt: string },
): { state: StudyState; changes: CourseChange[] } {
  const sources = new Map(plan.courses.map(c => [c.code, c]))
  for (const c of extra) if (!sources.has(c.code)) sources.set(c.code, c)
  const changes: CourseChange[] = []
  const courses = state.courses.map(course => {
    const src = sources.get(course.code)
    if (!src) return course
    const next = toCourse(src, { plan, existing: course, syncedAt: meta.syncedAt })
    const changed = (Object.keys(TRACKED) as Tracked[]).filter(key => comparable(course, key) !== comparable(next, key))
    if (changed.length) {
      const kind = changed.every(key => wasUnknown(course, key)) ? 'filled' : 'updated'
      changes.push({ code: course.code, name: next.name, kind, fields: changed.map(key => TRACKED[key]) })
    }
    return next
  })
  const present = new Set(courses.map(c => c.code))
  for (const src of plan.courses) {
    const placed = planPlacement(plan, src.code)
    if (present.has(src.code) || !placed || placed.role === 'V') continue
    courses.push(toCourse(src, { plan, syncedAt: meta.syncedAt }))
    changes.push({ code: src.code, name: src.name, kind: 'added', fields: [] })
  }
  return {
    state: { ...state, courses, catalogue: { source: 'bilakniha', planId: plan.id, syncedAt: meta.syncedAt, generatedAt: meta.generatedAt } },
    changes,
  }
}

export function catalogueIsStale(state: StudyState, now = Date.now()) {
  const sync = state.catalogue
  if (!sync || sync.planId !== DEFAULT_PLAN_ID) return true
  const at = Date.parse(sync.syncedAt)
  return !Number.isFinite(at) || now - at > SYNC_MAX_AGE_MS
}

/** "1 upraven, 2 doplněny, 5 přidáno": the counts are courses (předměty), so the verb agrees with each. */
export function describeChanges(changes: CourseChange[]) {
  const count = (kind: CourseChange['kind']) => changes.filter(c => c.kind === kind).length
  const parts = ([['updated', 'upraven'], ['filled', 'doplněn'], ['added', 'přidán']] as const)
    .map(([kind, stem]) => [count(kind), stem] as const)
    .filter(([n]) => n)
    .map(([n, stem]) => `${n} ${plural(n, stem, `${stem}y`, `${stem}o`)}`)
  return parts.length ? parts.join(', ') : 'beze změn'
}

export class SourceError extends Error {}

async function getJson<T>(url: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } })
  } catch {
    throw new SourceError('Katalog není dostupný. Jsi online?')
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!body) throw new SourceError('Katalogové API na této adrese neběží.')
  if (!response.ok) throw new SourceError(body.error || `Katalog vrátil chybu ${response.status}.`)
  return body
}

let planRequest: { id: string; value: Promise<SourceResponse<SourcePlan>> } | null = null

/** The plan is about 50 kB of JSON and changes nightly, so one request per page load is enough. */
export function loadPlan(id = DEFAULT_PLAN_ID, fresh = false): Promise<SourceResponse<SourcePlan>> {
  if (!fresh && planRequest?.id === id) return planRequest.value
  const value = getJson<SourceResponse<SourcePlan>>(apiUrl(`api/plan?id=${encodeURIComponent(id)}`))
  planRequest = { id, value }
  value.catch(() => { if (planRequest?.value === value) planRequest = null })
  return value
}

export function loadCourse(code: string): Promise<SourceResponse<SourceCourse>> {
  return getJson<SourceResponse<SourceCourse>>(apiUrl(`api/course?code=${encodeURIComponent(code)}`))
}

/** Finds a course by code: in the study plan first, then anywhere in the FEL catalogue. */
export async function lookupCourse(code: string): Promise<{ course: Course; inPlan: boolean }> {
  const plan = await loadPlan().catch(() => null)
  const syncedAt = new Date().toISOString()
  const hit = plan?.data.courses.find(c => c.code === code)
  if (hit) return { course: toCourse(hit, { plan: plan!.data, syncedAt }), inPlan: !!planPlacement(plan!.data, code) }
  const single = await loadCourse(code)
  return { course: toCourse(single.data, { plan: plan?.data, syncedAt }), inPlan: false }
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = []
  for (let i = 0; i < items.length; i += size) results.push(...(await Promise.allSettled(items.slice(i, i + size).map(run))))
  return results
}

/** Fetches everything a sync needs: the plan, plus each of the study's courses outside it. */
export async function fetchCatalogueUpdate(state: StudyState, fresh = false) {
  const response = await loadPlan(DEFAULT_PLAN_ID, fresh)
  const inPlan = new Set(response.data.courses.map(c => c.code))
  const outside = state.courses.map(c => c.code).filter(code => !inPlan.has(code)).slice(0, MAX_EXTRA_LOOKUPS)
  const extra = (await inBatches(outside, 4, loadCourse))
    .flatMap(r => (r.status === 'fulfilled' ? [r.value.data] : []))
  return { plan: response.data, extra, generatedAt: response.generatedAt }
}

// ---- The whole FEL list (Katalog) ------------------------------------------------------------
// About 790 kB of JSON (80 kB compressed). It is kept in the browser's Cache Storage, so the
// Katalog opens from there and still works offline; it is fetched again once a day.

const LIST_CACHE = 'semester-catalogue-v1'
const LIST_SAVED = 'x-semester-saved-at'

export interface CatalogueList {
  entries: CatalogueEntry[]
  /** When this copy was fetched. */
  savedAt: string
  /** True when the network failed and an older saved copy is shown. */
  offline: boolean
}

let listRequest: Promise<CatalogueList> | null = null

async function savedList(): Promise<{ entries: CatalogueEntry[]; savedAt: string } | null> {
  try {
    if (typeof caches === 'undefined') return null
    const hit = await (await caches.open(LIST_CACHE)).match(apiUrl('api/catalogue'))
    if (!hit) return null
    const body = (await hit.json()) as SourceResponse<CatalogueEntry[]>
    return Array.isArray(body.data) ? { entries: body.data, savedAt: hit.headers.get(LIST_SAVED) ?? body.fetchedAt } : null
  } catch {
    return null
  }
}

/** Reads a response body, reporting the bytes received so far. */
async function readWithProgress(response: Response, onBytes?: (bytes: number) => void): Promise<string> {
  if (!response.body || !onBytes) return response.text()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    text += decoder.decode(value, { stream: true })
    onBytes(bytes)
  }
  return text + decoder.decode()
}

async function fetchList(onBytes?: (bytes: number) => void): Promise<{ entries: CatalogueEntry[]; savedAt: string }> {
  const url = apiUrl('api/catalogue')
  let response: Response
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } })
  } catch {
    throw new SourceError('Katalog není dostupný. Jsi online?')
  }
  const text = await readWithProgress(response, onBytes)
  let body: (SourceResponse<CatalogueEntry[]> & { error?: string }) | null = null
  try { body = JSON.parse(text) } catch { /* handled below */ }
  if (!body) throw new SourceError('Katalogové API na této adrese neběží.')
  if (!response.ok || !Array.isArray(body.data)) throw new SourceError(body.error || `Katalog vrátil chybu ${response.status}.`)
  const savedAt = new Date().toISOString()
  try {
    if (typeof caches !== 'undefined') {
      await (await caches.open(LIST_CACHE)).put(url, new Response(text, { headers: { 'Content-Type': 'application/json', [LIST_SAVED]: savedAt } }))
    }
  } catch {
    // A full or blocked cache only means the next visit downloads the list again.
  }
  return { entries: body.data, savedAt }
}

/**
 * The FEL course list: a saved copy younger than a day, else the network (saved for next time),
 * else an older saved copy marked offline. Throws only when there is neither. One request per
 * page load; `fresh` (Zkusit znovu) asks the network again.
 */
export function loadCatalogueList(onBytes?: (bytes: number) => void, fresh = false): Promise<CatalogueList> {
  if (listRequest && !fresh) return listRequest
  const request = (async () => {
    const saved = await savedList()
    if (saved && !fresh && Date.now() - Date.parse(saved.savedAt) < SYNC_MAX_AGE_MS) return { ...saved, offline: false }
    try {
      return { ...(await fetchList(onBytes)), offline: false }
    } catch (error) {
      if (saved) return { ...saved, offline: true }
      throw error
    }
  })()
  listRequest = request
  request.catch(() => { if (listRequest === request) listRequest = null })
  return request
}
