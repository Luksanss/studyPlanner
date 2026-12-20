// The study advisor ("Poradce"): shared types for POST /api/advisor, the compact student
// context the browser sends (built from StudyState, without the name), the conversation kept
// in localStorage under its own key, and small pure helpers for the chat view. The server side
// lives in server/advisor.ts; it imports only types from here.
//
// The rules quoted in pinnedRules() come from server/knowledge/rules.ts, which is a digest of
// the official texts. Keep the two in step.

import {
  activePlan, completedCodes, groupProgress, isPassed, plannedCourses, repeatingCodes, SEMESTERS,
  semesterLabel, type Course, type Season, type StudyState,
} from './model.ts'
import { CURRENT_SEMESTER, progress, SEMESTER_MAXIMUM, SEMESTER_MINIMUM, semesterLoad, YEAR_MINIMUM, yearChecks } from './insights.ts'
import {
  cleanName, isAttachmentType, MAX_ATTACHMENTS, MAX_REQUEST_ATTACHMENT_BYTES, MAX_REQUEST_ATTACHMENTS,
  type AttachmentMeta, type WireAttachment,
} from './attachments.ts'

export const ADVISOR_STORAGE_KEY = 'semester-v2-advisor'

/** How many recent turns go to the API verbatim; older ones are summarised. */
export const KEEP_RECENT = 12
/** Older turns are summarised in batches, so the summary call is not made on every message. */
export const SUMMARY_BATCH = 4
/** Messages kept in localStorage for display. */
export const MAX_STORED_MESSAGES = 80

export const MAX_MESSAGE_CHARS = 6000

// ---- Wire types ---------------------------------------------------------------------------

export type Difficulty = 'easier' | 'medium' | 'harder'

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easier: 'lehčí', medium: 'střední', harder: 'těžší' }

/** One course card. Catalogue fields come from Bílá kniha on the server, not from the model. */
export interface SuggestionItem {
  code: string
  name: string
  credits: number | null
  extent: { lectures: number; practices: number; labs: number; known: boolean; raw: string } | null
  season: Season
  /** KOS semester codes the course was scheduled in, newest first. */
  offered: string[]
  requisites: string[]
  bkUrl: string
  /** Why it fits the student, in the model's words. */
  reason: string
  difficulty: Difficulty
  /** What the difficulty estimate rests on (syllabus, related grades). */
  difficultyBasis: string
  /** False when the course could not be found in the catalogue. */
  found: boolean
}

export interface SuggestionSet {
  /** Target semester, e.g. "B262". */
  semester: string
  /** Lead-in shown above the cards. */
  intro: string
  items: SuggestionItem[]
}

export type AdvisorEvent =
  | { type: 'status'; text: string }
  | { type: 'text'; text: string }
  | { type: 'suggestions'; set: SuggestionSet }
  | { type: 'replies'; options: string[] }
  | { type: 'memory'; likes?: string[]; dislikes?: string[]; selfStudyHours?: number | null; note?: string }
  | { type: 'summary'; text: string; throughId: string }
  | { type: 'error'; error: string; code?: string }
  | { type: 'done'; stopReason?: string }

export interface ApiTurn {
  role: 'user' | 'assistant'
  /** May be empty on a user turn that carries attachments. */
  content: string
  /** Images and PDFs the student attached (user turns only). */
  attachments?: WireAttachment[]
}

export interface AdvisorRequest {
  messages: ApiTurn[]
  context: StudentContext
  /** The current summary of turns older than `messages`, if any. */
  summary?: string | null
  /** Turns that have just left the recent window; the server folds them into a new summary. */
  summarize?: { previous: string | null; messages: ApiTurn[]; throughId: string }
}

// ---- Student context ----------------------------------------------------------------------

export interface ContextCourse {
  code: string
  name: string
  credits: number
  role: Course['role']
  completion: string
  /** A–F, "Z"/"N" for a plain credit, or "" while the semester is running. */
  grade: string
  result: 'passed' | 'failed' | 'pending'
}

