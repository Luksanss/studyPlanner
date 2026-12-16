import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment } from '../src/lib/model.ts'
import { parseJsonImport, type ImportPreview } from '../src/lib/imports.ts'
import {
  applySettingsDraft, formatNumber, importFileProblem, maskFeedUrl, mergeWithResults, onboardingResult, parseNumber,
  previewSemesters, previewStats, sameSettings, semesterCreditsText, settingsDraft, uncheckedCredits,
} from '../src/lib/settings.ts'

// Synthetic data only: no real transcript, tokens or people.
function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z'): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date: grade ? '30. 1. 2025' : '', teacher: '', source: 'synthetic test' }
}

function transcript(credits: number | null = 13): ImportPreview {
  const enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7),
    enrollment('B0B01MA1A', 'B241', 'D', 6),
    enrollment('B0B01STP', 'B252', 'F', 5),
    enrollment('B2B31ZEOA', 'B242', 'F', 5),
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''),
  ]
  const known = initialState().courses
  return {
    kind: 'results',
    courses: known.filter(c => enrollments.some(e => e.code === c.code)),
    enrollments,
    official: { credits, average: 2.5, weightedAverage: 2.46, importedAt: '2026-12-12T10:00:00.000Z', source: 'synthetic' },
    notes: [],
    source: 'synthetic',
  }
}

test('Numbers: Czech decimal comma both ways, empty is null, junk is NaN', () => {
  assert.equal(parseNumber('22,5'), 22.5)
  assert.equal(parseNumber(' 20 '), 20)
  assert.equal(parseNumber(''), null)
  assert.ok(Number.isNaN(parseNumber('2e1')))
  assert.equal(parseNumber('-3'), -3, 'a negative is still a number; the fields report the range')
  assert.equal(formatNumber(22.5), '22,5')
  assert.equal(formatNumber(null), '')
})

test('Settings draft: valid fields save, an empty limit means "not set", never 0', () => {
  const base = initialState().settings
  const draft = { ...settingsDraft(base), name: '  Testovací student ', workHours: '22,5', weekBudget: '' }
  const { settings, errors } = applySettingsDraft({ ...base, weekBudget: 60 }, draft)
  assert.deepEqual(errors, {})
  assert.equal(settings.name, 'Testovací student')
  assert.equal(settings.workHours, 22.5)
  assert.equal(settings.weekBudget, null)
  assert.equal(settings.targetCredits, base.targetCredits, 'fields the page does not edit are kept')
  assert.equal(settingsDraft({ ...base, weekBudget: null }).weekBudget, '')
})

test('Settings draft: an invalid field keeps its saved value and reports, the others still save', () => {
  const base = { ...initialState().settings, name: 'Uložené jméno' }
  const { settings, errors } = applySettingsDraft(base, { name: ' ', workHours: '25', weekBudget: '0', lessonMinutes: '45,5' })
  assert.equal(settings.name, 'Uložené jméno')
  assert.equal(settings.workHours, 25)
  assert.equal(settings.weekBudget, base.weekBudget)
  assert.equal(settings.lessonMinutes, base.lessonMinutes)
  assert.deepEqual(Object.keys(errors).sort(), ['lessonMinutes', 'name', 'weekBudget'])
  assert.match(applySettingsDraft(base, { ...settingsDraft(base), name: 'x'.repeat(61) }).errors.name ?? '', /60/)
  assert.match(applySettingsDraft(base, { ...settingsDraft(base), workHours: '' }).errors.workHours ?? '', /klidně 0/)
  assert.match(applySettingsDraft(base, { ...settingsDraft(base), weekBudget: '200' }).errors.weekBudget ?? '', /prázdné/)
})

