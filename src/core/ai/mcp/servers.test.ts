import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import type { McpServerConfig } from '@shared/mcp'
import { McpClient, type Transport } from './client'
import { MAX_RESULT_CHARS, resultText } from './mcp-tool'
import { McpServers } from './servers'
import { stdioTransport } from './stdio'

/** The demo server, run with this Node, as the app runs any server: through the login shell. */
const DEMO = fileURLToPath(new URL('./fixtures/demo-server.mjs', import.meta.url))
const demo = (extra: Partial<McpServerConfig> = {}): McpServerConfig => ({
  id: 'demo',
  name: 'Demo',
  command: process.execPath,
  args: [DEMO],
  env: {},
  secretEnv: [],
  cwd: null,
  enabled: true,
  type: 'stdio',
  url: null,
  headers: {},
  secretHeaders: [],
  ...extra,
})

const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
})

function servers(configs: McpServerConfig[], secrets: Record<string, string> = {}, now?: () => number) {
  const onChange = vi.fn()
  const mcp = new McpServers({
    configs: () => configs,
    secrets: async () => ({ env: secrets, headers: {} }),
    onChange,
    ...(now && { now }),
  })
  closers.push(() => mcp.stopAll())
  return { mcp, onChange }
}

describe('McpClient over stdio (9.6)', () => {
  it('says hello, lists every page of tools, and calls one', async () => {
    const config = demo()
    const client = new McpClient(stdioTransport({ ...config, env: {} }), { name: 'pockagent', version: '1' })
    closers.push(() => client.close())
    const hello = await client.connect()
    expect(hello.serverInfo?.name).toBe('demo')
    expect((await client.listTools()).map((t) => t.name)).toEqual(['echo', 'add', 'fail', 'slow', 'picture', 'crash'])
    expect(await client.callTool('add', { a: 2, b: 3 })).toMatchObject({ structuredContent: { sum: 5 } })
  })

  it('tells the server when a call is stopped, and gives up on it at once', async () => {
    const client = new McpClient(stdioTransport({ ...demo(), env: {} }), { name: 'pockagent', version: '1' })
    closers.push(() => client.close())
    await client.connect()
    const stop = new AbortController()
    const calling = client.callTool('slow', { ms: 60_000 }, stop.signal)
    stop.abort(new Error('Stopped.'))
    await expect(calling).rejects.toThrow('Stopped.')
    // Still usable after.
    expect(await client.callTool('echo', { text: 'hi' })).toMatchObject({ content: [{ text: 'Echo: hi' }] })
  })

  it('says why a server couldn’t start', async () => {
    const client = new McpClient(
      stdioTransport({ command: 'pockagent-no-such-server', args: [], env: {}, cwd: null }),
      { name: 'pockagent', version: '1' },
    )
    await expect(client.connect()).rejects.toThrow('wasn’t found on your shell’s PATH')
  })
})