export interface StudentContext {
  today: string
  programme: string
  studyPlan: string
  startYear: number
  goal: string
  currentSemester: { id: string; label: string }
  credits: { earned: number; target: number; currentSemester: number; plannedLater: number; missing: number }
  averages: { weighted: number | null; plain: number | null }
  /** Every KOS enrollment by semester, oldest first, including failed attempts. */
  history: { semester: string; label: string; courses: ContextCourse[] }[]
  toRepeat: { code: string; name: string }[]
  /** Credits per academic year: passed, enrolled in KOS, and still planned by the active plan. */
  years: { year: string; earned: number; enrolled: number; planned: number }[]
  plan: {
    name: string
    semesters: { id: string; label: string; credits: number; teachingHours: number; knownWeeklyLoad: number; courses: { code: string; name: string; credits: number; role: Course['role']; season: Season }[] }[]
    /** Compulsory and compulsory-elective courses not passed and not placed anywhere. */
    unplaced: { code: string; name: string; credits: number; role: Course['role']; season: Season }[]
  }
  groups: { name: string; requiredCredits: number; requiredCourses: number; earned: number; passedCourses: number; planned: number; plannedCourses: number }[]
  settings: { workHoursPerWeek: number; weeklyLimit: number | null; lessonMinutes: number }
  interests: AdvisorProfile
}

const round1 = (n: number) => Math.round(n * 10) / 10
const sum = (cs: { credits: number }[]) => cs.reduce((n, c) => n + c.credits, 0)

/** "B261" → "2026/27". */
export function academicYear(semester: string): string {
  const m = semester.match(/^B(\d{2})[12]$/)
  if (!m) return ''
  const y = 2000 + Number(m[1])
  return `${y}/${String(y + 1).slice(2)}`
}

/**
 * The compact context sent with every advisor request. Contains courses, grades, the plan,
 * group progress and the student's stated interests. Deliberately leaves out the student's
 * name, the teachers, exam dates and the transcript file name.
 */
export function buildStudentContext(s: StudyState, interests: AdvisorProfile, today = new Date()): StudentContext {
  const names = new Map(s.courses.map(c => [c.code, c.name]))
  const roles = new Map(s.courses.map(c => [c.code, c.role]))
  const done = completedCodes(s)
  const p = progress(s)

  const semesters = [...new Set(s.enrollments.map(e => e.semester))].sort()
  const history = semesters.map(id => ({
    semester: id,
    label: semesterLabel(id),
    courses: s.enrollments
      .filter(e => e.semester === id)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((e): ContextCourse => ({
        code: e.code,
        name: names.get(e.code) ?? e.code,
        credits: e.credits,
        role: roles.get(e.code) ?? e.role,
        completion: e.completion,
        grade: e.grade || e.assessment,
        result: isPassed(e) ? 'passed' : e.grade === 'F' || e.assessment === 'N' ? 'failed' : 'pending',
      })),
  }))

  const yearIds = [...new Set([...semesters, ...SEMESTERS.map(t => t.id)].map(academicYear).filter(Boolean))].sort()
  const years = yearIds.map(year => {
    const es = s.enrollments.filter(e => academicYear(e.semester) === year)
    const planned = SEMESTERS.filter(t => academicYear(t.id) === year).flatMap(t => plannedCourses(s, t.id))
    return { year, earned: sum(es.filter(isPassed)), enrolled: sum(es), planned: sum(planned) }
  })

  const placed = activePlan(s).placements
  const plan = {
    name: activePlan(s).name,
    semesters: SEMESTERS.map(t => {
      const cs = plannedCourses(s, t.id)
      const load = semesterLoad(s, t.id)
      return {
        id: t.id,
        label: t.name,
        credits: sum(cs),
        teachingHours: round1(load.teaching),
        knownWeeklyLoad: round1(load.known),
        courses: cs.map(c => ({ code: c.code, name: c.name, credits: c.credits, role: c.role, season: c.season })),
      }
    }),
    unplaced: s.courses
      .filter(c => c.role !== 'V' && c.group !== 'other' && !done.has(c.code) && !placed[c.code])
      .map(c => ({ code: c.code, name: c.name, credits: c.credits, role: c.role, season: c.season })),
  }

  return {
    today: today.toISOString().slice(0, 10),
    programme: 'Lékařská elektronika a bioinformatika (BIO, LEB), bakalářský prezenční, FEL ČVUT',
    studyPlan: `BIO 2018, Bílá kniha plán ${s.catalogue?.planId || '30018325'}`,
    startYear: 2024,
    goal: 'Dokončit v létě 2028 (studium natažené na 4 roky kvůli práci aspoň 20 h týdně); poslední semestr ideálně jen bakalářská práce a státnice.',
    currentSemester: { id: CURRENT_SEMESTER, label: semesterLabel(CURRENT_SEMESTER) },
    credits: { earned: p.earned, target: p.target, currentSemester: p.inProgress, plannedLater: p.planned, missing: p.missing },
    averages: { weighted: s.official.weightedAverage, plain: s.official.average },
    history,
    toRepeat: [...repeatingCodes(s)].sort().map(code => ({ code, name: names.get(code) ?? code })),
    years,
    plan,
    groups: groupProgress(s).map(g => ({
      name: g.name, requiredCredits: g.credits, requiredCourses: g.count,
      earned: g.earned, passedCourses: g.passedCount, planned: g.planned, plannedCourses: g.plannedCount,
    })),
    settings: { workHoursPerWeek: s.settings.workHours, weeklyLimit: s.settings.weekBudget, lessonMinutes: s.settings.lessonMinutes },
    interests,
  }
}

