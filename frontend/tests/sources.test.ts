import test from 'node:test'
import assert from 'node:assert/strict'
import { generatedAt, parseCondition, parseCourseIndex, parseCourseIndexEntries, parseCourseXml, parseExtent, parsePlanXml, searchIndex } from '../server/bilakniha.ts'
import { initialState } from '../src/lib/catalogue.ts'
import { validateState } from '../src/lib/model.ts'
import { catalogueIsStale, DEFAULT_PLAN_ID, describeChanges, syncCatalogue, toCourse } from '../src/lib/sources.ts'

// Synthetic exports in the shape of Bílá kniha's XML (no real people or teacher data).
const course = (id: string, code: string, name: string, credits: number, rozsah: string, zlsem: string, extra = '') => `
  <predmet>
    <predmet_id>${id}</predmet_id><katedra_id>1</katedra_id><kod>${code}</kod><nazev>${name}</nazev><nazev_an>${name} EN</nazev_an>
    <kredity>${credits}</kredity><rozsah>${rozsah}</rozsah><zpuszak>Z,ZK</zpuszak>
    <texty><anotace>Anotace ${name}</anotace></texty><zlsem>${zlsem}</zlsem>
    <sem_idy><sem_idx><sem_id>B251</sem_id></sem_idx><sem_idx><sem_id>B261</sem_id></sem_idx></sem_idy>
    <html_adr>https://moodle.example.test/courses/${code}</html_adr>${extra}
  </predmet>`

const PLAN_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated on 2026-12-12T03:45:48.918835639+01:00 -->
<stplan-export xml:lang="cs">
  <nazev>Testovací plán 2018</nazev><program>Testovací program</program><kredity-celkem>180</kredity-celkem>
  <bloky>
    <blok><nazev>Povinné</nazev><role>P</role><skupiny>
      <skupina><kod>2018_BBIOP</kod><nazev>Povinné předměty</nazev>
        <podminka-kredity>V této skupině musíte získat 13 kreditů</podminka-kredity>
        <podminka-predmety>V této skupině musíte absolvovat 2 předměty</podminka-predmety>
        <predmety><predmet_id>11</predmet_id><predmet_id>12</predmet_id></predmety></skupina>
    </skupiny></blok>
    <blok><nazev>Povinně volitelné</nazev><role>PV</role><skupiny>
      <skupina><kod>2018_BBIOPV</kod><nazev>PV</nazev>
        <podminka-kredity>V této skupině musíte získat  alespoň  14 kreditů (maximálně 86)</podminka-kredity>
        <podminka-predmety>V této skupině musíte absolvovat  alespoň  3 předměty</podminka-predmety>
        <predmety><predmet_id>13</predmet_id></predmety></skupina>
    </skupiny></blok>
    <blok><nazev>Volitelné</nazev><role>V</role><skupiny>
      <skupina><kod>2018_BBIOH</kod><nazev>Humanitní</nazev><predmety><predmet_id>14</predmet_id></predmety></skupina>
    </skupiny></blok>
  </bloky>
  <predmety>
    ${course('11', 'B0TEST1', 'Matematika', 7, '4P+2S', 'Z')}
    ${course('12', 'B0TEST2', 'Fyzika', 6, '3P+1L+2C', 'L', '<vztahy><vztah><text>Podmínkou zápisu je zápočet z B0TEST1.</text></vztah></vztahy>')}
    ${course('13', 'B0TEST3', 'Projekt', 4, '4s', 'Z,L')}
    ${course('14', '2241050', 'Filozofie', 3, '2P', 'L,Z')}
  </predmety>
</stplan-export>`

const PATH_XML = `<?xml version="1.0" encoding="utf-8"?>
<pruchod-export><pruchod><semestry>
  <semestr><cislo>1</cislo><predmet_id>11</predmet_id><kredity_pred>7</kredity_pred></semestr>
  <semestr><cislo>2</cislo><predmet_id>12</predmet_id>
    <skupina><predmety_skupiny><vs_predmet><kod>B0TEST3</kod></vs_predmet></predmety_skupiny></skupina></semestr>
