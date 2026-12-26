// Fills a scratch data folder with Mock chats that show each kind of reply, for capture.mjs.
// node scripts/screenshots/seed.mjs <data folder>
/* global window */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { launch, say } from './app.mjs'

const dataDir = process.argv[2]
if (!dataDir) throw new Error('Usage: seed.mjs <data folder>')
if (existsSync(join(dataDir, 'chats.sqlite'))) throw new Error(`${dataDir} has chats already: pick an empty folder`)

// Each chat's first message is a Mock scenario (core/ai/models/mock-model.ts).
const CHATS = [
  ['long', 'Trip to Lisbon in spring'],
  ['tables', 'Compare three laptops'],
  ['code', 'Fix the date parser'],
  ['think', 'Why is the sky blue?'],
  ['tool', 'Look up the weather'],
  ['429', 'Rate limited request'],
  ['mermaid', 'Sign-up flow diagram'],
  ['maths', 'Compound interest formula'],
  ['links', 'Links for the reading list'],
  ['hello there', 'Quarterly report summary'],
]

// Mock's replies pause between words, as a provider's would; here only the saved replies matter, so
// they're 20 times quicker (providers/mock.ts). The chats and their text are the same. The timings
// recorded here don't last: the app keeps recorded requests in memory, so the inspector shots show
// the request capture.mjs makes itself, at real speed.
process.env.POCKAGENT_MOCK_SPEED ??= '0.05'
const { app, page } = await launch(dataDir)
const api = (fn, ...args) => page.evaluate(fn, args)
const failed = await api(() => window.pockagent.providers.connect('mock'))
if (failed) throw new Error(failed)
await api(() => window.pockagent.settings.update({ clipboardChip: 'off', cameFromChip: 'off', recordRequests: true }))

const ids = {}
for (const [text, title] of CHATS) {
  const chat = await api(() => window.pockagent.chats.create())
  await api(([id, t]) => window.pockagent.messages.send(id, t, []), chat.id, text)
  for (let i = 0; i < 120; i++) {
    const last = (await api(([id]) => window.pockagent.messages.list(id), chat.id)).at(-1)
    if (last?.role === 'assistant' && last.status !== 'streaming') break
    // Mock's own tool asks first, and the card is left waiting, as the screenshots show it.
    if (last?.parts.some((part) => part.state === 'awaiting-approval')) break
    await page.waitForTimeout(250)
  }
  await api(([id, t]) => window.pockagent.chats.rename(id, t), chat.id, title)
  ids[text] = chat.id
  say(`seeded ${title}`)
}
await api(([a, b]) => Promise.all([window.pockagent.chats.pin(a), window.pockagent.chats.pin(b)]), ids.long, ids.tables)
await api(([a, b]) => window.pockagent.chats.tag([a, b], 'work'), ids.code, ids['hello there'])
await api(([a]) => window.pockagent.chats.tag([a], 'travel'), ids.long)
writeFileSync(join(dataDir, 'screenshot-chats.json'), JSON.stringify(ids, null, 2))
await app.close()