// ---- Pinned rule summary ------------------------------------------------------------------

/** The documents the digest cites, with the short names used in citations. */
export const RULE_DOCUMENTS = [
  { prefix: 'SZŘ', title: 'Studijní a zkušební řád ČVUT', url: 'https://www.cvut.cz/sites/default/files/content/74c76d2e-7f4d-4cb1-ac28-b0765c7f88f2/cs/20260915-studijni-a-zkusebni-rad-pro-studenta-xiii-uplne-zneni-ucinnost-od-14092026.pdf' },
  { prefix: 'SD FEL 2026/04', title: 'Pravidla pro výuku a studium na FEL', url: 'https://intranet.fel.cvut.cz/cz/rozvoj/SD_2026_04.pdf' },
  { prefix: 'SD FEL 2025/01', title: 'Směrnice FEL pro závěrečné práce a SZZ', url: 'https://intranet.fel.cvut.cz/cz/rozvoj/smerniceSZZ.pdf' },
  { prefix: 'Vyhl. FEL 4/2016', title: 'Vyhláška FEL 4/2016 (BP a SZZ)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/1604.html' },
  { prefix: 'Vyhl. FEL 5/2009', title: 'Vyhláška FEL 5/2009 (ISP a postup)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/0905.html' },
  { prefix: 'Vyhl. FEL 8/2026', title: 'Vyhláška FEL 8/2026 (uznávání)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/2608.html' },
  { prefix: 'Vyhl. FEL 2/2015', title: 'Vyhláška FEL 2/2015 (předměty mimo FEL)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/1502.html' },
  { prefix: 'Vyhl. FEL 11/2026', title: 'Vyhláška FEL 11/2026 (zápis ZS 2026/27)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/2611.html' },
  { prefix: 'Vyhl. FEL 13/2026', title: 'Vyhláška FEL 13/2026 (předběžné zápisy LS)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/2613.html' },
  { prefix: 'Vyhl. FEL 14/2026', title: 'Vyhláška FEL 14/2026 (přihláška k SZZ)', url: 'https://intranet.fel.cvut.cz/cz/education/announce/2614.html' },
  { prefix: 'Časový plán FEL', title: 'Časový plán FEL 2026/27', url: 'https://intranet.fel.cvut.cz/cz/education/harmonogram2627.html' },
  { prefix: 'Statut ČVUT', title: 'Statut ČVUT', url: 'https://www.cvut.cz/sites/default/files/content/74c76d2e-7f4d-4cb1-ac28-b0765c7f88f2/cs/20261014-statut-cvut-v-praze-xv-uplne-zneni-ucinnost-od-01102026.pdf' },
  { prefix: 'Poplatky ČVUT', title: 'Poplatky ČVUT 2026/27', url: 'https://www.cvut.cz/sites/default/files/content/d1dc93cd-5894-4521-b799-c7e715d3c59e/cs/20260304-poplatky-spojene-se-studiem-pro-rok-20262027.pdf' },
  { prefix: 'Plán BIO 2018', title: 'Studijní plán BIO 2018', url: 'https://bilakniha.cvut.cz/cs/stplan30018325.html' },
] as const

