// Where the client finds /api. VITE_API_BASE is fixed at build time: empty (the default) keeps
// the page's own origin, as on Vercel and in `npm run dev`; the GitHub Pages build sets it to the
// Vercel deployment, whose functions allow that origin through CORS (server/cors.ts).
// `import.meta.env` exists only under Vite; the Node test runner leaves it undefined.

const base = (import.meta.env?.VITE_API_BASE ?? '').trim().replace(/\/+$/, '')

/** `api/plan?id=…` relative to the page, or absolute on the configured API origin. */
export function apiUrl(path: string): string {
  return base ? `${base}/${path.replace(/^\/+/, '')}` : path
}
