// The README's screenshots (13.6): real chats, then the expanded window on Claude Code fixing a bug
// in a made-up project, and the small one on a crash on first load, in light and dark. Real replies
// cost a few cents, so it needs an API key: copy keys.json (only that file) from your own data folder
// into an empty one first. Claude Code has to be installed and signed in; it uses your plan.
//
//   pnpm build
//   mkdir /tmp/readme && cp ~/Library/Application\ Support/pockagent/keys.json /tmp/readme/
//   node scripts/screenshots/readme.mjs /tmp/readme <out folder> [anthropic/claude-haiku-5-5] [sonnet]
//   python3 scripts/screenshots/frame.py <out folder> docs/images
/* global window, document, innerWidth, getComputedStyle */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { launch, run, say } from './app.mjs'

const [dataDir, out, model = 'anthropic/claude-haiku-5-5', harnessModel = 'sonnet'] = process.argv.slice(2)
if (!dataDir || !out) throw new Error('Usage: readme.mjs <data folder with keys.json> <out folder> [provider/model]')
if (!existsSync(join(dataDir, 'keys.json'))) throw new Error(`${dataDir} has no keys.json`)
if (existsSync(join(dataDir, 'chats.sqlite'))) throw new Error(`${dataDir} has chats already: start from an empty one`)
mkdirSync(out, { recursive: true })
const [providerId, ...rest] = model.split('/')
const modelRef = { providerId, modelId: rest.join('/') }

// Two made-up projects for chats to be in. bookings-api has a bug for Claude Code to fix, and is a
// repo, so the branch chip shows.
const projects = `${resolve(dataDir)}-projects`
const repo = join(projects, 'bookings-api')
const FILES = {
  'bookings-api/CLAUDE.md': 'Keep replies to two or three sentences.\n',
  'bookings-api/package.json': '{ "name": "bookings-api", "type": "module", "scripts": { "test": "node --test" } }\n',
  // Short lines, so the diff doesn't wrap.
  'bookings-api/src/availability.ts': `export type Slot = { start: number; end: number }

/** Whether \`wanted\` clashes with a booking already made. */
export function clashes(wanted: Slot, booked: Slot[]) {
  return booked.some(
    (b) => wanted.start <= b.end && wanted.end >= b.start,
  )
}
`,
  'bookings-api/src/availability.test.ts': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clashes } from './availability.ts'

const booked = [{ start: 9, end: 10 }]

