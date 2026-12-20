import test from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../server/handlers.ts'
import { ALLOWED_ORIGINS, allowedOrigins, postGuard, preflight, withCors } from '../server/cors.ts'
import { apiUrl, DEFAULT_LOCAL_API, isLoopback, LOCAL_API, localApiUrl, localBase, localInit } from '../src/lib/api.ts'

// Every request here is rejected by validation before the server would fetch anything.

const PAGES = 'https://luksanss.github.io'
const VERCEL = 'https://felvrh.vercel.app'
const OLD_VERCEL = 'https://semester-planner-eta.vercel.app'
const FOREIGN = 'https://evil.example'

function request(path: string, init: RequestInit & { origin?: string } = {}) {
  const headers = new Headers(init.headers)
  if (init.origin) headers.set('Origin', init.origin)
  return new Request(`https://felvrh.vercel.app${path}`, { ...init, headers })
}

function varies(response: Response) {
  return (response.headers.get('vary') ?? '').split(',').map(s => s.trim().toLowerCase()).includes('origin')
}

test('The Pages origin and both Vercel addresses are the built-in allow-list', () => {
  assert.deepEqual([...ALLOWED_ORIGINS], [PAGES, VERCEL, OLD_VERCEL])
  assert.deepEqual([...allowedOrigins({})], [PAGES, VERCEL, OLD_VERCEL])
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
  assert.deepEqual([...origins], [PAGES, VERCEL, OLD_VERCEL, 'http://localhost:4173', 'https://example.org'])
  const allowed = preflight(request('/api/plan', { method: 'OPTIONS', origin: 'http://localhost:4173' }), { API_ALLOWED_ORIGINS: 'http://localhost:4173' })
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:4173')
  const wildcard = preflight(request('/api/plan', { method: 'OPTIONS', origin: FOREIGN }), { API_ALLOWED_ORIGINS: '*' })
  assert.equal(wildcard.headers.get('access-control-allow-origin'), null)
})

test('apiUrl keeps relative URLs when no API base is built in (Node has no import.meta.env)', () => {
  assert.equal(apiUrl('api/plan?id=30018325'), 'api/plan?id=30018325')
  assert.equal(apiUrl('api/feed'), 'api/feed')
})

// ---- The hosted advisor on the dev server of this computer ----------------------------------

/** A request as the dev server builds it: the Host the browser used, so the port is in the URL. */
function local(path: string, init: RequestInit & { origin?: string } = {}) {
  const headers = new Headers(init.headers)
  if (init.origin) headers.set('Origin', init.origin)
  return new Request(`http://127.0.0.1:5173${path}`, { ...init, headers })
}

