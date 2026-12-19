import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment, StudyState } from '../src/lib/model.ts'
import type { CatalogueEntry } from '../src/lib/sourceTypes.ts'
import {
  catalogueRows, chips, clearFilters, countsToward, DEFAULT_FILTERS, departmentLabel, emptySuggestions, extentHours, filterRows, fitsIn,
  forMe, isBachelorCode, matchesText, planContext, semesterOptions, sortRows, type CatalogueFilters,
} from '../src/lib/catalog.ts'

function enrollment(code: string, semester: string, grade: string, credits: number): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion: 'Z,ZK', assessment: grade ? 'Z' : '', role: 'P', date: '', teacher: '', source: 'synthetic test' }
}

// Synthetic list rows in the shape of GET /api/catalogue (no teachers, made-up departments).
const entry = (code: string, name: string, credits: number, range: string, season: CatalogueEntry['season'], offered: string[], extra: Partial<CatalogueEntry> = {}): CatalogueEntry =>
  ({ code, id: `9${code.length}${credits}`, name, department: 'katedra testů', language: 'česky', completion: 'Z,ZK', credits, range, season, offered, ...extra })

const ENTRIES: CatalogueEntry[] = [
  entry('B3B33KUI', 'Kybernetika a umělá inteligence', 6, '2P+2C', 'summer', ['B262']),
  entry('B0B36DBS', 'Databázové systémy', 6, '2P+2C+4D', 'summer', ['B262'], { department: 'katedra počítačů' }),
  entry('B4B01NUM', 'Numerické metody', 6, '2P+2C', 'winter', ['B261']),
  entry('B3B33ROB', 'Robotika', 5, '2P+2L', 'winter', []),
  entry('B0B01LGR', 'Logika a grafy', 5, '2P+2S', 'both', ['B262', 'B261']),
  entry('B0B01LAGA', 'Lineární algebra', 7, '4P+2C', 'winter', ['B261']),
  entry('B6B99XYZ', 'Bakalářský mimo plán', 4, '2P+2C', 'summer', ['B262'], { language: 'anglicky' }),
  entry('B4M99MGR', 'Magisterský předmět', 6, '2P+2C', 'winter', ['B261']),
  entry('BBPROJ4', 'Projekt bakalářský', 4, '4s', 'both', ['B262', 'B261']),
]

function study(): StudyState {
  const s = initialState()
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'C', 7),
    enrollment('B0B01STP', 'B252', 'F', 5),
    enrollment('BAB31GEN', 'B261', '', 3),
  ]
  s.plans[0].placements = { BAB31GEN: 'B261', B0B01STP: 'B262', B4B36ZUI: 'B262', B3B02FY2: 'B271', B2B38EMBA: 'B271', BBAP20: 'B272' }
  s.courses = s.courses.map(c => (c.code === 'B3B33KUI' ? { ...c, starred: true } : c))
  s.catalogue = { source: 'bilakniha', planId: '30018325', syncedAt: '2026-12-16T07:00:00Z', generatedAt: null }
  return s
}

test('Extent to weekly hours: home preparation is not teaching; KOS forms without hours are unknown', () => {
  assert.equal(extentHours('2P+2C', 45), 3)
  assert.equal(extentHours('2P+2C+4D', 45), 3)
  assert.equal(extentHours('2P + 2L', 60), 4)
  assert.equal(extentHours('4s', 45), null)
  assert.equal(extentHours('14KP+6KC', 45), null)
  assert.equal(extentHours('', 45), null)
})

test('Bachelor codes, including English, combined and old forms', () => {
  for (const code of ['B0B01LAGA', 'BAB31GEN', 'BE5B33ALG', 'BD6B36DBS', 'A4B36ACM1', 'AE0B13PTE']) assert.ok(isBachelorCode(code), code)
  for (const code of ['B4M33DZO', 'BE2M32PRSA', 'XP33VID', 'BBAP20']) assert.ok(!isBachelorCode(code), code)
})

