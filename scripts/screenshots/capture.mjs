// Screenshots every page on the scorecard (HISTORY, Phase 12) in light and dark, in the small and
// expanded window, from the built app. Run pnpm build and seed.mjs first.
// node scripts/screenshots/capture.mjs <seeded data folder> <out folder> [only shots whose name has this]
/* global window, document, CSS, innerWidth, getComputedStyle */
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { launch, run, say } from './app.mjs'

const [dataDir, out, only] = process.argv.slice(2)
if (!dataDir || !out) throw new Error('Usage: capture.mjs <seeded data folder> <out folder> [filter]')
mkdirSync(out, { recursive: true })
const ids = JSON.parse(readFileSync(join(dataDir, 'screenshot-chats.json'), 'utf8'))
const THEMES = ['light', 'dark']

/**
 * Settings' sections, each with its page (shared/settings-pages.ts), in the order their shots are
 * numbered: the scorecard groups them by number (scorecard.mjs).
 */
const SETTINGS_SECTIONS = [
  ['Providers', 'providers'],
  ['Chat', 'chat'],
  ['Memory', 'chat'],
  ['Personas', 'chat'],
  ['Projects', 'projects'],
  ['Tags', 'projects'],
  ['Vault', 'projects'],
  ['Saved prompts', 'chat'],
  ['Audio', 'audio'],
  ['Usage', 'usage'],
  ['Shortcuts anywhere', 'shortcuts'],
  ['Shortcuts in pockagent', 'shortcuts'],
  ['Appearance', 'appearance'],
  ['Models', 'tools'],
  ['Tools', 'tools'],
  ['MCP servers', 'tools'],
  ['Skills', 'tools'],
  ['Plugins', 'tools'],
  ['Privacy', 'privacy'],
  ['Data', 'privacy'],
  ['General', 'general'],
  ['Developer', 'general'],
  ['About', 'about'],
]

let tag = ''
async function shot(page, name) {
  const file = `${tag}--${name}`
  if (only && !file.includes(only)) return
  await page.screenshot({ path: join(out, `${file}.png`) })
  say(file)
}

// Playwright pins prefers-color-scheme to light, so the page has to be told as well as main.
async function setTheme(page, theme) {
  await page.evaluate((appearance) => window.pockagent.settings.update({ appearance }), theme).catch(() => {})
  await page.emulateMedia({ colorScheme: theme })
}

async function setExpanded(page, want) {
  if ((await page.evaluate(() => innerWidth > 600)) === want) return
  await run(page, 'toggle-expanded').catch(() => {})
  await page.waitForTimeout(900)
}

const removeScratchChats = (page) =>
  page.evaluate(async () => {
    for (const chat of await window.pockagent.chats.list())
      if (/^Mock: |^slow$/.test(chat.title)) await window.pockagent.chats.delete(chat.id)
  })

/** Shoots the page as it is in light and dark, small and expanded. */
async function everyLook(page, name) {
  for (const theme of THEMES) {
    await setTheme(page, theme)
    for (const expanded of [false, true]) {
      await setExpanded(page, expanded)
      await page.waitForTimeout(500)
      tag = `${theme}-${expanded ? 'expanded' : 'small'}`
      await shot(page, name)
    }
  }
}

/**
 * Welcome (an empty folder) and its steps (12.16), and unlock (a copy without its key), which
 * come before any chat. Connecting Mock moves the welcome on to the hotkey.
 */
