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
