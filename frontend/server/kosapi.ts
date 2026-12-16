// KOSapi v3 client: OAuth 2.0 client-credentials token, Atom XML reading and a connectivity
// check. Configured only through environment variables (see frontend/.env.example); the
// client secret never reaches the browser bundle or the repository.
//
// FEL students' data (enrolled courses, parallels, exams) lives only in FEL's instance,
// https://api-test.fel.cvut.cz/kosapi/v3, where access is granted by SVTI FEL. The FIT
// instance (self-service registration at https://auth.fit.cvut.cz/manager/) serves only the
// ČVUT-wide catalogue, which Bílá kniha already provides. See docs/data-sources.md.
//
// Data endpoints are deliberately not written yet: KOSapi's record formats are only partly
// documented, so they will be built against real responses once credentials exist.

import { XMLParser } from 'fast-xml-parser'

export interface KosConfig {
  baseUrl: string
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope: string
}

type Env = Record<string, string | undefined>
const processEnv = (): Env => (globalThis as { process?: { env: Env } }).process?.env ?? {}

const BAD_URL = 'KOSAPI_BASE_URL a KOSAPI_TOKEN_URL musí být https adresy na cvut.cz.'

/** True for an https URL whose host really is cvut.cz or under it, with no credentials, query or fragment. */
function isCvutUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  // A backslash is a slash to the URL parser, so "evil.test\.cvut.cz" would have host evil.test.
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !/[\\\s]/.test(raw)
    && (url.hostname === 'cvut.cz' || url.hostname.endsWith('.cvut.cz'))
}

/** Reads KOSAPI_* variables; returns null unless the four required ones are set. */
export function kosConfig(env: Env = processEnv()): KosConfig | null {
  const baseUrl = env.KOSAPI_BASE_URL?.trim().replace(/\/+$/, '')
  const tokenUrl = env.KOSAPI_TOKEN_URL?.trim()
  const clientId = env.KOSAPI_CLIENT_ID
  const clientSecret = env.KOSAPI_CLIENT_SECRET
  if (!baseUrl || !tokenUrl || !clientId || !clientSecret) return null
  // The token URL receives the client secret, so a lookalike host must never pass.
  for (const url of [baseUrl, tokenUrl]) if (!isCvutUrl(url)) throw new Error(BAD_URL)
  return { baseUrl, tokenUrl, clientId, clientSecret, scope: env.KOSAPI_SCOPE ?? '' }
}

/** A failure KOSapi status can show as it is: Czech, short, and never containing the secret. */
class KosError extends Error {}

let token: { value: string; expires: number; key: string } | null = null

async function accessToken(config: KosConfig): Promise<string> {
  const key = `${config.tokenUrl}|${config.clientId}`
  if (token && token.key === key && token.expires > Date.now()) return token.value
  const body = new URLSearchParams({ grant_type: 'client_credentials' })
  if (config.scope) body.set('scope', config.scope)
  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${btoa(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`)}`,
    },
    body,
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string; error?: string } | null
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new KosError(`KOSapi nepřijal přihlášení aplikace (${response.status}${json?.error ? `, ${json.error}` : ''}). Zkontroluj KOSAPI_CLIENT_ID, KOSAPI_CLIENT_SECRET a KOSAPI_SCOPE.`)
  }
  if (!response.ok || !json?.access_token) throw new KosError(`KOSapi nevydal přístupový token (${response.status}).`)
  // Renew a minute early; KOSapi does not document token lifetimes.
  token = { value: json.access_token, expires: Date.now() + Math.max(60, (json.expires_in ?? 300) - 60) * 1000, key }
  return token.value
}

/** GET a KOSapi resource as Atom XML, e.g. kosGet(config, '/semesters/current'). */
export async function kosGet(config: KosConfig, path: string, params: Record<string, string> = {}): Promise<string> {
  if (!/^\/[A-Za-z0-9/_-]+$/.test(path)) throw new Error('Invalid KOSapi path.')
  const url = new URL(`${config.baseUrl}${path}`)
  for (const [k, v] of Object.entries({ lang: 'cs', ...params })) url.searchParams.set(k, v)
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${await accessToken(config)}`, Accept: 'application/atom+xml' },
    signal: AbortSignal.timeout(20_000),
  })
  if (response.status === 401) token = null
  if (!response.ok) throw new KosError(`KOSapi vrátil chybu ${response.status} pro ${path}.`)
  return response.text()
}

export interface AtomEntry {
  id: string
  title: string
  updated: string
  /** The kos:* record inside atom:content, namespace prefixes removed. */
  content: Record<string, unknown>
}

const atomParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
})

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && '#text' in value) return String((value as { '#text': unknown })['#text'])
  return ''
}

/** Reads an Atom feed or a single entry into plain entries. */
export function parseAtom(xml: string): AtomEntry[] {
  const doc = atomParser.parse(xml) as Record<string, Record<string, unknown> | undefined>
  const raw = doc.feed ? doc.feed.entry : doc.entry
  const entries = (Array.isArray(raw) ? raw : raw ? [raw] : []) as Record<string, unknown>[]
  return entries.map(e => ({
    id: textOf(e.id),
    title: textOf(e.title),
    updated: textOf(e.updated),
    content: (e.content && typeof e.content === 'object' ? e.content : {}) as Record<string, unknown>,
  }))
}

export type KosStatus =
  | { configured: false }
  | { configured: true; ok: true; semester: string; semesterName: string }
  | { configured: true; ok: false; error: string }

/** Checks credentials by asking for the current semester. Returns no personal data. */
export async function kosStatus(env?: Env): Promise<KosStatus> {
  let config: KosConfig | null
  try {
    config = kosConfig(env)
  } catch {
    return { configured: true, ok: false, error: BAD_URL }
  }
  if (!config) return { configured: false }
  try {
    const [entry] = parseAtom(await kosGet(config, '/semesters/current'))
    if (!entry) return { configured: true, ok: false, error: 'KOSapi nevrátil žádný semestr.' }
    return { configured: true, ok: true, semester: textOf(entry.content.code) || entry.title, semesterName: textOf(entry.content.name) || entry.title }
  } catch (error) {
    // Network errors and timeouts carry platform text in English; KosError is already readable.
    return { configured: true, ok: false, error: error instanceof KosError ? error.message : 'KOSapi neodpovídá. Zkus to později.' }
  }
}
