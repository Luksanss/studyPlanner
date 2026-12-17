import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCourseIndexEntries, parseCourseSyllabus, parseCourseXml, parsePlanXml, searchIndex } from '../server/bilakniha.ts'

// Synthetic Bílá kniha exports. The real BAB31GEN syllabus has a sentence of exactly this shape
// with a teacher's e-mail in "Požadavky"; the address here is made up.
const COURSE_XML = `<?xml version="1.0" encoding="utf-8"?>
<predmet xml:lang="cs">
  <predmet_id>99</predmet_id><kod>B0TEST9</kod><nazev>Genetika &amp;amp; testy</nazev><nazev_an>Genetics</nazev_an>
  <kredity>3</kredity><rozsah>2P</rozsah><zpuszak>ZK</zpuszak><zlsem>Z</zlsem>
  <texty>
    <anotace>Úvod. Dotazy na jan.testovaci@example.test.</anotace>
    <pozadavky>Konzultační hodiny jsou možné po domluvě s vyučujícím - e-mail: jan.testovaci@lf.example.test
Zkouška je písemná.</pozadavky>
    <osnova>1. Grammar &amp;amp; Vocabulary</osnova>
    <osnova_cv>Cvičení</osnova_cv>
    <literat>Wiley &amp;amp; Sons</literat>
  </texty>
  <vztahy><vztah><text>Kontakt: garant@example.test</text></vztah></vztahy>
  <ucitele><ucitel><jmeno>Jan</jmeno><email>jan.testovaci@example.test</email><osobni_cislo>12345</osobni_cislo></ucitel></ucitele>
</predmet>`

test('Teachers\' e-mails in course texts are not passed on', () => {
  const course = parseCourseXml(COURSE_XML)
  const syllabus = parseCourseSyllabus(COURSE_XML)
  const out = JSON.stringify({ course, syllabus })
  assert.doesNotMatch(out, /@/)
  assert.doesNotMatch(out, /12345/)
  assert.match(syllabus.requirements, /^Konzultační hodiny jsou možné po domluvě s vyučujícím/)
  assert.match(syllabus.requirements, /Zkouška je písemná\.$/)
  const plan = parsePlanXml(`<stplan-export><nazev>P</nazev><bloky/><predmety>${COURSE_XML.replace(/<\?xml[^>]*>/, '')}</predmety></stplan-export>`)
  assert.doesNotMatch(JSON.stringify(plan), /@/)
})

test('Entities Bílá kniha escapes twice are decoded once more in course texts', () => {
  const course = parseCourseXml(COURSE_XML)
  const syllabus = parseCourseSyllabus(COURSE_XML)
  assert.equal(course.name, 'Genetika & testy')
  assert.equal(syllabus.lectures, '1. Grammar & Vocabulary')
  assert.equal(syllabus.literature, 'Wiley & Sons')
})

test('The FEL index decodes entities once, including numeric ones', () => {
  const row = (code: string, id: string, name: string) => `<tr><td class="stplan.bunka">${code}</td><td class="stplan.bunka"><a href="predmet${id}.html">${name}</a></td></tr>`
  const entries = parseCourseIndexEntries([row('B0TEST1', '1', 'Zna&#269;ky &amp;lt;HTML&amp;gt;'), row('B0TEST2', '2', 'Teorie&nbsp;her &#x10D;')].join('\n'))
  assert.deepEqual(entries.map(e => e.name), ['Značky &lt;HTML&gt;', 'Teorie her č'])
})

test('Courses can be found by the abbreviation everyone uses ("LAGA", "dbs")', () => {
  const row = (code: string, id: string, name: string) => `<tr><td>${code}</td><td><a href="predmet${id}.html">${name}</a></td></tr>`
  const entries = parseCourseIndexEntries([
    row('B0B01LAGA', '1', 'Lineární algebra'), row('BE5B01LAG', '2', 'Linear Algebra'), row('B0B36DBS', '3', 'Databázové systémy'),
    row('B3B33ROB', '4', 'Robotika'), row('B3B33LAR', '5', 'Laboratoře robotiky'),
  ].join('\n'))
  assert.deepEqual(searchIndex(entries, 'laga').map(e => e.code), ['B0B01LAGA'])
  assert.deepEqual(searchIndex(entries, 'DBS').map(e => e.code), ['B0B36DBS'])
  assert.deepEqual(searchIndex(entries, 'rob').map(e => e.code), ['B3B33ROB', 'B3B33LAR'], 'name matches first, no duplicates')
  assert.deepEqual(searchIndex(entries, 'b0b').map(e => e.code), ['B0B01LAGA', 'B0B36DBS'], 'code prefixes still come first')
})

test('A single course carries its lecture outline; the plan\'s courses stay without it', () => {
  assert.equal(parseCourseXml(COURSE_XML).outline, '1. Grammar & Vocabulary')
  const plan = parsePlanXml(`<stplan-export><nazev>P</nazev><bloky/><predmety>${COURSE_XML.replace(/<\?xml[^>]*>/, '')}</predmety></stplan-export>`)
  assert.equal(plan.courses[0].outline, undefined)
})

