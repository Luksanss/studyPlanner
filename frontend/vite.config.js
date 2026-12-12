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
          const response = await handleApi(new Request(new URL(req.url, 'http://127.0.0.1'), { method: req.method, headers: { 'content-type': req.headers['content-type'] || '' }, body }))
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(await response.text())
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // KOSapi credentials for the dev server's /api come from frontend/.env.local (git-ignored).
  // Only KOSAPI_* variables are loaded, and only into the server process, never the bundle.
  Object.assign(process.env, loadEnv(mode, process.cwd(), 'KOSAPI_'))
  return {
    plugins: [react(), catalogueApi()],
    base: './',
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
  }
})
