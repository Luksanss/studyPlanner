import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import { migrate, type Enrollment, type StudyState } from '../src/lib/model.ts'
import { checkRequisites, issues, parseRequisites, progress, semesterLoad, semesterNumber, timeline, yearChecks, zPrep } from '../src/lib/insights.ts'

function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z'): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date: grade ? '30. 1. 2025' : '', teacher: '', source: 'synthetic test' }
}

function study(): StudyState {
  const s = initialState()
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7),
    enrollment('B0B01MA1A', 'B241', '', 6, 'Z,ZK', ''), // no result
    enrollment('B2B31ZEOA', 'B242', 'F', 5), // failed, passed later
    enrollment('B2B31ZEOA', 'B252', 'E', 5),
    enrollment('B0B01STP', 'B252', 'F', 5), // failed, still to repeat
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''), // current semester
  ]
  s.plans[0].placements = { BAB31GEN: 'B261', B0B01STP: 'B262', B4B36ZUI: 'B262', BBAP20: 'B272' }
  return s
}

test('Semester numbers count from the 2024 start', () => {
  assert.deepEqual(['B241', 'B242', 'B261', 'B272'].map(semesterNumber), [1, 2, 5, 8])
})

test('Timeline: past semesters from history, then the planned four', () => {
  const t = timeline(study())
  assert.deepEqual(t.map(x => `${x.number}:${x.kind}`), ['1:past', '2:past', '4:past', '5:current', '6:future', '7:future', '8:future'])
  const first = t[0]
  assert.deepEqual([first.earned, first.enrolled, first.noResultCredits], [7, 13, 6])
  assert.equal(t[1].passedLater, 1, 'ZEOA failed in B242 but passed in B252')
  assert.equal(t[2].toRepeat, 1, 'STP failed in B252 and is not passed yet')
  assert.deepEqual([t[3].enrolled, t[3].planned], [3, 3])
})

test('Progress splits credits into earned, in progress, planned and missing', () => {
  const p = progress(study())
  assert.deepEqual([p.earned, p.inProgress, p.planned], [12, 3, 5 + 6 + 20])
  assert.equal(p.total, 46)
  assert.equal(p.missing, 180 - 46)
  assert.equal(p.endsIn, 'Léto 2027/28')
})

test('Weekly load compares with the limit only when one is set', () => {
  const s = study()
  assert.equal(semesterLoad(s, 'B262').limit, null)
  assert.equal(semesterLoad(s, 'B262').over, 0)
  s.settings.weekBudget = 20
  assert.ok(semesterLoad(s, 'B262').over > 0)
})

test('Enrolment conditions: course, same-semester and group conditions are checked against history and plan', () => {
  const s = study()
  const fy2 = s.courses.find(c => c.code === 'B3B02FY2')!
  fy2.requisites = ['Podmínkou zápisu na předmět B3B02FY2 je, že student získal v některém z předchozích semestrů zápočet z příslušného počtu předmětů ze skupiny B3B02FY1X', 'Předmět je ekvivalentní s A3B02FY2 .']
  assert.equal(parseRequisites(fy2).length, 1)
  assert.equal(checkRequisites(s, fy2, 'B271')[0].ok, false, 'Fyzika 1 has no credit and is not planned')
  s.plans[0].placements.B3B02FY1A = 'B262'
  assert.equal(checkRequisites(s, fy2, 'B271')[0].status, 'planned')
  assert.equal(checkRequisites(s, fy2, 'B262')[0].ok, false, 'planned in the same semester is too late for a "previous semesters" condition')
  const thesis = s.courses.find(c => c.code === 'BBAP20')!
  thesis.requisites = ['Podmínkou zápisu na předmět BBAP20 je, že student si nejpozději ve stejném semestru zapsal předmět B0B04B2Z']
  s.plans[0].placements.B0B04B2Z = 'B272'
  assert.equal(checkRequisites(s, thesis, 'B272')[0].ok, true, 'same semester is allowed here')
  const laga = s.courses.find(c => c.code === 'B0B01LAGA')!
  laga.requisites = ['Podmínkou zápisu na předmět B0B01LAGA je, že si student v některém z předchozích semestrů zapsal předmět X']
  assert.deepEqual(checkRequisites(s, laga), [], 'a passed course has nothing left to check')
})

