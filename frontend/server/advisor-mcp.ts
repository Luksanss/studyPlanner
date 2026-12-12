// Stdio MCP server that gives Claude Code the advisor's tools (search_catalogue, get_course,
// get_rules, suggest_courses, offer_replies, remember_preference). server/advisor-claude-code.ts
// starts it through --mcp-config as `node --experimental-strip-types server/advisor-mcp.ts`.
//
// A minimal JSON-RPC 2.0 over newline-delimited stdin/stdout: initialize, ping, tools/list and
// tools/call; notifications are ignored. The tool handlers are the same ones the API path runs.
// Cards, answer buttons and remembered preferences reach the chat from the parent process, which
// reads the tool calls in Claude Code's output, so here they only produce the tool result.
// Nothing but JSON-RPC may go to stdout: console output is sent to stderr.

import { createCatalogue, runTool, TOOLS, type Cached, type Catalogue } from './advisor.ts'

export const MCP_SERVER_NAME = 'advisor'
const DEFAULT_PROTOCOL = '2025-06-18'

type Id = string | number

export interface JsonRpcMessage {
  jsonrpc?: string
  id?: Id | null
  method?: string
  params?: Record<string, unknown>
}

export function mcpToolList() {
  return TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.input_schema }))
}

const ok = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result })
const fail = (id: Id | null, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

/** Answers one message; notifications (no id) get no answer. */
export async function handleMcpMessage(message: JsonRpcMessage, catalogue: Catalogue): Promise<object | null> {
  const id = message.id
  if (id === undefined || id === null) return null
  const params = message.params ?? {}
  switch (message.method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'poradce', version: '1.0.0' },
      })
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, { tools: mcpToolList() })
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : ''
      if (!TOOLS.some(t => t.name === name)) return fail(id, -32602, `Unknown tool: ${name}`)
      const outcome = await runTool(name, params.arguments ?? {}, { catalogue, emit: () => {} })
      return ok(id, { content: [{ type: 'text', text: outcome.content }], isError: !!outcome.isError })
    }
    default:
      return fail(id, -32601, `Method not found: ${message.method}`)
  }
}

interface StdioProcess {
  stdin: { setEncoding(encoding: string): void; on(event: string, listener: (chunk: string) => void): void }
  stdout: { write(text: string): boolean }
  exit(code: number): void
}

/** Reads JSON-RPC lines from stdin until it closes. */
export function serveStdio(proc: StdioProcess, catalogue: Catalogue) {
  let buffer = ''
  let pending = 0
  let ended = false
  const send = (value: object) => proc.stdout.write(`${JSON.stringify(value)}\n`)
  const finish = () => { if (ended && !pending) proc.exit(0) }
  proc.stdin.setEncoding('utf8')
  proc.stdin.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      let message: JsonRpcMessage
      try {
        message = JSON.parse(line) as JsonRpcMessage
      } catch {
        send(fail(null, -32700, 'Parse error'))
        continue
      }
      pending++
      handleMcpMessage(message, catalogue)
        .then(answer => { if (answer) send(answer) })
        .catch(() => { if (message.id !== undefined && message.id !== null) send(fail(message.id, -32603, 'Internal error')) })
        .finally(() => { pending--; finish() })
    }
  })
  proc.stdin.on('end', () => { ended = true; finish() })
}

if ((import.meta as { main?: boolean }).main) {
  // stdout carries the protocol; everything else goes to stderr.
  console.log = console.info = console.warn = console.debug = (...args: unknown[]) => console.error(...args)
  const memory = new Map<string, Promise<unknown>>()
  const cached: Cached = <T>(key: string, load: () => Promise<T>) => {
    if (!memory.has(key)) {
      const value = load()
      memory.set(key, value)
      value.catch(() => memory.delete(key))
    }
    return memory.get(key) as Promise<T>
  }
  serveStdio((globalThis as unknown as { process: StdioProcess }).process, createCatalogue(cached))
}
