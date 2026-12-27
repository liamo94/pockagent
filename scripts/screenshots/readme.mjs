// The README's screenshots (13.6): real chats, then the expanded window on Claude Code fixing a bug
// in a small made-up project, and the small one on a quick command, in light and dark. Real replies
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
import { join, resolve } from 'node:path'
import process from 'node:process'
import { launch, run, say } from './app.mjs'

const [dataDir, out, model = 'anthropic/claude-haiku-5-5', harnessModel = 'sonnet'] = process.argv.slice(2)
if (!dataDir || !out) throw new Error('Usage: readme.mjs <data folder with keys.json> <out folder> [provider/model]')
if (!existsSync(join(dataDir, 'keys.json'))) throw new Error(`${dataDir} has no keys.json`)
if (existsSync(join(dataDir, 'chats.sqlite'))) throw new Error(`${dataDir} has chats already: start from an empty one`)
mkdirSync(out, { recursive: true })
const [providerId, ...rest] = model.split('/')
const modelRef = { providerId, modelId: rest.join('/') }

// The project Claude Code works in, with a bug for it to fix: a repo, so the branch chip shows.
const project = join(`${resolve(dataDir)}-projects`, 'splitbill')
const FILES = {
  'package.json': '{ "name": "splitbill", "type": "module", "scripts": { "test": "node --test" } }\n',
  // Short lines, so the diff doesn't wrap.
  'split.ts': `/** Splits a bill, in pence. */
export function split(total: number, people: number) {
  const share = Math.floor(total / people)
  return Array(people).fill(share)
}
`,
  'split.test.ts': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { split } from './split.ts'

test('no penny goes missing', () => {
  assert.deepEqual(split(1000, 3), [334, 333, 333])
})
`,
}
mkdirSync(project, { recursive: true })
for (const [name, text] of Object.entries(FILES)) writeFileSync(join(project, name), text)
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...args], { cwd: project })
git('init', '-q', '-b', 'main')
git('add', '.')
git('commit', '-qm', 'Split a bill')
git('switch', '-qc', 'fix-lost-penny')

// Oldest first: the sidebar shows the newest at the top. The last one is the small window's shot, and
// CODE, asked after them, the expanded one's.
const CHATS = [
  'Explain what a JWT is in two sentences.',
  'A regex for a UK postcode. Just the regex.',
  'Fix this SQL and say what was wrong in one line: SELECT name, COUNT(*) FROM orders GROUP BY customer_id',
  'Compare TCP and UDP in a small table: reliability, speed, ordering and typical uses, a few words a cell.',
  'Undo my last commit but keep the changes. The command in a bash block, then one line on what it does.',
]
const CODE = 'Splitting £10 three ways loses a penny. Fix it and run the test. Keep your answer to two sentences.'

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
  if (folder) await api(([id, path]) => window.pockagent.chats.setFolder(id, path), chat.id, folder)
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
const ids = []
for (const text of CHATS) ids.push(await ask(modelRef, text))
const codeId = await ask(harnessRef, CODE, project)
// Titles are written after the reply, by a second call.
await wait(4000)
await api(([id]) => window.pockagent.chats.pin(id), ids[0])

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
    // Claude Code's changes opened to their diff: the code, in the picture.
    if (view === 'expanded') {
      const card = page.getByRole('button', { name: /^Changed 1 file/ })
      if ((await card.getAttribute('aria-expanded')) === 'false') await card.click()
      const diff = page.getByText('@@').first()
      if (!(await diff.isVisible())) await page.getByRole('button', { name: 'split.ts' }).click()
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