/** The two documents named in the header's sources line. */
export const MAIN_SOURCES = [RULE_DOCUMENTS[0], RULE_DOCUMENTS[1]]

/** Link for a citation like "SZŘ čl. 14 odst. 5", or null when the document is unknown. */
export function citationUrl(cite: string): string | null {
  const c = cite.trim()
  return RULE_DOCUMENTS.find(d => c.startsWith(d.prefix))?.url ?? null
}

export interface RuleCheck {
  tone: 'ok' | 'warn' | 'info'
  text: string
  cites: string[]
}

export interface PinnedRules {
  headline: string
  checks: RuleCheck[]
}

/**
 * The rule situation of the active plan: credits per academic year against the 40-credit
 * minimum and its exceptions (yearChecks in insights.ts), and each future semester against the
 * 20–40 credits FEL lets you enrol. Wording and citations follow server/knowledge/rules.ts.
 */
export function pinnedRules(s: StudyState): PinnedRules {
  const target = s.settings.targetCredits
  const checks: RuleCheck[] = []
  const years = yearChecks(s)
  for (const y of years) {
    if (!y.credits) continue
    const head = `Rok ${y.year}: ${y.credits} kr. získaných a plánovaných.`
    if (y.credits >= YEAR_MINIMUM) checks.push({ tone: 'ok', text: `${head} Minimum za rok je ${YEAR_MINIMUM} kr.`, cites: ['SZŘ čl. 14 odst. 4'] })
    else if (y.finalStretch) checks.push({ tone: 'info', text: `${head} Zbývá ti jen bakalářka a předměty do 30 kr., takže pro postup stačí 2/3 kreditů zapsaných v tom roce.`, cites: ['Vyhl. FEL 4/2016 bod 2'] })
    else if (y.remainingAtStart < YEAR_MINIMUM) checks.push({ tone: 'info', text: `${head} Do ${target} kr. ti na začátku roku chybí ${y.remainingAtStart}, méně než 40: děkan pak může stanovit jiný počet kreditů. Automatické to není, ověř si to na studijním.`, cites: ['SZŘ čl. 14 odst. 5'] })
    else checks.push({ tone: 'warn', text: `${head} Za akademický rok musíš získat aspoň ${YEAR_MINIMUM} kr., jinak studium končí.`, cites: ['SZŘ čl. 14 odst. 4', 'SZŘ čl. 14 odst. 7'] })
  }

  const lastUsed = [...SEMESTERS].reverse().find(sem => plannedCourses(s, sem.id).length)?.id
  const missing = progress(s).missing
  for (const sem of SEMESTERS) {
    if (sem.id === CURRENT_SEMESTER || !lastUsed || sem.id > lastUsed) continue
    const n = sum(plannedCourses(s, sem.id))
    if (n > SEMESTER_MAXIMUM) checks.push({ tone: 'warn', text: `${sem.name}: v plánu ${n} kr., zapsat jde nejvýš ${SEMESTER_MAXIMUM}.`, cites: ['SD FEL 2026/04 čl. 2.1.4', 'Vyhl. FEL 13/2026'] })
    else if (n < SEMESTER_MINIMUM && sem.id === lastUsed && missing === 0) checks.push({ tone: 'info', text: `${sem.name}: ${n} kr. Méně než 20 jde, když ti zbývá jen bakalářka a předměty vypsané v tom semestru, dohromady nejvýš 30 kr.`, cites: ['SD FEL 2026/04 čl. 2.1.2'] })
    else if (n < SEMESTER_MINIMUM) checks.push({ tone: 'warn', text: `${sem.name}: v plánu ${n} kr. Zapsat musíš aspoň ${SEMESTER_MINIMUM} kr. a povinný předmět, pokud nějaký zbývá.`, cites: ['SD FEL 2026/04 čl. 2.1.2'] })
  }

  const current = years.find(y => y.semesters.includes(CURRENT_SEMESTER))
  const headline = `za rok potřebuješ získat ${YEAR_MINIMUM} kr., za semestr zapsat ${SEMESTER_MINIMUM} až ${SEMESTER_MAXIMUM} kr.${current ? ` Tvůj rok ${current.year} má zatím ${current.credits} kr.` : ''}`
  return { headline, checks }
}

