// Vercel function for the study advisor (see server/handlers.ts and server/advisor.ts):
//   GET  /api/advisor  which backend answers (on Vercel: the API, or "needs a key")
//   POST /api/advisor  the chat. Needs ANTHROPIC_API_KEY in the project's environment variables;
//                      the local Claude Code backend never runs on Vercel.
import { handleApi } from '../server/handlers.ts'

export function GET(request: Request): Promise<Response> {
  return handleApi(request)
}

export function POST(request: Request): Promise<Response> {
  return handleApi(request)
}

/** CORS preflight from the GitHub Pages build (see server/cors.ts). */
export function OPTIONS(request: Request): Promise<Response> {
  return handleApi(request)
}
