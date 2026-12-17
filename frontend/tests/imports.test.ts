import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import { moveWarnings, type Enrollment, type StudyState } from '../src/lib/model.ts'
import { importPlanEffect, kosPlacements, mergeImport, parseJsonImport, type ImportPreview } from '../src/lib/imports.ts'

function enrollment(code: string, semester: string, grade: string, credits: number, assessment = grade ? 'Z' : ''): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion: 'Z,ZK', assessment, role: 'P', date: '', teacher: '', source: 'synthetic test' }
}

// A transcript as KOS prints it: history, the running semester and two pre-enrolled summer courses.
function transcript(): ImportPreview {
  return {
    kind: 'results',
    courses: [],
    enrollments: [
      enrollment('B0B01LAGA', 'B241', 'B', 7),
      enrollment('B0B01STP', 'B252', 'F', 5),
      enrollment('B0B33OPT', 'B261', '', 7),
      enrollment('BAB31GEN', 'B261', '', 3),
      enrollment('B0B01STP', 'B262', '', 5),
      enrollment('BBPROJ4', 'B262', '', 4),
    ],
    notes: [],
    source: 'synthetic test',
  }
}

test('KOS enrollments without a result in the planning semesters become placements', () => {
  assert.deepEqual(kosPlacements(transcript().enrollments), { B0B33OPT: 'B261', BAB31GEN: 'B261', B0B01STP: 'B262', BBPROJ4: 'B262' })
})

test('First import fills the empty plan in place', () => {
  const s = initialState()
  const merged = mergeImport(s, transcript())
  assert.equal(merged.plans.length, 1)
  assert.equal(merged.plans[0].placements.B0B01STP, 'B262', 'pre-enrolled summer course is in the plan')
  assert.equal(merged.plans[0].placements.BBPROJ4, 'B262')
  assert.equal(merged.plans[0].placements.B0B33OPT, 'B261')
})

test('A re-import never overwrites a shaped plan: a new active variant gets the KOS enrollments', () => {
  let s: StudyState = mergeImport(initialState(), { ...transcript(), enrollments: transcript().enrollments.filter(e => e.semester !== 'B262') })
  // The user plans STP for winter 2027/28 and adds ZUI to summer.
  s = { ...s, plans: [{ ...s.plans[0], placements: { ...s.plans[0].placements, B0B01STP: 'B271', B4B36ZUI: 'B262' } }] }
  const before = structuredClone(s.plans[0])
  const effect = importPlanEffect(s, transcript(), new Date(2026, 11, 12))
  assert.equal(effect.kind, 'variant')
  assert.equal(effect.kind === 'variant' && effect.name, 'Podle KOSu 12. 12. 2026')
  const merged = mergeImport(s, transcript())
  assert.equal(merged.plans.length, 2)
  assert.deepEqual(merged.plans[0], before, 'the old plan is untouched')
  const fresh = merged.plans.find(p => p.id === merged.activePlanId)!
  assert.notEqual(fresh.id, before.id)
  assert.equal(fresh.placements.B0B01STP, 'B262', 'KOS moves STP to where it is enrolled')
  assert.equal(fresh.placements.B4B36ZUI, 'B262', 'the rest of the user plan is carried over')
  assert.equal(fresh.placements.BBPROJ4, 'B262')
})

test('Importing the same transcript again changes nothing and adds no variant', () => {
  const once = mergeImport(initialState(), transcript())
  assert.equal(importPlanEffect(once, transcript()).kind, 'none')
  const twice = mergeImport(once, transcript())
  assert.equal(twice.plans.length, 1)
})

test('Variant names stay unique', () => {
  const s = mergeImport(initialState(), transcript())
  const shaped = { ...s, plans: [{ ...s.plans[0], name: 'Podle KOSu 12. 12. 2026', placements: { B0B01STP: 'B271' } }] }
  const effect = importPlanEffect(shaped, transcript(), new Date(2026, 11, 12))
  assert.equal(effect.kind === 'variant' && effect.name, 'Podle KOSu 12. 12. 2026 (2)')
})

// A V1 export (legacy/v1): hours and self-study default to 0, links to ''.
function v1(subjects: Record<string, unknown>[]) {
  return parseJsonImport(JSON.stringify({ subjects, semesterCount: 4 }))
}

test('A V1 plan never blanks what the study already has, and synced courses keep Bílá kniha facts', () => {
  const s = mergeImport(initialState(), transcript())
  s.courses = s.courses.map(c => c.code === 'B0B01STP'
    ? { ...c, selfStudy: 6, surveyLink: 'https://example.test/moje-anketa', season: 'winter', credits: 6, lectures: 3, syncedAt: '2026-12-12T10:00:00.000Z' }
    : c.code === 'B0B01DRN' ? { ...c, selfStudy: 3 } : c)
  const merged = mergeImport(s, v1([
    { name: 'STP', code: 'B0B01STP', credits: 5, type: 'P', season: 'both', lectures: 0, practices: 0, labs: 0, selfStudy: 0, kosLink: '', surveyLink: '', semesterId: 3 },
    { name: 'DRN', code: 'B0B01DRN', credits: 4, type: 'P', season: 'summer', lectures: 2, practices: 2, labs: 0, selfStudy: 0, kosLink: '', surveyLink: '', semesterId: 2 },
  ]))
  const stp = merged.courses.find(c => c.code === 'B0B01STP')!
  assert.deepEqual([stp.selfStudy, stp.surveyLink], [6, 'https://example.test/moje-anketa'], 'V1 zeros and blanks do not erase user fields')
  assert.deepEqual([stp.season, stp.credits, stp.lectures], ['winter', 6, 3], 'the synced catalogue facts stay')
  assert.ok(stp.kosLink, 'the KOS link is not blanked')
  assert.equal(merged.courses.find(c => c.code === 'B0B01DRN')!.selfStudy, 3)
  const manual = { ...s, courses: [...s.courses, { ...s.courses[0], code: 'X0TEST1', name: 'Vlastní předmět', role: 'PV' as const, group: 'electiveCore' as const, syncedAt: undefined }] }
  const own = mergeImport(manual, v1([{ name: 'Vlastní předmět', code: 'X0TEST1', credits: 4, type: 'PV', semesterId: 1 }])).courses.find(c => c.code === 'X0TEST1')!
  assert.equal(own.group, 'electiveCore', 'V1 has no groups, so its default "other" does not replace the one the user chose')
  const active = merged.plans.find(p => p.id === merged.activePlanId)!
  assert.deepEqual([active.placements.B0B01STP, active.placements.B0B01DRN], ['B271', 'B262'], 'the V1 placements still apply')
})