// ---- Conversation store -------------------------------------------------------------------

export type MessagePart = { type: 'text'; text: string } | { type: 'suggestions'; set: SuggestionSet }

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  parts: MessagePart[]
  /** Files the student attached; the bytes are kept apart, in advisorFiles.ts. */
  attachments?: AttachmentMeta[]
  replies?: string[]
  /** stopped: the user pressed Stop; interrupted: the page reloaded or the server went away mid-answer. */
  status?: 'streaming' | 'done' | 'error' | 'stopped' | 'interrupted'
  error?: string
  errorCode?: string
  createdAt: string
}

export interface AdvisorProfile {
  likes: string[]
  dislikes: string[]
  selfStudyHours: number | null
  notes: string[]
}

export interface AdvisorStore {
  version: 1
  messages: ChatMessage[]
  summary: { text: string; throughId: string } | null
  profile: AdvisorProfile
  /** Access code for a deployment that sets ADVISOR_ACCESS_TOKEN. Not part of StudyState. */
  accessToken: string
  /**
   * The user chose to send the advisor to `npm run dev` on this computer (LOCAL_API in
   * lib/api.ts), which answers through their Claude Code, instead of this deployment's /api.
   */
  local: boolean
  /** The user has opened the guide to running the advisor on their own computer (no "new" dot). */
  guideSeen: boolean
}

export const emptyProfile = (): AdvisorProfile => ({ likes: [], dislikes: [], selfStudyHours: null, notes: [] })
export const emptyStore = (): AdvisorStore => ({ version: 1, messages: [], summary: null, profile: emptyProfile(), accessToken: '', local: false, guideSeen: false })

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.filter((x): x is string => isStr(x, maxLen) && !!x.trim()).slice(0, maxItems) : []

/** Reads the stored conversation; anything malformed is dropped rather than trusted. */
export function parseStore(raw: string | null): AdvisorStore {
  if (!raw) return emptyStore()
  try {
    const v = JSON.parse(raw) as Partial<AdvisorStore>
    if (!v || v.version !== 1) return emptyStore()
    const messages = (Array.isArray(v.messages) ? v.messages : []).filter(isMessage).slice(-MAX_STORED_MESSAGES)
    const summary = v.summary && isStr(v.summary.text, 8000) && isStr(v.summary.throughId, 100) ? { text: v.summary.text, throughId: v.summary.throughId } : null
    const p = (v.profile || {}) as Partial<AdvisorProfile>
    const hours = typeof p.selfStudyHours === 'number' && Number.isFinite(p.selfStudyHours) && p.selfStudyHours >= 0 && p.selfStudyHours <= 80 ? p.selfStudyHours : null
    return {
      version: 1,
      // A reply still streaming when the page went away (reload, closed tab, dev server restart)
      // did not finish; it is marked so the chat can say so and offer to ask again.
      messages: messages.map(m => withAttachments(m.status === 'streaming' ? { ...m, status: 'interrupted' as const } : m)),
      summary,
      profile: { likes: strList(p.likes, 12, 80), dislikes: strList(p.dislikes, 12, 80), selfStudyHours: hours, notes: strList(p.notes, 12, 160) },
      accessToken: isStr(v.accessToken, 200) ? v.accessToken : '',
      local: v.local === true,
      guideSeen: v.guideSeen === true,
    }
  } catch {
    return emptyStore()
  }
}

