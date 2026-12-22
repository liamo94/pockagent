// The memory check (memory review): rounds of Mock chats, each opened in the window, then every chat
// so far opened again, measuring each process's footprint (macOS `footprint`, what Activity Monitor
// shows) and both JS heaps after a GC. Numbers that climb round after round mean a leak.
// pnpm build, then: node scripts/screenshots/memory.mjs <empty data folder> [rounds]
/* global window */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import process from 'node:process'
import { launch, say } from './app.mjs'

const USAGE = 'Usage: memory.mjs <empty data folder, as an absolute path> [rounds]'
const dataDir = process.argv[2]
// Without a folder, the app would open your own chats and add Mock ones to them.
if (!dataDir || !isAbsolute(dataDir)) throw new Error(USAGE)
if (existsSync(join(dataDir, 'chats.sqlite'))) throw new Error(`${dataDir} has chats already: pick an empty folder`)
const ROUNDS = Number(process.argv[3] ?? 6)
if (!Number.isInteger(ROUNDS) || ROUNDS < 1) throw new Error(USAGE)
// Mock's scenarios (core/ai/models/mock-model.ts); not `tool`, which waits for you to answer it.
const SCENARIOS = ['long', 'tables', 'code', 'mermaid', 'maths', 'huge', 'think', 'links', 'hello there']

const { app, page } = await launch(dataDir)
const api = (fn, ...args) => page.evaluate(fn, args)
const failed = await api(() => window.pockagent.providers.connect('mock'))
if (failed) throw new Error(failed)
await api(() => window.pockagent.settings.update({ clipboardChip: 'off', cameFromChip: 'off' }))
const cdp = await page.context().newCDPSession(page)

const footprint = (pid) => {
  try {
    const out = execFileSync('footprint', ['-p', String(pid)], { encoding: 'utf8' })
    const m = out.match(/phys_footprint: ([\d.]+) (KB|MB|GB)/)
    return m ? Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]] : NaN
  } catch {
    return NaN
  }
}

async function measure(label) {
  await cdp.send('HeapProfiler.collectGarbage')
  const ui = await cdp.send('Runtime.getHeapUsage')
  const main = await app.evaluate(() => {
    const v8 = process.getBuiltinModule('v8')
    v8.setFlagsFromString('--expose-gc')
    process.getBuiltinModule('vm').runInNewContext('gc')()
    const h = v8.getHeapStatistics()
    return {
      heap: h.used_heap_size,
      external: process.memoryUsage().external,
      arrayBuffers: process.memoryUsage().arrayBuffers,
    }
  })
  const metrics = await app.evaluate(({ app }) =>
    app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, name: m.name })),
  )
  const procs = metrics.map((m) => ({ ...m, mb: footprint(m.pid) }))
  const total = procs.reduce((s, p) => s + (p.mb || 0), 0)
  const mb = (b) => (b / 1048576).toFixed(1)
  say(
    `${label.padEnd(16)} total ${total.toFixed(0)} MB | ` +
      procs.map((p) => `${p.type === 'Utility' ? p.name || 'utility' : p.type} ${p.mb.toFixed(0)}`).join(', ') +
      ` | main heap ${mb(main.heap)} ext ${mb(main.external)} | ui heap ${mb(ui.usedSize)}`,
  )
}

async function waitFor(id) {
  for (let i = 0; i < 2400; i++) {
    const last = (await api(([c]) => window.pockagent.messages.list(c), id)).at(-1)
    if (last?.role === 'assistant' && last.status !== 'streaming') return
    await page.waitForTimeout(250)
  }
  throw new Error(`no reply in ${id}`)
}

const openChat = (id) =>
  app.evaluate(({ app }, chatId) => app.emit('open-url', { preventDefault() {} }, `pockagent://chat/${chatId}`), id)

await page.waitForTimeout(2000)
await measure('start')
const all = []
for (let r = 1; r <= ROUNDS; r++) {
  for (const text of SCENARIOS) {
    const chat = await api(() => window.pockagent.chats.create())
    await openChat(chat.id)
    await api(([id, t]) => window.pockagent.messages.send(id, t, []), chat.id, text)
    await waitFor(chat.id)
    all.push(chat.id)
  }
  // Go back through every chat so far, as someone scrolling their history would.
  for (const id of all) {
    await openChat(id)
    await page.waitForTimeout(80)
  }
  await page.waitForTimeout(1500)
  await measure(`round ${r} (${all.length})`)
}
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.hide()))
await page.waitForTimeout(15000)
await measure('hidden 15 s')
await app.close()
