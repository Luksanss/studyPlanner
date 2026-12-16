// Pure helpers for the settings page, first-run onboarding and the import dialog: settings
// validation for autosave, masking of the personal calendar links, and the per-semester
// summary of an import preview. Nothing here touches storage.

import { earnedCredits, isPassed, semesterLabel, type StudyState } from './model.ts'
import { mergeImport, previewCredits, type ImportPreview } from './imports.ts'
import { CURRENT_SEMESTER } from './insights.ts'

export type Settings = StudyState['settings']

/** The settings the user edits as text; the rest (target credits, programme) are not typed. */
export type SettingsField = 'name' | 'workHours' | 'weekBudget' | 'lessonMinutes'
export type SettingsDraft = Record<SettingsField, string>
export type SettingsErrors = Partial<Record<SettingsField, string>>

export const SETTINGS_FIELDS: SettingsField[] = ['name', 'workHours', 'weekBudget', 'lessonMinutes']

/** 22.5 → "22,5"; null → "" (an unset limit stays empty, never 0). */
export function formatNumber(value: number | null) {
  return value === null ? '' : String(value).replace('.', ',')
}

/** "22,5" or "22.5" → 22.5; "-5" → -5 (the fields report the range); "" → null; anything else → NaN. */
export function parseNumber(text: string) {
  const value = text.trim()
  if (!value) return null
  if (!/^-?\d+([.,]\d+)?$/.test(value)) return NaN
  return Number(value.replace(',', '.'))
}

export function settingsDraft(settings: Settings): SettingsDraft {
  return {
    name: settings.name,
    workHours: formatNumber(settings.workHours),
    weekBudget: formatNumber(settings.weekBudget),
    lessonMinutes: formatNumber(settings.lessonMinutes),
  }
}

type Checked<T> = { value: T; error?: undefined } | { value?: undefined; error: string }

export function checkName(text: string): Checked<string> {
  const name = text.trim()
  if (!name) return { error: 'Vyplň jméno.' }
  if (name.length > 60) return { error: 'Jméno může mít nejvýš 60 znaků.' }
  return { value: name }
}

function checkWorkHours(text: string): Checked<number> {
  const n = parseNumber(text)
  if (n === null) return { error: 'Vyplň hodiny práce, klidně 0.' }
  if (Number.isNaN(n)) return { error: 'Zadej číslo, třeba 20.' }
  if (n < 0 || n > 100) return { error: 'Zadej 0 až 100 hodin.' }
  return { value: n }
}

function checkWeekBudget(text: string): Checked<number | null> {
  const n = parseNumber(text)
  if (n === null) return { value: null }
  if (Number.isNaN(n)) return { error: 'Zadej číslo, nebo pole nech prázdné.' }
  if (n < 1 || n > 168) return { error: 'Zadej 1 až 168 hodin, nebo pole nech prázdné.' }
  return { value: n }
}

function checkLessonMinutes(text: string): Checked<number> {
  const n = parseNumber(text)
  if (n === null) return { error: 'Vyplň délku hodiny.' }
  if (!Number.isInteger(n)) return { error: 'Zadej celé číslo minut, třeba 45.' }
  if (n < 1 || n > 120) return { error: 'Zadej 1 až 120 minut.' }
  return { value: n }
}

/**
 * Applies the typed fields onto the saved settings. Valid fields replace the saved value,
 * invalid ones keep it and report an error, so one bad field never blocks the others.
 */
export function applySettingsDraft(base: Settings, draft: SettingsDraft): { settings: Settings; errors: SettingsErrors } {
  const errors: SettingsErrors = {}
  const settings = { ...base }
  const name = checkName(draft.name)
  if (name.error !== undefined) errors.name = name.error
  else settings.name = name.value
  const work = checkWorkHours(draft.workHours)
  if (work.error !== undefined) errors.workHours = work.error
  else settings.workHours = work.value
  const budget = checkWeekBudget(draft.weekBudget)
  if (budget.error !== undefined) errors.weekBudget = budget.error
  // The limit is work + school, so one below the work hours would put every semester over it.
  else if (budget.value !== null && budget.value < settings.workHours) errors.weekBudget = `Limit je práce + škola, zadej aspoň ${formatNumber(settings.workHours)} h.`
  else settings.weekBudget = budget.value
  const lesson = checkLessonMinutes(draft.lessonMinutes)
  if (lesson.error !== undefined) errors.lessonMinutes = lesson.error
  else settings.lessonMinutes = lesson.value
  return { settings, errors }
}

export function sameSettings(a: Settings, b: Settings) {
  return (Object.keys(a) as (keyof Settings)[]).every(k => a[k] === b[k])
}