test('Settings draft: negative, zero and too-low values get a range message, not "Zadej číslo"', () => {
  const base = { ...initialState().settings, workHours: 20, weekBudget: 50 }
  const errors = (patch: Partial<Record<'workHours' | 'weekBudget' | 'lessonMinutes', string>>) =>
    applySettingsDraft(base, { ...settingsDraft(base), ...patch }).errors
  assert.equal(errors({ workHours: '-5' }).workHours, 'Zadej 0 až 100 hodin.')
  assert.equal(errors({ weekBudget: '-5' }).weekBudget, 'Zadej 1 až 168 hodin, nebo pole nech prázdné.')
  assert.equal(errors({ weekBudget: '0' }).weekBudget, 'Zadej 1 až 168 hodin, nebo pole nech prázdné.')
  assert.equal(errors({ lessonMinutes: '-45' }).lessonMinutes, 'Zadej 1 až 120 minut.')
  // The limit is work + school, so below the work hours every semester would be "over".
  const low = applySettingsDraft(base, { ...settingsDraft(base), weekBudget: '15' })
  assert.equal(low.errors.weekBudget, 'Limit je práce + škola, zadej aspoň 20 h.')
  assert.equal(low.settings.weekBudget, 50, 'the saved limit stays')
  assert.equal(errors({ workHours: '22,5', weekBudget: '22' }).weekBudget, 'Limit je práce + škola, zadej aspoň 22,5 h.', 'compared with the work hours being typed')
  assert.deepEqual(errors({ weekBudget: '20' }), {}, 'equal to the work hours is allowed')
  assert.deepEqual(errors({ workHours: 'x', weekBudget: '30' }), { workHours: 'Zadej číslo, třeba 20.' }, 'an invalid work field compares with the saved hours')
})

test('Settings comparison sees every field', () => {
  const base = initialState().settings
  assert.ok(sameSettings(base, { ...base }))
  assert.ok(!sameSettings(base, { ...base, confirmedProgramme: !base.confirmedProgramme }))
  assert.ok(!sameSettings(base, { ...base, weekBudget: 40 }))
})

test('Masked calendar links never show the token', () => {
  const hub = 'https://hub.fel.cvut.cz/security-gateway/api/timetable/my?token=Zx81kQ0pLm2Y'
  const moodle = 'https://moodle.fel.cvut.cz/calendar/export_execute.php?userid=4242&authtoken=9f8e7d6c5b4a&preset_what=all'
  const inPath = 'https://hub.fel.cvut.cz/security-gateway/api/timetable/ical/Zx81kQ0pLm2Y'
  assert.equal(maskFeedUrl(hub), 'https://hub.fel.cvut.cz/…/my?••••••••')
  assert.equal(maskFeedUrl(moodle), 'https://moodle.fel.cvut.cz/…/export_execute.php?••••••••')
  assert.equal(maskFeedUrl(inPath), 'https://hub.fel.cvut.cz/…/••••••••')
  assert.equal(maskFeedUrl('https://example.test/rozvrh/ical'), 'https://example.test/…/ical/••••••••')
  assert.equal(maskFeedUrl('not a url Zx81kQ0pLm2Y'), '••••••••')
  for (const url of [hub, moodle, inPath]) {
    const masked = maskFeedUrl(url)
    assert.ok(masked.endsWith('••••••••'))
    assert.ok(!/Zx81kQ0pLm2Y|9f8e7d6c5b4a|4242/.test(masked))
  }
})

test('Preview semesters: earned of enrolled per semester, the running one shows what is enrolled', () => {
  const rows = previewSemesters(transcript())
  assert.deepEqual(rows.map(r => r.id), ['B241', 'B242', 'B252', 'B261'])
  assert.deepEqual(rows.map(r => r.label), ['Zima 2024/25', 'Léto 2024/25', 'Léto 2025/26', 'Zima 2026/27'])
  assert.deepEqual(rows.map(semesterCreditsText), ['13 / 13', '0 / 5', '0 / 5', 'zapsáno 3'])
  assert.equal(rows[0].courses, 2)
})

test('Preview semesters: a pre-enrolled future semester shows what is enrolled, not "0 / N"', () => {
  const p = transcript()
  p.enrollments = [...p.enrollments, enrollment('B0B01STP', 'B262', '', 5, 'Z,ZK', ''), enrollment('BBPROJ4', 'B262', '', 4, 'KZ', '')]
  const future = previewSemesters(p).find(r => r.id === 'B262')!
  assert.equal(future.pending, true)
  assert.equal(semesterCreditsText(future), 'zapsáno 9')
})

