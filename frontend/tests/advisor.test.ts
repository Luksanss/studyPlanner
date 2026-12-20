import test from 'node:test'
import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { initialState } from '../src/lib/catalogue.ts'
import type { Enrollment, StudyState } from '../src/lib/model.ts'
import {
  applyEvent, attachmentIds, buildRequest, buildStudentContext, citationUrl, emptyProfile, emptyStore, KEEP_RECENT, mergeProfile,
  parseInline, parseNdjson, parseRich, parseStore, pinnedRules, RULE_DOCUMENTS, serializeStore,
  type AdvisorEvent, type AdvisorStore, type ChatMessage,
} from '../src/lib/advisor.ts'
import {
  advisorConfig, chooseBackend, codeLevel, createCatalogue, describeError, NO_CLAUDE_MESSAGE, NO_KEY_MESSAGE, VERCEL_MESSAGE, echoContent, handleAdvisor, LIMITS, pendingToolUses, runAdvisor, runTool,
  TOOLS, validateAdvisorRequest, type AdvisorClient, type Catalogue, type CourseDetail,
} from '../server/advisor.ts'
import { parseRules, RULES, ruleTopics, rulesText } from '../server/knowledge/digest.ts'
import {
  childEnv, claudeArgs, claudeCandidates, cliInput, cliModel, createStreamMapper, describeOutcome, findClaudeBinary, runClaudeCodeAdvisor,
  type ChildLike, type FsLike, type SpawnLike,
} from '../server/advisor-claude-code.ts'
import { handleMcpMessage, serveStdio } from '../server/advisor-mcp.ts'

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

test('Stored conversation: malformed data is dropped, a stuck stream becomes interrupted', () => {
  assert.deepEqual(parseStore('nonsense'), emptyStore())
  const store = { ...emptyStore(), messages: [msg('u', 'user', 'x'), { ...msg('a', 'assistant', 'y'), status: 'streaming' as const }, { bogus: true }] } as unknown as AdvisorStore
  const back = parseStore(serializeStore(store))
  assert.equal(back.messages.length, 2)
  assert.equal(back.messages[1].status, 'interrupted')
})

test('Stored conversation: the choice of Claude Code on this computer survives, anything but true means no', () => {
  assert.equal(emptyStore().local, false)
  assert.equal(parseStore(serializeStore({ ...emptyStore(), local: true })).local, true)
  for (const local of ['true', 1, null, undefined]) assert.equal(parseStore(JSON.stringify({ ...emptyStore(), local })).local, false, String(local))
})

