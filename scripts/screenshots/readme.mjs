// The README's screenshots (13.6): a few real chats on a cheap model, then the small window and the
// expanded one, in light and dark. Real replies cost a few cents, so it needs an API key: copy
// keys.json (only that file) from your own data folder into an empty one first.
//
//   pnpm build
//   mkdir /tmp/readme && cp ~/Library/Application\ Support/pockagent/keys.json /tmp/readme/
//   node scripts/screenshots/readme.mjs /tmp/readme <out folder> [anthropic/claude-haiku-5-5]
//   python3 scripts/screenshots/frame.py <out folder> docs/images
/* global window, document, innerWidth, getComputedStyle */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { launch, run, say } from './app.mjs'

const [dataDir, out, model = 'anthropic/claude-haiku-5-5'] = process.argv.slice(2)
if (!dataDir || !out) throw new Error('Usage: readme.mjs <data folder with keys.json> <out folder> [provider/model]')
if (!existsSync(join(dataDir, 'keys.json'))) throw new Error(`${dataDir} has no keys.json`)
if (existsSync(join(dataDir, 'chats.sqlite'))) throw new Error(`${dataDir} has chats already: start from an empty one`)
mkdirSync(out, { recursive: true })
const [providerId, ...rest] = model.split('/')
const modelRef = { providerId, modelId: rest.join('/') }

// Oldest first: the sidebar shows the newest at the top. The last two are the ones shot.
const CHATS = [
  'Five names for a sourdough starter, one line each, no explanations.',
  'Convert 250 g of butter to cups. One line.',
  'Explain what a JWT is in two sentences.',
  'Fix this SQL and say what was wrong in one line: SELECT name, COUNT(*) FROM orders GROUP BY customer_id',
  'Compare TCP and UDP in a small table: reliability, speed, ordering and typical uses, a few words a cell. Then one sentence on when to pick each.',
  'Make this friendlier, two short options: "I can\'t do Thursday. Next week?"',
]

const { app, page } = await launch(dataDir)
const api = (fn, ...args) => page.evaluate(fn, args)
const wait = (ms = 500) => page.waitForTimeout(ms)

await api(() => window.pockagent.providers.refreshModels())
// No thinking row, and none of the skills or MCP servers on this Mac (Claude Code's are read too).
await api(
  ([ref]) =>
    window.pockagent.settings.update({
      defaultModel: ref,
      newChatThinking: 'none',
      modelTools: { [ref.providerId]: { skills: false, mcp: false } },
      clipboardChip: 'off',
      cameFromChip: 'off',
    }),
  modelRef,
)

const ids = []
for (const text of CHATS) {
  const chat = await api(() => window.pockagent.chats.create())
  await api(([id, ref]) => window.pockagent.chats.setModel(id, ref), chat.id, modelRef)
  await api(([id, t]) => window.pockagent.messages.send(id, t, []), chat.id, text)
  for (let i = 0; i < 240; i++) {
    const last = (await api(([id]) => window.pockagent.messages.list(id), chat.id)).at(-1)
    if (last?.role === 'assistant' && last.status !== 'streaming') {
      if (last.status === 'error') throw new Error(`${text}: the reply failed`)
      break
    }
    await wait(250)
  }
  ids.push(chat.id)
  say(`asked: ${text}`)
}
// Titles are written after the reply, by a second call.
await wait(4000)
await api(([id]) => window.pockagent.chats.pin(id), ids[2])

const openChat = async (id) => {
  await app.evaluate(
    ({ app }, chatId) => app.emit('open-url', { preventDefault() {} }, `pockagent://chat/${chatId}`),
    id,
  )
  await wait(900)
}
const setExpanded = async (want) => {
  if ((await page.evaluate(() => innerWidth > 600)) === want) return
  await run(page, 'toggle-expanded').catch(() => {})
  await wait(1200)
}
const noToasts = () =>
  page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, { timeout: 15000 }).catch(() => {})

// Pinned, so the window doesn't hide when the script takes focus. Each chat opened once, so none
// shows as unread.
await run(page, 'toggle-pinned')
for (const id of ids) await openChat(id)
for (const theme of ['light', 'dark']) {
  await api(([appearance]) => window.pockagent.settings.update({ appearance }), theme)
  await page.emulateMedia({ colorScheme: theme })
  for (const [view, chat] of [
    ['small', ids[5]],
    ['expanded', ids[4]],
  ]) {
    await setExpanded(view === 'expanded')
    await openChat(chat)
    // From the top of the chat, so your message shows.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('*'))
        if (el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY !== 'visible') el.scrollTop = 0
    })
    await page.mouse.move(0, 0)
    await noToasts()
    await wait()
    const file = join(out, `${view}-${theme}.png`)
    await page.screenshot({ path: file })
    say(file)
  }
}
await setExpanded(false)
await app.close()