test('A course V1 left unplaced does not lose its place in the plan', () => {
  const s = mergeImport(initialState(), transcript())
  assert.equal(s.plans[0].placements.BBPROJ4, 'B262')
  const merged = mergeImport(s, v1([{ name: 'Projekt', code: 'BBPROJ4', credits: 4, type: 'P', semesterId: null }, { name: 'ZUI', code: 'B4B36ZUI', credits: 6, type: 'PV', semesterId: null }]))
  const active = merged.plans.find(p => p.id === merged.activePlanId)!
  assert.equal(active.placements.BBPROJ4, 'B262')
  assert.equal(active.placements.B4B36ZUI, null, 'a course with no place yet is still listed as unplaced')
})

test('A restored backup gets the same one-time migrations as stored data', () => {
  const old = initialState() as StudyState
  delete old.migrations
  old.settings.weekBudget = 60
  old.enrollments = transcript().enrollments.slice(0, 1)
  const restored = parseJsonImport(JSON.stringify(old)).backup!
  assert.equal(restored.settings.weekBudget, null, 'the unconfirmed 60 h default is cleared on restore, not only after a reload')
  assert.ok(restored.migrations?.includes('limit-unset'))
  const chosen = { ...restored, settings: { ...restored.settings, weekBudget: 60 } }
  assert.equal(parseJsonImport(JSON.stringify(chosen)).backup!.settings.weekBudget, 60, 'a 60 the user set later is kept')
})

test('Moving a course away from any semester KOS has it enrolled in warns, a failed enrollment does not', () => {
  const s = mergeImport(initialState(), transcript())
  assert.match(moveWarnings(s, 'B0B01STP', 'B271').join(' '), /v KOSu zapsaný na Léto 2026\/27/, 'pre-enrolled summer course')
  assert.match(moveWarnings(s, 'BAB31GEN', null).join(' '), /v KOSu zapsaný na Zimu 2026\/27/, 'back to the pool')
  assert.doesNotMatch(moveWarnings(s, 'B0B01STP', 'B262').join(' '), /v KOSu zapsaný/, 'staying where KOS has it')
  s.enrollments = s.enrollments.map(e => e.code === 'BAB31GEN' ? { ...e, grade: 'F', assessment: 'Z' } : e)
  assert.doesNotMatch(moveWarnings(s, 'BAB31GEN', 'B262').join(' '), /v KOSu zapsaný/, 'a failed course is moved to be repeated')
})

test('A transcript does not overwrite the catalogue name and credits of a synced course', () => {
  const s = mergeImport(initialState(), transcript())
  s.courses = s.courses.map(c => c.code === 'B0B01STP' ? { ...c, name: 'Statistika a pravděpodobnost', credits: 6, syncedAt: '2026-12-12T10:00:00.000Z' } : c)
  const stp = s.courses.find(c => c.code === 'B0B01STP')!
  const drn = s.courses.find(c => c.code === 'B0B01DRN')!
  // The transcript prints the credits and the name the course had when it was enrolled.
  const next = mergeImport(s, { ...transcript(), courses: [{ ...stp, name: 'Statistika a pravděp.', credits: 5 }, { ...drn, name: 'Dif. rovnice', credits: 5 }] })
  const after = (code: string) => next.courses.find(c => c.code === code)!
  assert.deepEqual([after('B0B01STP').name, after('B0B01STP').credits], ['Statistika a pravděpodobnost', 6], 'Bílá kniha owns the synced course')
  assert.deepEqual([after('B0B01DRN').name, after('B0B01DRN').credits], ['Dif. rovnice', 5], 'an unsynced course takes the transcript')
})

test('Restoring a backup or a V1 plan has no KOS plan effect to announce', () => {
  const current = mergeImport(initialState(), transcript())
  const shaped = { ...current, plans: [{ ...current.plans[0], placements: { B0B01STP: 'B271' } }] }
  const backup = parseJsonImport(JSON.stringify(current))
  assert.deepEqual(importPlanEffect(shaped, backup), { kind: 'none', placements: {} }, 'a restore replaces the plans, it adds no variant')
  assert.deepEqual(importPlanEffect(shaped, v1([{ name: 'STP', code: 'B0B01STP', credits: 5, type: 'P', semesterId: 2 }])), { kind: 'none', placements: {} })
  assert.equal(importPlanEffect(shaped, transcript()).kind, 'variant')
})
