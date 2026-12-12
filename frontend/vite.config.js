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
          if (req.headers.authorization) headers.authorization = req.headers.authorization
          const response = await handleApi(new Request(new URL(req.url, 'http://127.0.0.1'), { method: req.method, headers, body, signal: abort.signal }))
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
          next(error)
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Server secrets for the dev server's /api come from frontend/.env.local (git-ignored):
  // KOSAPI_* for KOSapi, ANTHROPIC_* and ADVISOR_* for the advisor. They are loaded only into
  // the server process; the bundle sees only VITE_* variables, and there are none.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ['KOSAPI_', 'ANTHROPIC_', 'ADVISOR_']))
  return {
    plugins: [react(), catalogueApi()],
    base: './',
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
  }
})
