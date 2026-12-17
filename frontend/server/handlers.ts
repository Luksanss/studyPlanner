// Platform-neutral request handlers for the catalogue API. They take a standard Request and
// return a standard Response, so the same code runs in the Vite dev server (vite.config.js),
// in Vercel functions (api/*.ts) and, with a thin adaptor, in Cloudflare.
//
//   GET /api/plan?id=30018325   study plan with groups, roles and every course in full
//   GET /api/course?code=B0B36DBS  one FEL course by code, with its lecture outline (for electives outside the plan)
//   GET /api/search?q=robot      FEL courses by code or name (code, id, name only)
//   GET /api/catalogue           every FEL course with its catalogue columns (no teachers), for the Katalog screen
//   POST /api/feed {kind, url}  the student's HUB timetable or Moodle deadlines (personal iCal)
//   GET /api/kos/status         whether KOSapi credentials are configured and work (no personal data)
//   POST /api/advisor           the study advisor chat, streamed as NDJSON (server/advisor.ts)
//
// Every route answers OPTIONS preflights and adds CORS headers for the allowed origins only
// (server/cors.ts), so the GitHub Pages build can call the Vercel deployment and the hosted
// advisor can call `npm run dev` on the user's computer. Every POST must come from an allowed or
// the server's own origin and be declared as JSON (postGuard), so no foreign page can trigger the
// advisor or the feed proxy with a "simple" request.

import type { SourceResponse } from '../src/lib/sourceTypes.ts'
import { COURSE_CODE, fetchCourse, fetchCourseIndex, fetchPlan, HttpError, PLAN_ID, searchIndex } from './bilakniha.ts'
import { fetchFeed, isFeedKind } from './feeds.ts'
import { kosStatus } from './kosapi.ts'
import { handleAdvisor } from './advisor.ts'
import { postGuard, preflight, withCors } from './cors.ts'

/** Bílá kniha regenerates once a night, so half a day of caching loses nothing. */
const TTL_MS = 12 * 60 * 60 * 1000
const CACHE_HEADER = 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400'

/** Entries kept at most. Each plan id or course a request names adds one, so the cap keeps a
 * long-running process (the dev server, a warm function) from growing without bound. */
const CACHE_LIMIT = 200
const memory = new Map<string, { expires: number; value: Promise<unknown> }>()

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>
  const value = load()
  memory.delete(key)
  memory.set(key, { expires: Date.now() + TTL_MS, value })
  // A Map keeps insertion order, so the first key is the oldest entry.
  while (memory.size > CACHE_LIMIT) memory.delete(memory.keys().next().value as string)
  // A failed fetch must not stay cached for twelve hours.
  value.catch(() => memory.delete(key))
  return value
}

function json(status: number, body: unknown, cache = false): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache ? CACHE_HEADER : 'no-store',
    },
  })
}

function envelope<T>(data: T, generatedAt: string | null): SourceResponse<T> {
  return { source: 'bilakniha', generatedAt, fetchedAt: new Date().toISOString(), data }
}

export async function handleApi(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return preflight(request)
  const refused = postGuard(request)
  if (refused) return withCors(request, json(refused.status, { error: refused.error, code: 'refused' }))
  return withCors(request, await respond(request))
}

async function respond(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const route = url.pathname.replace(/\/+$/, '').replace(/^.*\/api\//, '')
  if (route === 'feed') return handleFeed(request)
  if (route === 'advisor') return handleAdvisor(request, { cached })
  if (request.method !== 'GET') return json(405, { error: 'Tady jde jen GET.' })
  try {
    if (route === 'kos/status') return json(200, await kosStatus())
    if (route === 'plan') {
      const id = url.searchParams.get('id') || ''
      if (!PLAN_ID.test(id)) return json(400, { error: 'Neplatné ID studijního plánu.' })
      const { plan, generatedAt } = await cached(`plan:${id}`, () => fetchPlan(id))
      return json(200, envelope(plan, generatedAt), true)
    }
    if (route === 'course') {
      const code = (url.searchParams.get('code') || '').trim().toUpperCase()
      if (!COURSE_CODE.test(code)) return json(400, { error: 'Neplatný kód předmětu.' })
      const index = await cached('index:f3', fetchCourseIndex)
      const id = index.find(e => e.code === code)?.id
      if (!id) return json(404, { error: `Předmět ${code} v katalogu FEL v Bílé knize není.` }, true)
      const { course, generatedAt } = await cached(`course:${id}`, () => fetchCourse(id))
      return json(200, envelope(course, generatedAt), true)
    }
    if (route === 'search') {
      const q = (url.searchParams.get('q') || '').slice(0, 80)
      const index = await cached('index:f3', fetchCourseIndex)
      const results = searchIndex(index, q).map(({ code, id, name }) => ({ code, id, name }))
      return json(200, { source: 'bilakniha', results }, true)
    }
    if (route === 'catalogue') {
      // The same cached page as search and course lookups; Bílá kniha gives it no generation date.
      const index = await cached('index:f3', fetchCourseIndex)
      return json(200, envelope(index, null), true)
    }
    return json(404, { error: 'Neznámý endpoint.' })
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 502
    const message = status === 404 ? 'Bílá kniha tento záznam nemá.' : 'Bílá kniha teď neodpovídá. Zkus to později.'
    return json(status === 400 ? 400 : status === 404 ? 404 : 502, { error: message })
  }
}

async function handleFeed(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Kalendář se načítá přes POST.' })
  try {
    // Declared too large: refuse before reading. Otherwise read at most the limit, in bytes.
    if (Number(request.headers.get('content-length') || 0) > FEED_BODY_LIMIT) return json(413, { error: 'Požadavek je příliš velký.' })
    const body = await readLimited(request, FEED_BODY_LIMIT)
    if (body === null) return json(413, { error: 'Požadavek je příliš velký.' })
    const parsed: unknown = JSON.parse(body)
    const { kind, url } = (parsed && typeof parsed === 'object' ? parsed : {}) as { kind?: unknown; url?: unknown }
    if (!isFeedKind(kind) || typeof url !== 'string') return json(400, { error: 'Chybí druh nebo adresa kalendáře.' })
    const events = await fetchFeed(kind, url)
    return json(200, { kind, fetchedAt: new Date().toISOString(), events })
  } catch (error) {
    if (error instanceof SyntaxError) return json(400, { error: 'Neplatný požadavek.' })
    const status = error instanceof HttpError ? error.status : 502
    const message = error instanceof HttpError ? error.message : 'Kalendář teď neodpovídá. Zkus to později.'
    return json(status, { error: message })
  }
}

/** A feed request is a kind and one URL; anything near this size is not one. */
const FEED_BODY_LIMIT = 8000

/** The body as text, or null once it passes `limit` bytes (stops reading there). */
async function readLimited(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}