test('Preview semesters: once the running semester has results it shows them like the others', () => {
  const p = transcript()
  p.enrollments = [...p.enrollments, enrollment('BAB31AF1', 'B261', 'A', 4)]
  const current = previewSemesters(p).find(r => r.id === 'B261')!
  assert.equal(current.pending, false)
  assert.equal(semesterCreditsText(current), '4 / 7')
})

test('Preview stats come from the transcript, or from the backup it restores', () => {
  assert.deepEqual(previewStats(transcript()), { credits: 13, enrollments: 5, weightedAverage: 2.46, average: 2.5 })
  const s = initialState()
  s.enrollments = transcript().enrollments
  s.official = { credits: 13, average: 2.5, weightedAverage: 2.46, importedAt: null, source: 'synthetic' }
  const backup = parseJsonImport(JSON.stringify(s))
  assert.deepEqual(previewStats(backup), { credits: 13, enrollments: 5, weightedAverage: 2.46, average: 2.5 })
  assert.equal(uncheckedCredits(transcript()), false)
  assert.equal(uncheckedCredits(transcript(null)), true)
  assert.equal(uncheckedCredits(backup), false)
})

test('Upload modes accept only their own file type, with a pointer to the other one', () => {
  assert.equal(importFileProblem('vysledky.PDF', 'pdf'), '')
  assert.equal(importFileProblem('zaloha.json', 'backup'), '')
  assert.match(importFileProblem('zaloha.json', 'pdf'), /Mám zálohu/)
  assert.match(importFileProblem('vysledky.pdf', 'backup'), /PDF/)
  assert.match(importFileProblem('foto.png', 'pdf'), /PDF výpis/)
})

test('Onboarding result: merged transcript under the typed name, plans kept', () => {
  const s = initialState()
  s.plans[0].placements = { BBAP20: 'B272' }
  const next = onboardingResult(s, transcript(), '  Testovací student ')
  assert.equal(next.settings.name, 'Testovací student')
  assert.equal(next.enrollments.length, 5)
  assert.deepEqual(next.plans[0].placements, { BBAP20: 'B272' }, 'an existing plan is never overwritten')
  const active = next.plans.find(p => p.id === next.activePlanId)!
  assert.equal(active.placements.BBAP20, 'B272', 'the new KOS variant carries the plan over')
  assert.equal(active.placements.BAB31GEN, 'B261', 'the running enrollment is placed in the current semester')
  assert.equal(s.enrollments.length, 0, 'the input state is not touched')
})

test('Onboarding result: a file without results cannot finish onboarding', () => {
  const legacy = parseJsonImport(JSON.stringify({ subjects: [{ name: 'STP', code: 'B0B01STP', credits: 5, type: 'P', semesterId: 2 }], semesterCount: 4 }))
  assert.throws(() => onboardingResult(initialState(), legacy, 'Test'), /studijní výsledky/)
  const empty = parseJsonImport(JSON.stringify(initialState()))
  assert.throws(() => onboardingResult(initialState(), empty, 'Test'), /studijní výsledky/)
})

test('Import dialog: a backup without results is refused, so the current study is not wiped', () => {
  const current = initialState()
  current.enrollments = transcript().enrollments
  current.official = { credits: 13, average: 2.5, weightedAverage: 2.46, importedAt: null, source: 'synthetic' }
  const before = JSON.stringify(current)
  const empty = parseJsonImport(JSON.stringify(initialState()))
  assert.throws(() => mergeWithResults(current, empty), /záloha neobsahuje žádné studijní výsledky/)
  assert.equal(JSON.stringify(current), before)
  const full = parseJsonImport(JSON.stringify(current))
  assert.equal(mergeWithResults(initialState(), full).enrollments.length, 5)
  const legacy = parseJsonImport(JSON.stringify({ subjects: [{ name: 'STP', code: 'B0B01STP', credits: 5, type: 'P', semesterId: 2 }], semesterCount: 4 }))
  assert.equal(mergeWithResults(current, legacy).enrollments.length, 5, 'a V1 plan merges into a study that has results')
  assert.throws(() => mergeWithResults(initialState(), legacy), /studijní výsledky/)
})
