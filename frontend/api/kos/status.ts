// Vercel function: GET /api/kos/status (see server/kosapi.ts).
import { handleApi } from '../../server/handlers.ts'

export function GET(request: Request): Promise<Response> {
  return handleApi(request)
}

/** CORS preflight from the GitHub Pages build (see server/cors.ts). */
export function OPTIONS(request: Request): Promise<Response> {
  return handleApi(request)
}