test('Rows join the FEL list, the plan and the study once per code', () => {
  const s = study()
  const rows = catalogueRows(s, ENTRIES, null)
  const by = (code: string) => rows.find(r => r.code === code)!
  assert.equal(new Set(rows.map(r => r.code)).size, rows.length)
  assert.equal(by('B3B33KUI').filterRole, 'electiveCore')
  assert.equal(by('B3B33KUI').hours, 3)
  assert.ok(by('B3B33KUI').mine && by('B3B33KUI').course?.starred)
  assert.equal(by('B6B99XYZ').filterRole, 'outside')
  assert.ok(!by('B6B99XYZ').mine && by('B6B99XYZ').bachelor)
  assert.ok(!by('B4M99MGR').bachelor)
  const bio = by('2241050')
  assert.ok(bio.outsideFel, 'a study course the FEL list lacks')
  assert.equal(bio.kosId, null)
  assert.ok(!by('B0B01LAGA').outsideFel)
  // BBPROJ4: the list has no weekly hours ("4s"); hours the user typed count.
  s.courses = s.courses.map(c => (c.code === 'BBPROJ4' ? { ...c, lectures: 2, practices: 0, labs: 0, hoursKnown: true, hoursSource: 'user' as const } : c))
  assert.equal(catalogueRows(s, ENTRIES, null).find(r => r.code === 'BBPROJ4')!.hours, 1.5)
  // Offline: only the study's own courses remain, none of them "outside the list".
  const offline = catalogueRows(s, null, null)
  assert.ok(offline.every(r => r.mine && !r.outsideFel))
  assert.ok(!offline.some(r => r.code === 'B6B99XYZ'))
})

test('"Pro mě": passed, planned, fits by season, room and limit, else why not', () => {
  const s = study()
  const ctx = planContext(s)
  const rows = catalogueRows(s, ENTRIES, null)
  const me = (code: string) => forMe(ctx, rows.find(r => r.code === code)!)
  assert.deepEqual(me('B0B01LAGA'), { kind: 'passed', detail: 'C · zima 2024/25' })
  assert.deepEqual(me('B3B02FY2'), { kind: 'placed', semester: 'Zima 2027' })
  const kui = me('B3B33KUI')
  assert.equal(kui.kind, 'fits')
  assert.deepEqual(kui.kind === 'fits' && kui.semesters, ['B262'], 'summer, never the current or the thesis semester')
  assert.deepEqual(kui.kind === 'fits' && kui.counts, { text: 'Odborné PV · chybí 8 kr.', short: true }, 'ZUI (6 kr.) is planned')
  const lgr = me('B0B01LGR')
  assert.deepEqual(lgr.kind === 'fits' && lgr.semesters, ['B262', 'B271'])
  const rob = me('B3B33ROB')
  assert.equal(rob.kind === 'fits' && rob.offeredNow, false, 'fits, but not offered now')
  assert.deepEqual(me('2241050'), { kind: 'outside', detail: 'údaje doplň ručně' }, 'the seed has no hours for it')
  // A weekly limit rules out a semester that would go over it.
  const tight = { ...s, settings: { ...s.settings, weekBudget: semesterLoadKnown(s, 'B262') + 2 } }
  const tightRow = catalogueRows(tight, ENTRIES, null).find(r => r.code === 'B3B33KUI')!
  assert.deepEqual(fitsIn(planContext(tight), tightRow), [])
  assert.deepEqual(forMe(planContext(tight), tightRow), { kind: 'nowhere', reason: 'přes týdenní limit', repeat: false })
  // A full semester has no room under 40 credits.
  const full = study()
  full.courses.push({ ...full.courses[0], code: 'B0B99BIG', name: 'Velký', credits: 30 })
  full.plans[0].placements.B0B99BIG = 'B262'
  const fullCtx = planContext(full)
  const kuiFull = catalogueRows(full, ENTRIES, null).find(r => r.code === 'B3B33KUI')!
  assert.deepEqual(forMe(fullCtx, kuiFull), { kind: 'nowhere', reason: 'v semestru není místo', repeat: false })
  assert.deepEqual(countsToward(ctx, { group: null, role: null }), { text: 'Volitelné', short: false })
})