const DOTS = '••••••••'

/**
 * A saved calendar link as shown while the field is not focused. The links carry personal
 * tokens, so only the host and a plain last path segment stay readable; the query and any
 * token-like segment end up as dots.
 */
export function maskFeedUrl(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return DOTS
  }
  const segments = url.pathname.split('/').filter(Boolean)
  const last = segments.at(-1) ?? ''
  const plain = /^[a-z_.-]{1,24}$/i.test(last)
  const head = `${url.protocol}//${url.host}/`
  if (!segments.length) return head + DOTS
  const prefix = segments.length > 1 ? '…/' : ''
  if (!plain) return `${head}${prefix}${DOTS}`
  return `${head}${prefix}${last}${url.search ? '?' : '/'}${DOTS}`
}

export interface PreviewSemester {
  id: string
  label: string
  /** Enrollments in the semester. */
  courses: number
  /** Credits of the courses passed in that semester. */
  earned: number
  /** Credits of everything enrolled in that semester. */
  enrolled: number
  /** The running or a pre-enrolled future semester with no results yet: shows what is enrolled, not "0 / N". */
  pending: boolean
}

export function previewSemesters(preview: Pick<ImportPreview, 'enrollments'>, current = CURRENT_SEMESTER): PreviewSemester[] {
  const rows = new Map<string, PreviewSemester>()
  const withResult = new Set<string>()
  for (const e of preview.enrollments) {
    const row = rows.get(e.semester) ?? { id: e.semester, label: semesterLabel(e.semester), courses: 0, earned: 0, enrolled: 0, pending: false }
    row.courses += 1
    row.enrolled += e.credits
    if (isPassed(e)) row.earned += e.credits
    if (e.grade || e.assessment) withResult.add(e.semester)
    rows.set(e.semester, row)
  }
  return [...rows.values()]
    .map(row => ({ ...row, pending: row.id >= current && !withResult.has(row.id) }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function semesterCreditsText(row: PreviewSemester) {
  return row.pending ? `zapsáno ${row.enrolled}` : `${row.earned} / ${row.enrolled}`
}

export function previewStats(preview: ImportPreview) {
  const official = preview.official ?? preview.backup?.official
  return {
    credits: previewCredits(preview),
    enrollments: preview.enrollments.length,
    weightedAverage: official?.weightedAverage ?? null,
    average: official?.average ?? null,
  }
}

/** The transcript had no credit total, so the import could not be checked against KOS. */
export const uncheckedCredits = (preview: ImportPreview) =>
  preview.kind === 'results' && (preview.official?.credits ?? null) === null

export type ImportMode = 'pdf' | 'backup'

/** Which file the upload area accepts in each mode; '' when the file name fits. */
export function importFileProblem(fileName: string, mode: ImportMode) {
  const pdf = /\.pdf$/i.test(fileName)
  const json = /\.json$/i.test(fileName)
  if (mode === 'pdf') {
    if (pdf) return ''
    return json ? 'Tohle je JSON záloha. Obnovíš ji přes „Mám zálohu (JSON) – obnovit“.' : 'Nahraj PDF výpis z KOSu.'
  }
  if (json) return ''
  return pdf ? 'Tohle je PDF. Výpis z KOSu nahraješ přes „Nahrát výpis z KOSu (PDF)“.' : 'Vyber JSON zálohu ze Semesteru.'
}

/**
 * The merged import, refused when it would leave no study results: the app would drop back to
 * onboarding and a backup restore would have replaced everything with nothing to undo it.
 */
export function mergeWithResults(state: StudyState, preview: ImportPreview): StudyState {
  const next = mergeImport(state, preview)
  if (!next.enrollments.length) {
    throw new Error(preview.kind === 'backup'
      ? 'Tahle záloha neobsahuje žádné studijní výsledky, takže ji neobnovím. Vyber zálohu s výsledky, nebo nahraj výpis z KOSu.'
      : preview.kind === 'legacy'
        ? 'V tomhle souboru nejsou studijní výsledky. Nejdřív nahraj výpis z KOSu.'
        : 'Ve výpisu nejsou žádné výsledky.')
  }
  return next
}

/** The study onboarding finishes with: the merged import, which must contain results, under the typed name. */
export function onboardingResult(state: StudyState, preview: ImportPreview, name: string): StudyState {
  const next = mergeWithResults(state, preview)
  const typed = name.trim()
  return typed ? { ...next, settings: { ...next.settings, name: typed } } : next
}

/** What the app holds now, to compare with a new transcript before replacing it. */
export function currentHistory(state: StudyState) {
  return { credits: earnedCredits(state), enrollments: state.enrollments.length }
}
