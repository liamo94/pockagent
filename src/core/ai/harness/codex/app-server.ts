import { spawn } from 'node:child_process'

/**
 * Talking to Codex (9.13) through `codex app-server`, the protocol its VS Code extension uses:
 * JSON messages, one a line, over stdin and stdout, much like MCP's (docs/concepts/mcp.md). We send
 * requests (`initialize`, `thread/start`, `turn/start`) and get answers; it sends notifications as
 * the turn goes (`item/agentMessage/delta`, `item/completed`, `turn/completed`) and requests of its
 * own when it wants your yes (`item/commandExecution/requestApproval`). The types are in
 * `codex app-server generate-ts`; we use the few fields we need. See docs/concepts/harnesses.md.
 */

/** One message on the wire. */
export interface CodexMessage {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message: string }
}

/** A running app-server: requests, its notifications and its own requests, and stopping it. */
export interface CodexConnection {
  request<T = unknown>(method: string, params: unknown): Promise<T>
  notify(method: string, params?: unknown): void
  /** Each notification, until it's closed. */
  onNotification(listener: (method: string, params: unknown) => void): void
  /** Its requests (an approval): the answer goes back as the result. */
  onRequest(handler: (method: string, params: unknown) => Promise<unknown>): void
  /** It went away, with why. */
  onClose(listener: (reason: string) => void): void
  close(): void
}

/** Starts `codex app-server` and says hello. `env` is its whole environment. */
export async function openCodex(
  path: string,
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<CodexConnection> {
  const child = spawn(path, ['app-server'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
  const connection = connectOver(
    (line) => child.stdin.write(`${line}\n`),
    (onLine) => {
      let buffered = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        buffered += chunk
        let newline: number
        while ((newline = buffered.indexOf('\n')) >= 0) {
          const line = buffered.slice(0, newline).trim()
          buffered = buffered.slice(newline + 1)
          if (line) onLine(line)
        }
      })
    },
    () => child.kill(),
  )
  let said = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => (said = (said + chunk).slice(-2000)))
  child.stdin.on('error', () => {})
  child.on('error', (error) => connection.closed(`Codex couldn’t start: ${error.message}`))
  child.on('exit', (code) => connection.closed(said.trim().split('\n').at(-1) || `Codex stopped (code ${code}).`))
  await connection.request('initialize', {
    clientInfo: { name: 'pockagent', title: 'pockagent', version: '1' },
    capabilities: { experimentalApi: false, requestAttestation: false },
  })
  connection.notify('initialized')
  return connection
}

/**
 * The protocol over any line transport: `write` sends a line, `read` hands each line in. Apart from
 * the process, for tests.
 */
export function connectOver(
  write: (line: string) => void,
  read: (onLine: (line: string) => void) => void,
  stop: () => void,
): CodexConnection & { closed(reason: string): void } {
  let nextId = 1
  let ended: string | null = null
  const pending = new Map<number | string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  const notifications = new Set<(method: string, params: unknown) => void>()
  const closes = new Set<(reason: string) => void>()
  let handler: ((method: string, params: unknown) => Promise<unknown>) | null = null
  const send = (message: CodexMessage): void => {
    if (!ended) write(JSON.stringify(message))
  }
  read((line) => {
    let message: CodexMessage
    try {
      message = JSON.parse(line) as CodexMessage
    } catch {
      return
    }
    if (message.id !== undefined && !message.method) {
      const waiting = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) waiting?.reject(new Error(message.error.message))
      else waiting?.resolve(message.result)
    } else if (message.id !== undefined && message.method) {
      const id = message.id
      const answer = handler ? handler(message.method, message.params) : Promise.reject(new Error('Not supported.'))
      answer.then(
        (result) => send({ id, result }),
        (error: Error) => send({ id, error: { code: -32601, message: error.message } }),
      )
    } else if (message.method) {
      for (const listener of notifications) listener(message.method, message.params)
    }
  })
  return {
    request: <T>(method: string, params: unknown): Promise<T> => {
      if (ended) return Promise.reject(new Error(ended))
      const id = nextId++
      return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
        send({ id, method, params })
      })
    },
    notify: (method, params) => send({ method, ...(params !== undefined && { params }) }),
    onNotification: (listener) => void notifications.add(listener),
    onRequest: (next) => void (handler = next),
    onClose: (listener) => void closes.add(listener),
    close: () => {
      if (!ended) stop()
    },
    closed(reason) {
      if (ended) return
      ended = reason
      for (const { reject } of pending.values()) reject(new Error(reason))
      pending.clear()
      for (const listener of closes) listener(reason)
    },
  }
}
