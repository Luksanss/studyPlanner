import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import type { Course, Enrollment, StudyState } from '../src/lib/model.ts'
import { checkRequisites, type RequisiteCheck } from '../src/lib/insights.ts'
import {
  applyHours, applyManual, attemptState, hoursByHand, weeklyHours, blankCourse, completionText, courseDeadlines, courseHistory, courseLinks, courseMeta,
  groupOptions, historyLine, hoursDraft, hoursProblem, hoursUserOwned, kosExtentKnown, historyText, historyTitle, isOffCatalogue, lastOfferedText, manualDraft, manualProblem,
  manualRange, metaText, offlineCourse, parseSelfStudy, placementOptions, recommendedText, requisiteSummary,
  requisiteText, seasonText, selfStudyInput, webLinkLabel, whereIs,
} from '../src/lib/course.ts'
import type { FeedEvent } from '../src/lib/sourceTypes.ts'

function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z', date = grade ? '30. 1. 2025' : ''): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date, teacher: '', source: 'synthetic test' }
}

function study(): StudyState {
  const s = initialState()
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7),
    enrollment('B2B31ZEOA', 'B242', 'F', 5),
    enrollment('B2B31ZEOA', 'B252', 'E', 5, 'Z,ZK', 'Z', '19. 6. 2026'),
    enrollment('B0B01STP', 'B252', 'F', 5),
    enrollment('B3B02FY2', 'B251', '', 6, 'Z,ZK', 'N'),
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''),
  ]
  s.plans[0].placements = { BAB31GEN: 'B261', B0B01STP: 'B262', B3B02FY2: 'B271' }
  return s
}

const course = (s: StudyState, code: string) => s.courses.find(c => c.code === code)!

test('Meta line: credits, weekly teaching hours and season', () => {
  const s = study()
  const opt = { ...course(s, 'B0B33OPT'), lectures: 4, practices: 2, labs: 0, season: 'both' as const }
  assert.equal(metaText(courseMeta(opt, 45)), '7 kr. · 4,5 h týdně · zima i léto')
  assert.equal(metaText(courseMeta({ ...opt, season: 'winter' }, 45)), '7 kr. · 4,5 h týdně · jen zima')
  assert.equal(courseMeta({ ...opt, hoursKnown: false }, 45).hours, '? h', 'unknown extent is not shown as 0')
  assert.deepEqual(['both', 'winter', 'summer', 'unknown'].map(v => seasonText(v as Course['season'])), ['zima i léto', 'jen zima', 'jen léto', 'období ?'])
})

test('Catalogue rows: completion, extent, recommended semester, last offering', () => {
  const s = study()
  const c: Course = { ...course(s, 'B0B33OPT'), completion: 'Z,ZK', range: '4P+2C', recommendedSemester: 4, offered: ['B261', 'B251'] }
  assert.equal(completionText(c.completion), 'Z, ZK')
  assert.equal(completionText(undefined), '')
  assert.equal(recommendedText(c), '4. semestr')
  assert.equal(recommendedText({ ...c, recommendedSemester: undefined }), '')
  assert.equal(lastOfferedText(c), 'zima 2026/27')
  assert.equal(manualRange({ ...c, lectures: 2, practices: 0, labs: 1.5, hoursKnown: true }), '2P+1,5L')
  assert.equal(manualRange({ ...c, hoursKnown: false }), '')
})

test('Placement options: unplaced plus the four semesters, the current one marked', () => {
  const options = placementOptions()
  assert.deepEqual(options.map(o => o.value), ['', 'B261', 'B262', 'B271', 'B272'])
  assert.equal(options[0].label, 'Nezařazeno')
  assert.equal(options[1].label, 'Zima 2026/27 · probíhá')
  assert.equal(options[2].label, 'Léto 2026/27')
})

test('Self-study input: empty is unknown, never 0', () => {
  assert.equal(parseSelfStudy(''), null)
  assert.equal(parseSelfStudy('  '), null)
  assert.equal(parseSelfStudy('0'), 0)
  assert.equal(parseSelfStudy('2,5'), 2.5)
  assert.equal(parseSelfStudy('-1'), undefined)
  assert.equal(parseSelfStudy('200'), undefined)
  assert.equal(selfStudyInput(3.5), '3,5')
  assert.equal(selfStudyInput(null), '')
})

