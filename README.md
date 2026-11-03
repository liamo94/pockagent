# pockagent

A menu bar chat app for macOS, modeled on [Mangle](../Pastedit). Press a hotkey, ask Claude or GPT something
with your own API key, paste the answer back where you were.

## Running it

```sh
pnpm install
pnpm dev          # run with hot reload (the window opens on launch in dev)
pnpm test         # storage, model picking and chat logic
pnpm typecheck && pnpm lint
pnpm package      # builds dist/mac-arm64/pockagent.app (unsigned)
pnpm icons        # redraws the menu bar and app icons (needs Python + Pillow)
```

If Electron starts as plain Node ("does not provide an export named 'BrowserWindow'"), your shell has
`ELECTRON_RUN_AS_NODE` set, which some editors and agent tools do. Run `env -u ELECTRON_RUN_AS_NODE pnpm dev`.

## Using it

|                         |                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| ⌃⌥Space                 | Show or hide (changeable in Settings)                                                    |
| ⌃⌥N                     | New chat from anywhere                                                                   |
| Click the menu bar icon | Open the chat                                                                            |
| Right-click it          | Active chats, recent chats, settings, quit                                               |
| ⌘K                      | Command palette: jump to a chat, search messages, switch provider or model, run commands |
| ⌘⇧E                     | Expand to a big window with a chat sidebar                                               |
| ⌘↩                      | Paste the last reply into the app you came from                                          |
| ⌘.                      | Stop the reply                                                                           |
| Esc / ⌘W                | Hide and return to the previous app                                                      |

The window hides when you click into another app unless it's pinned. Replies keep streaming while it's hidden.
The menu bar icon animates while a reply is streaming and shows a teal dot for unread replies and a red dot for
failures. You also get a notification when a reply finishes while the window is hidden.

## v1 scope

The full list of product decisions, and the reasons behind them, is in [docs/DECISIONS.md](docs/DECISIONS.md). What comes next is in [docs/ROADMAP.md](docs/ROADMAP.md).

In: API-key chat with Anthropic and OpenAI, Claude Code chat on your Claude plan, streaming Markdown replies, image and text attachments, the
clipboard chip, paste-back, regenerate / edit last / stop, auto titles, full-text search, the Mangle theme in
light and dark.

Not yet: tools and agents (Claude Code with tools on, Codex), Windows, signing and notarization, auto-update,
accounts and sync, per-chat system prompts, alternate reply branches, per-message token and cost counts.

## How it's built

Electron + electron-vite, React + TypeScript, Tailwind v4 + shadcn/ui, Vercel AI SDK, SQLite (better-sqlite3).

```
src/
  shared/            Types and the API contract shared by both sides
    api.ts           Everything the UI can ask of the main process (window.pockagent)
    types.ts         Chat, Message, Settings, AppEvent…
  main/              Electron main process: owns all data, keys and network calls
    index.ts         Starts the app and wires everything together, incl. the API handlers
    chat-service.ts  Sends messages, streams replies, titles, unread/streaming/error state
    storage/         ChatStore interface + SqliteChatStore (swap for an account-backed store later)
    providers/       Anthropic + OpenAI via the AI SDK, Claude Code via the Agent SDK, model lists and prices
    keys.ts          API keys encrypted with safeStorage (macOS Keychain)
    settings.ts      settings.json: preferences, cached model lists, window sizes
    window.ts        The one chat window: placement, hide on blur, expand, pin
    tray.ts          Menu bar icon states and right-click menu
    clipboard.ts     Clipboard chip offers
    hotkeys.ts       Global shortcuts
    platform/        OS-specific bits (paste into other apps, focus handoff); only mac.ts so far
  preload/           Builds window.pockagent from the API method list
  renderer/src/      React UI
    lib/store.ts     Zustand store, kept in sync by events from main
    components/      Chat, composer, sidebar, palette, settings; components/ui is shadcn
    themes/          One CSS file per theme (CSS variables)
resources/tray/      Generated menu bar icons
scripts/             Icon generator
```

A few rules that keep it maintainable:

- **Main owns the data.** The UI never touches SQLite, keys or the network; it calls `window.pockagent` and
  listens for `AppEvent`s. Adding an API call means adding it to `shared/api.ts` (type and method list) and
  implementing it in `main/index.ts`.
- **Storage is swappable.** Everything goes through `ChatStore`. IDs are UUIDs, every record has
  `createdAt`/`updatedAt`/`deletedAt`, and deletes are soft, so a sync backend can merge without a migration.
- **Every provider ends up as an AI SDK model.** Key providers implement `Provider` in
  `main/providers/provider.ts`. Claude Code wraps the CLI in a small AI SDK model
  (`main/providers/claude-code-model.ts`), so chats, titles and streaming don't care which one you use.
- **Themes are just variables.** Copy `themes/mangle.css`, rename the selector, import it in `styles.css`, and
  add a picker in Settings.
- **OS code stays in `platform/`.** Windows support means adding `platform/windows.ts` and checking `window.ts`
  placement and tray behaviour.

Data lives in `~/Library/Application Support/pockagent/`: `chats.sqlite`, `settings.json`, and `keys.json`
(encrypted).
