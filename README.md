# pockagent

A menu bar chat app for macOS, modeled on [Mangle](https://apps.apple.com/gb/app/mangle/id6760836195). Press a hotkey, ask Claude or GPT something
with your own API key, paste the answer back where you were.

## Running it

```sh
pnpm install
pnpm dev          # run with hot reload (the window opens on launch in dev)
pnpm test         # storage, model picking and chat logic
pnpm typecheck && pnpm lint
pnpm package      # builds dist/mac-arm64/pockagent.app (unsigned)
pnpm release      # a signed, notarized dmg in dist/ (needs a Developer ID; see scripts/release.mjs)
pnpm changelog release 0.9.1   # CHANGELOG.md's Unreleased notes become 0.9.1, and package.json's version
pnpm icons        # redraws the menu bar and app icons (needs Python + Pillow)
```

Releases come from a `v*` tag, which builds, signs and notarizes the app on GitHub Actions and
drafts a release: see [docs/RELEASING.md](docs/RELEASING.md).

`pnpm dev` and `pnpm build` also build pockagent's Swift helper (`native/helper`, for Apple
Intelligence), which needs the Xcode command line tools: `xcode-select --install`.

If Electron starts as plain Node ("does not provide an export named 'BrowserWindow'"), your shell has
`ELECTRON_RUN_AS_NODE` set, which some editors and agent tools do. Run `env -u ELECTRON_RUN_AS_NODE pnpm dev`.

## Using it

|                         |                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| ⌃⌥Space                 | Show or hide (changeable in Settings)                                                    |
| ⌃⌥F                     | Back to the window after clicking another app, without hiding it                         |
| ⌃⌥Q                     | A quick answer from anywhere                                                             |
| Click the menu bar icon | Open the chat                                                                            |
| Right-click it          | Active and recent chats, new chat, screenshot, selected text, settings                   |
| ⌘K                      | Command palette: jump to a chat, search messages, switch provider or model, run commands |
| ⌘⇧E                     | Expand to a big window with a chat sidebar                                               |
| ⌘↩                      | Paste the last reply into the app you came from                                          |
| ⌘.                      | Stop the reply                                                                           |
| Esc / ⌘W                | Hide and return to the previous app                                                      |

The window hides when you click into another app unless it's pinned. Replies keep streaming while it's hidden.
The menu bar icon animates while a reply is streaming and shows a teal dot for unread replies and a red dot for
failures. You also get a notification when a reply finishes while the window is hidden. In the window, running
chats show a spinner, and the small window's header shows how many replies are running in other chats.

Archive a chat (from its menu, the header or ⌘K) to move it out of the list without deleting it. Archived chats
stay in search and fold away at the bottom of the sidebar.

## Your providers and their terms

pockagent has no account or server of its own. It talks from your Mac to the providers you
connect, and each provider's own terms apply to how you use it:

- **API keys** (Anthropic, OpenAI, Gemini, xAI, OpenRouter, ElevenLabs, Deepgram, Groq): you're
  the provider's customer, and you pay it directly. Keys are encrypted with the macOS Keychain.
- **Your Claude or ChatGPT plan:** pockagent runs the Claude Code or Codex you installed and signed
  in to, and they use your plan. It never sees, copies or stores those logins, and never signs in
  to Claude or ChatGPT itself. Usage counts against your plan's limits.
- **On your Mac** (Apple Intelligence, Ollama, LM Studio): nothing leaves it.
- Gemini and OpenRouter are for people 18 or over. In the UK, EEA and Switzerland, Google's terms
  want a Gemini key on a project with billing on.

pockagent isn't made or endorsed by, or affiliated with, Anthropic, OpenAI, Google, xAI, Apple or
any other provider. Their names and logos are their trademarks; the logos are drawn from
[Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). What each provider's terms say about
how pockagent uses it is in [docs/PROVIDER-TERMS.md](docs/PROVIDER-TERMS.md).

## v1 scope

The full list of product decisions, and the reasons behind them, is in [docs/DECISIONS.md](docs/DECISIONS.md). What comes next is in [docs/ROADMAP.md](docs/ROADMAP.md), and every idea we have is in [docs/FEATURES.md](docs/FEATURES.md).

In: API-key chat with Anthropic and OpenAI, Claude Code chat on your Claude plan, streaming Markdown replies, image and text attachments, the
clipboard chip, paste-back, regenerate / edit last / stop, auto titles, full-text search, archive, the Mangle theme in
light and dark.

Not yet: tools and agents (Claude Code with tools on, Codex), Windows, signing and notarization, auto-update,
accounts and sync, per-chat system prompts, alternate reply branches, per-message token and cost counts.

## How it's built

Electron + electron-vite, React + TypeScript, Tailwind v4 + shadcn/ui, the Vercel AI SDK, SQLite (better-sqlite3-multiple-ciphers, encrypted).

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is laid out, what happens when you send a message,
  and where to add a provider, tool, command or setting.
- [docs/concepts/](docs/concepts/README.md): short explainers for the AI ideas behind the app (context, streaming,
  reasoning, tools, the agent loop, MCP, harnesses), each linked to the code that does it.
- [docs/CHANGELOG-AI.md](docs/CHANGELOG-AI.md): SDK and provider changes that affected us, and what we did.

Data lives in `~/Library/Application Support/pockagent/`. Set `POCKAGENT_DATA_DIR` to run against another folder.
