// Vercel function: GET /api/plan?id=… (see server/handlers.ts).
import { handleApi } from '../server/handlers.ts'

export function GET(request: Request): Promise<Response> {
  return handleApi(request)
}
