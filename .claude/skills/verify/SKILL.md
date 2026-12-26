---
name: verify
description: See a pockagent UI change in the real built app before calling it done. Launches the app on a scratch data folder with pasting, the clipboard and links blocked, and takes screenshots in light and dark, small and expanded. Use after any change under src/renderer/ or to window sizing, layout, chips or menus.
---

# Verify a pockagent change

Typecheck, lint and unit tests don't show that the title bar fits or a menu opens in the right
place. Look at it.

## 1. The checks

```sh
pnpm typecheck && pnpm lint && pnpm test
```

Logic belongs in `src/core/` with a test (CLAUDE.md). Write the test first for a bug there.

## 2. Build and seed

The scripts in `scripts/screenshots/` drive the **built** app through Playwright's Electron
support. `app.mjs` launches it on a data folder you name, and blocks paste back, the clipboard,
opening links and files, so nothing reaches the apps behind it. Never point them at the user's
real data.

```sh
pnpm build
DATA=$(mktemp -d)/data
node scripts/screenshots/seed.mjs "$DATA"     # Mock chats that show each kind of reply
```

## 3. Screenshot what changed

For a page on the scorecard (chats, settings sections, the palette and the rest), capture just
that page, in light and dark, small and expanded:

```sh
node scripts/screenshots/capture.mjs "$DATA" /tmp/pockagent-verify <part of the shot name>
```

For anything else, write a throwaway script outside the repo that imports the launcher by its
absolute path:

```js
import { launch, run } from '/abs/path/to/repo/scripts/screenshots/app.mjs'
const { app, page } = await launch(process.argv[2])
// Get to the state: window.pockagent.* calls (src/shared/api.ts) or run(page, '<command id>')
// from src/shared/commands.ts. 'toggle-expanded' switches the window size.
await page.emulateMedia({ colorScheme: 'dark' })
await page.evaluate(() => window.pockagent.settings.update({ appearance: 'dark' }))
await page.screenshot({ path: '/tmp/pockagent-verify/dark.png' })
await app.close()
```

Look at each screenshot. Check the cases that broke before: long titles and names, the title bar
chips beside the window buttons, text size changes, and the small window as well as the expanded
one.

## 4. Report

Say what you ran and show the screenshots you looked at. Say plainly what you couldn't check:
real providers (the scripts use Mock), global shortcuts, pasting into another app, the
Accessibility permission, and anything that needs a signed release build.
