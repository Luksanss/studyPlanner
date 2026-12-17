import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../server/handlers.ts'

const feed = (body: BodyInit, headers: Record<string, string> = {}) => handleApi(new Request('http://127.0.0.1:5173/api/feed', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body,
}))

test('A feed request whose JSON is not an object gets 400, not a 502 "the calendar is not answering"', async () => {
  for (const body of ['null', '1', '"x"', '[]']) {
    const response = await feed(body)
    assert.equal(response.status, 400, body)
    assert.match((await response.json()).error, /Chybí druh nebo adresa/)
  }
})

test('A feed request over the size limit is refused without reading it all', async () => {
  const big = JSON.stringify({ kind: 'timetable', url: `https://hub.fel.cvut.cz/${'a'.repeat(9000)}` })
  assert.equal((await feed(big)).status, 413)
  // Multi-byte text counts in bytes, not in UTF-16 units.
  const wide = JSON.stringify({ kind: 'timetable', url: 'ž'.repeat(4500) })
  assert.equal((await feed(wide)).status, 413)
  assert.equal((await feed('{}', { 'Content-Length': '999999' })).status, 413)
})

test('Wrong methods are answered in Czech', async () => {
  const get = await handleApi(new Request('http://127.0.0.1:5173/api/feed'))
  assert.equal(get.status, 405)
  assert.match((await get.json()).error, /POST/)
  const put = await handleApi(new Request('http://127.0.0.1:5173/api/plan?id=30018325', { method: 'PUT' }))
  assert.equal(put.status, 405)
  assert.equal((await put.json()).error, 'Tady jde jen GET.')
})

// ---- Catalogue routes against a mocked Bílá kniha (nothing real is fetched) ------------------

const PAGES = 'https://luksanss.github.io'
const BK = 'https://bilakniha.cvut.cz'
// Two rows of the FEL "all courses" page in its real layout, with made-up teachers.
const INDEX_PAGE = `<table><thead><tr>${['Kód', 'Název předmětu', 'Vyučující', 'Katedra', 'Jazyk výuky', 'Zakončení', 'Kredity (ECTS)', 'Rozsah', 'Semestr', 'Vypsán v&nbsp;semestru']
  .map(l => `<th class="stplan.zahlavi">${l}</th>`).join('')}</tr></thead><tbody>
<tr><td class="stplan.bunka">B0TEST1</td><td class="stplan.bunka"><a href="predmet4700101.html">Signály</a></td><td class="stplan.bunka"><span class="stplan.vyucujici"><a href="https://usermap.example.test/p/1">Jan Testovací</a></span></td><td class="stplan.bunka"><a href="katedra1.html">katedra testování</a></td><td class="stplan.bunka">česky</td><td class="stplan.bunka">Z,ZK</td><td class="stplan.bunka">6</td><td class="stplan.bunka" title="x">2P+2C</td><td class="stplan.bunka">L</td><td class="stplan.bunka"><span class="vypsan">B262, B261</span></td></tr>
<tr><td class="stplan.bunka">B0TEST2</td><td class="stplan.bunka"><a href="predmet4700102.html">Systémy</a></td><td class="stplan.bunka"><span class="stplan.vyucujici">Eva Zkušební</span></td><td class="stplan.bunka"><a href="katedra1.html">katedra testování</a></td><td class="stplan.bunka"></td><td class="stplan.bunka">KZ</td><td class="stplan.bunka">4</td><td class="stplan.bunka" title="">4s</td><td class="stplan.bunka">L,Z</td><td class="stplan.bunka"><span class="nevypsan">Předmět není vypsán</span></td></tr>
</tbody></table>`
const COURSE_XML = `<?xml version="1.0" encoding="utf-8"?>
<predmet><predmet_id>4700101</predmet_id><kod>B0TEST1</kod><nazev>Signály</nazev><kredity>6</kredity><rozsah>2P+2C</rozsah><zpuszak>Z,ZK</zpuszak><zlsem>L</zlsem>
  <texty><anotace>Úvod.</anotace><osnova>1. Fourier 2. Dotazy na jan.testovaci@example.test</osnova></texty>
  <ucitele><ucitel><jmeno>Jan Testovací</jmeno><email>jan.testovaci@example.test</email><osobni_cislo>12345</osobni_cislo></ucitel></ucitele>
</predmet>`

function mockBilaKniha(page: string) {
  const original = globalThis.fetch
  const urls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    urls.push(url)
    if (url === `${BK}/cs/f3-predmety.html`) return new Response(page)
    if (url === `${BK}/api/2012/cs/predmety/predmet4700101.xml`) return new Response(COURSE_XML)
    return new Response('not found', { status: 404 })
  }) as typeof fetch
  return { urls, restore: () => { globalThis.fetch = original } }
}

const get = (path: string, init: RequestInit = {}) => handleApi(new Request(`https://semester-planner-eta.vercel.app${path}`, { ...init, headers: { Origin: PAGES, ...init.headers } }))

test('GET /api/catalogue: every FEL course with its catalogue columns, cached, for the Pages origin', async () => {
  // A page that no longer parses is a 502, and is not cached: the next request fetches again.
  const broken = mockBilaKniha('<html><body>Údržba</body></html>')
  try {
    const response = await get('/api/catalogue')
    assert.equal(response.status, 502)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal((await response.json()).error, 'Bílá kniha teď neodpovídá. Zkus to později.')
  } finally {
    broken.restore()
  }

  const mock = mockBilaKniha(INDEX_PAGE)
  try {
    const response = await get('/api/catalogue')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8')
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400')
    assert.equal(response.headers.get('access-control-allow-origin'), PAGES)
    assert.match(response.headers.get('vary') ?? '', /Origin/i)
    const text = await response.text()
    assert.doesNotMatch(text, /Testovací|Zkušební|usermap/)
    const body = JSON.parse(text)
    assert.deepEqual(Object.keys(body), ['source', 'generatedAt', 'fetchedAt', 'data'])
    assert.deepEqual([body.source, body.generatedAt], ['bilakniha', null])
    assert.ok(Number.isFinite(Date.parse(body.fetchedAt)))
    assert.deepEqual(body.data, [
      { code: 'B0TEST1', id: '4700101', name: 'Signály', department: 'katedra testování', language: 'česky', completion: 'Z,ZK', credits: 6, range: '2P+2C', season: 'summer', offered: ['B262', 'B261'] },
      { code: 'B0TEST2', id: '4700102', name: 'Systémy', department: 'katedra testování', language: '', completion: 'KZ', credits: 4, range: '4s', season: 'both', offered: [] },
    ])

    // Search and course lookups share the cached page and keep their own shapes.
    const search = await (await get('/api/search?q=system')).json()
    assert.deepEqual(search, { source: 'bilakniha', results: [{ code: 'B0TEST2', id: '4700102', name: 'Systémy' }] })
    const course = await get('/api/course?code=b0test1')
    assert.equal(course.status, 200)
    const courseText = await course.text()
    assert.equal(JSON.parse(courseText).data.outline, '1. Fourier 2. Dotazy na …')
    assert.doesNotMatch(courseText, /@|12345|Testovací/)
    assert.equal(mock.urls.filter(u => u.endsWith('/f3-predmety.html')).length, 1, 'the index is fetched once')

    const preflight = await get('/api/catalogue', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET' } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), PAGES)
  } finally {
    mock.restore()
  }
})