test('Enrolment conditions: summary and row text', () => {
  const s = study()
  const target: Course = { ...course(s, 'B0B33OPT'), requisites: ['Podmínkou zápisu na tento předmět je, že student již dříve zapsal předmět B0B01LAGA.'] }
  const checks = checkRequisites(s, target)
  assert.deepEqual(requisiteSummary(checks), { kind: 'ok', label: 'splněno' })
  assert.equal(requisiteText(checks[0]), 'Lineární algebra (B0B01LAGA) · splněno 30. 1. 2025')
  assert.deepEqual(requisiteSummary([]), { kind: 'none', label: '—' })

  const base = checks[0]
  const planned: RequisiteCheck = { ...base, status: 'planned', when: 'Léto 2026/27' }
  const missing: RequisiteCheck = { ...base, status: 'missing', when: null, ok: false }
  assert.equal(requisiteText(planned), 'Lineární algebra (B0B01LAGA) · v plánu Léto 2026/27')
  assert.equal(requisiteText(missing), 'Lineární algebra (B0B01LAGA) · chybí')
  assert.deepEqual(requisiteSummary([base, missing]), { kind: 'broken', label: 'nesplněno' })
  const group: RequisiteCheck = { ...base, code: null, name: null, status: 'unknown', when: null, requisite: { ...base.requisite, code: null, group: 'BEZBM' } }
  assert.equal(requisiteText(group), 'ze skupiny BEZBM · nelze ověřit')
  assert.deepEqual(requisiteSummary([group]), { kind: 'unknown', label: 'nelze ověřit' }, 'nothing checked is not "splněno"')
  assert.deepEqual(requisiteSummary([base, group]), { kind: 'ok', label: 'splněno' })
})

test('History lines: grade with date, credit only, in progress', () => {
  const s = study()
  assert.deepEqual(courseHistory(s, 'B2B31ZEOA').map(e => historyText(historyLine(e))), ['Léto 2025/26 · E · 19. 6. 2026', 'Léto 2024/25 · F · 30. 1. 2025'])
  const fy2 = historyLine(courseHistory(s, 'B3B02FY2')[0])
  assert.equal(historyText(fy2), 'Zima 2025/26 · zápočet N')
  assert.equal(fy2.tone, 'bad')
  assert.equal(historyLine(courseHistory(s, 'BAB31GEN')[0]).result, 'probíhá')
  assert.equal(historyTitle(courseHistory(s, 'B3B02FY2')), 'Minule')
  assert.equal(historyTitle(courseHistory(s, 'B2B31ZEOA')), 'Historie')
  assert.equal(historyTitle(courseHistory(s, 'BAB31GEN')), 'Historie', 'an enrollment still running is not "last time"')
})

test('Attempts: a course not passed after an enrollment has one left (SZŘ čl. 6)', () => {
  const s = study()
  assert.equal(attemptState(courseHistory(s, 'B0B01STP')), 'last', 'F, not passed yet')
  assert.equal(attemptState(courseHistory(s, 'B3B02FY2')), 'last', 'zápočet N counts as failed')
  assert.equal(attemptState(courseHistory(s, 'B2B31ZEOA')), null, 'failed, then passed')
  assert.equal(attemptState(courseHistory(s, 'BAB31GEN')), null, 'first enrollment still running')
  assert.equal(attemptState([enrollment('X1', 'B241', 'F', 4), enrollment('X1', 'B251', 'F', 4)]), 'none')

  const pastNoGrade = enrollment('X2', 'B251', '', 5, 'Z,ZK', 'Z')
  assert.equal(attemptState([pastNoGrade]), 'last', 'a past enrollment without a pass used one up, even with no F or N')
  assert.equal(attemptState([enrollment('X2', 'B252', '', 5, 'Z,ZK', '')]), 'last', 'past, no result at all')
  assert.equal(attemptState([pastNoGrade, enrollment('X2', 'B261', '', 5, 'Z,ZK', '')]), 'last', 'the running second enrollment is the last one')
  assert.equal(attemptState([pastNoGrade, enrollment('X2', 'B252', '', 5, 'Z,ZK', 'Z')]), 'none', 'two past enrollments without a pass')
  assert.equal(attemptState([enrollment('X2', 'B261', '', 5, 'Z,ZK', 'Z')]), null, 'zápočet so far in the running semester: nothing used up yet')
  assert.equal(attemptState([enrollment('X2', 'B261', 'F', 5)]), 'last', 'failed in the running semester')
})

test('Deadlines: only this course, upcoming, soonest first', () => {
  const now = Date.parse('2026-12-12T10:00:00Z')
  const ev = (uid: string, start: string, courseCode: string | null): FeedEvent => ({ uid, summary: uid, start, end: null, allDay: false, location: '', description: '', categories: [], courseCode })
  const events = [ev('later', '2027-01-07T09:00:00Z', 'B0B33OPT'), ev('past', '2026-12-01T09:00:00Z', 'B0B33OPT'), ev('other', '2026-12-14T09:00:00Z', 'B4B33RPZ'), ev('soon', '2026-12-18T09:00:00Z', 'B0B33OPT'), ev('far', '2027-06-01T09:00:00Z', 'B0B33OPT')]
  assert.deepEqual(courseDeadlines(events, 'B0B33OPT', now).map(e => e.uid), ['soon', 'later'])
})

