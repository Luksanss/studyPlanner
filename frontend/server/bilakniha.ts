// Parsers and fetchers for Bílá kniha (https://bilakniha.cvut.cz), ČVUT's public course and
// study-plan catalogue. It is generated nightly from KOS and needs no login, unlike KOSapi,
// which needs a registered OAuth app. Its XML export is undocumented but is what the site's
// own "print study plan" button uses:
//   /api/2012/cs/plany/plan{PLAN_ID}.xml        whole study plan with every course in full
//   /api/2012/cs/pruchody/pruchod{PATH_ID}.xml  recommended semester for each course
//   /api/2012/cs/predmety/predmet{KOS_ID}.xml   one course
// and the faculty's "all courses" HTML page (/cs/f3-predmety.html) for the course list.
// The XML also lists teachers with e-mails and staff numbers, and the HTML page a column of
// teachers' names. None of that is read or passed on, and e-mail addresses inside the free texts
// (e.g. "konzultace po domluvě - e-mail: …") are removed.

import { XMLParser } from 'fast-xml-parser'
import type { CatalogueEntry, SourceCourse, SourceExtent, SourceGroup, SourcePlan, SourceRole, SourceSeason } from '../src/lib/sourceTypes.ts'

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

/**
 * Removes e-mail addresses (also "jan(at)fel.cvut.cz") from text that leaves the server. The
 * quantifiers are bounded so a long run of letters without an "@" cannot take quadratic time.
 */
