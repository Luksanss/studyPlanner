// Where the client finds /api. VITE_API_BASE is fixed at build time: empty (the default) keeps
// the page's own origin, as on Vercel and in `npm run dev`; the GitHub Pages build sets it to the
// Vercel deployment, whose functions allow that origin through CORS (server/cors.ts).
// `import.meta.env` exists only under Vite; the Node test runner leaves it undefined.

const base = (import.meta.env?.VITE_API_BASE ?? '').trim().replace(/\/+$/, '')

/** `api/plan?id=…` relative to the page, or absolute on the configured API origin. */
export function apiUrl(path: string): string {
  return base ? `${base}/${path.replace(/^\/+/, '')}` : path
}

// ---- The dev server on this computer ------------------------------------------------------
// Without an API key the hosted advisor cannot answer, but `npm run dev` on the user's own
// computer answers through their Claude Code. When the user asks for it, AdvisorView sends the
// advisor (and only the advisor) there; the dev server allows the hosted origins through CORS.

export const DEFAULT_LOCAL_API = 'http://127.0.0.1:5173/'

/** An http(s) base URL ending in "/", or the default when the value is empty or not one. */
export function localBase(value: string | undefined): string {
  try {
    const url = new URL((value ?? '').trim() || DEFAULT_LOCAL_API)
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.search && !url.hash) return url.href.replace(/\/*$/, '/')
  } catch {
    // Not a URL: the default.
  }
  return DEFAULT_LOCAL_API
}

/** The local dev server, overridable at build time with VITE_LOCAL_API. */
export const LOCAL_API = localBase(import.meta.env?.VITE_LOCAL_API)

/** `api/advisor` on the local dev server. */
export function localApiUrl(path: string, local = LOCAL_API): string {
  return new URL(path.replace(/^\/+/, ''), local).href
}

/** 127.0.0.0/8, [::1] and localhost: the loopback address space of Local Network Access. */
export function isLoopback(url: string): boolean {
  const host = new URL(url).hostname
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host)
}

/**
 * Fetch options for the local dev server. Chrome's Local Network Access (Chrome 142+) asks the
 * user before a public site may reach this computer, and its guidance is to declare
 * `targetAddressSpace: 'loopback'` for 127.0.0.1 and localhost; browsers without it ignore the field.
 */
export function localInit(init: RequestInit = {}, local = LOCAL_API): RequestInit {
  return isLoopback(local) ? { ...init, mode: 'cors', targetAddressSpace: 'loopback' } : { ...init, mode: 'cors' }
}

/**
 * Chrome's permission for reaching this computer ('loopback-network', Chrome 145+): granted,
 * denied or prompt. Null where the browser does not know it, and on a page that is itself on
 * this computer, which needs no permission (some embedded Chromiums still report "denied" there).
 * Only this name is queried: Chrome's guidance warns that querying the older combined name can
 * crash the renderer in older versions.
 */
export async function loopbackPermission(): Promise<PermissionState | null> {
  if (typeof location === 'undefined' || isLoopback(location.href)) return null
  try {
    return (await navigator.permissions.query({ name: 'loopback-network' as PermissionName })).state
  } catch {
    return null
  }
}
