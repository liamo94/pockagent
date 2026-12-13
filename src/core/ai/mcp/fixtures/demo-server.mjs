#!/usr/bin/env node
// A tiny MCP server over stdio, for pockagent's tests and for trying MCP in development (9.6):
// add it in Settings → Tools with the command `node` and this file's path as its argument.
// It speaks just enough of the protocol: initialize, tools/list (in two pages), tools/call, ping
// and cancellation. DEMO_GREETING in its environment changes what echo says.
import { createInterface } from 'node:readline'
import process from 'node:process'
import { setTimeout, clearTimeout } from 'node:timers'
import console from 'node:console'

// Something that isn't a message, as a login profile might print: the client should skip it.
process.stdout.write('demo server starting\n')

const tools = [
  {
    name: 'echo',
    title: 'Echo',
    description: 'Says the text back.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'add',
    description: 'Adds two numbers.',
    inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] },
  },
  { name: 'fail', description: 'Always fails.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'slow',
    description: 'Waits a while before answering.',
    inputSchema: { type: 'object', properties: { ms: { type: 'number' } } },
  },
  { name: 'picture', description: 'Returns a picture.', inputSchema: { type: 'object', properties: {} } },
  { name: 'crash', description: 'Exits at once.', inputSchema: { type: 'object', properties: {} } },
]

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const waiting = new Map()

async function call(name, args) {
  switch (name) {
    case 'echo':
      return { content: [{ type: 'text', text: `${process.env.DEMO_GREETING ?? 'Echo'}: ${args.text}` }] }
    case 'add':
      return { content: [{ type: 'text', text: String(args.a + args.b) }], structuredContent: { sum: args.a + args.b } }
    case 'fail':
      return { content: [{ type: 'text', text: 'It broke on purpose.' }], isError: true }
    case 'picture':
      return { content: [{ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] }
    case 'crash':
      console.error('crashing on purpose')
      process.exit(3)
  }
  throw Object.assign(new Error(`No tool called ${name}.`), { code: -32602 })
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  const message = JSON.parse(line)
  const { id, method, params } = message
  if (method === 'initialize') {
    return send({
      id,
      result: {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'demo', version: '1.0.0' },
      },
    })
  }
  if (method === 'tools/list') {
    // Two pages, to follow the cursor.
    const second = params?.cursor === 'page-2'
    return send({ id, result: second ? { tools: tools.slice(3) } : { tools: tools.slice(0, 3), nextCursor: 'page-2' } })
  }
  if (method === 'ping') return send({ id, result: {} })
  if (method === 'notifications/cancelled') {
    clearTimeout(waiting.get(params.requestId))
    return console.error(`cancelled ${params.requestId}`)
  }
  if (method === 'tools/call') {
    if (params.name === 'slow') {
      waiting.set(
        id,
        setTimeout(
          () => send({ id, result: { content: [{ type: 'text', text: 'Done waiting.' }] } }),
          params.arguments.ms ?? 60_000,
        ),
      )
      return
    }
    try {
      send({ id, result: await call(params.name, params.arguments ?? {}) })
    } catch (error) {
      send({ id, error: { code: error.code ?? -32603, message: error.message } })
    }
  }
})
