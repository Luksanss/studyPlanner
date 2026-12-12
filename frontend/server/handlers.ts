// Platform-neutral request handlers for the catalogue API. They take a standard Request and
// return a standard Response, so the same code runs in the Vite dev server (vite.config.js),
// in Vercel functions (api/*.ts) and, with a thin adaptor, in Cloudflare.
//
//   GET /api/plan?id=30018325   study plan with groups, roles and every course in full
//   GET /api/course?code=B0B36DBS  one FEL course by code (for electives outside the plan)

import type { SourceResponse } from '../src/lib/sourceTypes.ts'
import { COURSE_CODE, fetchCourse, fetchCourseIndex, fetchPlan, HttpError, PLAN_ID } from './bilakniha.ts'

/** Bílá kniha regenerates once a night, so half a day of caching loses nothing. */
const TTL_MS = 12 * 60 * 60 * 1000
const CACHE_HEADER = 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400'

const memory = new Map<string, { expires: number; value: Promise<unknown> }>()

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>
  const value = load()
  memory.set(key, { expires: Date.now() + TTL_MS, value })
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
  if (request.method !== 'GET') return json(405, { error: 'Only GET is supported.' })
  const url = new URL(request.url)
  const route = url.pathname.replace(/\/+$/, '').replace(/^.*\/api\//, '')
  try {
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
      const id = index.get(code)
      if (!id) return json(404, { error: `Předmět ${code} v katalogu FEL v Bílé knize není.` }, true)
      const { course, generatedAt } = await cached(`course:${id}`, () => fetchCourse(id))
      return json(200, envelope(course, generatedAt), true)
    }
    return json(404, { error: 'Neznámý endpoint.' })
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 502
    const message = status === 404 ? 'Bílá kniha tento záznam nemá.' : 'Bílá kniha teď neodpovídá. Zkus to později.'
    return json(status === 400 ? 400 : status === 404 ? 404 : 502, { error: message })
  }
}