</semestry></pruchod></pruchod-export>`

test('Bílá kniha plan export yields groups with roles, limits and recommended semesters', () => {
  const plan = parsePlanXml(PLAN_XML, PATH_XML)
  assert.equal(plan.name, 'Testovací plán 2018')
  assert.equal(plan.totalCredits, 180)
  assert.deepEqual(plan.groups.map(g => [g.code, g.role, g.minCredits, g.maxCredits, g.minCourses, g.maxCourses, g.courseCodes]), [
    ['2018_BBIOP', 'P', 13, 13, 2, 2, ['B0TEST1', 'B0TEST2']],
    ['2018_BBIOPV', 'PV', 14, 86, 3, null, ['B0TEST3']],
    ['2018_BBIOH', 'V', null, null, null, null, ['2241050']],
  ])
  const fyzika = plan.courses.find(c => c.code === 'B0TEST2')!
  assert.deepEqual([fyzika.extent.lectures, fyzika.extent.practices, fyzika.extent.labs, fyzika.extent.known], [3, 2, 1, true])
  assert.equal(fyzika.season, 'summer')
  assert.deepEqual(fyzika.semesters, ['B261', 'B251'])
  assert.deepEqual(fyzika.requisites, ['Podmínkou zápisu je zápočet z B0TEST1.'])
  assert.equal(plan.courses.find(c => c.code === '2241050')!.season, 'both', 'numeric codes stay strings; "L,Z" is both')
  assert.deepEqual(plan.recommendedSemester, { B0TEST1: 1, B0TEST2: 2, B0TEST3: 2 })
  assert.equal(generatedAt(PLAN_XML), '2026-12-12T02:45:48.918Z')
})

test('Extent and condition parsing keeps unknown parts unknown', () => {
  assert.deepEqual(parseExtent('2P+2C+4D'), { lectures: 2, practices: 2, labs: 0, homework: 4, known: true, raw: '2P+2C+4D' })
  assert.equal(parseExtent('4s').known, false)
  assert.equal(parseExtent('14KP+6KC').known, false)
  assert.equal(parseExtent('').known, false)
  assert.deepEqual(parseCondition('V této skupině musíte absolvovat  alespoň  1 předmět ( maximálně  2)'), { min: 1, max: 2 })
  assert.deepEqual(parseCondition(''), { min: null, max: null })
})

test('Single-course export and the FEL course index parse', () => {
  const c = parseCourseXml(`<?xml version="1.0"?><predmet>${course('99', 'B0B36DBS', 'Databáze', 6, '2P+2C', 'L').replace(/<\/?predmet>/g, '')}</predmet>`)
  assert.equal(c.code, 'B0B36DBS')
  assert.equal(c.bkUrl, 'https://bilakniha.cvut.cz/cs/predmet99.html')
  const index = parseCourseIndex('<tr><td class="stplan.bunka">B0B36DBS</td>\n<td class="stplan.bunka"><a href="predmet5010606.html">Databázové systémy</a></td></tr>')
  assert.equal(index.get('B0B36DBS'), '5010606')
})

test('Catalogue sync updates catalogue fields, keeps user fields and adds only P/PV courses', () => {
  const plan = parsePlanXml(PLAN_XML, PATH_XML)
  plan.id = DEFAULT_PLAN_ID
  const s = initialState()
  s.courses = [{ code: 'B0TEST2', name: 'Stará fyzika', credits: 5, role: 'V', group: 'other', season: 'winter', lectures: 9, practices: 0, labs: 0,
    selfStudy: 4, hoursKnown: true, kosLink: 'https://kos.cvut.cz/course-syllabus/B0TEST2', surveyLink: 'https://anketa.example.test/x', note: 'moje poznámka' }]
  s.plans[0].placements = { B0TEST2: 'B262' }
  const syncedAt = '2026-12-12T10:00:00.000Z'
  const { state, changes } = syncCatalogue(s, plan, [], { generatedAt: '2026-12-12T02:45:48.918Z', syncedAt })
  const fyzika = state.courses.find(c => c.code === 'B0TEST2')!
  assert.deepEqual([fyzika.name, fyzika.credits, fyzika.role, fyzika.group, fyzika.season, fyzika.lectures, fyzika.completion, fyzika.recommendedSemester], ['Fyzika', 6, 'P', 'core', 'summer', 3, 'Z,ZK', 2])
  assert.deepEqual([fyzika.selfStudy, fyzika.note, fyzika.surveyLink], [4, 'moje poznámka', 'https://anketa.example.test/x'], 'user fields survive')
  assert.equal(state.plans[0].placements.B0TEST2, 'B262', 'placements survive')
  assert.deepEqual(state.courses.map(c => c.code).sort(), ['B0TEST1', 'B0TEST2', 'B0TEST3'], 'the V course is not added')
  const projekt = state.courses.find(c => c.code === 'B0TEST3')!
  assert.deepEqual([projekt.role, projekt.group, projekt.hoursKnown, projekt.range], ['PV', 'electiveCore', false, '4s'])
  assert.equal(projekt.surveyLink, 'https://anketa.is.cvut.cz/html/anketa-nova/results/semesters/B251/surveys/11/courses/B0TEST3', 'an empty survey link gets the course page of the last finished semester')
  assert.equal(describeChanges(changes), '1 upraven, 2 přidány')
  const filledOnly = structuredClone(s)
  filledOnly.courses[0] = { ...filledOnly.courses[0], name: 'Fyzika', credits: 6, role: 'P', group: 'core', season: 'unknown', hoursKnown: false, lectures: 0 }
  assert.equal(describeChanges(syncCatalogue(filledOnly, plan, [], { generatedAt: null, syncedAt }).changes), '1 doplněn, 2 přidány', 'filling gaps is not reported as a correction')
  assert.equal(validateState(structuredClone(state)).catalogue?.planId, DEFAULT_PLAN_ID)
  assert.equal(catalogueIsStale(state, Date.parse(syncedAt) + 60_000), false)
  assert.equal(catalogueIsStale(state, Date.parse(syncedAt) + 25 * 3600_000), true)
  const imported = { ...state, courses: state.courses.map(c => c.code === 'B0TEST3' ? { ...c, hoursKnown: true } : c) }
  assert.equal(syncCatalogue(imported, plan, [], { generatedAt: null, syncedAt }).state.courses.find(c => c.code === 'B0TEST3')!.hoursKnown, false, 'a V1-style "known" 0 h is not a confirmed value')
  const manual = { ...state, courses: state.courses.map(c => c.code === 'B0TEST3' ? { ...c, lectures: 0, practices: 4, labs: 0, hoursKnown: true, hoursSource: 'user' as const } : c) }
  const kept = syncCatalogue(manual, plan, [], { generatedAt: null, syncedAt }).state.courses.find(c => c.code === 'B0TEST3')!
  assert.deepEqual([kept.practices, kept.hoursKnown], [4, true], 'hours typed by hand survive when KOS has no usable extent')
  const again = syncCatalogue(state, plan, [], { generatedAt: null, syncedAt })
  assert.equal(again.changes.length, 0, 'a second sync changes nothing')
})

test('A lookup outside the plan becomes an elective with unknown role kept as V', () => {
  const plan = parsePlanXml(PLAN_XML)
  const outside = parseCourseXml(`<predmet>${course('77', 'B4BOUT', 'Mimo plán', 5, '2P+2C', 'Z').replace(/<\/?predmet>/g, '')}</predmet>`)
  const c = toCourse(outside, { plan, syncedAt: '2026-12-12T10:00:00.000Z' })
  assert.deepEqual([c.role, c.group, c.hoursKnown, c.selfStudy, c.kosLink], ['V', 'other', true, null, 'https://kos.cvut.cz/course-syllabus/B4BOUT'])
})

test('The FEL index can be searched by code prefix or by name without accents', () => {
  const html = ['B3B33ROB|1|Robotika', 'B3B33LAR|2|Laboratoře robotiky', 'B0B36DBS|3|Databázové systémy &amp; SQL']
    .map(r => r.split('|')).map(([code, id, name]) => `<tr><td class="stplan.bunka">${code}</td><td class="stplan.bunka"><a href="predmet${id}.html">${name}</a></td></tr>`).join('\n')
  const entries = parseCourseIndexEntries(html)
  assert.equal(entries[2].name, 'Databázové systémy & SQL')
  assert.deepEqual(searchIndex(entries, 'robot').map(e => e.code), ['B3B33ROB', 'B3B33LAR'])
  const mixed = parseCourseIndexEntries(['BE3M33PRO|9|Advanced Robotics', 'B3M33PRO|8|Pokročilá robotika', 'B3B33ROB|1|Robotika'].map(r => r.split('|'))
    .map(([code, id, name]) => `<tr><td class="stplan.bunka">${code}</td><td class="stplan.bunka"><a href="predmet${id}.html">${name}</a></td></tr>`).join('\n'))
  assert.deepEqual(searchIndex(mixed, 'robot').map(e => e.code), ['B3B33ROB', 'B3M33PRO', 'BE3M33PRO'], 'Czech bachelor first, English variants last')
  assert.deepEqual(searchIndex(entries, 'laboratore rob').map(e => e.code), ['B3B33LAR'])
  assert.deepEqual(searchIndex(entries, 'b0b36').map(e => e.code), ['B0B36DBS'])
  assert.deepEqual(searchIndex(entries, 'x'), [], 'one letter is too short')
})


test('Sync summary agrees in number with the courses it counts', () => {
  const change = (kind: 'added' | 'filled' | 'updated', n: number) => Array.from({ length: n }, (_, i) => ({ code: `X${kind}${i}`, name: 'X', kind, fields: [] }))
  assert.equal(describeChanges([...change('updated', 1), ...change('filled', 2), ...change('added', 5)]), '1 upraven, 2 doplněny, 5 přidáno')
  assert.equal(describeChanges([...change('updated', 4), ...change('added', 1)]), '4 upraveny, 1 přidán')
  assert.equal(describeChanges([]), 'beze změn')
})
