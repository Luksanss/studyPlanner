import test from 'node:test'
import assert from 'node:assert/strict'
import { kosConfig, kosStatus, parseAtom } from '../server/kosapi.ts'

test('KOSapi stays off until all four variables are set, and only talks to cvut.cz over https', async () => {
  assert.equal(kosConfig({}), null)
  assert.equal(kosConfig({ KOSAPI_BASE_URL: 'https://kosapi.fit.cvut.cz/api/3', KOSAPI_TOKEN_URL: 'https://auth.fit.cvut.cz/oauth/token', KOSAPI_CLIENT_ID: 'id' }), null)
  const config = kosConfig({ KOSAPI_BASE_URL: 'https://api-test.fel.cvut.cz/kosapi/v3/', KOSAPI_TOKEN_URL: 'https://auth.fel.cvut.cz/auth/realms/cvut/protocol/openid-connect/token', KOSAPI_CLIENT_ID: 'id', KOSAPI_CLIENT_SECRET: 'secret' })
  assert.equal(config?.baseUrl, 'https://api-test.fel.cvut.cz/kosapi/v3')
  assert.throws(() => kosConfig({ KOSAPI_BASE_URL: 'https://evil.test/api', KOSAPI_TOKEN_URL: 'https://auth.fit.cvut.cz/oauth/token', KOSAPI_CLIENT_ID: 'id', KOSAPI_CLIENT_SECRET: 's' }))
  assert.throws(() => kosConfig({ KOSAPI_BASE_URL: 'http://kosapi.fit.cvut.cz/api/3', KOSAPI_TOKEN_URL: 'https://auth.fit.cvut.cz/oauth/token', KOSAPI_CLIENT_ID: 'id', KOSAPI_CLIENT_SECRET: 's' }))
  assert.deepEqual(await kosStatus({}), { configured: false })
})

test('Atom feeds and single entries parse into plain records without namespace prefixes', () => {
  // Synthetic Atom in KOSapi's documented shape (atom:content with a kos:* record).
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<atom:feed xmlns:atom="http://www.w3.org/2005/Atom" xmlns="http://kosapi.feld.cvut.cz/schema/3" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <atom:entry>
    <atom:id>urn:cvut:kos:course:B0B01LAGA</atom:id><atom:title>Lineární algebra</atom:title><atom:updated>2026-09-01T10:00:00.0</atom:updated>
    <atom:content xsi:type="course"><code>B0B01LAGA</code><credits>7</credits><completion>CREDIT_EXAM</completion><range>4P+2S</range><season>WINTER</season>
      <department xlink:href="divisions/13101/">Katedra matematiky</department></atom:content>
  </atom:entry>
  <atom:entry><atom:id>urn:cvut:kos:course:B3B02FY2</atom:id><atom:title>Fyzika 2</atom:title><atom:content><code>B3B02FY2</code></atom:content></atom:entry>
</atom:feed>`
  const entries = parseAtom(feed)
  assert.equal(entries.length, 2)
  assert.equal(entries[0].title, 'Lineární algebra')
  assert.deepEqual([entries[0].content.code, entries[0].content.credits, entries[0].content.season], ['B0B01LAGA', '7', 'WINTER'])
  assert.equal((entries[0].content.department as Record<string, string>)['@href'], 'divisions/13101/')
  const single = parseAtom('<atom:entry xmlns:atom="http://www.w3.org/2005/Atom"><atom:title>Zimní 2026/2027</atom:title><atom:content><code>B261</code></atom:content></atom:entry>')
  assert.equal(single[0].content.code, 'B261')
})

test('KOSapi URLs must really be on cvut.cz: query, fragment, backslash and userinfo tricks are refused', () => {
  const env = (base: string, tokenUrl = 'https://auth.fit.cvut.cz/oauth/token') => ({ KOSAPI_BASE_URL: base, KOSAPI_TOKEN_URL: tokenUrl, KOSAPI_CLIENT_ID: 'id', KOSAPI_CLIENT_SECRET: 's' })
  for (const url of ['https://evil.test?.cvut.cz/api', 'https://evil.test#.cvut.cz/api', 'https://evil.test\\.cvut.cz/api', 'https://kosapi.fit.cvut.cz.evil.test/api', 'https://user:pw@kosapi.fit.cvut.cz/api/3']) {
    assert.throws(() => kosConfig(env(url)), undefined, url)
    assert.throws(() => kosConfig(env('https://kosapi.fit.cvut.cz/api/3', url)), undefined, `token ${url}`)
  }
  assert.equal(kosConfig(env('https://kosapi.fit.cvut.cz/api/3'))?.baseUrl, 'https://kosapi.fit.cvut.cz/api/3')
})

test('KOSapi status explains failures in Czech and never echoes the secret', async () => {
  const env = { KOSAPI_BASE_URL: 'https://kosapi.fit.cvut.cz/api/3', KOSAPI_TOKEN_URL: 'https://auth.fit.cvut.cz/oauth/token', KOSAPI_CLIENT_ID: 'id-status-test', KOSAPI_CLIENT_SECRET: 'top-secret-value' }
  const original = globalThis.fetch
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'invalid_client' }), { status: 401 })) as typeof fetch
    const denied = await kosStatus(env)
    assert.equal(denied.configured && !denied.ok && /KOSAPI_CLIENT_ID/.test(denied.error), true, JSON.stringify(denied))
    assert.doesNotMatch(JSON.stringify(denied), /top-secret-value/)
    globalThis.fetch = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
    const offline = await kosStatus(env)
    assert.equal(offline.configured && !offline.ok && offline.error, 'KOSapi neodpovídá. Zkus to později.')
    assert.deepEqual(await kosStatus({ ...env, KOSAPI_BASE_URL: 'https://evil.test/api' }), { configured: true, ok: false, error: 'KOSAPI_BASE_URL a KOSAPI_TOKEN_URL musí být https adresy na cvut.cz.' })
  } finally {
    globalThis.fetch = original
  }
})