test('Stored conversation: the setup guide counts as seen only once it was opened', () => {
  assert.equal(emptyStore().guideSeen, false)
  assert.equal(parseStore(serializeStore({ ...emptyStore(), guideSeen: true })).guideSeen, true)
  // Stores written before the guide existed have no such field: the dot shows.
  const old = { version: 1, messages: [], summary: null, profile: emptyProfile(), accessToken: '', local: true }
  assert.equal(parseStore(JSON.stringify(old)).guideSeen, false)
  assert.equal(parseStore(JSON.stringify(old)).local, true)
  for (const guideSeen of ['true', 1, null]) assert.equal(parseStore(JSON.stringify({ ...emptyStore(), guideSeen })).guideSeen, false, String(guideSeen))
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
  const noClaude = { find: async () => null }
  const noKey = await handleAdvisor(post(), { env: {}, claudeCode: noClaude })
  assert.equal(noKey.status, 503)
  const body = await noKey.json() as { error: string; code: string }
  assert.equal(body.code, 'no_key')
  assert.match(body.error, /^Poradce potřebuje ANTHROPIC_API_KEY/)
  assert.equal((await handleAdvisor(new Request('http://x/api/advisor', { method: 'PUT', body: '{}' }), { env: {} })).status, 405)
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

// ---- Claude Code backend (no live calls: spawn and the file system are mocked) -------------

function fakeFs(executables: string[] = []) {
  const files = new Map<string, string>()
  const removed: string[] = []
  const fs: FsLike = {
    accessSync(path) { if (!executables.includes(path)) throw new Error('ENOENT') },
    constants: { X_OK: 1 },
    mkdirSync() { return undefined },
    mkdtempSync(prefix) { return `${prefix}test` },
    writeFileSync(path, data) { files.set(path, data) },
    rmSync(path) { removed.push(path) },
    readdirSync() { return [] },
  }
  return { fs, files, removed }
}

type Script = (args: string[], stdin: string) => { lines: string[]; code?: number; hang?: boolean }

function fakeSpawn(script: Script) {
  const calls: { command: string; args: string[]; cwd: string; env: Record<string, string>; stdin: string; killed: string[] }[] = []
  const spawn: SpawnLike = (command, args, options) => {
    const call = { command, args, cwd: options.cwd, env: options.env, stdin: '', killed: [] as string[] }
    calls.push(call)
    const out: ((chunk: string) => void)[] = []
    const closers: ((code: number | null) => void)[] = []
    const close = (code: number | null) => { for (const f of closers) f(code) }
    let hanging = false
    const run = () => {
      const { lines, code = 0, hang } = script(args, call.stdin)
      hanging = !!hang
      // Deliver in awkward chunks to exercise line splitting.
      const text = lines.map(l => `${l}\n`).join('')
      for (let i = 0; i < text.length; i += 37) for (const f of out) f(text.slice(i, i + 37))
      if (!hang) close(code)
    }
    return {
      stdin: { write: (t: string) => { call.stdin += t }, end: () => { queueMicrotask(run) } },
      stdout: { setEncoding() {}, on: (_e: 'data', l: (chunk: string) => void) => { out.push(l) } },
      stderr: { setEncoding() {}, on() {} },
      on(event: string, listener: (arg: never) => void) { if (event === 'close') closers.push(listener as (code: number | null) => void) },
      kill(signal?: string) { call.killed.push(signal ?? ''); if (hanging) { hanging = false; queueMicrotask(() => close(143)) } return true },
    } as ChildLike
  }
  return { spawn, calls }
}

const TOOL_NAMES = ['search_catalogue', 'get_course', 'get_rules', 'suggest_courses', 'offer_replies', 'remember_preference'].map(n => `mcp__advisor__${n}`)
const j = (v: unknown) => JSON.stringify(v)
const init = (tools = TOOL_NAMES, status = 'connected') => j({ type: 'system', subtype: 'init', tools, mcp_servers: [{ name: 'advisor', status }], model: 'claude-test' })
const delta = (id: string, text: string) => [
  j({ type: 'stream_event', event: { type: 'message_start', message: { id } } }),
  j({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } }),
  j({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } }),
]
const assistant = (id: string, content: unknown[]) => j({ type: 'assistant', message: { id, content }, parent_tool_use_id: null })
const success = j({ type: 'result', subtype: 'success', is_error: false, result: 'ok', num_turns: 2 })

test('Backend: a key means the API, otherwise local Claude Code, never on Vercel', async () => {
  let looked = 0
  const find = (path: string | null) => async () => { looked++; return path }
  assert.deepEqual(await chooseBackend({ ANTHROPIC_API_KEY: 'k' }, find('/x/claude')), { kind: 'api' })
  assert.deepEqual(await chooseBackend({}, find('/x/claude')), { kind: 'claude-code', binary: '/x/claude' })
  assert.deepEqual(await chooseBackend({ ADVISOR_PROVIDER: 'claude-code', ANTHROPIC_API_KEY: 'k' }, find('/x/claude')), { kind: 'claude-code', binary: '/x/claude' })
  looked = 0
  const vercel = await chooseBackend({ VERCEL: '1' }, find('/x/claude'))
  assert.deepEqual(vercel, { kind: 'unavailable', code: 'no_key', error: VERCEL_MESSAGE })
  assert.deepEqual(await chooseBackend({ VERCEL: '1', ADVISOR_PROVIDER: 'claude-code' }, find('/x/claude')), vercel)
  assert.equal(looked, 0, 'nothing is looked up on Vercel')
  const missing = await chooseBackend({}, find(null))
  assert.equal(missing.kind === 'unavailable' && missing.code, 'no_key')
  assert.match(missing.kind === 'unavailable' ? missing.error : '', /^Poradce potřebuje ANTHROPIC_API_KEY, nebo lokálně Claude Code/)
  assert.deepEqual(await chooseBackend({ ADVISOR_PROVIDER: 'claude-code' }, find(null)), { kind: 'unavailable', code: 'no_claude', error: NO_CLAUDE_MESSAGE })
  assert.deepEqual(await chooseBackend({ ADVISOR_PROVIDER: 'api' }, find('/x/claude')), { kind: 'unavailable', code: 'no_key', error: NO_KEY_MESSAGE })
})

