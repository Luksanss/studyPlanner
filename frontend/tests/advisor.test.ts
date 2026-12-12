import test from 'node:test'
import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment, StudyState } from '../src/lib/model.ts'
import {
  applyEvent, buildRequest, buildStudentContext, citationUrl, emptyProfile, emptyStore, KEEP_RECENT, mergeProfile,
  parseInline, parseNdjson, parseRich, parseStore, pinnedRules, RULE_DOCUMENTS, serializeStore,
  type AdvisorEvent, type AdvisorStore, type ChatMessage,
} from '../src/lib/advisor.ts'
import {
  advisorConfig, codeLevel, createCatalogue, describeError, echoContent, handleAdvisor, pendingToolUses, runAdvisor, runTool,
  TOOLS, validateAdvisorRequest, type AdvisorClient, type Catalogue, type CourseDetail,
} from '../server/advisor.ts'
import { parseRules, RULES, ruleTopics, rulesText } from '../server/knowledge/digest.ts'

// Synthetic study data only: no real names, grades or transcripts.

function enrollment(code: string, semester: string, grade: string, credits: number, completion = 'Z,ZK', assessment = 'Z'): Enrollment {
  return { id: `${semester}:${code}`, code, semester, grade, credits, completion, assessment, role: 'P', date: '30. 1. 2025', teacher: 'Testovací Učitel', source: 'synthetic.pdf' }
}

function study(): StudyState {
  const s = initialState()
  s.settings.name = 'Jana Vzorová'
  s.enrollments = [
    enrollment('B0B01LAGA', 'B241', 'B', 7),
    enrollment('BAB37ZPR', 'B241', 'A', 6),
    enrollment('B0B01MA1A', 'B241', 'D', 6),
    enrollment('BAB36PRGA', 'B242', 'C', 6),
    enrollment('B0B01STP', 'B252', 'F', 5),
    enrollment('BAB31GEN', 'B261', '', 3, 'ZK', ''),
  ]
  s.plans[0].placements = { BAB31GEN: 'B261', B0B01STP: 'B262', B4B36ZUI: 'B262', BBAP20: 'B272' }
  return s
}

// ---- Context builder ----------------------------------------------------------------------

test('Context: grades per semester, repeats, plan and interests, without the name or teachers', () => {
  const profile = { ...emptyProfile(), likes: ['programování'], selfStudyHours: 10 }
  const c = buildStudentContext(study(), profile, new Date('2026-12-12T10:00:00Z'))
  const json = JSON.stringify(c)
  assert.ok(!json.includes('Jana'), 'the name never leaves the browser')
  assert.ok(!json.includes('Testovací Učitel') && !json.includes('synthetic.pdf'), 'no teachers or file names')
  assert.equal(c.today, '2026-12-12')
  assert.deepEqual(c.history.map(h => h.semester), ['B241', 'B242', 'B252', 'B261'])
  const ma1 = c.history[0].courses.find(x => x.code === 'B0B01MA1A')!
  assert.deepEqual([ma1.grade, ma1.result, ma1.name], ['D', 'passed', 'Matematická analýza 1'])
  assert.equal(c.history[3].courses[0].result, 'pending')
  assert.deepEqual(c.toRepeat, [{ code: 'B0B01STP', name: 'Statistika a pravděpodobnost' }])
  assert.equal(c.currentSemester.id, 'B261')
  const summer = c.plan.semesters.find(x => x.id === 'B262')!
  assert.deepEqual(summer.courses.map(x => x.code).sort(), ['B0B01STP', 'B4B36ZUI'])
  assert.equal(summer.credits, 11)
  assert.ok(c.plan.unplaced.some(x => x.code === 'B3B02FY2'), 'compulsory courses not placed yet are listed')
  assert.ok(!c.plan.unplaced.some(x => x.code === 'B0B01LAGA'), 'passed courses are not')
  assert.equal(c.settings.weeklyLimit, null)
  assert.deepEqual(c.interests.likes, ['programování'])
  const year = c.years.find(y => y.year === '2024/25')!
  assert.deepEqual([year.earned, year.enrolled], [25, 25])
})

