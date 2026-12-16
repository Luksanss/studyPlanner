import test from 'node:test'
import assert from 'node:assert/strict'
import { checkFeedUrl, fetchFeed } from '../server/feeds.ts'

// fetchFeed against a mocked network: no real HUB or Moodle link is ever requested.

const MOODLE_URL = 'https://moodle.fel.cvut.cz/calendar/export_execute.php?userid=1&authtoken=test'
const NOW = Date.UTC(2026, 11, 1)

type Reply = (url: string) => Response
function withFetch(reply: Reply) {
  const original = globalThis.fetch
  const urls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    urls.push(url)
    return reply(url)
  }) as typeof fetch
  return { urls, restore: () => { globalThis.fetch = original } }
}

async function feedError(reply: Reply, url = MOODLE_URL): Promise<{ status: number; message: string }> {
  const mock = withFetch(reply)
  try {
    await fetchFeed('deadlines', url, NOW)
  } catch (error) {
    return { status: (error as { status?: number }).status ?? 0, message: (error as Error).message }
  } finally {
    mock.restore()
  }
  throw new Error('fetchFeed did not fail')
}

const ICS = (summary: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261210T225900Z\r\nSUMMARY:${summary}\r\nCATEGORIES:B0B01LAGA\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`

test('An oversized calendar is refused without reading all of it', async () => {
  let pulled = 0
  const chunk = new Uint8Array(64 * 1024).fill(0x41)
  const endless = () => new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += chunk.byteLength
      if (pulled > 50_000_000) controller.close()
      else controller.enqueue(chunk)
    },
  })
  const streamed = await feedError(() => new Response(endless(), { status: 200 }))
  assert.equal(streamed.message, 'Kalendář je příliš velký.')
  assert.ok(pulled < 4_000_000, `read ${pulled} bytes before refusing`)
  pulled = 0
  const declared = await feedError(() => new Response(endless(), { status: 200, headers: { 'Content-Length': '50000000' } }))
  assert.equal(declared.message, 'Kalendář je příliš velký.')
  assert.ok(pulled <= chunk.byteLength * 2, 'a declared length over the limit is refused before reading')
})

test('An expired link says so instead of blaming the address the user pasted', async () => {
  // Moodle sends an invalid token to its login page, or answers 200 with a plain-text error.
  const toLogin = await feedError(() => new Response(null, { status: 303, headers: { Location: 'https://moodle.fel.cvut.cz/login/index.php' } }))
  assert.doesNotMatch(toLogin.message, /musí být/)
  assert.match(toLogin.message, /neplatí/)
  const offsite = await feedError(() => new Response(null, { status: 302, headers: { Location: 'https://idp.example.test/sso' } }))
  assert.match(offsite.message, /neplatí/)
  const wrongToken = await feedError(() => new Response('Invalid authentication', { status: 200 }))
  assert.match(wrongToken.message, /neplatí/)
  const gone = await feedError(() => new Response('Not found', { status: 404 }))
  assert.match(gone.message, /vygeneruj nový/)
  const denied = await feedError(() => new Response('', { status: 401 }))
  assert.equal(denied.status, 403)
})

test('Redirects are followed only on the allowed endpoint, and the body is decoded after unfolding bytes', async () => {
  const enc = new TextEncoder()
  const [a, b] = enc.encode('ř')
  const raw = enc.encode(ICS('PXednáška'))
  const at = raw.indexOf(0x58) // the "X" placeholder
  const body = new Uint8Array([...raw.slice(0, at), a, 0x0d, 0x0a, 0x20, b, ...raw.slice(at + 1)])
  const mock = withFetch(url => url.includes('authtoken=old')
    ? new Response(null, { status: 301, headers: { Location: '/calendar/export_execute.php?userid=1&authtoken=new' } })
    : new Response(body, { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8' } }))
  try {
    const events = await fetchFeed('deadlines', MOODLE_URL.replace('test', 'old'), NOW)
    assert.equal(events[0].summary, 'Přednáška')
    assert.equal(events[0].courseCode, 'B0B01LAGA')
    assert.equal(mock.urls.length, 2)
  } finally {
    mock.restore()
  }
})

test('Feed URLs refuse encoded path tricks and accept webcals', () => {
  const hub = 'https://hub.fel.cvut.cz/security-gateway/api/timetable/'
  for (const url of [`${hub}..%2f..%2fadmin`, `${hub}..%2F..%2Fadmin`, `${hub}%2e%2e/x`, `${hub}my;jsessionid=x`, `${hub}..%5c..%5cadmin`]) {
    assert.throws(() => checkFeedUrl('timetable', url), undefined, url)
  }
  assert.equal(checkFeedUrl('timetable', `${hub}my?token=abc`).pathname, '/security-gateway/api/timetable/my')
  assert.equal(checkFeedUrl('deadlines', 'webcals://moodle.fel.cvut.cz/calendar/export_execute.php?userid=1&authtoken=x').protocol, 'https:')
})