/** Keeps only well-formed attachment records, and only on the student's messages. */
function withAttachments(m: ChatMessage): ChatMessage {
  const { attachments, ...rest } = m
  if (m.role !== 'user' || !Array.isArray(attachments)) return rest
  const valid = attachments.filter(a => !!a && isStr(a.id, 100) && isStr(a.name, 200) && isAttachmentType(a.mediaType)
    && typeof a.size === 'number' && Number.isFinite(a.size) && a.size >= 0).slice(0, MAX_ATTACHMENTS)
    .map(a => ({ id: a.id, name: cleanName(a.name), mediaType: a.mediaType, size: a.size }))
  return valid.length ? { ...rest, attachments: valid } : rest
}

/** Every attachment id the conversation still refers to. */
export function attachmentIds(store: AdvisorStore): string[] {
  return store.messages.flatMap(m => (m.attachments ?? []).map(a => a.id))
}

function isMessage(m: unknown): m is ChatMessage {
  const v = m as ChatMessage
  return !!v && isStr(v.id, 100) && (v.role === 'user' || v.role === 'assistant') && Array.isArray(v.parts) && isStr(v.createdAt, 40)
    && v.parts.every(p => (p?.type === 'text' && typeof p.text === 'string') || (p?.type === 'suggestions' && !!p.set && Array.isArray(p.set.items)))
}

export function serializeStore(store: AdvisorStore): string {
  return JSON.stringify({ ...store, messages: store.messages.slice(-MAX_STORED_MESSAGES) })
}

export function mergeProfile(profile: AdvisorProfile, memory: Extract<AdvisorEvent, { type: 'memory' }>): AdvisorProfile {
  const add = (list: string[], items: string[] | undefined, max: number) => {
    const next = [...list]
    for (const item of items ?? []) {
      const clean = item.trim().slice(0, 80)
      if (clean && !next.some(x => x.toLowerCase() === clean.toLowerCase())) next.push(clean)
    }
    return next.slice(-max)
  }
  const hours = memory.selfStudyHours
  return {
    likes: add(profile.likes, memory.likes, 12),
    dislikes: add(profile.dislikes, memory.dislikes, 12),
    selfStudyHours: typeof hours === 'number' && Number.isFinite(hours) && hours >= 0 && hours <= 80 ? hours : hours === null ? null : profile.selfStudyHours,
    notes: memory.note ? [...profile.notes.filter(n => n !== memory.note), memory.note.trim().slice(0, 160)].slice(-12) : profile.notes,
  }
}

/** Applies one stream event to the reply being built. Status, memory and summary are view state. */
export function applyEvent(message: ChatMessage, event: AdvisorEvent): ChatMessage {
  switch (event.type) {
    case 'text': {
      const parts = [...message.parts]
      const last = parts[parts.length - 1]
      if (last?.type === 'text') parts[parts.length - 1] = { type: 'text', text: last.text + event.text }
      else parts.push({ type: 'text', text: event.text.replace(/^\s+/, '') })
      return { ...message, parts }
    }
    case 'suggestions':
      return { ...message, parts: [...message.parts, { type: 'suggestions', set: event.set }] }
    case 'replies':
      return { ...message, replies: event.options }
    case 'error':
      return { ...message, status: 'error', error: event.error, errorCode: event.code }
    case 'done':
      return message.status === 'error' ? message : { ...message, status: 'done' }
    default:
      return message
  }
}

