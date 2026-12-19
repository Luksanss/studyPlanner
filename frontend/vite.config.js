import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Serves /api/* in `npm run dev` with the same handlers the Vercel functions in api/ use,
// so course lookups work locally without any platform tooling.
function catalogueApi() {
  return {
    name: 'catalogue-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next()
        try {
          const { handleApi } = await server.ssrLoadModule('/server/handlers.ts')
          const chunks = []
          for await (const chunk of req) chunks.push(chunk)
          const body = chunks.length ? Buffer.concat(chunks) : undefined
          // Aborted when the browser goes away, so a streamed advisor answer stops calling the API.
          const abort = new AbortController()
          res.on('close', () => { if (!res.writableFinished) abort.abort() })
          const headers = { 'content-type': req.headers['content-type'] || '' }
          // Authorization for the advisor; Origin, Sec-Fetch-Site and the preflight headers for CORS
          // and the POST guard (server/cors.ts).
          for (const name of ['authorization', 'origin', 'sec-fetch-site', 'access-control-request-method', 'access-control-request-headers', 'access-control-request-private-network']) {
            if (req.headers[name]) headers[name] = req.headers[name]
          }
          // The URL carries the Host the browser used (127.0.0.1:5173, localhost:5173), so the POST
          // guard sees the dev server's own page as same-origin. Vite's host check runs before this
          // middleware and refuses any other host name, which keeps DNS rebinding out.
          const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`)
          const response = await handleApi(new Request(url, { method: req.method, headers, body, signal: abort.signal }))
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          // Pass the body through as it arrives: the advisor streams NDJSON, the other routes send one chunk.
          if (!response.body) return res.end()
          const reader = response.body.getReader()
          try {
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              res.write(value)
            }
          } finally {
            res.end()
          }
        } catch (error) {
          // The browser went away mid-request (a reload, navigation, a cancelled fetch): nobody is
          // left to answer, and passing it on would put Vite's error overlay over the next page.
          const gone = req.destroyed || res.destroyed || error?.code === 'ECONNRESET' || error?.message === 'aborted' || error?.name === 'AbortError'
          if (gone || res.headersSent) {
            if (!res.writableEnded) res.end()
            return
          }
          next(error)
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Server secrets for the dev server's /api come from frontend/.env.local (git-ignored):
  // KOSAPI_* for KOSapi, ANTHROPIC_* and ADVISOR_* for the advisor, API_ALLOWED_ORIGINS for CORS.
  // They are loaded only into the server process. The bundle sees only VITE_* variables:
  // VITE_API_BASE, which the GitHub Pages build sets to the Vercel deployment, and VITE_LOCAL_API,
  // the dev server the hosted advisor can switch to (src/lib/api.ts).
  Object.assign(process.env, loadEnv(mode, process.cwd(), ['KOSAPI_', 'ANTHROPIC_', 'ADVISOR_', 'API_ALLOWED_ORIGINS']))
  return {
    plugins: [react(), catalogueApi()],
    base: './',
    // The PDF worker (src/lib/pdfWorker.ts) is an ES module: pdf.js starts it with type 'module'.
    worker: { format: 'es' },
    // cors: false turns off Vite's own CORS middleware, which runs before the /api middleware,
    // answers every OPTIONS itself and allows any localhost origin. /api does its own CORS
    // (server/cors.ts), so the dev server answers cross-origin requests exactly as Vercel does.
    server: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
  }
})
