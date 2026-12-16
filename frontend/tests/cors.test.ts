import test from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../server/handlers.ts'
import { ALLOWED_ORIGINS, allowedOrigins, preflight, withCors } from '../server/cors.ts'
import { apiUrl } from '../src/lib/api.ts'

// Every request here is rejected by validation before the server would fetch anything.

const PAGES = 'https://luksanss.github.io'
const FOREIGN = 'https://evil.example'

function request(path: string, init: RequestInit & { origin?: string } = {}) {
  const headers = new Headers(init.headers)
  if (init.origin) headers.set('Origin', init.origin)
  return new Request(`https://semester-planner-eta.vercel.app${path}`, { ...init, headers })
}

function varies(response: Response) {
  return (response.headers.get('vary') ?? '').split(',').map(s => s.trim().toLowerCase()).includes('origin')
}

test('The Pages origin is the built-in allow-list entry', () => {
  assert.deepEqual([...ALLOWED_ORIGINS], [PAGES])
  assert.deepEqual([...allowedOrigins({})], [PAGES])
})

test('A GET from the Pages origin gets CORS headers and its body unchanged', async () => {
  const response = await handleApi(request('/api/plan?id=bad', { origin: PAGES }))
  assert.equal(response.status, 400)
  assert.equal(response.headers.get('access-control-allow-origin'), PAGES)
  assert.equal(response.headers.get('access-control-expose-headers'), 'X-Advisor-Backend')
  assert.equal(response.headers.get('access-control-allow-credentials'), null)
  assert.ok(varies(response))
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { error: 'Neplatné ID studijního plánu.' })
})

test('A foreign origin and a same-origin request get no CORS headers, but still Vary: Origin', async () => {
  for (const origin of [FOREIGN, 'null', 'https://luksanss.github.io.evil.example', 'http://luksanss.github.io', undefined]) {
    const response = await handleApi(request('/api/course?code=x', { origin }))
    assert.equal(response.status, 400)
    assert.equal(response.headers.get('access-control-allow-origin'), null, String(origin))
    assert.equal(response.headers.get('access-control-expose-headers'), null)
    assert.ok(varies(response), 'the CDN must not reuse a cached copy across origins')
  }
})

test('A preflight from the Pages origin allows GET and POST with the advisor token header', async () => {
  for (const path of ['/api/feed', '/api/advisor', '/api/plan', '/api/kos/status']) {
    const response = await handleApi(request(path, {
      method: 'OPTIONS',
      origin: PAGES,
      headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
    }))
    assert.equal(response.status, 204, path)
    assert.equal(response.headers.get('access-control-allow-origin'), PAGES)
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS')
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /Content-Type/)
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /Authorization/)
    assert.equal(response.headers.get('access-control-max-age'), '7200')
    assert.ok(varies(response))
    assert.equal(await response.text(), '')
  }
})

test('A preflight from a foreign origin gets a bare 204 that the browser refuses', async () => {
  const response = await handleApi(request('/api/advisor', { method: 'OPTIONS', origin: FOREIGN, headers: { 'Access-Control-Request-Method': 'POST' } }))
  assert.equal(response.status, 204)
  for (const name of ['access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers', 'access-control-max-age']) {
    assert.equal(response.headers.get(name), null, name)
  }
  assert.ok(varies(response))
})

test('POST /api/feed from the Pages origin keeps its validation and adds CORS headers', async () => {
  const response = await handleApi(request('/api/feed', {
    method: 'POST',
    origin: PAGES,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'timetable', url: 'https://evil.example/calendar.ics' }),
  }))
  assert.equal(response.status, 400)
  assert.equal(response.headers.get('access-control-allow-origin'), PAGES)
  assert.deepEqual(await response.json(), { error: 'Rozvrh musí být iCal odkaz z hub.fel.cvut.cz.' })
  // Methods stay as narrow as before: CORS adds no new way in.
  const put = await handleApi(request('/api/plan?id=30018325', { method: 'PUT', origin: PAGES }))
  assert.equal(put.status, 405)
  assert.equal(put.headers.get('access-control-allow-origin'), PAGES)
  const advisor = await handleApi(request('/api/advisor', { method: 'PUT', origin: PAGES }))
  assert.equal(advisor.status, 405)
  assert.equal(advisor.headers.get('access-control-allow-origin'), PAGES)
})

test('A streamed body passes through chunk by chunk and its cancel reaches the source', async () => {
  const encoder = new TextEncoder()
  let push!: (text: string) => void
  let cancelled = false
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      push = text => controller.enqueue(encoder.encode(text))
      push('{"type":"status","text":"first"}\n')
    },
    cancel() {
      cancelled = true
    },
  })
  const original = new Response(source, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Advisor-Backend': 'api' } })
  const response = withCors(request('/api/advisor', { method: 'POST', origin: PAGES }), original)
  assert.equal(response.headers.get('access-control-allow-origin'), PAGES)
  assert.equal(response.headers.get('x-advisor-backend'), 'api')
  assert.equal(response.headers.get('content-type'), 'application/x-ndjson; charset=utf-8')
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  // The first event arrives while the source is still open: nothing waits for the end.
  assert.equal(decoder.decode((await reader.read()).value), '{"type":"status","text":"first"}\n')
  push('{"type":"text","text":"second"}\n')
  assert.equal(decoder.decode((await reader.read()).value), '{"type":"text","text":"second"}\n')
  await reader.cancel()
  assert.equal(cancelled, true)
})

test('withCors keeps an existing Vary header and the status', async () => {
  const response = withCors(request('/api/search?q=x', { origin: PAGES }), new Response('{}', { status: 404, statusText: 'Not Found', headers: { Vary: 'Accept-Language' } }))
  assert.equal(response.status, 404)
  assert.equal(response.statusText, 'Not Found')
  assert.equal(response.headers.get('vary'), 'Accept-Language, Origin')
  assert.equal(preflight(request('/api/search', { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), null)
})

test('API_ALLOWED_ORIGINS adds bare origins only', () => {
  const origins = allowedOrigins({ API_ALLOWED_ORIGINS: ' http://localhost:4173 ,*, https://Example.org/, https://a.example/path, https://user@b.example, ftp://c.example, null,,' })
  assert.deepEqual([...origins], [PAGES, 'http://localhost:4173', 'https://example.org'])
  const allowed = preflight(request('/api/plan', { method: 'OPTIONS', origin: 'http://localhost:4173' }), { API_ALLOWED_ORIGINS: 'http://localhost:4173' })
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:4173')
  const wildcard = preflight(request('/api/plan', { method: 'OPTIONS', origin: FOREIGN }), { API_ALLOWED_ORIGINS: '*' })
  assert.equal(wildcard.headers.get('access-control-allow-origin'), null)
})

test('apiUrl keeps relative URLs when no API base is built in (Node has no import.meta.env)', () => {
  assert.equal(apiUrl('api/plan?id=30018325'), 'api/plan?id=30018325')
  assert.equal(apiUrl('api/feed'), 'api/feed')
})