const suggestionsAsText = (set: SuggestionSet) =>
  `[Karty s návrhy pro ${semesterLabel(set.semester)}: ${set.items.map(i => `${i.code} ${i.name} (odhad ${DIFFICULTY_LABEL[i.difficulty]})`).join('; ')}]`

/** The text of a message as the model sees it in later turns. */
export function messageText(m: ChatMessage): string {
  return m.parts.map(p => (p.type === 'text' ? p.text : suggestionsAsText(p.set))).join('\n\n').trim()
}

type Turn = { role: ApiTurn['role']; content: string; id: string; files: AttachmentMeta[] }

/** Turns usable as history: failed replies are skipped and same-role neighbours merged. */
function turns(messages: ChatMessage[]): Turn[] {
  const result: Turn[] = []
  for (const m of messages) {
    if (m.role === 'assistant' && (m.status === 'error' || m.status === 'streaming' || m.status === 'interrupted')) continue
    const content = messageText(m).slice(0, MAX_MESSAGE_CHARS)
    const files = m.role === 'user' ? m.attachments ?? [] : []
    if (!content && !files.length) continue
    const last = result[result.length - 1]
    if (last && last.role === m.role) {
      last.content = [last.content, content].filter(Boolean).join('\n\n').slice(-MAX_MESSAGE_CHARS)
      last.files = [...last.files, ...files]
      last.id = m.id
    } else result.push({ role: m.role, content, id: m.id, files })
  }
  return result
}

const quoted = (files: AttachmentMeta[]) => files.map(f => `„${f.name}“`).join(', ')

/** A turn's text with a bracketed note added, kept within the message limit. */
function withNote(content: string, note: string): string {
  return content ? `${content.slice(0, MAX_MESSAGE_CHARS - note.length - 2)}\n\n${note}` : note
}

/**
 * The recent turns as sent: attachments go with the newest turns first while the request's file
 * budget lasts. A file whose bytes are gone (another browser, storage cleared) or that no longer
 * fits is replaced by a note, so the model knows it existed.
 */
function sendable(recent: Turn[], files: ReadonlyMap<string, string>): ApiTurn[] {
  let bytes = MAX_REQUEST_ATTACHMENT_BYTES
  let count = MAX_REQUEST_ATTACHMENTS
  const plan = new Map<Turn, { sent: WireAttachment[]; gone: AttachmentMeta[]; left: AttachmentMeta[] }>()
  for (const turn of [...recent].reverse()) {
    const p = { sent: [] as WireAttachment[], gone: [] as AttachmentMeta[], left: [] as AttachmentMeta[] }
    for (const f of turn.files) {
      const data = files.get(f.id)
      if (!data) p.gone.push(f)
      else if (f.size > bytes || count <= 0) p.left.push(f)
      else {
        bytes -= f.size
        count--
        p.sent.push({ name: f.name, mediaType: f.mediaType, data })
      }
    }
    plan.set(turn, p)
  }
  return recent.map(turn => {
    const p = plan.get(turn)!
    const notes = [
      p.gone.length ? `[Přílohy ${quoted(p.gone)} už v tomhle prohlížeči nejsou, Poradce je nevidí.]` : '',
      p.left.length ? `[Přílohy ${quoted(p.left)} se do téhle zprávy už nevešly, Poradce je nevidí.]` : '',
    ].filter(Boolean).join(' ')
    const content = notes ? withNote(turn.content, notes) : turn.content
    return p.sent.length ? { role: turn.role, content, attachments: p.sent } : { role: turn.role, content }
  })
}

/** Older turns go to the summary as text; their attachments only by name. */
const asText = (turn: Turn): ApiTurn => ({
  role: turn.role,
  content: turn.files.length ? withNote(turn.content, `[Přílohy: ${quoted(turn.files)}]`) : turn.content,
})

