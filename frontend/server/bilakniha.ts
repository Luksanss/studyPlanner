// Parsers and fetchers for Bílá kniha (https://bilakniha.cvut.cz), ČVUT's public course and
// study-plan catalogue. It is generated nightly from KOS and needs no login, unlike KOSapi,
// which needs a registered OAuth app. Its XML export is undocumented but is what the site's
// own "print study plan" button uses:
//   /api/2012/cs/plany/plan{PLAN_ID}.xml        whole study plan with every course in full
//   /api/2012/cs/pruchody/pruchod{PATH_ID}.xml  recommended semester for each course
//   /api/2012/cs/predmety/predmet{KOS_ID}.xml   one course
// The XML also lists teachers with e-mails and staff numbers. None of that is passed on.

import { XMLParser } from 'fast-xml-parser'
import type { SourceCourse, SourceExtent, SourceGroup, SourcePlan, SourceRole, SourceSeason } from '../src/lib/sourceTypes.ts'

export const BK_ORIGIN = 'https://bilakniha.cvut.cz'

/** Study plans of the BIO programme and their recommended paths, from the programme page. */
export const KNOWN_PATHS: Record<string, string> = {
  '30018325': '919024285605', // Lékařská elektronika a bioinformatika 2018
  '30025651': '1255351415505', // Lékařská elektronika a bioinformatika 2026
}

export const PLAN_ID = /^\d{5,15}$/
export const COURSE_CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/

type Node = Record<string, unknown>

const parser = new XMLParser({
  ignoreAttributes: true,
  // Keep every value a string: course codes such as "2241050" must not become numbers.
  parseTagValue: false,
  trimValues: true,
})

function arr<T = Node>(value: unknown): T[] {
  if (value === undefined || value === null || value === '') return []
  return (Array.isArray(value) ? value : [value]) as T[]
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  return ''
}