test('Pinned rules: a thin year and a thin semester are flagged with their citations', () => {
  const r = pinnedRules(study())
  assert.match(r.headline, /40 kr\./)
  const year = r.checks.find(c => c.text.startsWith('Rok 2026/27'))!
  assert.equal(year.tone, 'warn')
  assert.deepEqual(year.cites, ['SZŘ čl. 14 odst. 4', 'SZŘ čl. 14 odst. 7'])
  const summer = r.checks.find(c => c.text.startsWith('Léto 2026/27'))!
  assert.equal(summer.tone, 'warn')
  assert.deepEqual(summer.cites, ['SD FEL 2026/04 čl. 2.1.2'])
  for (const c of r.checks) for (const cite of c.cites) assert.ok(citationUrl(cite), `${cite} links to a document`)
})

// ---- Conversation store and request building -----------------------------------------------

function msg(id: string, role: 'user' | 'assistant', text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, parts: [{ type: 'text', text }], status: role === 'assistant' ? 'done' : undefined, createdAt: '2026-12-12T10:00:00Z', ...extra }
}

test('Request: recent turns verbatim, failed replies skipped, older turns summarised in batches', () => {
  const ctx = buildStudentContext(study(), emptyProfile())
  const store: AdvisorStore = { ...emptyStore(), messages: [msg('u1', 'user', 'Ahoj'), msg('a1', 'assistant', 'Chyba', { status: 'error' }), msg('u2', 'user', 'Ještě jednou')] }
  const small = buildRequest(store, ctx)
  assert.deepEqual(small.messages, [{ role: 'user', content: 'Ahoj\n\nJeště jednou' }])
  assert.equal(small.summarize, undefined)

  const long: ChatMessage[] = []
  for (let i = 0; i < 10; i++) long.push(msg(`u${i}`, 'user', `otázka ${i}`), msg(`a${i}`, 'assistant', `odpověď ${i}`))
  long.push(msg('u10', 'user', 'poslední'))
  const req = buildRequest({ ...emptyStore(), messages: long }, ctx)
  assert.equal(req.messages.length, KEEP_RECENT - 1, 'the window starts at a user turn')
  assert.equal(req.messages[0].role, 'user')
  assert.equal(req.messages.at(-1)!.content, 'poslední')
  assert.ok(req.summarize && req.summarize.messages.length === 21 - req.messages.length)
  assert.equal(req.summarize!.previous, null)
  assert.equal(req.summarize!.throughId, 'a4')

  const later = buildRequest({ ...emptyStore(), messages: long, summary: { text: 'Shrnutí', throughId: 'a4' } }, ctx)
  assert.equal(later.summary, 'Shrnutí')
  assert.equal(later.summarize, undefined, 'too few new older turns to summarise again')
  assert.equal(later.messages.length, 11)
})

test('Suggestion cards are passed back to the model as a short text line', () => {
  const set = { semester: 'B262', intro: 'Tady:', items: [{ code: 'B0B36DBS', name: 'Databázové systémy', credits: 6, extent: null, season: 'summer' as const, offered: [], requisites: [], bkUrl: '', reason: 'r', difficulty: 'easier' as const, difficultyBasis: 'b', found: true }] }
  const m: ChatMessage = { id: 'a', role: 'assistant', status: 'done', createdAt: 'x', parts: [{ type: 'text', text: 'Úvod' }, { type: 'suggestions', set }] }
  const req = buildRequest({ ...emptyStore(), messages: [msg('u', 'user', 'Najdi mi předmět'), m, msg('u2', 'user', 'Díky')] }, buildStudentContext(study(), emptyProfile()))
  assert.match(req.messages[1].content, /B0B36DBS Databázové systémy \(odhad lehčí\)/)
})

test('Stream events build the reply; NDJSON is split across chunks', () => {
  let m: ChatMessage = { id: 'a', role: 'assistant', parts: [], status: 'streaming', createdAt: 'x' }
  const first = parseNdjson('{"type":"text","text":"Ahoj"}\n{"type":"te')
  assert.equal(first.events.length, 1)
  const second = parseNdjson(`${first.rest}xt","text":" světe"}\nnot json\n{"type":"replies","options":["A","B"]}\n{"type":"done"}\n`)
  for (const e of [...first.events, ...second.events]) m = applyEvent(m, e)
  assert.deepEqual(m.parts, [{ type: 'text', text: 'Ahoj světe' }])
  assert.deepEqual(m.replies, ['A', 'B'])
  assert.equal(m.status, 'done')
  m = applyEvent(applyEvent(m, { type: 'error', error: 'x', code: 'no_key' }), { type: 'done' })
  assert.equal(m.status, 'error', 'done does not hide an error')
})

