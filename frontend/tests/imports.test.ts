import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment, StudyState } from '../src/lib/model.ts'
import { importPlanEffect, kosPlacements, mergeImport, type ImportPreview } from '../src/lib/imports.ts'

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