function num(value: unknown): number {
  const n = Number(text(value).replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** The "Generated on …" comment Bílá kniha puts at the top of every export. */
export function generatedAt(xml: string): string | null {
  const iso = xml.match(/<!--\s*Generated on\s+([0-9T:.+-]+)\s*-->/)?.[1]
  if (!iso) return null
  const date = new Date(iso.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function parseExtent(raw: string): SourceExtent {
  const extent: SourceExtent = { lectures: 0, practices: 0, labs: 0, homework: 0, known: false, raw: raw.trim() }
  if (!extent.raw) return extent
  let known = true
  for (const part of extent.raw.split('+')) {
    const m = part.trim().match(/^(\d+(?:[.,]\d+)?)([PCSLD])$/)
    if (!m) {
      known = false
      continue
    }
    const hours = Number(m[1].replace(',', '.'))
    if (m[2] === 'P') extent.lectures += hours
    else if (m[2] === 'C' || m[2] === 'S') extent.practices += hours
    else if (m[2] === 'L') extent.labs += hours
    else extent.homework += hours
  }
  extent.known = known
  return extent
}

export function parseSeason(zlsem: string): SourceSeason {
  const parts = new Set(zlsem.split(',').map(p => p.trim()).filter(Boolean))
  if (parts.has('Z') && parts.has('L')) return 'both'
  if (parts.has('Z')) return 'winter'
  if (parts.has('L')) return 'summer'
  return 'unknown'
}

function parseCourseNode(p: Node): SourceCourse {
  const id = text(p.predmet_id)
  const texts = (p.texty || {}) as Node
  const semesters = arr<Node>((p.sem_idy as Node | undefined)?.sem_idx)
    .map(s => text(s.sem_id))
    .filter(s => /^B\d{2}[12]$/.test(s))
  const requisites = arr<Node>((p.vztahy as Node | undefined)?.vztah)
    .map(v => text(v.text))
    .filter(Boolean)
  return {
    id,
    code: text(p.kod).toUpperCase(),
    name: text(p.nazev),
    nameEn: text(p.nazev_an),
    credits: num(p.kredity),
    completion: text(p.zpuszak),
    extent: parseExtent(text(p.rozsah)),
    season: parseSeason(text(p.zlsem)),
    semesters: [...new Set(semesters)].sort().reverse(),
    language: text(p.jazyk_vyuky_pr),
    webUrl: safeHttpUrl(text(p.html_adr)),
    bkUrl: id ? `${BK_ORIGIN}/cs/predmet${id}.html` : '',
    requisites: [...new Set(requisites)],
    annotation: text(texts.anotace),
  }
}

function safeHttpUrl(value: string): string {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

/** "V této skupině musíte získat alespoň 14 kreditů (maximálně 86)" → {min: 14, max: 86}. */
export function parseCondition(sentence: string): { min: number | null; max: number | null } {
  const s = sentence.replace(/\s+/g, ' ')
  const first = s.match(/(\d+)\s*(?:kredit|předmět)/)
  if (!first) return { min: null, max: null }
  const min = Number(first[1])
  const max = s.match(/maximálně\s*(\d+)/)?.[1]
  if (max) return { min, max: Number(max) }
  // "musíte získat 126 kreditů" without "alespoň" is an exact requirement.
  return { min, max: /alespoň/.test(s) ? null : min }
}

function parseRole(value: string): SourceRole {
  return value === 'P' || value === 'PV' ? value : 'V'
}

export function parsePlanXml(planXml: string, pathXml?: string): SourcePlan {
  const root = parser.parse(planXml)['stplan-export'] as Node | undefined
  if (!root) throw new Error('Bílá kniha did not return a study plan.')
  const courses = arr<Node>((root.predmety as Node | undefined)?.predmet).map(parseCourseNode)
  const byId = new Map(courses.map(c => [c.id, c]))
  const groups: SourceGroup[] = []
  for (const block of arr<Node>((root.bloky as Node | undefined)?.blok)) {
    const role = parseRole(text(block.role))
    for (const g of arr<Node>((block.skupiny as Node | undefined)?.skupina)) {
      const credits = parseCondition(text(g['podminka-kredity']))
      const count = parseCondition(text(g['podminka-predmety']))
      groups.push({
        code: text(g.kod),
        name: text(g.nazev),
        role,
        minCredits: credits.min,
        maxCredits: credits.max,
        minCourses: count.min,
        maxCourses: count.max,
        courseCodes: arr<string>((g.predmety as Node | undefined)?.predmet_id)
          .map(id => byId.get(text(id))?.code)
          .filter((code): code is string => !!code),
      })
    }
  }
  const totalCredits = num(root['kredity-celkem']) || null
  return {
    id: '',
    name: text(root.nazev),
    programme: text(root.program),
    totalCredits,
    groups,
    courses,
    recommendedSemester: pathXml ? parsePathXml(pathXml, byId) : {},
  }
}

/** Maps each course to the semester the faculty's recommended path puts it in. */
export function parsePathXml(pathXml: string, byId: Map<string, SourceCourse>): Record<string, number> {
  const root = parser.parse(pathXml)['pruchod-export'] as Node | undefined
  const path = (root?.pruchod || {}) as Node
  const result: Record<string, number> = {}
  for (const sem of arr<Node>((path.semestry as Node | undefined)?.semestr)) {
    const n = num(sem.cislo)
    if (!n) continue
    const codes = arr<string>(sem.predmet_id).map(id => byId.get(text(id))?.code)
    for (const group of arr<Node>(sem.skupina)) {
      for (const option of arr<Node>((group.predmety_skupiny as Node | undefined)?.vs_predmet)) codes.push(text(option.kod).toUpperCase())
    }
    for (const code of codes) if (code && result[code] === undefined) result[code] = n
  }
  return result
}

export function parseCourseXml(xml: string): SourceCourse {
  const root = parser.parse(xml).predmet as Node | undefined
  if (!root || !text(root.kod)) throw new Error('Bílá kniha did not return a course.')
  return parseCourseNode(root)
}

/** The course texts beyond the annotation, as KOS words them (Czech). Used by the advisor. */
export interface CourseSyllabus {
  /** "Požadavky": what the credit and exam require. */
  requirements: string
  /** "Osnova": the lecture outline. */
  lectures: string
  /** "Osnova cvičení": the seminar and lab outline. */
  exercises: string
  /** "Obsah": a free-form content description some courses have. */
  content: string
  /** "Literatura" */
  literature: string
}

/** The syllabus texts of one course XML. Teachers listed in the same XML are not read. */
export function parseCourseSyllabus(xml: string): CourseSyllabus {
  const root = parser.parse(xml).predmet as Node | undefined
  if (!root || !text(root.kod)) throw new Error('Bílá kniha did not return a course.')
  const texts = (root.texty || {}) as Node
  return {
    requirements: text(texts.pozadavky),
    lectures: text(texts.osnova),
    exercises: text(texts.osnova_cv),
    content: text(texts.obsah),
    literature: text(texts.literat),
  }
}

export interface IndexEntry {
  code: string
  id: string
  name: string
}

/** Every course on the faculty's "all courses" page (FEL is /cs/f3-predmety.html). */
export function parseCourseIndexEntries(html: string): IndexEntry[] {
  const entries: IndexEntry[] = []
  const seen = new Set<string>()
  const row = /<td[^>]*>\s*([A-Z0-9][A-Z0-9-]{1,29})\s*<\/td>\s*<td[^>]*>\s*<a href="predmet(\d+)\.html"[^>]*>([^<]*)<\/a>/g
  for (const m of html.matchAll(row)) {
    if (seen.has(m[1])) continue
    seen.add(m[1])
    entries.push({ code: m[1], id: m[2], name: decodeEntities(m[3].trim()) })
  }
  return entries
}

/** Course code → KOS id. */
export function parseCourseIndex(html: string): Map<string, string> {
  return new Map(parseCourseIndexEntries(html).map(e => [e.code, e.id]))
}

function decodeEntities(text: string) {
  return text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Matches a code prefix or all words of the name, accents ignored; code matches first. */
export function searchIndex(entries: IndexEntry[], query: string, limit = 20): IndexEntry[] {
  const q = fold(query.trim())
  if (q.length < 2) return []
  const words = q.split(/\s+/).filter(Boolean)
  const byCode = entries.filter(e => fold(e.code).startsWith(q))
  const byName = entries.filter(e => !fold(e.code).startsWith(q) && words.every(w => fold(e.name).includes(w)))
  // Name matches: Czech bachelor courses first (B0B…, B3B…, BAB…), then other Czech courses,
  // then English variants (BE…) and old codes (A…). The index order is alphabetical by name.
  const rank = (code: string) => (/^BE/.test(code) || /^A/.test(code) ? 2 : /^(B[0-9A-Z]B|BA)/.test(code) ? 0 : 1)
  byName.sort((a, b) => rank(a.code) - rank(b.code))
  return [...byCode, ...byName].slice(0, limit)
}

async function fetchText(path: string): Promise<string> {
  const response = await fetch(`${BK_ORIGIN}${path}`, {
    headers: { Accept: 'text/xml, text/html' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new HttpError(response.status === 404 ? 404 : 502, `Bílá kniha returned ${response.status} for ${path}`)
  return response.text()
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function fetchPlan(planId: string): Promise<{ plan: SourcePlan; generatedAt: string | null }> {
  if (!PLAN_ID.test(planId)) throw new HttpError(400, 'Invalid study plan id.')
  const pathId = KNOWN_PATHS[planId]
  const [planXml, pathXml] = await Promise.all([
    fetchText(`/api/2012/cs/plany/plan${planId}.xml`),
    pathId ? fetchText(`/api/2012/cs/pruchody/pruchod${pathId}.xml`).catch(() => undefined) : undefined,
  ])
  const plan = parsePlanXml(planXml, pathXml)
  plan.id = planId
  return { plan, generatedAt: generatedAt(planXml) }
}

export async function fetchCourseIndex(): Promise<IndexEntry[]> {
  const entries = parseCourseIndexEntries(await fetchText('/cs/f3-predmety.html'))
  // FEL lists ~3,650 courses. None at all means the page changed shape: fail (and so don't cache)
  // rather than serve 12 hours of empty searches and 404 lookups.
  if (!entries.length) throw new HttpError(502, 'Bílá kniha course index could not be parsed')
  return entries
}

export async function fetchCourse(kosId: string): Promise<{ course: SourceCourse; generatedAt: string | null }> {
  if (!PLAN_ID.test(kosId)) throw new HttpError(400, 'Invalid course id.')
  const xml = await fetchText(`/api/2012/cs/predmety/predmet${kosId}.xml`)
  return { course: parseCourseXml(xml), generatedAt: generatedAt(xml) }
}

/** One course with its syllabus texts (the advisor's get_course tool). */
export async function fetchCourseDetail(kosId: string): Promise<{ course: SourceCourse; syllabus: CourseSyllabus; generatedAt: string | null }> {
  if (!PLAN_ID.test(kosId)) throw new HttpError(400, 'Invalid course id.')
  const xml = await fetchText(`/api/2012/cs/predmety/predmet${kosId}.xml`)
  return { course: parseCourseXml(xml), syllabus: parseCourseSyllabus(xml), generatedAt: generatedAt(xml) }
}