test('The dev server answers the hosted origins; the old Private Network Access preflight only for them', async () => {
  for (const origin of [PAGES, VERCEL, OLD_VERCEL]) {
    const response = await handleApi(local('/api/advisor', {
      method: 'OPTIONS',
      origin,
      headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type', 'Access-Control-Request-Private-Network': 'true' },
    }))
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-origin'), origin)
    assert.equal(response.headers.get('access-control-allow-private-network'), 'true')
  }
  // Without the request header, no answer to it: today's Chrome asks the user instead (Local Network Access).
  const plain = await handleApi(local('/api/advisor', { method: 'OPTIONS', origin: VERCEL, headers: { 'Access-Control-Request-Method': 'POST' } }))
  assert.equal(plain.headers.get('access-control-allow-origin'), VERCEL)
  assert.equal(plain.headers.get('access-control-allow-private-network'), null)
  const foreign = await handleApi(local('/api/advisor', { method: 'OPTIONS', origin: FOREIGN, headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' } }))
  assert.equal(foreign.headers.get('access-control-allow-origin'), null)
  assert.equal(foreign.headers.get('access-control-allow-private-network'), null)
})

test('A POST that is not declared as JSON is refused before the advisor or the feed runs', async () => {
  // new Request() with a string body declares text/plain, exactly what a foreign page can send without a preflight.
  const types = [undefined, 'text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/jsonx', 'application/json-patch+json']
  for (const path of ['/api/advisor', '/api/feed']) {
    for (const type of types) {
      const response = await handleApi(local(path, { method: 'POST', origin: VERCEL, headers: type ? { 'Content-Type': type } : {}, body: '{"messages":[]}' }))
      assert.equal(response.status, 415, `${path} ${type}`)
      assert.equal(response.headers.get('access-control-allow-origin'), VERCEL, 'an allowed page can read why')
      assert.equal(((await response.json()) as { code: string }).code, 'refused')
    }
  }
  // A body sent as a Blob without a type carries no Content-Type at all.
  const bare = await handleApi(local('/api/advisor', { method: 'POST', body: new Blob(['{}']) }))
  assert.equal(bare.status, 415)
})

test('A POST from a foreign page is refused even as JSON; allowed, same-origin and non-browser ones go on', async () => {
  const json = { 'Content-Type': 'application/json' }
  for (const origin of [FOREIGN, 'null', `${VERCEL}.evil.example`, 'http://127.0.0.1:5174', 'http://localhost:5173']) {
    for (const path of ['/api/advisor', '/api/feed']) {
      const response = await handleApi(local(path, { method: 'POST', origin, headers: json, body: '{}' }))
      assert.equal(response.status, 403, `${origin} ${path}`)
      assert.equal(response.headers.get('access-control-allow-origin'), null)
    }
  }
  // Past the guard, the feed's own validation answers; nothing is fetched for a URL it refuses.
  const feed = JSON.stringify({ kind: 'timetable', url: 'https://evil.example/calendar.ics' })
  const passes = [
    local('/api/feed', { method: 'POST', origin: VERCEL, headers: json, body: feed }),
    local('/api/feed', { method: 'POST', origin: 'http://127.0.0.1:5173', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: feed }),
    local('/api/feed', { method: 'POST', headers: json, body: feed }),
    request('/api/feed', { method: 'POST', origin: VERCEL, headers: json, body: feed }),
    // A deployment whose request URL differs from the address the browser used: the browser's own word counts.
    new Request('http://127.0.0.1/api/feed', { method: 'POST', headers: { ...json, Origin: 'http://127.0.0.1:5173', 'Sec-Fetch-Site': 'same-origin' }, body: feed }),
  ]
  for (const r of passes) assert.equal((await handleApi(r)).status, 400, `${r.url} ${r.headers.get('origin')}`)
  // Without that, a URL without the port is not the page's own origin.
  const portless = new Request('http://127.0.0.1/api/feed', { method: 'POST', headers: { ...json, Origin: 'http://127.0.0.1:5173', 'Sec-Fetch-Site': 'cross-site' }, body: feed })
  assert.equal((await handleApi(portless)).status, 403)
})

test('postGuard: only POST is checked, API_ALLOWED_ORIGINS counts, GET needs no Content-Type', async () => {
  assert.equal(postGuard(local('/api/advisor', { origin: FOREIGN })), null)
  assert.equal(postGuard(local('/api/advisor', { method: 'OPTIONS', origin: FOREIGN })), null)
  const extra = local('/api/feed', { method: 'POST', origin: 'http://127.0.0.1:5177', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(postGuard(extra, { API_ALLOWED_ORIGINS: 'http://127.0.0.1:5177' }), null)
  assert.equal(postGuard(extra, {})?.status, 403)
  const status = await handleApi(local('/api/kos/status', { origin: VERCEL }))
  assert.equal(status.status, 200)
})

test('The local dev server address: default, build-time override, and the fetch options for Chrome', () => {
  assert.equal(LOCAL_API, DEFAULT_LOCAL_API, 'Node has no import.meta.env, so the default')
  assert.equal(DEFAULT_LOCAL_API, 'http://127.0.0.1:5173/')
  assert.equal(localBase(' http://127.0.0.1:5178 '), 'http://127.0.0.1:5178/')
  assert.equal(localBase('http://localhost:5173/sub'), 'http://localhost:5173/sub/')
  for (const bad of ['', 'nonsense', 'ftp://127.0.0.1/', 'http://127.0.0.1:5173/?x=1', 'javascript:alert(1)']) assert.equal(localBase(bad), DEFAULT_LOCAL_API, bad)
  assert.equal(localApiUrl('api/advisor'), 'http://127.0.0.1:5173/api/advisor')
  assert.equal(localApiUrl('/api/advisor', 'http://localhost:5173/sub/'), 'http://localhost:5173/sub/api/advisor')
  for (const url of ['http://127.0.0.1:5173/', 'http://127.8.0.1/', 'http://localhost:5173/', 'http://app.localhost/', 'http://[::1]:5173/']) assert.ok(isLoopback(url), url)
  for (const url of ['http://192.168.1.2:5173/', 'https://felvrh.vercel.app/', 'http://127.0.0.1.evil.example/']) assert.ok(!isLoopback(url), url)
  const signal = new AbortController().signal
  assert.deepEqual(localInit({ method: 'POST', signal }), { method: 'POST', signal, mode: 'cors', targetAddressSpace: 'loopback' })
  assert.deepEqual(localInit({}, 'http://192.168.1.2:5173/'), { mode: 'cors' })
})