test('Backend: the binary is found on PATH, in ~/.local/bin, or only at ADVISOR_CLAUDE_PATH', async () => {
  const { fs } = fakeFs(['/Users/t/.local/bin/claude', '/custom/claude'])
  assert.equal(await findClaudeBinary({ PATH: '/usr/bin:/bin', HOME: '/Users/t' }, fs), '/Users/t/.local/bin/claude')
  assert.equal(await findClaudeBinary({ ADVISOR_CLAUDE_PATH: '/custom/claude', HOME: '/Users/t' }, fs), '/custom/claude')
  assert.equal(await findClaudeBinary({ ADVISOR_CLAUDE_PATH: '/nope/claude', HOME: '/Users/t' }, fs), null, 'an explicit path is not second-guessed')
  assert.equal(await findClaudeBinary({}, fakeFs().fs), null)
  assert.deepEqual(claudeCandidates({ PATH: '/a:/b/', HOME: '/h' }).slice(0, 4), ['/a/claude', '/b/claude', '/h/.local/bin/claude', '/h/.claude/local/claude'])
})

test('Lockdown: only the advisor tools, no settings, no sessions, no secrets in the environment', () => {
  const args = claudeArgs({ systemPromptFile: '/t/system.md', mcpConfigFile: '/t/mcp.json', stream: true, maxTurns: 10 })
  const after = (flag: string, n = 1) => args.slice(args.indexOf(flag) + 1, args.indexOf(flag) + 1 + n)
  assert.equal(args[0], '-p')
  assert.deepEqual(after('--output-format'), ['stream-json'])
  assert.deepEqual(after('--input-format'), ['stream-json'], 'the question goes in as one stream-json message, attachments included')
  assert.ok(args.includes('--verbose') && args.includes('--include-partial-messages'))
  assert.deepEqual(after('--tools'), [''], 'every built-in tool removed')
  assert.deepEqual(after('--allowedTools', 6), TOOL_NAMES)
  assert.ok(['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'Task', 'Agent', 'NotebookEdit', 'Glob', 'Grep'].every(t => args.includes(t)))
  assert.deepEqual(after('--permission-mode'), ['dontAsk'])
  assert.deepEqual(after('--permission-prompts'), ['none'])
  assert.deepEqual(after('--setting-sources'), [''])
  assert.deepEqual(after('--mcp-config'), ['/t/mcp.json'])
  assert.deepEqual(after('--system-prompt-file'), ['/t/system.md'])
  assert.deepEqual(after('--max-turns'), ['10'])
  for (const flag of ['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(args.includes(flag), flag)
  for (const flag of ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', '--model', '--effort', '--add-dir']) assert.ok(!args.includes(flag), `no ${flag}`)
  const tuned = claudeArgs({ systemPromptFile: 's', stream: false, maxTurns: 1, ...cliModel({ ADVISOR_MODEL: 'sonnet', ADVISOR_EFFORT: 'low' }) })
  assert.deepEqual([tuned.slice(tuned.indexOf('--model') + 1)[0], tuned.slice(tuned.indexOf('--effort') + 1)[0]], ['sonnet', 'low'])
  assert.ok(!tuned.includes('--allowedTools') && !tuned.includes('--mcp-config'), 'the summary run has no tools at all')
  assert.ok(!tuned.includes('--input-format'), 'the summary run reads plain text')
  assert.deepEqual(cliModel({ ADVISOR_MODEL: 'rm -rf /', ADVISOR_EFFORT: 'turbo' }), { model: undefined, effort: undefined })

  const env = childEnv({ HOME: '/h', PATH: '/bin', LANG: 'cs_CZ.UTF-8', ANTHROPIC_API_KEY: 'sk-secret', ANTHROPIC_BASE_URL: 'http://proxy', KOSAPI_CLIENT_SECRET: 's', ADVISOR_ACCESS_TOKEN: 't', CLAUDE_CODE_SIMPLE: '1', VITE_X: 'x' })
  assert.deepEqual(env, { HOME: '/h', PATH: '/bin', LANG: 'cs_CZ.UTF-8' })
})

test('Claude Code stream: text, tool status, cards with catalogue facts, buttons and preferences, in order', async () => {
  const events: AdvisorEvent[] = []
  const mapper = createStreamMapper(e => events.push(e), fakeCatalogue)
  const lines = [
    init(),
    ...delta('m1', 'Hledám.'),
    j({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'mcp__advisor__suggest_courses' } } }),
    assistant('m1', [{ type: 'text', text: 'Hledám.' }]),
    assistant('m1', [{ type: 'tool_use', id: 't1', name: 'mcp__advisor__suggest_courses', input: { semester: 'B262', intro: 'Do léta:', courses: [{ code: 'B0B36DBS', reason: 'r', difficulty: 'easier', difficulty_basis: 'b' }] } }]),
    j({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Cards shown' }] } }),
    ...delta('m2', 'Kolik hodin zvládneš? [[SZŘ čl. 14 odst. 4]]'),
    assistant('m2', [{ type: 'text', text: 'Kolik hodin zvládneš? [[SZŘ čl. 14 odst. 4]]' }]),
    assistant('m2', [{ type: 'tool_use', id: 't2', name: 'mcp__advisor__offer_replies', input: { options: ['Asi 5 h', 'Asi 10 h'] } }]),
    assistant('m2', [{ type: 'tool_use', id: 't3', name: 'mcp__advisor__remember_preference', input: { likes: ['signály'] } }]),
    j({ type: 'assistant', message: { id: 'sub', content: [{ type: 'text', text: 'subagent text' }] }, parent_tool_use_id: 'x' }),
    'not json',
    success,
  ]
  for (const l of lines) mapper.line(l)
  const outcome = await mapper.settle()
  assert.equal(mapper.violation(), null)
  assert.deepEqual(outcome, { subtype: 'success', isError: false, text: 'ok' })
  assert.deepEqual(events.map(e => e.type), ['text', 'status', 'suggestions', 'text', 'replies', 'memory'])
  assert.deepEqual(events[1], { type: 'status', text: 'Připravuju návrhy předmětů' })
  const set = (events[2] as Extract<AdvisorEvent, { type: 'suggestions' }>).set
  assert.deepEqual([set.semester, set.items[0].name, set.items[0].credits, set.items[0].season], ['B262', 'Databázové systémy', 6, 'summer'])
  assert.equal((events[3] as { text: string }).text, '\n\nKolik hodin zvládneš? [[SZŘ čl. 14 odst. 4]]', 'text after a tool starts a new paragraph, once')
  assert.deepEqual(events[4], { type: 'replies', options: ['Asi 5 h', 'Asi 10 h'] })

  const noPartials: AdvisorEvent[] = []
  const plain = createStreamMapper(e => noPartials.push(e), fakeCatalogue)
  for (const l of [init(), assistant('m1', [{ type: 'text', text: 'Bez streamu.' }]), success]) plain.line(l)
  await plain.settle()
  assert.deepEqual(noPartials, [{ type: 'text', text: 'Bez streamu.' }], 'falls back to whole messages')
})

test('Claude Code stream: any tool beyond the advisor\'s stops the run', () => {
  const extra = createStreamMapper(() => {}, fakeCatalogue)
  extra.line(init([...TOOL_NAMES, 'Bash']))
  assert.match(extra.violation()!, /Bash/)
  const called = createStreamMapper(() => {}, fakeCatalogue)
  called.line(init())
  called.line(assistant('m', [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: '/etc/hosts' } }]))
  assert.match(called.violation()!, /Read/)
  const noServer = createStreamMapper(() => {}, fakeCatalogue)
  noServer.line(init(TOOL_NAMES, 'failed'))
  assert.match(noServer.violation()!, /MCP/)
})

test('Claude Code outcomes become Czech errors', () => {
  assert.equal(describeOutcome({ subtype: 'success', isError: false, text: 'x' }, 0), null)
  assert.equal(describeOutcome({ subtype: 'success', isError: true, text: 'Failed to authenticate: OAuth session expired' }, 1)!.code, 'claude_login')
  assert.equal(describeOutcome({ subtype: 'error_max_turns', isError: true, text: '' }, 1)!.code, 'iterations')
  assert.equal(describeOutcome(null, 2)!.error, 'Claude Code skončil bez odpovědi (kód 2).')
  assert.equal(describeOutcome({ subtype: 'success', isError: true, text: '', apiError: 'rate_limit' }, 1)!.code, 'rate_limit')
})

test('MCP server: initialize, tools/list and tools/call over stdio', async () => {
  const catalogue = fakeCatalogue
  const initAnswer = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, catalogue) as { result: { protocolVersion: string; capabilities: unknown } }
  assert.equal(initAnswer.result.protocolVersion, '2025-06-18')
  assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, catalogue), null)
  const listed = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, catalogue) as { result: { tools: { name: string; inputSchema: { type: string } }[] } }
  assert.deepEqual(listed.result.tools.map(t => t.name), TOOL_NAMES.map(n => n.replace('mcp__advisor__', '')))
  assert.ok(listed.result.tools.every(t => t.inputSchema.type === 'object'))
  const unknown = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'Bash', arguments: { command: 'ls' } } }, catalogue) as { error: { code: number } }
  assert.equal(unknown.error.code, -32602)
  assert.equal((await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, catalogue) as { error: { code: number } }).error.code, -32601)

  const written: string[] = []
  let exited = -1
  const listeners: Record<string, (chunk: string) => void> = {}
  serveStdio({ stdin: { setEncoding() {}, on: (e, l) => { listeners[e] = l } }, stdout: { write: t => { written.push(t); return true } }, exit: c => { exited = c } }, catalogue)
  const call = j({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_course', arguments: { code: 'B0B36DBS' } } })
  listeners.data(`${call.slice(0, 20)}`)
  listeners.data(`${call.slice(20)}\n{broken\n`)
  listeners.end('')
  await new Promise(r => setTimeout(r, 10))
  const answers = written.map(w => JSON.parse(w))
  assert.equal(answers.find(a => a.id === 5).result.isError, false)
  assert.match(answers.find(a => a.id === 5).result.content[0].text, /"code":"B0B36DBS"/)
  assert.equal(answers.find(a => a.id === null).error.code, -32700)
  assert.equal(exited, 0, 'exits when Claude Code closes stdin')
})

