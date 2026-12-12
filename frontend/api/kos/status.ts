// Vercel function: GET /api/kos/status (see server/kosapi.ts).
import { handleApi } from '../../server/handlers.ts'

export function GET(request: Request): Promise<Response> {
  return handleApi(request)
}
