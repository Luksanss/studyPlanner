// CORS for /api, so the static GitHub Pages build (luksanss.github.io/studyPlanner/, built with
// VITE_API_BASE pointing at the Vercel deployment) can call the Vercel functions. Only origins on
// the allow-list get CORS headers; any other site gets none, so a browser there still cannot read
// the answers. CORS decides only who may read a response, never what the server fetches: /api
// stays the same narrow read-only proxy.

type Env = Record<string, string | undefined>
const processEnv = (): Env => (globalThis as { process?: { env: Env } }).process?.env ?? {}

/** The GitHub Pages site. API_ALLOWED_ORIGINS (comma-separated, server-side only) can add more. */
export const ALLOWED_ORIGINS: readonly string[] = ['https://luksanss.github.io']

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

/** The answer to an OPTIONS preflight. A foreign origin gets a bare 204, which the browser refuses. */
export function preflight(request: Request, env?: Env): Response {
  const origin = corsOrigin(request, env)
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' })
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', ALLOW_METHODS)
    headers.set('Access-Control-Allow-Headers', ALLOW_HEADERS)
    headers.set('Access-Control-Max-Age', MAX_AGE)
  }
  return new Response(null, { status: 204, headers })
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