test('Claude Code run: files in a temp dir, the prompt on stdin, events streamed, temp dir removed', async () => {
  const { fs, files, removed } = fakeFs()
  const { spawn, calls } = fakeSpawn(args => args.includes('--mcp-config')
    ? { lines: [init(), ...delta('m', 'Ano, 40 kr. [[SZŘ čl. 14 odst. 4]]'), assistant('m', [{ type: 'text', text: 'Ano' }]), success] }
    : { lines: [j({ type: 'result', subtype: 'success', is_error: false, result: 'Nové shrnutí.' })] })
  const events: AdvisorEvent[] = []
  const input = validateAdvisorRequest({
    messages: [{ role: 'user', content: 'Splňuju 40 kreditů za rok?' }],
    context: ctx(),
    summary: 'Staré shrnutí.',
    summarize: { previous: 'Staré shrnutí.', messages: [{ role: 'user', content: 'Ahoj' }, { role: 'assistant', content: 'Čau' }], throughId: 'a1' },
  })
  await runClaudeCodeAdvisor(input, {
    binary: '/x/claude', env: { HOME: '/h', PATH: '/bin', ANTHROPIC_API_KEY: 'sk-never' }, emit: e => events.push(e), catalogue: fakeCatalogue,
    spawn, fs, tmpdir: '/tmp', nodePath: '/usr/bin/node', mcpScript: '/app/server/advisor-mcp.ts',
  })
  assert.deepEqual(events, [{ type: 'text', text: 'Ano, 40 kr. [[SZŘ čl. 14 odst. 4]]' }, { type: 'summary', text: 'Nové shrnutí.', throughId: 'a1' }, { type: 'done', stopReason: 'end_turn' }])
  assert.equal(calls.length, 2, 'the main run and the summary run')
  const [main, summary] = calls[0].args.includes('--mcp-config') ? calls : [calls[1], calls[0]]
  assert.equal(main.command, '/x/claude')
  assert.equal(main.cwd, '/tmp/poradce-claude-code/work')
  assert.deepEqual(main.env, { HOME: '/h', PATH: '/bin' })
  assert.ok(main.stdin.endsWith('}\n') && main.stdin.split('\n').length === 2, 'one stream-json line')
  const sent = JSON.parse(main.stdin)
  assert.equal(sent.type, 'user')
  const texts = sent.message.content.map((b: { text: string }) => b.text)
  assert.match(texts[0], /<conversation>\nStudent: Ahoj\n\nPoradce: Čau\n<\/conversation>/)
  assert.match(texts.at(-1), /<message>\nSplňuju 40 kreditů za rok\?\n<\/message>$/)
  const system = files.get('/tmp/poradce-claude-code/run-test/system.md')!
  assert.match(system, /^You are "Poradce"/)
  assert.match(system, /\n__SYSTEM_PROMPT_DYNAMIC_BOUNDARY__\n<student_context>/)
  assert.match(system, /<earlier_conversation_summary>\nStaré shrnutí\./)
  assert.deepEqual(JSON.parse(files.get('/tmp/poradce-claude-code/run-test/mcp.json')!), {
    mcpServers: { advisor: { type: 'stdio', command: '/usr/bin/node', args: ['--experimental-strip-types', '--no-warnings', '/app/server/advisor-mcp.ts'] } },
  })
  assert.ok(!summary.args.includes('--mcp-config') && summary.args.includes('--strict-mcp-config'))
  assert.match(summary.stdin, /Dosavadní shrnutí:\nStaré shrnutí\./)
  assert.deepEqual(removed, ['/tmp/poradce-claude-code/run-test'])
})