test('Stored conversation: malformed data is dropped, a stuck stream becomes stopped', () => {
  assert.deepEqual(parseStore('nonsense'), emptyStore())
  const store = { ...emptyStore(), messages: [msg('u', 'user', 'x'), { ...msg('a', 'assistant', 'y'), status: 'streaming' as const }, { bogus: true }] } as unknown as AdvisorStore
  const back = parseStore(serializeStore(store))
  assert.equal(back.messages.length, 2)
  assert.equal(back.messages[1].status, 'stopped')
})

test('Remembered preferences are merged without duplicates', () => {
  const p = mergeProfile({ ...emptyProfile(), likes: ['Signály'] }, { type: 'memory', likes: ['signály', 'programování'], selfStudyHours: 5, note: 'Pracuje 20 h týdně.' })
  assert.deepEqual(p.likes, ['Signály', 'programování'])
  assert.equal(p.selfStudyHours, 5)
  assert.deepEqual(p.notes, ['Pracuje 20 h týdně.'])
  assert.equal(mergeProfile(p, { type: 'memory', dislikes: ['laborky'] }).selfStudyHours, 5)
})

test('Rich text: paragraphs, lists, bold and citation chips', () => {
  assert.deepEqual(parseInline('Platí **40 kr.** [[SZŘ čl. 14 odst. 4]].'), [
    { type: 'text', text: 'Platí ' }, { type: 'bold', text: '40 kr.' }, { type: 'text', text: ' ' }, { type: 'cite', text: 'SZŘ čl. 14 odst. 4' }, { type: 'text', text: '.' },
  ])
  const blocks = parseRich('Úvod\n\n- jedna\n- dvě\n\n1. první')
  assert.deepEqual(blocks.map(b => b.type), ['p', 'ul', 'ol'])
  assert.equal(citationUrl('SD FEL 2026/04 čl. 2.1.2'), 'https://intranet.fel.cvut.cz/cz/rozvoj/SD_2026_04.pdf')
  assert.equal(citationUrl('Zákon o VŠ § 56'), null)
})

// ---- Rules digest -------------------------------------------------------------------------

test('Digest: every rule carries a citation to a known document', () => {
  const ids = ruleTopics().map(t => t.id)
  assert.deepEqual(ids, ['kredity', 'zapis', 'opakovani', 'zkousky', 'doba', 'szz', 'volitelne', 'uznavani', 'terminy', 'nepokryto'])
  for (const section of RULES.sections.filter(s => !['nepokryto', 'zdroje'].includes(s.id))) {
    for (const line of section.body.split('\n').filter(l => /^- /.test(l) && !/:\s*(\[\[.*\]\])?$/.test(l))) {
      assert.match(line, /\[\[[^\]]+\]\]|\(odvozeno\)/, `cited: ${line.slice(0, 60)}`)
    }
    for (const m of section.body.matchAll(/\[\[([^\]]+)\]\]/g)) assert.ok(citationUrl(m[1]), `known source: ${m[1]}`)
  }
  for (const doc of RULE_DOCUMENTS) assert.ok(RULES.sections.find(s => s.id === 'zdroje')!.body.includes(doc.url), `${doc.prefix} URL listed under Zdroje`)
  assert.match(rulesText('kredity')!, /SZŘ čl\. 14 odst\. 5/)
  assert.match(rulesText('kredity')!, /## Zdroje/)
  assert.equal(rulesText('neexistuje'), null)
  assert.equal(parseRules('# T\n\nintro\n\n## A {#a}\n\ntext').sections[0].id, 'a')
})

// ---- Request validation and HTTP -----------------------------------------------------------

const ctx = () => buildStudentContext(study(), emptyProfile())

