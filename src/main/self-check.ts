import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Worker } from 'node:worker_threads'
import Database from 'better-sqlite3-multiple-ciphers'
import { generateText, type LanguageModel } from 'ai'
import { readPdf } from '@core/ai/context/pdf'
import { readPage } from '@core/ai/context/web-page'
import type { ReadDocument } from '@core/ai/context/office'
import type { ApiKeyProvider, LocalProvider } from '@core/ai/models/definition'
import { anthropic } from '@core/ai/models/providers/anthropic'
import { gemini } from '@core/ai/models/providers/gemini'
import { lmStudio } from '@core/ai/models/providers/lm-studio'
import { ollama } from '@core/ai/models/providers/ollama'
import { openai } from '@core/ai/models/providers/openai'
import { openrouter } from '@core/ai/models/providers/openrouter'
import { xai } from '@core/ai/models/providers/xai'
import type { Ran } from '@core/ai/tools/run-code'
import { applyKey } from '@core/storage/encryption'
import { makeDocx, wordParagraph } from '@core/testing/make-office'
import { makePdf } from '@core/testing/make-pdf'
import createCodeWorker from '@core/ai/tools/code-worker?nodeWorker'
import createOfficeWorker from '@core/ai/context/office-worker?nodeWorker'
import createBackupWorker from '@core/storage/backup-worker?nodeWorker'

/**
 * Checks the packaged app's code runs (13.14). Main's libraries are bundled into out/main, so a
 * library that loads a file or another package by name at run time can break only in the built
 * app, where the tests don't run: the AI SDK requires undici by name to download a picture, and
 * QuickJS loads its .wasm from beside itself. scripts/check-package.mjs runs this from inside
 * app.asar with the app's own Node (ELECTRON_RUN_AS_NODE), so no window opens and nothing asks the
 * Keychain. Each provider sends its request to a fetch or a server of ours, so nothing leaves the
 * Mac. One line per check; exits 1 if any failed.
 */

let failed = 0

async function check(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    const result = await run()
    console.log(`ok    ${name}: ${JSON.stringify(result).slice(0, 100)}`)
  } catch (error) {
    failed++
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function expect(ok: boolean, what: unknown): void {
  if (!ok) throw new Error(`got ${JSON.stringify(what).slice(0, 300)}`)
}

/** Sends a worker one message and resolves to its answer, as main's callers do. */
const ask = <T>(worker: Worker, message: unknown): Promise<T> =>
  new Promise((resolve, reject) => {
    worker.once('message', (reply: T) => {
      void worker.terminate()
      resolve(reply)
    })
    worker.once('error', reject)
    worker.postMessage(message)
  })

/** Runs a reply that's meant to fail (our fetch or server refuses it), for the request it sent. */
const send = (model: LanguageModel): Promise<unknown> =>
  generateText({ model, prompt: 'Hi', maxRetries: 0 }).catch(() => undefined)

const dir = mkdtempSync(join(tmpdir(), 'pockagent-self-check-'))

await check('a PDF (unpdf)', async () => {
  const read = await readPdf('a.pdf', makePdf(['Otters hold hands while they sleep.']))
  expect(read.text === '[Page 1]\nOtters hold hands while they sleep.', read)
  return read.info
})

await check('a web page (linkedom, Readability, Turndown)', async () => {
  const html = `<html><head><title>Otters</title></head><body><article><h1>Otters</h1>${'<p>Otters hold hands while they sleep, so they don’t drift apart.</p>'.repeat(5)}</article></body></html>`
  const read = readPage(html, 'https://example.com/otters')
  expect(read.text.includes('Otters hold hands'), read)
  return read.info
})

await check('a Word file in the office worker (fflate, saxes)', async () => {
  const data = makeDocx(wordParagraph('Otters hold hands.'))
  const reply = await ask<{ result?: ReadDocument; error?: string }>(createOfficeWorker({}), {
    id: 1,
    job: 'read',
    name: 'a.docx',
    format: 'word',
    data,
  })
  expect(reply.result?.text.includes('Otters hold hands.') === true, reply)
  return reply.result?.info
})

await check('JavaScript in the code worker (QuickJS and its .wasm)', async () => {
  const reply = await ask<{ ran?: Ran; error?: string }>(createCodeWorker({}), {
    code: 'console.log(6 * 7)',
    files: {},
    limit: 10_000,
  })
  expect(reply.ran?.out === '42\n', reply)
  return reply.ran?.out
})

await check('an encrypted copy in the backup worker (better-sqlite3)', async () => {
  const from = join(dir, 'chats.sqlite')
  const key = 'ab'.repeat(32)
  const db = new Database(from)
  applyKey(db, key)
  db.exec('CREATE TABLE chats (id TEXT, deleted_at INTEGER); INSERT INTO chats VALUES (1, NULL), (2, NULL)')
  db.close()
  const reply = await ask<{ chats?: number; error?: string }>(createBackupWorker({}), {
    from,
    key,
    to: join(dir, 'copy.sqlite'),
  })
  expect(reply.chats === 2, reply)
  return reply
})

const apiKeyProviders: [ApiKeyProvider, string][] = [
  [anthropic, 'claude-sonnet-5-5'],
  [openai, 'gpt-5'],
  [gemini, 'gemini-3-pro'],
  [xai, 'grok-4'],
  [openrouter, 'openai/gpt-5'],
]
for (const [provider, modelId] of apiKeyProviders) {
  await check(`${provider.name} sends a request`, async () => {
    let asked = ''
    const fetch = (async (input: string | URL | Request) => {
      asked = input instanceof Request ? input.url : String(input)
      return new Response('{"error":{"message":"self-check"}}', {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof globalThis.fetch
    await send(provider.languageModel('self-check', modelId, fetch))
    expect(asked.startsWith('https://'), asked)
    return new URL(asked).host
  })
}

const localProviders: [LocalProvider, string][] = [
  [ollama, 'llama3'],
  [lmStudio, 'qwen3'],
]
for (const [provider, modelId] of localProviders) {
  await check(`${provider.name} sends a request`, async () => {
    const paths: string[] = []
    const server = createServer((request, response) => {
      paths.push(request.url ?? '')
      response.writeHead(500).end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      await send(provider.languageModel(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, modelId))
    } finally {
      server.close()
    }
    expect(paths.length > 0, paths)
    return paths
  })
}

type Failed = Error & { cause?: Error & { cause?: { code?: string } } }

// The AI SDK downloads a picture a model can't fetch itself through undici, which it requires by
// name at run time. A name that never resolves stops it at the lookup, after the require.
await check('a picture download (the AI SDK requires undici)', async () => {
  const model = {
    specificationVersion: 'v4',
    provider: 'self-check',
    modelId: 'self-check',
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error('the download should fail first')),
    doStream: () => Promise.reject(new Error('the download should fail first')),
  } as unknown as LanguageModel
  const error = await generateText({
    model,
    maxRetries: 0,
    messages: [{ role: 'user', content: [{ type: 'image', image: new URL('https://pockagent-check.invalid/a.png') }] }],
  }).then(
    () => new Error('it downloaded') as Failed,
    (error: unknown) => error as Failed,
  )
  const code = error.cause?.cause?.code
  expect(code === 'ENOTFOUND', error.message)
  return code
})

await check('the Agent SDK', async () => Object.keys(await import('@anthropic-ai/claude-agent-sdk')).length)

rmSync(dir, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