test('A course KOS already enrolled in a semester is not flagged for its conditions there', () => {
  const s = study()
  const fy2 = s.courses.find(c => c.code === 'B3B02FY2')!
  fy2.requisites = ['Podmínkou zápisu na předmět B3B02FY2 je, že student získal v některém z předchozích semestrů zápočet z předmětu B3B02FY1A']
  assert.equal(checkRequisites(s, fy2, 'B262')[0].ok, false, 'not enrolled: the missing credit is a real warning')
  s.enrollments.push({ id: 'pre-b262', code: 'B3B02FY2', semester: 'B262', credits: 7, role: 'P', completion: 'Z,ZK', assessment: '', grade: '', date: '', teacher: '', source: 'test' })
  assert.deepEqual(checkRequisites(s, fy2, 'B262'), [], 'KOS enrolled it in B262, so it checked the conditions')
  assert.equal(checkRequisites(s, fy2, 'B271')[0].ok, false, 'a different semester is still checked')
})

test('Issues name the shortfall, group gaps, season clashes, broken conditions and missing data', () => {
  const s = study()
  s.courses.find(c => c.code === 'B4B36ZUI')!.season = 'winter'
  const list = issues(s)
  const titles = list.map(i => i.title)
  assert.ok(titles.some(t => /^Plán končí na 46 ze 180 kr\./.test(t)))
  assert.ok(titles.some(t => /Odborné povinně volitelné: chybí 2 předměty/.test(t)))
  assert.ok(titles.some(t => /Základy umělé inteligence: v létě nebývá vypsán/.test(t)))
  assert.ok(titles.some(t => /Odhad samostudia chybí u 4 předmětů/.test(t)))
  assert.ok(list.filter(i => i.kind === 'risk').every(i => i.action.label))
})

test('Czech z/ze before numbers', () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 7, 12, 14, 17, 20, 25, 30, 62, 126, 180, 500].map(zPrep), ['z', 'z', 'ze', 'ze', 'z', 'ze', 'ze', 'z', 'ze', 'ze', 'z', 'z', 'ze', 'ze', 'ze', 'ze', 'z'])
})

test('Year and semester credit rules: 40 a year, 20 to 40 a semester, with the documented exceptions', () => {
  const s = study()
  const years = yearChecks(s)
  assert.deepEqual(years.map(y => [y.year, y.credits]), [['2026/27', 3 + 5 + 6], ['2027/28', 20]])
  const titles = issues(s).map(i => i.title + ' | ' + i.detail)
  assert.ok(titles.some(t => /^Rok 2026\/27: v plánu 14 kr\., minimum je 40 \| bez 40 kr\. za rok studium končí/.test(t)))
  assert.ok(titles.some(t => /^Léto 2026\/27: zapisuješ 11 kr\., minimum zápisu je 20/.test(t)))
  assert.ok(titles.some(t => /^Zima 2027\/28: zapisuješ 0 kr\./.test(t)), 'an empty semester inside the plan still needs 20 credits')
  // Near the end: lacking fewer than 40 credits makes the dean's exception the relevant note.
  const near = { ...s, settings: { ...s.settings, targetCredits: 40 } }
  assert.ok(yearChecks(near).every(y => y.remainingAtStart < 40))
  assert.ok(issues(near).some(i => /děkan může stanovit jiný počet/.test(i.detail)))
})

test('The unconfirmed 60 h limit is cleared once; a 60 set later is kept', () => {
  const old = study()
  delete old.migrations
  old.settings.weekBudget = 60
  const once = migrate(old)
  assert.equal(once.settings.weekBudget, null)
  assert.deepEqual(once.migrations, ['limit-unset', 'anketa-nova', 'starred'])
  const chosen = { ...once, settings: { ...once.settings, weekBudget: 60 } }
  assert.equal(migrate(chosen).settings.weekBudget, 60)
})

test('Hand-added electives the plan has not placed start as Vybrané, once', () => {
  const s = study()
  delete s.migrations
  const own = { ...s.courses.find(c => c.code === 'B3B33ROB')!, code: 'B0B99OWN', name: 'Vlastní volitelný', role: 'V' as const, group: 'other' as const }
  const placed = { ...own, code: 'B0B99PLC', name: 'Naplánovaný volitelný' }
  s.courses.push(own, placed)
  s.plans[0].placements.B0B99PLC = 'B271'
  const after = migrate(s)
  const starred = after.courses.filter(c => c.starred).map(c => c.code)
  assert.deepEqual(starred, ['B0B99OWN'], 'not the placed elective, not the plan\'s compulsory electives')
  const unstarred = { ...after, courses: after.courses.map(c => (c.code === 'B0B99OWN' ? { ...c, starred: false } : c)) }
  assert.equal(migrate(unstarred).courses.find(c => c.code === 'B0B99OWN')!.starred, false, 'runs once')
})