test('Validation: shape, roles, sizes, and unknown context keys are dropped', () => {
  const ok = validateAdvisorRequest({ messages: [{ role: 'user', content: 'Ahoj' }], context: { ...ctx(), name: 'Jana Vzorová' } })
  assert.ok(!('name' in ok.context))
  assert.equal(ok.summary, null)
  const bad = (body: unknown, re: RegExp) => assert.throws(() => validateAdvisorRequest(body), re)
  bad(null, /Neplatný/)
  bad({ messages: [], context: ctx() }, /1 až/)
  bad({ messages: [{ role: 'system', content: 'x' }], context: ctx() }, /neplatná zpráva/)
  bad({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], context: ctx() }, /končit/)
  bad({ messages: [{ role: 'user', content: 'x'.repeat(6001) }], context: ctx() }, /delší/)
  bad({ messages: [{ role: 'user', content: 'x' }] }, /kontext/)
  bad({ messages: [{ role: 'user', content: 'x' }], context: { history: 'x'.repeat(70_000) } }, /příliš velký/)
  bad({ messages: [{ role: 'user', content: 'x' }], context: ctx(), summarize: { previous: null, messages: [], throughId: 'a' } }, /Shrnutí/)
})

test('HTTP: no key gives a clear 503, wrong method 405, access code 401', async () => {
  const post = (headers: Record<string, string> = {}) => new Request('http://x/api/advisor', { method: 'POST', headers, body: '{}' })
  const noKey = await handleAdvisor(post(), { env: {} })
  assert.equal(noKey.status, 503)
  const body = await noKey.json() as { error: string; code: string }
  assert.equal(body.code, 'no_key')
  assert.match(body.error, /^Poradce potřebuje ANTHROPIC_API_KEY/)
  assert.equal((await handleAdvisor(new Request('http://x/api/advisor'), { env: {} })).status, 405)
  const env = { ANTHROPIC_API_KEY: 'test-key', ADVISOR_ACCESS_TOKEN: 'kod' }
  assert.equal((await handleAdvisor(post(), { env })).status, 401)
  assert.equal((await handleAdvisor(post({ authorization: 'Bearer kod' }), { env })).status, 400, 'past the gate, the empty body is rejected')
})

test('Config: model and effort from the environment, with safe defaults', () => {
  assert.deepEqual(advisorConfig({}), { apiKey: null, model: 'claude-opus-5-5', effort: 'medium', accessToken: null })
  const c = advisorConfig({ ANTHROPIC_API_KEY: ' k ', ADVISOR_MODEL: 'claude-sonnet-5-5', ADVISOR_EFFORT: 'turbo' })
  assert.deepEqual([c.apiKey, c.model, c.effort], ['k', 'claude-sonnet-5-5', 'medium'])
})

// ---- Tools with a mocked Bílá kniha --------------------------------------------------------

const INDEX_HTML = `<table>
<tr><td class="kod">B0B36DBS</td><td><a href="predmet4700001.html">Databázové systémy</a></td></tr>
<tr><td class="kod">B4B01NUM</td><td><a href="predmet4700002.html">Numerické metody</a></td></tr>
</table>`

const COURSE_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated on 2026-12-12T03:45:48.918835639+01:00 -->
<predmet xml:lang="cs">
  <predmet_id>4700001</predmet_id><kod>B0B36DBS</kod><nazev>Databázové systémy</nazev><nazev_an>Database Systems</nazev_an>
  <kredity>6</kredity><rozsah>2P+2C</rozsah><zpuszak>Z,ZK</zpuszak><zlsem>L</zlsem><jazyk_vyuky_pr>čeština</jazyk_vyuky_pr>
  <sem_idy><sem_idx><sem_id>B252</sem_id></sem_idx><sem_idx><sem_id>B262</sem_id></sem_idx></sem_idy>
  <vztahy><vztah><text>Podmínkou zápisu je, že student zapsal předmět BAB37ZPR.</text></vztah></vztahy>
  <texty><anotace>Návrh a dotazování relačních databází.</anotace><pozadavky>Zápočet: projekt.</pozadavky>
    <osnova>1. Relační model 2. SQL</osnova><osnova_cv>1. Návrh schématu</osnova_cv></texty>
  <prednasi><ucitel><jmeno>Test</jmeno><email>teacher@example.cz</email><osobni_cislo>1</osobni_cislo></ucitel></prednasi>