/**
 * The request for the conversation as it stands (the new user message already appended).
 * Sends the last KEEP_RECENT turns verbatim; turns older than that and not yet covered by
 * the summary are sent for summarising once there are at least SUMMARY_BATCH of them.
 * `files` maps attachment ids to their base64 bytes.
 */
export function buildRequest(store: AdvisorStore, context: StudentContext, files: ReadonlyMap<string, string> = new Map()): AdvisorRequest {
  const all = turns(store.messages)
  const coveredUpTo = store.summary ? all.findIndex(t => t.id === store.summary!.throughId) : -1
  // If the summary points at a message that no longer exists, start over.
  const summary = store.summary && coveredUpTo >= 0 ? store.summary.text : null
  const unsummarised = all.slice(coveredUpTo + 1)
  let start = Math.max(0, unsummarised.length - KEEP_RECENT)
  let older = unsummarised.slice(0, start)
  if (older.length && older.length < SUMMARY_BATCH) {
    start = 0
    older = []
  }
  let recent = unsummarised.slice(start)
  while (recent.length && recent[0].role !== 'user') {
    older = [...older, recent[0]]
    recent = recent.slice(1)
  }
  const request: AdvisorRequest = { messages: sendable(recent, files), context, summary }
  if (older.length) request.summarize = { previous: summary, messages: older.map(asText), throughId: older[older.length - 1].id }
  return request
}

/** Splits streamed NDJSON into events; returns the unfinished tail to prepend to the next chunk. */
export function parseNdjson(buffer: string): { events: AdvisorEvent[]; rest: string } {
  const lines = buffer.split('\n')
  const rest = lines.pop() ?? ''
  const events: AdvisorEvent[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    try {
      const value = JSON.parse(line) as AdvisorEvent
      if (value && typeof value.type === 'string') events.push(value)
    } catch {
      // A malformed line is skipped; the stream goes on.
    }
  }
  return { events, rest }
}

// ---- Rich text --------------------------------------------------------------------------

export type Inline = { type: 'text' | 'bold' | 'cite'; text: string }
export type Block = { type: 'p'; lines: Inline[][] } | { type: 'ul' | 'ol'; items: Inline[][] }

/** Inline marks the system prompt allows: **bold** and [[citation]]. */
export function parseInline(text: string): Inline[] {
  const result: Inline[] = []
  const re = /\[\[([^\]\n]{1,120})\]\]|\*\*([^*\n]+)\*\*/g
  let at = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > at) result.push({ type: 'text', text: text.slice(at, m.index) })
    result.push(m[1] !== undefined ? { type: 'cite', text: m[1].trim() } : { type: 'bold', text: m[2] })
    at = m.index! + m[0].length
  }
  if (at < text.length) result.push({ type: 'text', text: text.slice(at) })
  return result
}

/** Paragraphs and simple lists; anything else stays plain text. */
export function parseRich(text: string): Block[] {
  const blocks: Block[] = []
  for (const chunk of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = chunk.split('\n').filter(l => l.trim())
    let para: Inline[][] = []
    let list: { type: 'ul' | 'ol'; items: Inline[][] } | null = null
    const flushPara = () => { if (para.length) blocks.push({ type: 'p', lines: para }); para = [] }
    const flushList = () => { if (list) blocks.push(list); list = null }
    for (const line of lines) {
      const bullet = line.match(/^\s*[-•*]\s+(.*)$/)
      const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/)
      const item = bullet?.[1] ?? numbered?.[1]
      if (item !== undefined) {
        const type = bullet ? 'ul' : 'ol'
        flushPara()
        if (list && list.type !== type) flushList()
        if (!list) list = { type, items: [] }
        list.items.push(parseInline(item))
      } else {
        flushList()
        para.push(parseInline(line.replace(/^#+\s+/, '')))
      }
    }
    flushPara()
    flushList()
  }
  return blocks
}
