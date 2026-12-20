// CORS for /api, so the static GitHub Pages build (luksanss.github.io/studyPlanner/, built with
// VITE_API_BASE pointing at the Vercel deployment) can call the Vercel functions, and so both
// hosted builds can send the advisor to `npm run dev` on the user's own computer, where it answers
// through their Claude Code (AdvisorView, LOCAL_API in src/lib/api.ts). Only origins on the
// allow-list get CORS headers; any other site gets none, so a browser there still cannot read the
// answers. CORS decides only who may read a response, never what the server fetches: /api stays
// the same narrow read-only proxy.
//
// CORS alone does not stop a foreign page from *sending* a "simple" POST (text/plain, a form),
// and on the local dev server such a POST would run the user's Claude Code on their
// subscription. postGuard closes that: see there.

type Env = Record<string, string | undefined>
const processEnv = (): Env => (globalThis as { process?: { env: Env } }).process?.env ?? {}

/**
 * The GitHub Pages site and the Vercel deployment under both its addresses: felvrh.vercel.app
 * since 2026-12-20, and the first one, semester-planner-eta.vercel.app, which still serves the
 * same deployment and whose localStorage may still hold a plan to move. On Vercel these are
 * same-origin anyway; the local dev server needs them to answer the hosted advisor.
 * API_ALLOWED_ORIGINS (comma-separated, server-side only) can add more.
 */
export const ALLOWED_ORIGINS: readonly string[] = [
  'https://luksanss.github.io',
  'https://felvrh.vercel.app',
  'https://semester-planner-eta.vercel.app',
]

const ALLOW_METHODS = 'GET, POST, OPTIONS'
const ALLOW_HEADERS = 'Content-Type, Authorization'
/** Response headers the client reads cross-origin: the advisor says which backend answered. */
const EXPOSE_HEADERS = 'X-Advisor-Backend'
/** Chromium caps preflight caching at two hours, so a longer value would buy nothing. */
const MAX_AGE = '7200'

/** The allow-list. Extra entries must be bare http(s) origins; anything else, "*" included, is ignored. */
export function allowedOrigins(env: Env = processEnv()): Set<string> {
  const origins = new Set(ALLOWED_ORIGINS)
  for (const entry of (env.API_ALLOWED_ORIGINS ?? '').split(',')) {
    try {
      const url = new URL(entry.trim())
      if ((url.protocol === 'https:' || url.protocol === 'http:') && url.href === `${url.origin}/`) origins.add(url.origin)
    } catch {
      // Not a URL: ignored.
    }
  }
  return origins
}

/** The request's Origin if it is on the allow-list, otherwise null. */
export function corsOrigin(request: Request, env?: Env): string | null {
  const origin = request.headers.get('origin')
  return origin && allowedOrigins(env).has(origin) ? origin : null
}

/**
 * The answer to an OPTIONS preflight. A foreign origin gets a bare 204, which the browser refuses.
 * An allowed origin that asks with the old Private Network Access header
 * (Access-Control-Request-Private-Network, sent by Chromium versions before Local Network Access
 * replaced it with a permission prompt) also gets Access-Control-Allow-Private-Network.
 */
export function preflight(request: Request, env?: Env): Response {
  const origin = corsOrigin(request, env)
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' })
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', ALLOW_METHODS)
    headers.set('Access-Control-Allow-Headers', ALLOW_HEADERS)
    headers.set('Access-Control-Max-Age', MAX_AGE)
    if (request.headers.get('access-control-request-private-network') === 'true') headers.set('Access-Control-Allow-Private-Network', 'true')
  }
  return new Response(null, { status: 204, headers })
}

/** "application/json; charset=utf-8" → "application/json". */
function mediaType(value: string | null): string {
  return (value ?? '').split(';')[0].trim().toLowerCase()
}

/**
 * Whether a POST may go on; otherwise the status and Czech message to refuse it with.
 * - A browser always sends Origin with a cross-origin POST. One that is present must be on the
 *   allow-list or be the server's own; the browser's Sec-Fetch-Site: same-origin also counts as
 *   the server's own, for deployments whose request URL differs from what the browser sees.
 *   Without an Origin (curl, a server) the request is not a browser's and goes on.
 * - The body must be declared as application/json. A foreign page cannot send that without a
 *   CORS preflight, which only allowed origins pass, so no "simple" request gets through.
 */
export function postGuard(request: Request, env?: Env): { status: number; error: string } | null {
  if (request.method !== 'POST') return null
  const origin = request.headers.get('origin')
  if (origin !== null && !allowedOrigins(env).has(origin) && origin !== new URL(request.url).origin && request.headers.get('sec-fetch-site') !== 'same-origin') {
    return { status: 403, error: 'Tenhle web sem nesmí posílat požadavky.' }
  }
  if (mediaType(request.headers.get('content-type')) !== 'application/json') return { status: 415, error: 'Čekám JSON (Content-Type: application/json).' }
  return null
}

/**
 * The same response with CORS headers for an allowed origin. Every response varies by Origin,
 * so Vercel's CDN never hands a cached same-origin copy (without the header) to the Pages site.
 * The body is passed on as the same stream, never buffered: the advisor's NDJSON still streams,
 * and a client that goes away still cancels it.
 */
export function withCors(request: Request, response: Response, env?: Env): Response {
  const origin = corsOrigin(request, env)
  const headers = new Headers(response.headers)
  headers.append('Vary', 'Origin')
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Expose-Headers', EXPOSE_HEADERS)
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