function semesterLoadKnown(s: StudyState, id: string) {
  return planContext(s).semesters[id].load
}

test('"Do semestru" lists all four semesters with credits and warnings', () => {
  const s = study()
  const ctx = planContext(s)
  const kui = catalogueRows(s, ENTRIES, null).find(r => r.code === 'B3B33KUI')!
  const options = semesterOptions(ctx, kui)
  assert.deepEqual(options.map(o => [o.label, o.current, o.to - o.from, o.warning]), [
    ['Zima 2026', true, 6, 'v zimě nebývá vypsán'],
    ['Léto 2027', false, 6, null],
    ['Zima 2027', false, 6, 'v zimě nebývá vypsán'],
    ['Léto 2028', false, 6, null],
  ])
  assert.equal(options[1].from, ctx.semesters.B262.credits)
})

test('Filters: scope, roles, season chips, bands, text without accents, taken courses', () => {
  const s = study()
  const ctx = planContext(s)
  const rows = catalogueRows(s, ENTRIES, null)
  const codes = (f: Partial<CatalogueFilters>) => filterRows(ctx, rows, { ...DEFAULT_FILTERS, ...f }).map(r => r.code).sort()
  assert.ok(!codes({}).includes('B6B99XYZ'), 'Můj plán BIO leaves out courses outside the plan')
  assert.ok(codes({ scope: 'bachelor' }).includes('B6B99XYZ'))
  assert.ok(!codes({ scope: 'bachelor' }).includes('B4M99MGR'))
  assert.ok(codes({ scope: 'all' }).includes('B4M99MGR'))
  assert.deepEqual(codes({ scope: 'all', roles: ['outside'] }), ['B4M99MGR', 'B6B99XYZ'])
  assert.ok(codes({ roles: ['electiveCore'] }).every(code => s.courses.find(c => c.code === code)?.group === 'electiveCore'))
  assert.deepEqual(codes({ scope: 'all', seasons: ['both'], offeredNow: true }), ['B0B01LGR', 'BBPROJ4'])
  assert.ok(codes({ seasons: ['winter'] }).includes('B0B01LGR'), 'a course taught in both is taught in winter too')
  assert.deepEqual(codes({ scope: 'all', credits: ['4-5'], languages: ['anglicky'] }), ['B6B99XYZ'])
  assert.deepEqual(codes({ starredOnly: true }), ['B3B33KUI'])
  assert.ok(!codes({ hideTaken: true }).includes('B0B01LAGA') && !codes({ hideTaken: true }).includes('B3B02FY2'))
  assert.deepEqual(codes({ scope: 'all', department: 'katedra počítačů' }), ['B0B36DBS'])
  assert.ok(matchesText({ code: 'B0B01LGR', name: 'Logika a grafy', nameEn: 'Logic and Graphs' }, 'logic graphs'))
  assert.ok(matchesText({ code: 'B4B01NUM', name: 'Numerické metody', nameEn: '' }, 'numericke'))
  assert.ok(matchesText({ code: 'B4B01NUM', name: 'Numerické metody', nameEn: '' }, 'b4b01'))
  assert.ok(!matchesText({ code: 'B4B01NUM', name: 'Numerické metody', nameEn: '' }, 'robot'))
})

test('Chips remove one filter each; an empty result suggests what to loosen', () => {
  const s = study()
  const ctx = planContext(s)
  const rows = catalogueRows(s, ENTRIES, null)
  const f: CatalogueFilters = { ...DEFAULT_FILTERS, roles: ['electiveCore'], seasons: ['winter'], query: 'kybernetika' }
  assert.deepEqual(chips(f).map(c => c.label), ['Odborné PV', 'Semestr: zima'])
  assert.deepEqual(chips(f)[1].without(f).seasons, [])
  assert.equal(filterRows(ctx, rows, f).length, 0)
  const tips = emptySuggestions(ctx, rows, f)
  assert.deepEqual(tips.map(t => t.label), ['Bez filtru Semestr: zima', 'Zrušit filtry'])
  assert.equal(filterRows(ctx, rows, tips[0].filters).length, 1)
  const wider = emptySuggestions(ctx, rows, { ...DEFAULT_FILTERS, query: 'mimo plán' })
  assert.deepEqual(wider.map(t => t.label), ['Hledat v Bakalářských FEL'])
  assert.deepEqual(clearFilters({ ...f, scope: 'all' }), { ...DEFAULT_FILTERS, scope: 'all', query: 'kybernetika' })
})