async function firstRun() {
  for (const name of ['welcome', 'unlock']) {
    const dir = join(out, `.data-${name}`)
    rmSync(dir, { recursive: true, force: true })
    if (name === 'unlock') {
      cpSync(dataDir, dir, { recursive: true })
      rmSync(join(dir, 'database.key'))
    }
    const { app, page } = await launch(dir)
    // Long enough to find Claude Code and Codex, which the welcome looks for.
    await page.waitForTimeout(name === 'welcome' ? 2500 : 0)
    await everyLook(page, name)
    if (name === 'welcome') {
      await page.evaluate(() => window.pockagent.providers.connect('mock'))
      await page.waitForTimeout(800)
      await everyLook(page, 'welcome-2-hotkey')
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.waitForTimeout(1500)
      await everyLook(page, 'welcome-3-paste')
      await page.getByRole('button', { name: 'Continue' }).click()
      await everyLook(page, 'welcome-4-set')
    }
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

async function everyPage() {
  const { app, page } = await launch(dataDir)
  const wait = (ms = 450) => page.waitForTimeout(ms)
  const escape = async (times = 2) => {
    for (let i = 0; i < times; i++) {
      await page.keyboard.press('Escape')
      await wait(150)
    }
  }
  const openChat = async (id) => {
    await app.evaluate(
      ({ app }, chatId) => app.emit('open-url', { preventDefault() {} }, `pockagent://chat/${chatId}`),
      id,
    )
    await wait(700)
  }
  const noToasts = () =>
    page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, { timeout: 15000 }).catch(() => {})

  await removeScratchChats(page)
  // Pinned, so the window doesn't hide when the test takes focus. Main keeps it in state.json.
  const state = JSON.parse(readFileSync(join(dataDir, 'state.json'), 'utf8'))
  if (!state.pinned) await run(page, 'toggle-pinned')

  for (const theme of THEMES) {
    await setTheme(page, theme)
    for (const expanded of [false, true]) {
      await escape()
      await run(page, 'back-to-chat').catch(() => {})
      await setExpanded(page, expanded)
      tag = `${theme}-${expanded ? 'expanded' : 'small'}`
      await wait(600)

      await run(page, 'new-chat')
      await wait()
      await shot(page, 'chat-empty')
      for (const [name, key] of [
        ['chat-long', 'long'],
        ['chat-tables', 'tables'],
        ['chat-code', 'code'],
        ['chat-thinking', 'think'],
        ['chat-tool', 'tool'],
        ['chat-error', '429'],
        ['chat-mermaid', 'mermaid'],
        ['chat-maths', 'maths'],
      ]) {
        await openChat(ids[key])
        await wait(500)
        await shot(page, name)
      }
      await openChat(ids.long)
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('*'))
          if (el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))
            el.scrollTop = 0
      })
      await wait()
      await shot(page, 'chat-long-top')

      // A new chat is saved with its first message, so send before opening it.
      const chat = await page.evaluate(() => window.pockagent.chats.create())
      await page.evaluate((id) => void window.pockagent.messages.send(id, 'slow', []), chat.id)
      await wait(300)
      await openChat(chat.id)
      await wait(900)
      await shot(page, 'chat-streaming')
      await page.evaluate((id) => window.pockagent.messages.stop(id), chat.id).catch(() => {})
      await wait(300)
      await page.evaluate((id) => window.pockagent.chats.delete(id), chat.id).catch(() => {})

      await openChat(ids.long)
      await page.keyboard.press('Meta+k')
      await wait()
      await shot(page, 'palette')
      await page.keyboard.type('open chat')
      await wait()
      await shot(page, 'palette-search')
      await escape(3)
      // ⌘K's Model list: ⇧⌘M (choose-model) opens the composer's menu now.
      await run(page, 'open-palette')
      await wait()
      await page.keyboard.type('model:')
      await wait()
      await shot(page, 'palette-models')
      await escape(3)
      await run(page, 'edit-system-prompt')
      await wait()
      await shot(page, 'dialog-system-prompt')
      await escape(2)

      if (expanded) {
        await run(page, 'open-usage')
        await wait(900)
        await shot(page, 'usage')
        await run(page, 'back-to-chat')
        await wait()
        await run(page, 'open-inspector')
        await wait(900)
        await shot(page, 'inspector')
        await page.evaluate(() => document.querySelector('button.flex.w-full.flex-col')?.click())
        await wait()
        await shot(page, 'inspector-request')
        await run(page, 'back-to-chat')
        await wait()
      }

      // The tool log in both sizes (12.30): the small window shows the list, then a run on its own.
      await openChat(ids.tool)
      await run(page, 'open-tool-log')
      await wait(900)
      await shot(page, 'tool-log')
      if (!expanded) {
        await page.locator('[data-tool-call]').first().click()
        await wait()
        await shot(page, 'tool-log-run')
      }
      await run(page, 'back-to-chat')
      await wait()

      await run(page, 'open-settings')
      await wait(800)
      for (const [i, [section, settingsPage]] of SETTINGS_SECTIONS.entries()) {
        // Settings shows a page at a time (12.20): the list on the left, or the menu at the top.
        if (expanded) await page.locator(`[data-settings-page="${settingsPage}"]`).click()
        else {
          await page.getByRole('button', { name: /^Settings page/ }).click()
          await page.getByRole('menuitemradio', { name: new RegExp(`^${settingsPage}$`, 'i') }).click()
        }
        await page.mouse.move(5, 5)
        await wait(250)
        await page.evaluate(
          // Only Settings' own list: scrolling every ancestor shifted the whole window up, hiding the title bar.
          (s) =>
            document
              .querySelector(`[data-section="${CSS.escape(s)}"]`)
              .scrollIntoView({ block: 'start', container: 'nearest' }),
          section,
        )
        await wait(250)
        await shot(page, `settings-${String(i).padStart(2, '0')}-${section.toLowerCase().replace(/[^a-z]+/g, '-')}`)
      }
      await run(page, 'open-settings')
      await wait()

      // Last, so the toast doesn't cover the other shots.
      await openChat(ids.links)
      await run(page, 'archive-chat')
      await wait(600)
      await shot(page, 'toast-archive')
      await page.evaluate((id) => window.pockagent.chats.unarchive(id), ids.links)
      await noToasts()
    }

    tag = `${theme}-quick`
    await run(page, 'quick-answer')
    await wait(900)
    await shot(page, 'quick-empty')
    await page.keyboard.type('long')
    await page.keyboard.press('Enter')
    // Once it's finished, with Open as chat, Copy and Paste in its footer (12.11).
    await page
      .getByText('Open as chat')
      .waitFor({ timeout: 30_000 })
      .catch(() => {})
    await wait(300)
    await shot(page, 'quick-answer')
    await escape(2)
    await wait(600)
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.isFocusable())
        .show(),
    )
    await removeScratchChats(page)
  }
  await app.close()
}

await firstRun()
await everyPage()