export function redactEmails(value: string): string {
  return value.replace(/[A-Za-z0-9._%+-]{1,64}(?:@|\s?[([]\s?(?:at|zavináč)\s?[)\]]\s?)[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/gi, '…')
}

/**
 * Free text from the XML, cleaned for passing on. Bílá kniha escapes some KOS texts twice
 * ("Grammar &amp;amp; Vocabulary"), so entities left after XML parsing are decoded once more.
 */
function cleanText(value: unknown): string {
  return redactEmails(decodeEntities(text(value)))
}

function num(value: unknown): number {
  const n = Number(text(value).replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** The "Generated on …" comment Bílá kniha puts at the top of every export. */
export function generatedAt(xml: string): string | null {
  const iso = xml.match(/<!--\s*Generated on\s+([0-9T:.+Z-]+)\s*-->/)?.[1]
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
    .map(v => cleanText(v.text))
    .filter(Boolean)
  return {
    id,
    code: text(p.kod).toUpperCase(),
    name: cleanText(p.nazev),
    nameEn: cleanText(p.nazev_an),
    credits: num(p.kredity),
    completion: text(p.zpuszak),
    extent: parseExtent(text(p.rozsah)),
    season: parseSeason(text(p.zlsem)),
    semesters: [...new Set(semesters)].sort().reverse(),
    language: text(p.jazyk_vyuky_pr),
    webUrl: safeHttpUrl(text(p.html_adr)),
    bkUrl: id ? `${BK_ORIGIN}/cs/predmet${id}.html` : '',
    requisites: [...new Set(requisites)],
    annotation: cleanText(texts.anotace),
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
    recommendedSemester: pathXml ? recommended(pathXml, byId) : {},
  }
}

/** The recommended path is optional: if it cannot be read, the plan still loads without it. */
function recommended(pathXml: string, byId: Map<string, SourceCourse>): Record<string, number> {
  try {
    return parsePathXml(pathXml, byId)
  } catch {
    return {}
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

/** One course with its lecture outline, which the study plan's courses leave out (size). */
export function parseCourseXml(xml: string): SourceCourse {
  const root = parser.parse(xml).predmet as Node | undefined
  if (!root || !text(root.kod)) throw new Error('Bílá kniha did not return a course.')
  return { ...parseCourseNode(root), outline: cleanText(((root.texty || {}) as Node).osnova) }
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
    requirements: cleanText(texts.pozadavky),
    lectures: cleanText(texts.osnova),
    exercises: cleanText(texts.osnova_cv),
    content: cleanText(texts.obsah),
    literature: cleanText(texts.literat),
  }
}

export interface IndexEntry {
  code: string
  id: string
  name: string
}

/**
 * The start of a course row: the code cell, then the name cell linking to predmet{KOS_ID}.html.
 * Tag attributes are matched with [^<>]*, which stops at the next tag, so no attempt can scan
 * far: the regexes here stay linear even on a malformed 4 MB page.
 */
const COURSE_ROW = /<td[^<>]*>\s*([A-Z0-9][A-Z0-9-]{1,29})\s*<\/td>\s*<td[^<>]*>\s*<a href="predmet(\d+)\.html"[^<>]*>([^<]*)<\/a>/g

/**
 * The catalogue columns, by the folded start of their header label. The teachers' column
 * ("Vyučující") is deliberately not here: columns are found by their header, so it is never
 * read, wherever the page moves it.
 */
const COLUMNS = {
  department: 'katedra',
  language: 'jazyk',
  completion: 'zakonceni',
  credits: 'kredit',
  range: 'rozsah',
  season: 'semestr',
  offered: 'vypsan',
} as const
type Column = keyof typeof COLUMNS

/**
 * Where each catalogue column sits, counted in cells after the name cell (-1: not on the page),
 * and how many cells follow the name. Read from the header cells before the first course row;
 * with no header, only code, id and name are read.
 */
function catalogueColumns(head: string): { at: Record<Column, number>; after: number } {
  const labels = [...head.matchAll(/<th\b[^<>]*>([^<]{0,200})</g)].map(m => fold(decodeEntities(m[1]).replace(/\s+/g, ' ').trim()))
  const name = labels.findIndex(l => l.startsWith('nazev'))
  const at = {} as Record<Column, number>
  for (const [column, label] of Object.entries(COLUMNS) as [Column, string][]) {
    const i = name < 0 ? -1 : labels.findIndex((l, j) => j > name && l.startsWith(label))
    at[column] = i < 0 ? -1 : i - name - 1
  }
  return { at, after: name < 0 ? -1 : labels.length - name - 1 }
}

/** A cell's text: tags dropped, entities decoded once, whitespace collapsed. */
function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/**
 * Every course on the faculty's "all courses" page (FEL is /cs/f3-predmety.html), with its
 * catalogue columns. Codes outside COURSE_CODE (e.g. "FY. ČTVRTKY") are skipped, as are repeats.
 *
 * Linear in the page size (about 4 MB): each row is cut at the next course row, and cells are
 * found by their opening tags, so only the catalogue cells are ever sliced out. A row whose
 * cell count differs from the header's keeps only code, id and name, so a malformed row can
 * never shift the teachers' cell into another column.
 */
export function parseCourseIndexEntries(html: string): CatalogueEntry[] {
  const rows = [...html.matchAll(COURSE_ROW)]
  if (!rows.length) return []
  const columns = catalogueColumns(html.slice(0, rows[0].index))
  const entries: CatalogueEntry[] = []
  const seen = new Set<string>()
  rows.forEach((m, i) => {
    const code = m[1]
    if (seen.has(code)) return
    seen.add(code)
    let rest = html.slice(m.index + m[0].length, i + 1 < rows.length ? rows[i + 1].index : html.length)
    const end = rest.indexOf('</tr>')
    if (end >= 0) rest = rest.slice(0, end)
    // Cell k after the name runs from the end of its opening tag to the next cell (or </td>).
    const opens = [...rest.matchAll(/<td\b[^<>]*>/g)]
    const aligned = opens.length === columns.after
    const cell = (column: Column) => {
      const k = columns.at[column]
      const open = aligned && k >= 0 ? opens[k] : undefined
      if (!open) return ''
      const from = open.index + open[0].length
      const raw = rest.slice(from, k + 1 < opens.length ? opens[k + 1].index : rest.length)
      const close = raw.indexOf('</td>')
      return cellText(close >= 0 ? raw.slice(0, close) : raw)
    }
    const credits = cell('credits')
    entries.push({
      code,
      id: m[2],
      name: decodeEntities(m[3].trim()),
      department: cell('department'),
      language: cell('language'),
      completion: cell('completion'),
      credits: /^\d{1,3}(?:[.,]\d{1,2})?$/.test(credits) ? Number(credits.replace(',', '.')) : 0,
      range: cell('range'),
      season: parseSeason(cell('season')),
      offered: [...new Set(cell('offered').match(/\bB\d{2}[12]\b/g) ?? [])].sort().reverse(),
    })
  })
  return entries
}

/** Course code → KOS id. */
export function parseCourseIndex(html: string): Map<string, string> {
  return new Map(parseCourseIndexEntries(html).map(e => [e.code, e.id]))
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }

/** Decodes HTML entities in one pass, so "&amp;lt;" becomes "&lt;", not "<". */
function decodeEntities(text: string) {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (match, dec: string, hex: string, name: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? match
    const code = dec ? Number(dec) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Folded codes and names, computed once per index (the index itself is cached for hours). */
const folded = new WeakMap<IndexEntry[], { code: string; name: string }[]>()

/**
 * Matches a code prefix, all words of the name, or the abbreviation inside a code ("laga" finds
 * B0B01LAGA), accents ignored; in that order.
 */
export function searchIndex<T extends IndexEntry>(entries: T[], query: string, limit = 20): T[] {
  const q = fold(query.trim())
  if (q.length < 2) return []
  let keys = folded.get(entries)
  if (!keys || keys.length !== entries.length) {
    keys = entries.map(e => ({ code: fold(e.code), name: fold(e.name) }))
    folded.set(entries, keys)
  }
  const words = q.split(/\s+/).filter(Boolean)
  const byCode: T[] = []
  const byName: T[] = []
  const inCode: T[] = []
  entries.forEach((e, i) => {
    const k = keys[i]
    if (k.code.startsWith(q)) byCode.push(e)
    else if (words.every(w => k.name.includes(w))) byName.push(e)
    else if (q.length >= 3 && words.length === 1 && k.code.includes(q)) inCode.push(e)
  })
  // Name matches: Czech bachelor courses first (B0B…, B3B…, BAB…), then other Czech courses,
  // then English variants (BE…) and old codes (A…). The index order is alphabetical by name.
  const rank = (code: string) => (/^BE/.test(code) || /^A/.test(code) ? 2 : /^(B[0-9A-Z]B|BA)/.test(code) ? 0 : 1)
  byName.sort((a, b) => rank(a.code) - rank(b.code))
  inCode.sort((a, b) => rank(a.code) - rank(b.code))
  return [...byCode, ...byName, ...inCode].slice(0, limit)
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

export async function fetchCourseIndex(): Promise<CatalogueEntry[]> {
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