test('an overlapping slot clashes', () => {
  assert.equal(clashes({ start: 9.5, end: 10.5 }, booked), true)
})
`,
  'website/index.html': '<h1>Bookings</h1>\n',
}
for (const [name, text] of Object.entries(FILES)) {
  mkdirSync(dirname(join(projects, name)), { recursive: true })
  writeFileSync(join(projects, name), text)
}
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...args], { cwd: repo })
git('init', '-q', '-b', 'main')
git('add', '.')
git('commit', '-qm', 'Bookings')
git('switch', '-qc', 'fix-back-to-back')

// A developer's week, oldest first: [hours ago, title, project, what you asked]. The last is the
// small window's shot, and CODE, asked after them, the expanded one's.
const CHATS = [
  [122, 'Cron for weekdays at 9', 'website', 'cron for every weekday at 9am?'],
  [27, 'Reply to Priya about standup', null, "reply to priya: can't make standup tomorrow, i'll post notes after"],
  [24, 'CI failing on Node 22', 'bookings-api', 'ci passes locally but fails on node 22, where do i start?'],
  [5, '401 or 403 for expired token', null, '401 or 403 for an expired token?'],
  [
    2,
    'PR description: rate limiting',
    'bookings-api',
    'write a short PR description: rate limit on POST /bookings, 10 a minute per user',
  ],
  [
    0.4,
    'Crash on first load',
    null,
    'why does this crash on first load?\n\n```tsx\nconst { data } = useSlots(date)\nreturn data.slots.map(renderSlot)\n```',
  ],
]
const CODE = "someone says they can't book 10:00 when there's already a 9–10 booking. can you take a look?"

const { app, page } = await launch(dataDir, [], [join(import.meta.dirname, 'clock.cjs')])
const api = (fn, ...args) => page.evaluate(fn, args)
const wait = (ms = 500) => page.waitForTimeout(ms)
const setAgo = (hours) => app.evaluate((_, ms) => (globalThis.__ago = ms), hours * 3_600_000)

await api(() => window.pockagent.providers.refreshModels())
// No thinking row, and none of the skills or MCP servers on this Mac (Claude Code's are read too).
await api(
  ([ref]) =>
    window.pockagent.settings.update({
      defaultModel: ref,
      newChatThinking: 'none',
      systemPrompt: "I'm a developer. One sentence, then one code block. No alternatives.",
      clipboardChip: 'off',
      cameFromChip: 'off',
    }),
  modelRef,
)

const failed = await api(() => window.pockagent.providers.connect('claude-code'))
if (failed) throw new Error(failed)
// No tool rows from the skills or MCP servers on this Mac.
await api(
  ([id]) =>
    window.pockagent.settings.update({
      modelTools: { [id]: { skills: false, mcp: false }, 'claude-code': { skills: false, mcp: false } },
    }),
  providerId,
)
const harnessModels = (await api(() => window.pockagent.providers.models())).filter(
  (m) => m.providerId === 'claude-code',
)
const picked = harnessModels.find((m) => m.modelId.includes(harnessModel))
if (!picked) throw new Error(`Claude Code has no ${harnessModel}: ${harnessModels.map((m) => m.modelId).join(', ')}`)
const harnessRef = { providerId: 'claude-code', modelId: picked.modelId }

const ask = async (ref, text, folder) => {
  const chat = await api(() => window.pockagent.chats.create())
  await api(([id, r]) => window.pockagent.chats.setModel(id, r), chat.id, ref)
  if (folder) await api(([id, path]) => window.pockagent.chats.setFolder(id, path), chat.id, join(projects, folder))
  await api(([id, t]) => window.pockagent.messages.send(id, t, []), chat.id, text)
  for (let i = 0; i < 720; i++) {
    const last = (await api(([id]) => window.pockagent.messages.list(id), chat.id)).at(-1)
    if (last?.role === 'assistant' && last.status !== 'streaming') {
      if (last.status === 'error') throw new Error(`${text}: the reply failed`)
      say(`asked: ${text}`)
      return chat.id
    }
    await wait(250)
  }
  throw new Error(`${text}: no reply in three minutes`)
}
// Titles are written after the reply, by a second call, then renamed as you might.
const settle = async (id, title) => {
  await wait(4000)
  await api(([chatId, name]) => window.pockagent.chats.rename(chatId, name), id, title)
}
const ids = []
for (const [hours, title, folder, text] of CHATS) {
  await setAgo(hours)
  ids.push(await ask(modelRef, text, folder))
  await settle(ids.at(-1), title)
  if (ids.length === 1) await api(([id]) => window.pockagent.chats.pin(id), ids[0])
}
await setAgo(0)
const codeId = await ask(harnessRef, CODE, 'bookings-api')
await settle(codeId, 'Back-to-back bookings rejected')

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
for (const id of [...ids, codeId]) await openChat(id)
for (const theme of ['light', 'dark']) {
  await api(([appearance]) => window.pockagent.settings.update({ appearance }), theme)
  await page.emulateMedia({ colorScheme: theme })
  for (const [view, chat] of [
    ['small', ids.at(-1)],
    ['expanded', codeId],
  ]) {
    await setExpanded(view === 'expanded')
    await openChat(chat)
    // Taller than it opens, so the whole diff fits, and the small one without a scrollbar.
    await app.evaluate(
      ({ BrowserWindow }, height) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isFocusable())
        win.setSize(win.getSize()[0], height)
      },
      view === 'expanded' ? 820 : 630,
    )
    await wait()
    // Claude Code's changes opened to their diff: the code, in the picture.
    if (view === 'expanded') {
      const card = page.getByRole('button', { name: /^Changed \d+ files?/ })
      if ((await card.getAttribute('aria-expanded')) === 'false') await card.click()
      // The other files' diffs are there too, hidden until opened.
      const diff = page.getByText('@@').filter({ visible: true }).first()
      if (!(await diff.isVisible())) await page.getByRole('button', { name: 'availability.ts' }).click()
      await diff.waitFor()
    }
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
