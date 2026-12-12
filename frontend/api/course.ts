// Vercel function: GET /api/course?code=… (see server/handlers.ts).
import { handleApi } from '../server/handlers.ts'

export function GET(request: Request): Promise<Response> {
  return handleApi(request)
}
