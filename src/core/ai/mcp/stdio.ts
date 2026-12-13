import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import type { JsonRpcMessage, Transport } from './client'

/**
 * Running an MCP server on this Mac (9.6): pockagent starts it as a child process and they talk
 * over its stdin and stdout, one JSON message a line. What it prints on stderr is its log; the end
 * of it is kept to say why it stopped.
 */

/** How much of the server's log is kept, from the end. */
const STDERR_KEPT = 2_000

export interface StdioOptions {
  command: string
  args: string[]
  /** Added to pockagent's own environment. */
  env: Record<string, string>
  /** Where it starts; your home folder when null. */
  cwd: string | null
  /** Your login shell, whose profile sets PATH, so `npx`, `uvx` and the like are found. */
  shell?: string
}

/**
 * Starts the server through your login shell (`zsh -l -c 'exec "$0" "$@"' npx …`): an app opened
 * from the Dock doesn't get the PATH your terminal has, and `exec` makes the server the process
 * itself, so stopping it stops the server.
 */
export function stdioTransport({
  command,
  args,
  env,
  cwd,
  shell = process.env.SHELL || '/bin/zsh',
}: StdioOptions): Transport {
  const child = spawn(shell, ['-l', '-c', 'exec "$0" "$@"', command, ...args], {
    cwd: cwd ? cwd.replace(/^~(?=$|\/)/, homedir()) : homedir(),
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
    // Its own process group, so stopping it stops what it started (npx and the server it runs).
    detached: true,
  })
  /** Signals the whole process group: the server and anything it started. */
  const kill = (sig: NodeJS.Signals): void => {
    try {
      process.kill(-child.pid!, sig)
    } catch {
      // Already gone.
    }
  }

  const messages = new Set<(message: JsonRpcMessage) => void>()
  const closes = new Set<(reason: string) => void>()
  let stderr = ''
  let buffered = ''
  let ended: string | null = null

  const end = (reason: string): void => {
    if (ended) return
    ended = reason
    for (const listener of closes) listener(reason)
  }
  const said = (): string => {
    const tail = stderr.trim().split('\n').slice(-6).join('\n')
    return tail ? `\n${tail}` : ''
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffered += chunk
    let newline: number
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline).trim()
      buffered = buffered.slice(newline + 1)
      if (!line) continue
      let message: JsonRpcMessage
      try {
        message = JSON.parse(line) as JsonRpcMessage
      } catch {
        // Not a message: a login profile's greeting, or a server printing to the wrong stream.
        stderr = (stderr + line + '\n').slice(-STDERR_KEPT)
        continue
      }
      for (const listener of messages) listener(message)
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_KEPT)
  })
  child.stdin.on('error', () => {}) // writing to a server that has gone; its exit says why
  child.on('error', (error) => end(`It couldn’t start: ${error.message}`))
  child.on('exit', (code, signal) => {
    // What it started goes with it (npx's child, say), so a crash leaves nothing running. Now, while
    // they're there: later the group's number could be another program's.
    kill('SIGTERM')
    const how =
      code === 127
        ? `${command} wasn’t found on your shell’s PATH.`
        : signal
          ? `It stopped (${signal}).`
          : `It exited with code ${code}.`
    end(`${how}${said()}`)
  })

  return {
    send(message) {
      if (!ended) child.stdin.write(`${JSON.stringify(message)}\n`)
    },
    onMessage: (listener) => void messages.add(listener),
    onClose: (listener) => void closes.add(listener),
    close: () =>
      new Promise<void>((resolve) => {
        if (ended || child.exitCode !== null) return resolve()
        child.once('exit', () => resolve())
        // Closing stdin is how the protocol says goodbye; then it's asked, then made, to stop.
        child.stdin.end()
        kill('SIGTERM')
        setTimeout(() => {
          kill('SIGKILL')
          resolve()
        }, 2000).unref()
      }),
  }
}