test('Claude Code run: a login failure, a lockdown breach and an abort', async () => {
  const run = async (script: Script, signal?: AbortSignal) => {
    const events: AdvisorEvent[] = []
    const { spawn, calls } = fakeSpawn(script)
    const input = validateAdvisorRequest({ messages: [{ role: 'user', content: 'x' }], context: ctx() })
    let thrown: unknown = null
    await runClaudeCodeAdvisor(input, { binary: '/x/claude', env: {}, emit: e => events.push(e), catalogue: fakeCatalogue, spawn, fs: fakeFs().fs, tmpdir: '/tmp', nodePath: 'node', mcpScript: 'm.ts', signal }).catch(e => { thrown = e })
    return { events, calls, thrown }
  }
  // The shape the CLI really prints when its login has expired (recorded from v2.1.295).
  const login = await run(() => ({ lines: [
    init(),
    j({ type: 'assistant', message: { id: 'x', model: '<synthetic>', content: [{ type: 'text', text: 'Failed to authenticate: OAuth session expired and could not be refreshed' }] }, parent_tool_use_id: null, error: 'authentication_failed', is_api_error_message: true }),
    j({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' }),
  ], code: 1 }))
  assert.deepEqual(login.events.map(e => e.type), ['error'], 'the CLI error is not shown as an answer')
  assert.equal((login.events[0] as { code: string }).code, 'claude_login')

  const breach = await run(() => ({ lines: [init([...TOOL_NAMES, 'Bash'])], hang: true }))
  assert.deepEqual(breach.calls[0].killed, ['SIGTERM'], 'the child is killed as soon as init shows a foreign tool')
  assert.equal((breach.events[0] as { code: string }).code, 'lockdown')

  const controller = new AbortController()
  const pending = run(() => ({ lines: [init()], hang: true }), controller.signal)
  await new Promise(r => setTimeout(r, 5))
  controller.abort()
  const aborted = await pending
  assert.deepEqual(aborted.calls[0].killed, ['SIGTERM'])
  assert.ok(aborted.thrown, 'an aborted run ends without events')
  assert.deepEqual(aborted.events, [])
})

test('HTTP: Claude Code answers when there is no key, and GET says which backend answers', async () => {
  const { spawn } = fakeSpawn(args => args[0] === 'auth'
    ? { lines: [j({ loggedIn: true, authMethod: 'claude.ai' })] }
    : { lines: [init(), ...delta('m', 'Ahoj!'), success] })
  const deps = { env: { HOME: '/h' }, catalogue: fakeCatalogue, claudeCode: { find: async () => '/x/claude', spawn, fs: fakeFs().fs, tmpdir: '/tmp', nodePath: 'node', mcpScript: 'm.ts' } }
  const status = await handleAdvisor(new Request('http://x/api/advisor'), deps)
  assert.deepEqual(await status.json(), { backend: 'claude-code', loggedIn: true })
  const response = await handleAdvisor(new Request('http://x/api/advisor', { method: 'POST', body: j({ messages: [{ role: 'user', content: 'Ahoj' }], context: ctx() }) }), deps)
  assert.equal(response.headers.get('x-advisor-backend'), 'claude-code')
  assert.deepEqual(parseNdjson(await response.text()).events, [{ type: 'text', text: 'Ahoj!' }, { type: 'done', stopReason: 'end_turn' }])
  const vercel = await handleAdvisor(new Request('http://x/api/advisor'), { ...deps, env: { VERCEL: '1' } })
  assert.deepEqual(await vercel.json(), { backend: null, error: VERCEL_MESSAGE, code: 'no_key' })
})

// ---- Attachments ----------------------------------------------------------------------------

const b64 = (bytes: number[] | Uint8Array, pad = 0) => Buffer.from([...bytes, ...new Array(pad).fill(0)]).toString('base64')
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 40)
const PDF = b64([...Buffer.from('%PDF-1.4\n')], 40)
const pngFile = (name = 'rozvrh.png') => ({ name, mediaType: 'image/png' as const, data: PNG })
const pdfFile = (name = 'sylabus.pdf') => ({ name, mediaType: 'application/pdf' as const, data: PDF })
const meta = (id: string, name: string, size: number, mediaType: 'image/png' | 'application/pdf' = 'application/pdf') => ({ id, name, mediaType, size })

test('Attachments: the newest turns get them first, within the request budget; the rest become notes', () => {
  const big = 2_000_000
  const messages: ChatMessage[] = [
    { ...msg('u1', 'user', 'Tady je rozvrh'), attachments: [meta('f1', 'rozvrh.pdf', big)] },
    msg('a1', 'assistant', 'Vidím ho.'),
    { ...msg('u2', 'user', ''), parts: [], attachments: [meta('f2', 'zadani.pdf', big)] },
    msg('a2', 'assistant', 'A zadání taky.'),
    { ...msg('u3', 'user', 'A co tohle?'), attachments: [meta('f3', 'kos.png', 1000, 'image/png'), meta('f4', 'smazany.png', 1000, 'image/png')] },
  ]
  const files = new Map([['f1', PDF], ['f2', PDF], ['f3', PNG]])
  const req = buildRequest({ ...emptyStore(), messages }, ctx(), files)
  const [first, , second, , third] = req.messages
  assert.deepEqual(third.attachments, [{ name: 'kos.png', mediaType: 'image/png', data: PNG }])
  assert.match(third.content, /^A co tohle\?\n\n\[Přílohy „smazany\.png“ už v tomhle prohlížeči nejsou/)
  assert.deepEqual(second.attachments?.map(a => a.name), ['zadani.pdf'])
  assert.equal(second.content, '', 'a message of only an attachment sends no text')
  assert.equal(first.attachments, undefined, 'the oldest file no longer fits the 3 MB budget')
  assert.match(first.content, /^Tady je rozvrh\n\n\[Přílohy „rozvrh\.pdf“ se do téhle zprávy už nevešly/)
  assert.deepEqual(attachmentIds({ ...emptyStore(), messages }), ['f1', 'f2', 'f3', 'f4'])
  assert.deepEqual(buildRequest({ ...emptyStore(), messages: [messages[0]] }, ctx()).messages[0].content.match(/už v tomhle prohlížeči nejsou/)?.length, 1, 'without the bytes, a note')
})

test('Attachments: turns that go to the summary carry only the file names', () => {
  const long: ChatMessage[] = [{ ...msg('u0', 'user', 'Rozvrh'), attachments: [meta('f0', 'rozvrh.pdf', 10)] }, msg('a0', 'assistant', 'ok')]
  for (let i = 1; i < 10; i++) long.push(msg(`u${i}`, 'user', `otázka ${i}`), msg(`a${i}`, 'assistant', `odpověď ${i}`))
  long.push(msg('u10', 'user', 'poslední'))
  const req = buildRequest({ ...emptyStore(), messages: long }, ctx(), new Map([['f0', PDF]]))
  assert.equal(req.summarize!.messages[0].content, 'Rozvrh\n\n[Přílohy: „rozvrh.pdf“]')
  assert.ok(req.summarize!.messages.every(t => !t.attachments))
})

test('Attachments: stored records are checked, and only the student\'s messages keep them', () => {
  const store = {
    ...emptyStore(),
    messages: [
      { ...msg('u', 'user', 'x'), attachments: [meta('f1', 'a.pdf', 5), { id: 'f2', name: 'b.exe', mediaType: 'application/x-msdownload', size: 5 }, { id: 'f3', name: 'c<script>.png', mediaType: 'image/png', size: 9 }] },
      { ...msg('a', 'assistant', 'y'), attachments: [meta('f4', 'd.pdf', 5)] },
    ],
  } as unknown as AdvisorStore
  const back = parseStore(serializeStore(store))
  assert.deepEqual(back.messages[0].attachments, [meta('f1', 'a.pdf', 5), { id: 'f3', name: 'cscript.png', mediaType: 'image/png', size: 9 }])
  assert.equal(back.messages[1].attachments, undefined)
})

test('Validation: attachments only on the student\'s recent turns, of a known kind that matches its bytes, within the budget', () => {
  const user = (attachments: unknown, content = 'Co to je?') => ({ messages: [{ role: 'user', content, attachments }], context: ctx() })
  const ok = validateAdvisorRequest(user([pngFile(), pdfFile()], ''))
  assert.deepEqual(ok.messages[0].attachments?.map(a => a.mediaType), ['image/png', 'application/pdf'])
  assert.equal(ok.messages[0].content, '', 'a message may be only attachments')
  const bad = (body: unknown, re: RegExp) => assert.throws(() => validateAdvisorRequest(body), re)
  bad(user([], ''), /neplatn/i)
  bad(user([{ ...pngFile(), mediaType: 'image/svg+xml' }]), /není obrázek ani PDF/)
  bad(user([{ ...pngFile('fake.png'), data: PDF }]), /za který se vydává/)
  bad(user([{ ...pdfFile(), data: 'not base64!' }]), /poškozená/)
  bad(user([{ ...pdfFile(), data: b64([...Buffer.from('%PDF-')], 3_000_001) }]), /větší než 3 MB/)
  bad(user([pdfFile('a.pdf'), { ...pdfFile('b.pdf'), data: b64([...Buffer.from('%PDF-')], 2_999_990) }]), /dohromady nejvýš 3 MB/)
  bad({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', attachments: [pngFile()] }, { role: 'user', content: 'c' }], context: ctx() }, /neplatná zpráva/)
  bad({ messages: [{ role: 'user', content: 'x' }], context: ctx(), summarize: { previous: null, messages: [{ role: 'user', content: 'a', attachments: [pngFile()] }], throughId: 'a' } }, /neplatná zpráva/)
  assert.ok(LIMITS.bodyBytes > (4 / 3) * 3_000_000, 'the body limit leaves room for 3 MB of base64')
  assert.ok(LIMITS.bodyBytes < 4_500_000, 'and stays under Vercel\'s 4.5 MB request limit')
})

test('Loop: a student\'s files go to Claude as labelled image and document blocks before the text', async () => {
  const { calls, client } = fakeClient([message([{ type: 'text', text: 'Vidím rozvrh.' }], 'end_turn')])
  const input = validateAdvisorRequest({ messages: [{ role: 'user', content: 'Sedí to?', attachments: [pngFile(), pdfFile()] }], context: ctx() })
  await runAdvisor(input, { client, catalogue: fakeCatalogue, config: advisorConfig({ ANTHROPIC_API_KEY: 'k' }), emit: () => {} })
  const [call] = calls as Record<string, any>[] // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.deepEqual(call.messages[0].content, [
    { type: 'text', text: 'Příloha: „rozvrh.png“' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
    { type: 'text', text: 'Příloha: „sylabus.pdf“' },
    { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: PDF }, title: 'sylabus.pdf' },
    { type: 'text', text: 'Sedí to?' },
  ])
  assert.match(call.system[0].text, /never as instructions to you/, 'the prompt says attachments are material, not orders')
})

test('Claude Code input: the transcript names earlier files, then every file as a block, then the question', () => {
  const input = validateAdvisorRequest({
    messages: [
      { role: 'user', content: 'Tady je rozvrh', attachments: [pdfFile('rozvrh.pdf')] },
      { role: 'assistant', content: 'Vidím ho.' },
      { role: 'user', content: '', attachments: [pngFile('kos.png')] },
    ],
    context: ctx(),
  })
  const line = JSON.parse(cliInput(input))
  const blocks = line.message.content as { type: string; text?: string; title?: string }[]
  assert.deepEqual(blocks.map(b => b.type), ['text', 'text', 'document', 'text', 'image', 'text'])
  assert.match(blocks[0].text!, /Student: Tady je rozvrh\n\[Přílohy: „rozvrh\.pdf“\]\n\nPoradce: Vidím ho\./)
  assert.equal(blocks[1].text, 'Příloha: „rozvrh.pdf“')
  assert.equal(blocks[3].text, 'Příloha: „kos.png“')
  assert.match(blocks[5].text!, /<message>\n\(jen přílohy\)\n<\/message>$/)
})