test('Relevance: open before planned before passed, starred and missing groups first', () => {
  const s = study()
  const ctx = planContext(s)
  const rows = catalogueRows(s, ENTRIES, null).filter(r => ['B3B33KUI', 'B0B36DBS', 'B3B33ROB', 'B0B01LAGA', 'B3B02FY2', 'B6B99XYZ'].includes(r.code))
  assert.deepEqual(sortRows(ctx, rows, 'relevance').map(r => r.code), ['B3B33KUI', 'B0B36DBS', 'B3B33ROB', 'B6B99XYZ', 'B3B02FY2', 'B0B01LAGA'])
  assert.deepEqual(sortRows(ctx, rows, 'credits').map(r => r.credits), [7, 6, 6, 6, 5, 4])
  assert.equal(sortRows(ctx, rows, 'code')[0].code, 'B0B01LAGA')
  assert.equal(sortRows(ctx, rows, 'hoursPerCredit')[0].hours! / sortRows(ctx, rows, 'hoursPerCredit')[0].credits <= 0.6, true)
})

test('The FEL list is saved for next time; offline, the saved copy is shown', async () => {
  const { loadCatalogueList, SourceError } = await import('../src/lib/sources.ts')
  const store = new Map<string, Response>()
  const g = globalThis as unknown as { caches?: unknown; fetch: typeof fetch }
  const realFetch = g.fetch
  g.caches = { open: async () => ({ match: async (url: string) => store.get(url)?.clone(), put: async (url: string, r: Response) => { store.set(url, r) } }) }
  const body = JSON.stringify({ source: 'bilakniha', generatedAt: null, fetchedAt: '2026-12-17T08:00:00Z', data: ENTRIES })
  try {
    let seen = 0
    g.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch
    const first = await loadCatalogueList(bytes => { seen = bytes }, true)
    assert.equal(first.entries.length, ENTRIES.length)
    assert.equal(first.offline, false)
    assert.ok(seen > 0, 'progress is reported in bytes')
    assert.equal(store.size, 1, 'saved in Cache Storage')
    g.fetch = (async () => { throw new TypeError('offline') }) as typeof fetch
    const offline = await loadCatalogueList(undefined, true)
    assert.equal(offline.offline, true)
    assert.equal(offline.entries.length, ENTRIES.length)
    assert.equal(offline.savedAt, first.savedAt)
    store.clear()
    await assert.rejects(loadCatalogueList(undefined, true), SourceError)
    g.fetch = (async () => new Response(JSON.stringify({ error: 'Bílá kniha teď neodpovídá.' }), { status: 502 })) as typeof fetch
    await assert.rejects(loadCatalogueList(undefined, true), /Bílá kniha teď neodpovídá/)
  } finally {
    g.fetch = realFetch
    delete g.caches
  }
})

test('Department: a course outside the FEL list with a numeric code is from another faculty', () => {
  assert.equal(departmentLabel({ code: 'B3B33KUI', department: 'katedra kybernetiky', outsideFel: false }), 'katedra kybernetiky')
  assert.equal(departmentLabel({ code: '2241050', department: '', outsideFel: true }), 'jiná fakulta')
  // A FEL code that the list happens to miss is not another faculty's.
  assert.equal(departmentLabel({ code: 'BV002FC', department: '', outsideFel: true }), '')
  assert.equal(departmentLabel({ code: '2241050', department: '', outsideFel: false }), '')
})
