import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import { repeatingCodes, type Enrollment, type StudyState } from '../src/lib/model.ts'
import { semesterLoad } from '../src/lib/insights.ts'
import {
  completedLine, courseFlags, defaultPoolFilter, DROP_KEYS, dropMove, filterPool, groupNote, groupShortfall, groupStatuses,
  groupValue, joinCs, matchesQuery, moreLabel, newCatalogueHits, placementKey, planBanner, POOL_KEY, poolCounts, poolCourses,
  poolFlags, roomSemester, roomLabel, searchStudy, semesterCourses, stepTarget, targetWords, weekNotes, weekParts, weekScale,
} from '../src/lib/plan.ts'

function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z'): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date: grade ? '30. 1. 2025' : '', teacher: '', source: 'synthetic test' }
}

function study(): StudyState {
  const s = initialState()
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7),
    enrollment('B2B31ZEOA', 'B242', 'F', 5), // failed, passed later
    enrollment('B2B31ZEOA', 'B252', 'E', 5),
    enrollment('B0B01STP', 'B252', 'F', 5), // failed, still to repeat
    enrollment('BAB37ZPR', 'B241', 'C', 6), // programming group done
    enrollment('BAB31UBI', 'B241', 'A', 4), // introduction group done
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''),
  ]
  s.plans[0].placements = { BAB31GEN: 'B261', B0B01STP: 'B262', B4B36ZUI: 'B262', B3B02FY2: 'B271', BBAP20: 'B272' }
  return s
}

test('Pool: not passed and not placed, repeats first, then by role', () => {
  const s = study()
  s.plans[0].placements.B0B01STP = null // back in the pool
  const repeating = repeatingCodes(s)
  const pool = poolCourses(s, repeating)
  const codes = pool.map(c => c.code)
  assert.equal(codes[0], 'B0B01STP', 'the course to repeat comes first')
  assert.ok(!codes.includes('B0B01LAGA'), 'passed courses are not in the pool')
  assert.ok(!codes.includes('B4B36ZUI') && !codes.includes('BAB31GEN'), 'placed courses are not in the pool')
  const roles = pool.slice(1).map(c => c.role)
  assert.deepEqual(roles, [...roles].sort((a, b) => ['P', 'PV', 'V'].indexOf(a) - ['P', 'PV', 'V'].indexOf(b)))
  const counts = poolCounts(pool, repeating)
  assert.equal(counts.repeat, 1)
  assert.equal(counts.all, pool.length)
  assert.equal(counts.PV, filterPool(pool, 'PV', repeating).length)
  assert.ok(filterPool(pool, 'PV', repeating).every(c => c.role === 'PV'))
  assert.equal(defaultPoolFilter(pool, repeating), 'PV')
  assert.equal(defaultPoolFilter(pool.filter(c => c.role !== 'PV'), repeating), 'all')
})

test('Semester cards put repeats first', () => {
  const s = study()
  s.plans[0].placements.B3B33ROB = 'B271'
  assert.deepEqual(semesterCourses(s, 'B271').map(c => c.code), ['B3B02FY2', 'B3B33ROB'])
  assert.deepEqual(semesterCourses(s, 'B262').map(c => c.code), ['B0B01STP', 'B4B36ZUI'])
})

test('Search matches code or name without diacritics and ranks unplaced courses first', () => {
  const s = study()
  const rob = s.courses.find(c => c.code === 'B3B33ROB')!
  assert.ok(matchesQuery(rob, 'robot'))
  assert.ok(matchesQuery(rob, 'b3b33'))
  assert.ok(matchesQuery(s.courses.find(c => c.code === 'B4B01NUM')!, 'numericke'))
  assert.ok(!matchesQuery(rob, '  '))
  const fy = searchStudy(s, 'fyzika').map(c => c.code)
  assert.deepEqual(fy, ['BAB02BFY', 'B3B02FY1A', 'B3B02FY2'], 'Biofyzika and Fyzika 1 are unplaced, Fyzika 2 is placed')
  assert.equal(searchStudy(s, 'algebra')[0].code, 'B0B01LAGA', 'passed courses are found too')
  assert.deepEqual(newCatalogueHits(s, [{ code: 'B3B33ROB' }, { code: 'B0B99NEW' }]), [{ code: 'B0B99NEW' }])
})