</predmet>`

function mockFetch() {
  const original = globalThis.fetch
  const urls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    urls.push(url)
    if (url.endsWith('/cs/f3-predmety.html')) return new Response(INDEX_HTML)
    if (url.endsWith('/predmet4700001.xml')) return new Response(COURSE_XML)
    return new Response('not found', { status: 404 })
  }) as typeof fetch
  return { urls, restore: () => { globalThis.fetch = original } }
}

test('Tools: catalogue search, course with syllabus, cards with catalogue facts', async () => {
  const fetchMock = mockFetch()
  try {
    const events: AdvisorEvent[] = []
    const cache = new Map<string, Promise<unknown>>()
    const cached = <T>(key: string, load: () => Promise<T>) => (cache.get(key) ?? cache.set(key, load()).get(key)) as Promise<T>
    const tools = { catalogue: createCatalogue(cached), emit: (e: AdvisorEvent) => events.push(e) }

    const search = await runTool('search_catalogue', { query: 'databaz' }, tools)
    assert.deepEqual(JSON.parse(search.content).results, [{ code: 'B0B36DBS', name: 'Databázové systémy', level: 'bachelor' }])
    assert.deepEqual(events.shift(), { type: 'status', text: 'Hledám v katalogu: „databaz“' })

    const course = await runTool('get_course', { code: 'b0b36dbs' }, tools)
    const c = JSON.parse(course.content)
    assert.deepEqual([c.code, c.credits, c.season, c.extent], ['B0B36DBS', 6, 'summer', '2P+2C'])
    assert.equal(c.syllabus.lectures, '1. Relační model 2. SQL')
    assert.deepEqual(c.enrolmentConditions, ['Podmínkou zápisu je, že student zapsal předmět BAB37ZPR.'])
    assert.ok(!course.content.includes('teacher@example.cz'), 'teachers are never passed on')

    const missing = await runTool('get_course', { code: 'B4B01NUM' }, tools)
    assert.equal(missing.isError, true, 'a course whose XML is gone is an error the model sees')

    events.length = 0
    const cards = await runTool('suggest_courses', {
      semester: 'B262', intro: 'Do léta:', courses: [
        { code: 'B0B36DBS', reason: 'Baví tě programování.', difficulty: 'easier', difficulty_basis: 'ZPR A' },
        { code: 'XX99', reason: 'r', difficulty: 'impossible', difficulty_basis: 'b' },
      ],
    }, tools)
    assert.match(cards.content, /B0B36DBS Databázové systémy: 6 kr\./)
    const set = (events.find(e => e.type === 'suggestions') as Extract<AdvisorEvent, { type: 'suggestions' }>).set
    assert.equal(set.items.length, 2)
    assert.deepEqual([set.items[0].credits, set.items[0].season, set.items[0].extent?.lectures, set.items[0].found], [6, 'summer', 2, true])
    assert.deepEqual([set.items[1].found, set.items[1].difficulty], [false, 'medium'])
    assert.equal(fetchMock.urls.filter(u => u.endsWith('f3-predmety.html')).length, 1, 'the index is fetched once and cached')

    assert.equal((await runTool('suggest_courses', { semester: 'B999', intro: '', courses: [] }, tools)).isError, true)
    assert.match((await runTool('get_rules', { topic: 'szz' }, tools)).content, /SZŘ čl\. 16 odst\. 9/)
    assert.equal((await runTool('get_rules', { topic: 'x' }, tools)).isError, true)
    events.length = 0
    await runTool('offer_replies', { options: ['Asi 5 h', 'Asi 10 h', ''] }, tools)
    await runTool('remember_preference', { likes: ['signály'], self_study_hours: 10 }, tools)
    assert.deepEqual(events, [{ type: 'replies', options: ['Asi 5 h', 'Asi 10 h'] }, { type: 'memory', likes: ['signály'], dislikes: [], note: undefined, selfStudyHours: 10 }])
    assert.equal((await runTool('offer_replies', { options: ['jen jedna'] }, tools)).isError, true)
    assert.equal((await runTool('get_course', 'not an object', tools)).isError, true)
  } finally {
    fetchMock.restore()
  }
})

test('Course level is read from the code', () => {
  assert.deepEqual(['B0B36DBS', 'BAB31GEN', 'BE5B01MA1', 'B4M33DZO', 'BE2M31ADA', 'BBAP20', '2241050'].map(codeLevel), ['bachelor', 'bachelor', 'bachelor', 'master', 'master', 'other', 'other'])
})

test('Tools are declared for streaming and the schemas name every input', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['search_catalogue', 'get_course', 'get_rules', 'suggest_courses', 'offer_replies', 'remember_preference'])
  for (const t of TOOLS) assert.equal(t.eager_input_streaming, true)
})

// ---- The tool loop with a mocked Anthropic client ------------------------------------------

type Block = Record<string, unknown> & { type: string }

function message(content: Block[], stop_reason: string) {
  return { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }
}

function fakeClient(replies: ReturnType<typeof message>[]) {
  const calls: Record<string, unknown>[] = []
  const client = {
    beta: {
      messages: {
        stream(body: unknown) {
          calls.push(structuredClone(body) as Record<string, unknown>)
          const next = replies.shift()
          if (!next) throw new Error('unexpected model call')
          return {
            async *[Symbol.asyncIterator]() {
              for (const [index, block] of next.content.entries()) {
                yield { type: 'content_block_start', index, content_block: block.type === 'text' ? { type: 'text', text: '' } : block }
                if (block.type === 'text') yield { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }
                yield { type: 'content_block_stop', index }
              }
            },
            finalMessage: async () => next,
          }
        },
      },
    },
  }
  return { calls, client: client as unknown as AdvisorClient }
}

const fakeCatalogue: Catalogue = {
  search: async () => [{ code: 'B0B36DBS', id: '1', name: 'Databázové systémy' }],
  course: async code => (code === 'B0B36DBS' ? {
    course: { id: '1', code, name: 'Databázové systémy', nameEn: '', credits: 6, completion: 'Z,ZK', extent: { lectures: 2, practices: 2, labs: 0, homework: 0, known: true, raw: '2P+2C' }, season: 'summer', semesters: ['B262'], language: '', webUrl: '', bkUrl: 'https://bilakniha.cvut.cz/cs/predmet1.html', requisites: [], annotation: 'a' },
    syllabus: { requirements: '', lectures: '1. SQL', exercises: '', content: '', literature: '' },
  } satisfies CourseDetail : null),
}

test('Loop: summary first, tools run, results go back, the answer streams', async () => {
  const { calls, client } = fakeClient([
    message([{ type: 'text', text: 'Student chce předmět na léto.' }], 'end_turn'),
    message([
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'tu_1', name: 'get_rules', input: { topic: 'kredity' } },
      { type: 'tool_use', id: 'tu_2', name: 'suggest_courses', input: { semester: 'B262', intro: 'Do léta:', courses: [{ code: 'B0B36DBS', reason: 'r', difficulty: 'easier', difficulty_basis: 'b' }] } },
    ], 'tool_use'),
    message([{ type: 'text', text: 'Kolik hodin zvládneš? [[SZŘ čl. 14 odst. 4]]' }], 'end_turn'),
  ])
  const events: AdvisorEvent[] = []
  const input = validateAdvisorRequest({
    messages: [{ role: 'user', content: 'Najdi mi předmět na léto.' }],
    context: ctx(),
    summarize: { previous: null, messages: [{ role: 'user', content: 'Ahoj' }, { role: 'assistant', content: 'Čau' }], throughId: 'a1' },
  })
  await runAdvisor(input, { client, catalogue: fakeCatalogue, config: advisorConfig({ ANTHROPIC_API_KEY: 'k' }), emit: e => events.push(e) })

  assert.deepEqual(events.map(e => e.type), ['summary', 'status', 'status', 'suggestions', 'text', 'done'])
  assert.deepEqual(events[0], { type: 'summary', text: 'Student chce předmět na léto.', throughId: 'a1' })

  const [summaryCall, first, second] = calls as Record<string, any>[] // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(summaryCall.output_config.effort, 'low')
  assert.equal(first.model, 'claude-opus-5-5')
  assert.deepEqual(first.thinking, { type: 'adaptive' })
  assert.deepEqual([first.fallbacks, first.betas], ['default', ['server-side-fallback-2026-07-01']])
  assert.deepEqual(first.cache_control, { type: 'ephemeral' })
  assert.equal(first.output_config.effort, 'medium')
  assert.match(first.system[1].text, /<earlier_conversation_summary>\nStudent chce předmět na léto\./)
  assert.match(first.system[1].text, /<student_context>/)
  assert.ok(first.system.every((b: { cache_control?: unknown }) => b.cache_control), 'instructions and context are cache breakpoints')
  assert.equal(second.messages.length, 3)
  assert.equal(second.messages[1].content[0].type, 'thinking', 'the assistant turn is echoed unchanged')
  const results = second.messages[2].content
  assert.deepEqual(results.map((r: { tool_use_id: string }) => r.tool_use_id), ['tu_1', 'tu_2'], 'all results in one user turn')
  assert.match(results[0].content, /SZŘ čl\. 14 odst\. 4/)
  assert.equal(first.system[0].text, second.system[0].text)
})

test('Loop: a refusal stops, a runaway loop ends with a message, the last round cannot call tools', async () => {
  const refused = fakeClient([message([], 'refusal')])
  const events: AdvisorEvent[] = []
  const input = validateAdvisorRequest({ messages: [{ role: 'user', content: 'x' }], context: ctx() })
  const config = advisorConfig({ ANTHROPIC_API_KEY: 'k', ADVISOR_MODEL: 'claude-opus-4-8' })
  await runAdvisor(input, { client: refused.client, catalogue: fakeCatalogue, config, emit: e => events.push(e) })
  assert.deepEqual(events.map(e => e.type), ['error'])
  assert.equal(refused.calls[0].fallbacks, undefined, 'no fallbacks on a model without them')

  const loop = Array.from({ length: 8 }, (_, i) => message([{ type: 'tool_use', id: `t${i}`, name: 'search_catalogue', input: { query: 'robot' } }], 'tool_use'))
  const runaway = fakeClient(loop)
  events.length = 0
  await runAdvisor(input, { client: runaway.client, catalogue: fakeCatalogue, config, emit: e => events.push(e) })
  assert.equal(runaway.calls.length, 8)
  assert.deepEqual(runaway.calls[7].tool_choice, { type: 'none' })
  assert.equal(runaway.calls[6].tool_choice, undefined)
  assert.deepEqual(events.at(-1), { type: 'error', error: 'Poradce potřeboval příliš mnoho kroků. Zkus otázku rozdělit.', code: 'iterations' })
})

test('Fallback turns: only text before the switch is echoed, abandoned tool calls are not run', () => {
  const content = [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text: 'Začátek' },
    { type: 'tool_use', id: 'old', name: 'get_rules', input: {} },
    { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } },
    { type: 'tool_use', id: 'new', name: 'get_rules', input: {} },
  ] as unknown as Parameters<typeof echoContent>[0]
  assert.deepEqual((echoContent(content) as { type: string }[]).map(b => b.type), ['text', 'fallback', 'tool_use'])
  assert.deepEqual(pendingToolUses(content).map(b => b.id), ['new'])
})

test('HTTP: the answer streams as NDJSON events', async () => {
  const { client } = fakeClient([message([{ type: 'text', text: 'Ahoj!' }], 'end_turn')])
  const request = new Request('http://x/api/advisor', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'Ahoj' }], context: ctx() }) })
  const response = await handleAdvisor(request, { env: {}, client, catalogue: fakeCatalogue })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type')!, /ndjson/)
  const { events } = parseNdjson(await response.text())
  assert.deepEqual(events, [{ type: 'text', text: 'Ahoj!' }, { type: 'done', stopReason: 'end_turn' }])
})

test('HTTP: an API error becomes a Czech error event', async () => {
  const client = { beta: { messages: { stream() { throw new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', new Headers()) } } } } as unknown as AdvisorClient
  const request = new Request('http://x/api/advisor', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'Ahoj' }], context: ctx() }) })
  const originalError = console.error
  const logged: unknown[][] = []
  console.error = (...args: unknown[]) => { logged.push(args) }
  try {
    const { events } = parseNdjson(await (await handleAdvisor(request, { env: {}, client, catalogue: fakeCatalogue })).text())
    assert.deepEqual(events, [{ type: 'error', error: 'Claude API odmítlo klíč. Zkontroluj ANTHROPIC_API_KEY.', code: 'auth' }])
    assert.ok(!JSON.stringify(logged).includes('Ahoj'), 'the conversation is never logged')
  } finally {
    console.error = originalError
  }
  assert.equal(describeError(new Error('x'), 'm').code, 'internal')
})