test('Links: labelled by host, invalid URLs dropped', () => {
  assert.equal(webLinkLabel('https://moodle.fel.cvut.cz/courses/B0B33OPT'), 'Moodle')
  assert.equal(webLinkLabel('https://cw.fel.cvut.cz/wiki/courses/b0b33opt/start'), 'CourseWare')
  assert.equal(webLinkLabel('https://example.org/'), 'Web předmětu')
  const s = study()
  const c: Course = { ...course(s, 'B0B33OPT'), bkLink: 'https://bilakniha.cvut.cz/cs/predmet1.html', webLink: 'javascript:alert(1)', surveyLink: 'https://anketa.is.cvut.cz/x/' }
  assert.deepEqual(courseLinks(c).map(l => l.label), ['KOS', 'Bílá kniha', 'Anketa'])
  assert.deepEqual(courseLinks({ ...c, kosLink: '', webLink: 'https://cw.fel.cvut.cz/b261/courses/x' }).map(l => `${l.label} ${l.href}`), [
    'KOS https://kos.cvut.cz/course-syllabus/B0B33OPT',
    'Bílá kniha https://bilakniha.cvut.cz/cs/predmet1.html',
    'CourseWare https://cw.fel.cvut.cz/b261/courses/x',
    'Anketa https://anketa.is.cvut.cz/x/',
  ])
})

test('Off catalogue: no catalogue data after a sync, or unknown to the bundled catalogue', () => {
  const s = study()
  const synced: Course = { ...course(s, 'B0B33OPT'), syncedAt: '2026-12-12T08:00:00Z' }
  assert.equal(isOffCatalogue(s, course(s, 'B0B33OPT')), false, 'never synced, in the bundled catalogue')
  assert.equal(isOffCatalogue(s, blankCourse('BV002FC')), true, 'never synced, unknown code')
  s.catalogue = { source: 'bilakniha', planId: '30018325', syncedAt: '2026-12-12T08:00:00Z', generatedAt: null }
  assert.equal(isOffCatalogue(s, synced), false)
  assert.equal(isOffCatalogue(s, course(s, '2241050')), true, 'synced study, but this course got no catalogue data')
})

test('Manual form: validated like the old dialog, hours known once entered', () => {
  const draft = { ...manualDraft(blankCourse('BV002FC')), name: 'Fyzikální čtvrtky', credits: '1' }
  assert.equal(draft.lectures, '', 'unknown hours start empty, not 0')
  assert.equal(manualDraft(blankCourse('BV002FC')).credits, '', 'a new course starts with empty credits')
  assert.equal(manualProblem(draft), '')
  assert.match(manualProblem({ ...draft, code: 'b0' }), /kód/)
  assert.match(manualProblem({ ...draft, name: ' ' }), /název/)
  assert.match(manualProblem({ ...draft, credits: '' }), /kredity/i)
  assert.match(manualProblem({ ...draft, credits: '2.5' }), /celé číslo/)
  assert.match(manualProblem({ ...draft, labs: '81' }), /Hodiny/)

  const unknown = applyManual(blankCourse('BV002FC'), draft)
  assert.equal(unknown.hoursKnown, false)
  assert.equal(unknown.selfStudy, null)
  const known = applyManual(blankCourse('BV002FC'), { ...draft, lectures: '2', group: 'electiveCore', completion: 'KZ', season: 'winter' })
  assert.deepEqual([known.hoursKnown, known.lectures, known.practices, known.role, known.completion, known.season], [true, 2, 0, 'PV', 'KZ', 'winter'])
  assert.equal(applyManual(known, { ...manualDraft(known), completion: '' }).completion, undefined, '"nevím" clears completion')
  assert.deepEqual(groupOptions('other').map(o => o.label), ['Odborné povinně volitelné', 'Volitelné'])
  assert.equal(groupOptions('core').length, 3, 'keeps a group outside the two offered')
})

test('Offline fallback uses the bundled data and fills the Anketa link', () => {
  const c = offlineCourse('B0B36DBS')!
  assert.equal(c.name, 'Databázové systémy')
  // The bundled data has no offering history, so the link opens the Anketa results overview.
  assert.equal(c.surveyLink, 'https://anketa.is.cvut.cz/html/anketa-nova/results')
  assert.equal(offlineCourse('XXX123'), null)
})