test('A final year with only the thesis and a little more is not flagged under the 40-credit rule', () => {
  const s = study()
  // 150 credits already earned, then 11 + 20 (thesis) planned for 2027/28.
  s.enrollments.push({ id: 'big', code: 'B4B33RPZ', semester: 'B252', grade: 'A', credits: 150, completion: 'Z,ZK', assessment: 'Z', role: 'P', date: '', teacher: '', source: 'synthetic' })
  s.plans[0].placements = { BBAP20: 'B272', B2B38EMBA: 'B271', B3B02FY2: 'B271' }
  const last = yearChecks(s).find(y => y.year === '2027/28')!
  assert.equal(last.finalStretch, true)
  assert.ok(!issues(s).some(i => i.title.startsWith('Rok 2027/28')))
})

test('Generated Anketa links move to the new app; links the user typed stay', () => {
  const s = study()
  delete s.migrations
  const old = 'https://anketa.is.cvut.cz/html/anketa/results/semesters//surveys/11/courses/B4B33RPZ/'
  s.courses = s.courses.map(c => c.code === 'B4B33RPZ' ? { ...c, surveyLink: old, offered: ['B261', 'B251', 'B241'] }
    : c.code === 'B0B01LAGA' ? { ...c, surveyLink: 'https://example.test/moje-anketa' } : c)
  const after = migrate(s)
  assert.equal(after.courses.find(c => c.code === 'B4B33RPZ')!.surveyLink, 'https://anketa.is.cvut.cz/html/anketa-nova/results/semesters/B251/surveys/11/courses/B4B33RPZ')
  assert.equal(after.courses.find(c => c.code === 'B0B01LAGA')!.surveyLink, 'https://example.test/moje-anketa')
})


test('Group shortfalls open the Katalog for groups to choose from, the pool for the rest', () => {
  const s = study()
  delete s.plans[0].placements.BBAP20
  s.enrollments = s.enrollments.filter(e => e.code !== 'BAB37ZPR' && e.code !== 'BAB31UBI')
  const list = issues(s)
  const action = (prefix: string) => list.find(i => i.title.startsWith(prefix))?.action
  assert.deepEqual(action('Odborné povinně volitelné'), { to: 'catalogue', group: 'electiveCore', label: 'Vybrat předmět' })
  assert.deepEqual(action('Programování'), { to: 'catalogue', group: 'programming', label: 'Vybrat předmět' })
  assert.deepEqual(action('Úvod do inženýrství'), { to: 'catalogue', group: 'introduction', label: 'Vybrat předmět' })
  // Compulsory, thesis and English courses are in the pool's "Musíš naplánovat".
  for (const prefix of ['Povinné předměty', 'Bakalářská práce', 'Angličtina']) {
    assert.deepEqual(action(prefix), { to: 'pool', label: 'Naplánovat' }, prefix)
  }
})

test('Unknown teaching hours never add to the weekly load, even when stale numbers remain', () => {
  const s = study()
  // E.g. a V1 import's typed hours that a later sync marked unverified (KOS gives "4s").
  s.courses = s.courses.map(c => c.code === 'BBPROJ4' ? { ...c, lectures: 2, practices: 2, labs: 0, hoursKnown: false } : c)
  s.plans[0].placements = { BBPROJ4: 'B262' }
  const load = semesterLoad(s, 'B262')
  assert.equal(load.teaching, 0)
  assert.equal(load.unknownTeaching, 1)
})

test('A credit condition on a single course is checked, not dropped', () => {
  const s = study()
  const drn = s.courses.find(c => c.code === 'B0B01DRN')!
  drn.requisites = ['Podmínkou zápisu na předmět B0B01DRN je, že student získal v některém z předchozích semestrů zápočet z předmětu B0B01MA1A']
  assert.deepEqual(parseRequisites(drn).map(r => [r.kind, r.code, r.group]), [['credit-earlier', 'B0B01MA1A', null]])
  assert.equal(checkRequisites(s, drn, 'B262')[0].status, 'missing', 'MA1A was enrolled in B241 without a zápočet')
  s.enrollments.push(enrollment('B0B01MA1A', 'B252', '', 6, 'Z,ZK', 'Z'))
  assert.equal(checkRequisites(s, drn, 'B262')[0].status, 'credit')
  const short = { ...drn, requisites: ['Podmínkou zápisu je zápočet z B0B01MA1A.'] }
  assert.equal(parseRequisites(short)[0]?.code, 'B0B01MA1A')
})

test('Timeline counts courses without a result, so a 0-credit one is not lost', () => {
  const s = study()
  s.enrollments.push(enrollment('B0B04B2Z', 'B242', '', 0, 'ZK', ''))
  const b242 = timeline(s).find(t => t.id === 'B242')!
  assert.deepEqual([b242.noResultCredits, b242.noResultCount], [0, 1])
  assert.equal(timeline(s).find(t => t.id === 'B241')!.noResultCount, 1, 'MA1A has no result in B241')
})