describe('McpServers (9.6)', () => {
  it('starts a server when first needed, and its tools join, named for the server', async () => {
    const { mcp } = servers([demo()])
    expect(mcp.tools()).toEqual([])
    expect(await mcp.ensure(['demo'])).toEqual([])
    const tools = mcp.tools()
    expect(tools.map((t) => t.name)).toContain('mcp__demo__echo')
    const echo = tools.find((t) => t.name === 'mcp__demo__echo')!
    expect(echo).toMatchObject({ needsApproval: true, readsOutside: true, server: 'demo' })
    expect(echo.describe?.({})).toBe('Use Echo from Demo')
    expect(await echo.execute({ text: 'hi' }, { signal: new AbortController().signal })).toBe('Echo: hi')
    expect(mcp.info()[0]).toMatchObject({ state: 'running', serverName: 'demo' })
    expect(mcp.info()[0]!.tokens).toBeGreaterThan(0)
  })

  it('passes its environment, secret values too', async () => {
    const { mcp } = servers([demo({ secretEnv: ['DEMO_GREETING'] })], { DEMO_GREETING: 'Hello' })
    await mcp.ensure(['demo'])
    const echo = mcp.tools().find((t) => t.name === 'mcp__demo__echo')!
    expect(await echo.execute({ text: 'you' }, { signal: new AbortController().signal })).toBe('Hello: you')
  })

  it('says why one failed to start, and leaves off servers that are off', async () => {
    const { mcp } = servers([
      demo({ command: 'pockagent-no-such-server', args: [] }),
      demo({ id: 'off', enabled: false }),
    ])
    const failed = await mcp.ensure(['demo', 'off'])
    expect(failed).toEqual([{ id: 'demo', name: 'Demo', error: expect.stringContaining('wasn’t found') }])
    expect(mcp.info().map((s) => s.state)).toEqual(['error', 'stopped'])
  })

  it('waits longer each time before trying a server that failed to start, unless you restart it', async () => {
    let now = 1_000_000
    const tried = vi.fn()
    const configs = [demo({ command: 'pockagent-no-such-server', args: [] })]
    const { mcp } = servers(configs, {}, () => now)
    const ensure = async () => {
      const failed = await mcp.ensure(['demo'])
      if (failed.length) tried()
      return failed
    }
    expect(await ensure()).toHaveLength(1)
    // The next sends within the minute neither try it nor say so again.
    now += 30_000
    expect(await ensure()).toEqual([])
    expect(mcp.info()[0]).toMatchObject({ state: 'error', error: expect.stringContaining('wasn’t found') })
    // After a minute it's tried (and said) again, then waits 5 minutes, then 15.
    now += 31_000
    expect(await ensure()).toHaveLength(1)
    now += 4 * 60_000
    expect(await ensure()).toEqual([])
    now += 61_000
    expect(await ensure()).toHaveLength(1)
    now += 14 * 60_000
    expect(await ensure()).toEqual([])
    expect(tried).toHaveBeenCalledTimes(3)
    // A change in Settings that leaves the config as it was (a key, kept apart) tries at once.
    await mcp.sync()
    expect(await ensure()).toHaveLength(1)
    // Restart tries at once, and the waits start again from a minute.
    configs[0] = demo()
    await mcp.restart('demo')
    expect(mcp.info()[0]!.state).toBe('running')
  })

  it('starts a crashed server again when it’s next needed', async () => {
    const { mcp } = servers([demo()])
    await mcp.ensure(['demo'])
    const crash = mcp.tools().find((t) => t.name === 'mcp__demo__crash')!
    await expect(crash.execute({}, { signal: new AbortController().signal })).rejects.toThrow(/exited with code 3/)
    expect(mcp.info()[0]).toMatchObject({ state: 'error', error: expect.stringContaining('crashing on purpose') })
    // A call starts it again.
    const add = (await mcp.ensure(['demo']), mcp.tools().find((t) => t.name === 'mcp__demo__add')!)
    expect(await add.execute({ a: 1, b: 1 }, { signal: new AbortController().signal })).toBe('2')
  })

  it('stops a server that was turned off or changed', async () => {
    const configs = [demo()]
    const { mcp } = servers(configs)
    await mcp.ensure(['demo'])
    configs[0] = { ...configs[0]!, enabled: false }
    await mcp.sync()
    expect(mcp.tools()).toEqual([])
    expect(mcp.info()[0]!.state).toBe('stopped')
  })
})

describe('stopping MCP servers', () => {
  /** A server that never answers, as one stuck starting does. */
  const silent = (): Transport => {
    const closes = new Set<(reason: string) => void>()
    return {
      send: () => {},
      onMessage: () => {},
      onClose: (listener) => void closes.add(listener),
      close: async () => {
        for (const listener of closes) listener('Closed.')
      },
    }
  }

  it('cuts a start short rather than waiting for it, so quitting doesn’t hang', async () => {
    const mcp = new McpServers({
      configs: () => [demo()],
      secrets: async () => ({ env: {}, headers: {} }),
      onChange: () => {},
      transport: silent,
    })
    const starting = mcp.ensure(['demo'])
    await new Promise((resolve) => setTimeout(resolve, 20))
    const began = Date.now()
    await mcp.stopAll()
    expect(Date.now() - began).toBeLessThan(1_000)
    await starting
    expect(mcp.info()[0]!.state).toBe('stopped')
  })
})

describe('resultText (9.6)', () => {
  it('sends text, notes what it can’t pass on, and throws when the tool failed', () => {
    expect(
      resultText({
        content: [
          { type: 'text', text: 'a' },
          { type: 'text', text: 'b' },
        ],
      }),
    ).toBe('a\n\nb')
    expect(resultText({ content: [{ type: 'image', data: '', mimeType: 'image/png' }] })).toContain(
      'an image (image/png)',
    )
    expect(resultText({ structuredContent: { sum: 5 } })).toContain('"sum": 5')
    expect(resultText({ content: [] })).toBe('(It returned nothing.)')
    expect(() => resultText({ content: [{ type: 'text', text: 'Nope.' }], isError: true })).toThrow('Nope.')
    const long = resultText({ content: [{ type: 'text', text: 'x'.repeat(MAX_RESULT_CHARS + 10) }] })
    expect(long).toContain('10 more characters left out')
  })
})