test('Hours by hand: only for catalogue courses whose KOS extent has no weekly hours', () => {
  assert.deepEqual(['4P+2C', '3P+1L+2C', '2P+1,5L', '12S'].map(kosExtentKnown), [true, true, true, true])
  assert.deepEqual(['4s', '2s', '14KP+6KC', '', undefined].map(kosExtentKnown), [false, false, false, false, false])

  const s = study()
  const proj: Course = { ...course(s, 'BBPROJ4'), range: '4s', hoursKnown: false, syncedAt: '2026-12-12T08:00:00Z' }
  assert.equal(hoursUserOwned(proj), true)
  assert.equal(hoursUserOwned({ ...proj, range: '2P+2C', hoursKnown: true }), false, 'KOS hours stay read-only')
  assert.equal(hoursUserOwned({ ...proj, syncedAt: undefined }), false, 'not from the catalogue: the manual form covers it')

  assert.deepEqual(hoursDraft(proj), { lectures: '', practices: '', labs: '' }, 'unknown hours start empty')
  assert.equal(hoursProblem({ lectures: '2', practices: '1,5', labs: '' }), '')
  assert.match(hoursProblem({ lectures: '81', practices: '', labs: '' }), /0 do 80/)
  assert.match(hoursProblem({ lectures: 'x', practices: '', labs: '' }), /0 do 80/)

  const entered = applyHours(proj, { lectures: '', practices: '1,5', labs: '' })
  assert.deepEqual([entered.lectures, entered.practices, entered.labs, entered.hoursKnown], [0, 1.5, 0, true])
  assert.equal(entered.range, '4s', 'the KOS extent itself is untouched')
  assert.deepEqual(hoursDraft(entered), { lectures: '0', practices: '1,5', labs: '0' })
  assert.equal(hoursUserOwned(entered), true, 'still editable after saving')
  assert.equal(applyHours(entered, { lectures: '', practices: '', labs: '' }).hoursKnown, false, 'all empty is unknown again')
})

test('Hand-entered hours are marked, so a legacy 0 h is not shown as the user\'s', () => {
  const s = study()
  const proj: Course = { ...course(s, 'BBPROJ4'), range: '4s', hoursKnown: false, syncedAt: '2026-12-12T08:00:00Z' }
  const saved = applyHours(proj, { lectures: '', practices: '1,5', labs: '' })
  assert.equal(saved.hoursSource, 'user')
  assert.equal(hoursByHand(saved), true)
  assert.equal(weeklyHours(saved, 45), 1.125)
  const cleared = applyHours(saved, { lectures: '', practices: '', labs: '' })
  assert.deepEqual([cleared.hoursKnown, cleared.hoursSource], [false, undefined], 'cleared back to unknown drops the mark')

  // A V1 import or old backup: hoursKnown true with 0 h, no mark.
  const legacy: Course = { ...proj, hoursKnown: true, lectures: 0, practices: 0, labs: 0 }
  assert.equal(hoursByHand(legacy), false, 'not shown as "ručně 0 h"')
  assert.equal(weeklyHours(legacy, 45), null, 'the header says "? h", not 0 h')
  assert.equal(courseMeta(legacy, 45).hours, '? h')
  assert.equal(weeklyHours({ ...legacy, range: '2P+2C', lectures: 2, practices: 2 }, 45), 3, 'KOS hours are unaffected')

  const manual = applyManual(blankCourse('BV002FC'), { ...manualDraft(blankCourse('BV002FC')), name: 'Fyzikální čtvrtky', credits: '1', lectures: '2' })
  assert.equal(manual.hoursSource, 'user', 'the off-catalogue form marks typed hours too')
  assert.equal(applyManual(manual, { ...manualDraft(manual), lectures: '', practices: '', labs: '' }).hoursSource, undefined)
})

test('Where an existing course is, in a sentence that declines the semester', () => {
  const s = study()
  assert.equal(whereIs(s, 'B0B01LAGA', undefined), 'Máš ho splněný.')
  assert.equal(whereIs(s, 'BAB31GEN', 'B261'), 'Máš ho v plánu na zimu 2026/27.')
  assert.equal(whereIs(s, 'B0B01STP', 'B262'), 'Máš ho v plánu na léto 2026/27.')
  assert.equal(whereIs(s, 'B0B01DRN', null), 'Máš ho v zásobníku.')
})

test('A pre-enrolled future semester reads "zapsáno" in the history, only the current one "probíhá"', () => {
  assert.equal(historyLine(enrollment('B0B01STP', 'B262', '', 5, 'Z,ZK', '')).result, 'zapsáno')
  assert.equal(historyLine(enrollment('BAB31GEN', 'B261', '', 3, 'ZK', '')).result, 'probíhá')
  assert.equal(historyLine(enrollment('B0B01MA1A', 'B241', '', 6, 'Z,ZK', '')).result, 'bez výsledku')
})
