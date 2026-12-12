// Vercel function: POST /api/feed {kind, url} (see server/handlers.ts and server/feeds.ts).
import { handleApi } from '../server/handlers.ts'

export function POST(request: Request): Promise<Response> {
  return handleApi(request)
}
