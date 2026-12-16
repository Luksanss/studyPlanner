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