test('Groups after the plan: done, met by the plan, or short with a note', () => {
  const s = study()
  const groups = groupStatuses(s)
  const by = (id: string) => groups.find(g => g.id === id)!
  assert.equal(by('programming').status, 'done')
  assert.equal(by('introduction').status, 'done')
  assert.equal(by('thesis').status, 'met')
  const pv = by('electiveCore')
  assert.equal(pv.status, 'short')
  assert.equal(groupValue(pv), '6 / 14 kr.')
  assert.equal(groupNote(pv), '1 ze 3 předmětů')
  assert.equal(groupShortfall(pv), 'Chybí 2 povinně volitelné předměty.')
  assert.equal(groupValue(by('english')), '0 / 2 př.')
  assert.equal(groupShortfall(by('english')), 'Angličtina: chybí 2 předměty.')
  assert.equal(groupShortfall(by('thesis')), null)
  assert.equal(completedLine(groups), 'Programování a Úvod do inženýrství splněny')
  assert.equal(completedLine(groups.filter(g => g.id === 'programming')), 'Programování: splněno')
  assert.equal(completedLine(groups.filter(g => g.status !== 'done')), null)
})

test('Czech lists join with commas and "a"', () => {
  assert.equal(joinCs([]), '')
  assert.equal(joinCs(['A']), 'A')
  assert.equal(joinCs(['A', 'B', 'C']), 'A, B a C')
})

test('Banner names the credit shortfall and the missing courses', () => {
  const s = study()
  const banner = planBanner(s)!
  assert.match(banner.title, /^Plán končí na \d+ ze 180 kr\.$/)
  assert.match(banner.detail, /^Chybí \d+ povinných předmětů\. Chybí 2 povinně volitelné předměty\. Nesplněná je ještě 1 další skupina\.$/, 'core, PV, then English summed up')
  s.settings.targetCredits = 1
  assert.equal(planBanner(s)!.title, 'Plán nesplňuje všechny skupiny předmětů.', 'groups still short')
})

test('Room for missing credits: the emptiest semester, never the current or the thesis one', () => {
  const s = study()
  assert.equal(roomSemester(s), 'B271', 'B262 has 11 kr., B271 6 kr.')
  s.plans[0].placements.B3B33ROB = 'B271'
  assert.equal(roomSemester(s), 'B262')
  s.plans[0].placements.B3B33ROB = null
  s.plans[0].placements.B0B01STP = null
  assert.equal(roomSemester(s), 'B262', 'a tie (6 kr. each) goes to the earlier semester')
  s.plans[0].placements = {}
  assert.equal(roomSemester(s), 'B262', 'an empty current semester is never offered')
  s.settings.targetCredits = 1
  assert.equal(roomSemester(s), null, 'nothing missing, no room zone')
})

test('Room zone label agrees with the number', () => {
  assert.deepEqual([1, 3, 4, 5, 7, 106].map(roomLabel), [
    'Místo pro chybějící 1 kr.', 'Místo pro chybějící 3 kr.', 'Místo pro chybějící 4 kr.',
    'Místo pro chybějících 5 kr.', 'Místo pro chybějících 7 kr.', 'Místo pro chybějících 106 kr.',
  ])
  assert.deepEqual([1, 3, 12].map(moreLabel), ['Zobrazit další 1', 'Zobrazit další 3', 'Zobrazit dalších 12'])
})

test('Week bar: cut at the limit with the rest hatched, on one scale for all columns', () => {
  const s = study()
  const load = semesterLoad(s, 'B262')
  assert.deepEqual(weekParts(load).map(p => p.className), ['seg-teach', 'seg-work', 'seg-self'])
  assert.equal(weekScale(s) % 10, 0)
  assert.ok(weekScale(s) >= Math.max(...['B261', 'B262', 'B271', 'B272'].map(id => semesterLoad(s, id).known)))
  const over = { teaching: 14, work: 20, selfStudy: 30, unknownSelfStudy: 0, unknownTeaching: 2, known: 64, limit: 60, over: 4 }
  assert.deepEqual(weekParts(over).map(p => p.value), [14, 20, 26, 4])
  assert.equal(weekParts(over).at(-1)!.className, 'seg-over')
  assert.deepEqual(weekNotes(over).map(n => n.text), ['o 4 h přes limit', 'u 2 předmětů chybí rozsah výuky'])
  s.settings.weekBudget = 70
  assert.equal(weekScale(s), 70, 'the limit counts towards the shared scale')
})

