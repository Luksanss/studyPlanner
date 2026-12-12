// Vercel function: POST /api/advisor, the study advisor chat (see server/handlers.ts and
// server/advisor.ts). Needs ANTHROPIC_API_KEY in the project's environment variables.
import { handleApi } from '../server/handlers.ts'

export function POST(request: Request): Promise<Response> {
  return handleApi(request)
}