// ---- The FEL "all courses" page --------------------------------------------------------------

// A synthetic copy of the page: its real column layout and cell markup, made-up courses and
// teachers. The teachers' names must never appear in the output.
const LABELS = {
  code: 'Kód', name: 'Název předmětu', teachers: 'Vyučující', department: 'Katedra', language: 'Jazyk výuky',
  completion: 'Zakončení', credits: 'Kredity (ECTS)', range: 'Rozsah', season: 'Semestr', offered: 'Vypsán v&nbsp;semestru',
}
type Col = keyof typeof LABELS
const LAYOUT = Object.keys(LABELS) as Col[]
const TEACHERS = '<span class="stplan.vyucujici"><a href="https://usermap.example.test/profile/1">Jan Testovací</a><sup class="garant-flag" title="Garant předmětu">G</sup>, <a href="https://usermap.example.test/profile/2">Eva Zkušební</a></span>'
const offered = (codes: string) => codes ? `<span class="vypsan">${codes}</span>` : '<span class="nevypsan">Předmět není vypsán</span>'
const KATEDRA = '<a href="katedra13136.html">katedra testování</a>'
const COURSES: Record<Col, string>[] = [
  { code: 'B0TEST1', name: '<a href="predmet101.html">Signály &amp; systémy</a>', teachers: TEACHERS, department: KATEDRA, language: 'česky', completion: 'Z,ZK', credits: '6', range: '2P+2C+4D', season: 'Z', offered: offered('B261, B262') },
  { code: 'B0TEST2', name: '<a href="predmet102.html">Měření a zkoušky</a>', teachers: TEACHERS, department: KATEDRA, language: '', completion: 'KZ', credits: '4', range: '4s', season: 'L,Z', offered: offered('') },
  { code: 'BE0TEST3', name: '<a href="predmet103.html">Test Course</a>', teachers: '', department: '<a href="f3.html">Fakulta elektrotechnická</a>', language: 'anglicky', completion: 'ZK', credits: '', range: '', season: '*', offered: offered('B262') },
]
function indexPage(layout: Col[] = LAYOUT) {
  const cell = (c: Record<Col, string>, col: Col) => `<td ${col === 'range' ? `title="${c.range} - hodiny za týden" ` : ''}class="stplan.bunka">${c[col]}</td>`
  return `<table class="seznam.predmetu"><thead><tr>${layout.map(col => `<th class="stplan.zahlavi">${LABELS[col]}</th>`).join('')}</tr></thead>
<tbody>${COURSES.map(c => `<tr class="odd">\n${layout.map(col => cell(c, col)).join('\n')}\n</tr>`).join('\n')}</tbody></table>`
}
const EXPECTED = [
  { code: 'B0TEST1', id: '101', name: 'Signály & systémy', department: 'katedra testování', language: 'česky', completion: 'Z,ZK', credits: 6, range: '2P+2C+4D', season: 'winter', offered: ['B262', 'B261'] },
  { code: 'B0TEST2', id: '102', name: 'Měření a zkoušky', department: 'katedra testování', language: '', completion: 'KZ', credits: 4, range: '4s', season: 'both', offered: [] },
  { code: 'BE0TEST3', id: '103', name: 'Test Course', department: 'Fakulta elektrotechnická', language: 'anglicky', completion: 'ZK', credits: 0, range: '', season: 'unknown', offered: ['B262'] },
]

test('The FEL catalogue reads every column but the teachers', () => {
  const entries = parseCourseIndexEntries(indexPage())
  assert.deepEqual(entries, EXPECTED)
  assert.doesNotMatch(JSON.stringify(entries), /Testovací|Zkušební|usermap|Garant/)
})

test('Catalogue columns are found by their header, and a row that does not fit keeps only code and name', () => {
  // Teachers moved between the catalogue columns: still never read, every field still right.
  const moved = parseCourseIndexEntries(indexPage(['code', 'name', 'department', 'language', 'teachers', 'completion', 'credits', 'range', 'season', 'offered']))
  assert.deepEqual(moved, EXPECTED)
  assert.doesNotMatch(JSON.stringify(moved), /Testovací|Zkušební/)
  // A row missing a cell would shift every later cell by one: none of them is read.
  const short = parseCourseIndexEntries(indexPage().replace(`<td class="stplan.bunka">${KATEDRA}</td>`, ''))
  assert.deepEqual(short[0], { code: 'B0TEST1', id: '101', name: 'Signály & systémy', department: '', language: '', completion: '', credits: 0, range: '', season: 'unknown', offered: [] })
  assert.deepEqual(short.slice(1), EXPECTED.slice(1))
  // No header at all: code, id and name only.
  const bare = parseCourseIndexEntries(indexPage().replace(/<thead>[\s\S]*<\/thead>/, ''))
  assert.deepEqual(bare.map(e => [e.code, e.department, e.credits]), [['B0TEST1', '', 0], ['B0TEST2', '', 0], ['BE0TEST3', '', 0]])
})