test('Card flags: repeat, missing extent, season clash with last offering, broken condition, outside catalogue', () => {
  const s = study()
  const repeating = repeatingCodes(s)
  const stp = s.courses.find(c => c.code === 'B0B01STP')!
  assert.deepEqual(courseFlags(s, stp, 'B262', repeating).map(f => f.text), ['opakování'])
  const zui = s.courses.find(c => c.code === 'B4B36ZUI')!
  zui.season = 'winter'
  zui.offered = ['B261', 'B252']
  assert.deepEqual(courseFlags(s, zui, 'B262', repeating).map(f => f.text), ['doplň rozsah', 'v létě nebývá', 'naposledy zima 2026/27'])
  const gen = s.courses.find(c => c.code === 'BAB31GEN')!
  gen.season = 'summer'
  assert.deepEqual(courseFlags(s, gen, 'B261', repeating), [], 'no season flag in the enrolled current semester')
  const fy2 = s.courses.find(c => c.code === 'B3B02FY2')!
  fy2.requisites = ['Podmínkou zápisu na předmět B3B02FY2 je, že student získal v některém z předchozích semestrů zápočet z příslušného počtu předmětů ze skupiny B3B02FY1X']
  assert.deepEqual(courseFlags(s, fy2, 'B271', repeating).map(f => f.text), ['nejdřív Fyzika 1'])
  s.catalogue = { source: 'bilakniha', planId: '30018325', syncedAt: '2026-12-12T07:00:00Z', generatedAt: null }
  const bio = s.courses.find(c => c.code === '2241050')!
  assert.deepEqual(courseFlags(s, bio, 'B271', repeating).map(f => f.text), ['mimo katalog FEL · doplň údaje'])
  assert.deepEqual(poolFlags(s, bio, repeating).map(f => f.text), ['mimo katalog FEL'])
})

test('Moving: a drop is a move only to a new place, never for a passed course', () => {
  const s = study()
  assert.deepEqual(DROP_KEYS, ['B261', 'B262', 'B271', 'B272', POOL_KEY])
  assert.equal(placementKey(s, 'B0B01STP'), 'B262')
  assert.equal(placementKey(s, 'B4B01NUM'), POOL_KEY, 'an unplaced course sits in the pool')
  assert.deepEqual(dropMove(s, 'B0B01STP', 'B271'), { code: 'B0B01STP', target: 'B271' })
  assert.deepEqual(dropMove(s, 'B0B01STP', POOL_KEY), { code: 'B0B01STP', target: null }, 'the pool is stored as null')
  assert.deepEqual(dropMove(s, 'B4B01NUM', 'B261'), { code: 'B4B01NUM', target: 'B261' })
  assert.equal(dropMove(s, 'B0B01STP', 'B262'), null, 'same semester')
  assert.equal(dropMove(s, 'B4B01NUM', POOL_KEY), null, 'pool to pool')
  s.plans[0].placements.B4B01NUM = null
  assert.equal(dropMove(s, 'B4B01NUM', POOL_KEY), null, 'an explicit null is the pool too')
  assert.equal(dropMove(s, 'B0B01LAGA', 'B261'), null, 'passed')
  assert.equal(dropMove(s, 'NOPE01', 'B261'), null, 'unknown course')
  assert.equal(dropMove(s, 'B0B01STP', 'B999'), null, 'unknown target')
  assert.equal(dropMove(s, 'B0B01STP', null), null, 'dropped outside every target')
})

test('Moving: the arrow keys step through the targets and stop at both ends', () => {
  assert.equal(stepTarget('B262', 1), 'B271')
  assert.equal(stepTarget('B262', -1), 'B261')
  assert.equal(stepTarget('B261', -1), 'B261')
  assert.equal(stepTarget(POOL_KEY, 1), POOL_KEY)
  assert.equal(stepTarget(POOL_KEY, -1), 'B272')
  assert.deepEqual(targetWords('B262'), { to: 'do semestru Léto 2026/27', over: 'nad semestrem Léto 2026/27' })
  assert.deepEqual(targetWords(POOL_KEY), { to: 'do zásobníku', over: 'nad zásobníkem' })
})
