# pockagent

A chat app that lives in your Mac's menu bar. Press a key from any app, ask a model, and paste the
answer back where you were. It has no account or server of its own: it talks straight from your
Mac to the providers you connect, and your chats stay on your Mac.

See it at work on [pockagent.com](https://pockagent.com).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/expanded-dark.png">
    <img alt="pockagent's expanded window: a week of chats in the list, and Claude Code fixing a booking bug in a project, with the diff open and buttons to review, commit or undo it" src="docs/images/expanded-light.png" width="840">
  </picture>
</p>

## Install

pockagent needs macOS 15 or later on Apple silicon (M1 or later). Apple Intelligence needs
macOS 26.

1. [Download pockagent](https://github.com/liamo94/pockagent/releases/latest/download/pockagent-arm64.dmg)
   (a dmg; the [latest release](https://github.com/liamo94/pockagent/releases/latest) has its notes).
2. Open it and drag pockagent to Applications. It's signed and notarized, so it opens like any other
   app.
3. Open pockagent. It lives in the menu bar, with no Dock icon.

Or with [Homebrew](https://brew.sh):

```sh
brew tap liamo94/tap
brew trust --cask liamo94/tap/pockagent
brew install --cask pockagent
```

Homebrew asks you to trust a cask from outside its own list before it installs it.

It updates itself: new versions download in the background and install when you quit or choose
Restart to Update in the menu bar menu.

The welcome walks you through the rest: connect a model, try the hotkey, and allow paste back
(macOS asks for Accessibility access, which pasting into another app needs).

pockagent is a beta (0.9). What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

## What it does

- **From anywhere.** ⌃⌥Space shows or hides the chat, and ⌃⌥Q asks a quick question. ⌘↩ pastes the
  reply into the app you came from. Bring a screenshot, the text you selected, files or pictures
  with you.
- **The models you already have.** Your Claude or ChatGPT plan, through the Claude Code or Codex
  you've signed in to. Your own keys for Anthropic, OpenAI, Gemini, SpaceXSI (formerly xAI) and
  OpenRouter. Or models on your Mac: Apple Intelligence, Ollama and LM Studio. Switch model
  mid-chat.
- **Any file.** PDFs, Word, Excel and PowerPoint files, audio and video (as their transcript), web
  pages from a link, and whole folders.
- **Tools.** Models can search the web, read pages, run code, look at your calendar and reminders,
  and use MCP servers and skills. You choose which tools each model gets, and anything that changes
  something asks first.
- **Work in a folder.** Point a chat at a project, and Claude Code or Codex reads and edits it. You
  see what changed, with Undo.
- **Voice.** Speak your messages, and hear replies read aloud.
- **Find anything.** ⌘K jumps to a chat, a setting or a command. Search every message, sort chats
  into folders and tags, and move finished ones to Done.
- **See what it does.** The exact request sent to the model, what each reply cost, and what the
  prompt cache saved.
- **Private.** Chats are encrypted on your Mac and keys are kept in the macOS Keychain. Temporary
  chats aren't saved at all. Export everything, or delete it, whenever you like.
- **Yours to style.** Light or dark, themes and your own accent colour, text size and density.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/small-dark.png">
    <img alt="pockagent's small window: a question about a React snippet that crashes on first load, and Claude Haiku's explanation and fix, with Copy and Paste on the code" src="docs/images/small-light.png" width="420">
  </picture>
</p>

## From your editor

Agent Path sends the lines you've selected to pockagent: open them in a new chat, or ask about
them and read the reply in your editor.

- [Agent Path for VS Code](https://marketplace.visualstudio.com/items?itemName=liamoco.agent-path)
- [agentpath.nvim](https://github.com/liamo94/agentpath.nvim) for Neovim

## Shortcuts

|                         |                                                                     |
| ----------------------- | ------------------------------------------------------------------- |
| ⌃⌥Space                 | Show or hide pockagent, from any app                                |
| ⌃⌥Q                     | A quick answer, from any app                                        |
| ⌃⌥F                     | Back to pockagent after clicking another app, without hiding it     |
| ⌘K                      | Jump to a chat, a model, a setting or a command                     |
| ⌘↩                      | Paste the last reply into the app you came from                     |
| ⌘N / ⇧⌘N                | A new chat / a temporary one, which isn't saved                     |
| ⇧⌘E                     | The expanded window, with the chat list                             |
| ⌘.                      | Stop the reply                                                      |
| ⌘W                      | Hide pockagent and go back to the app you were in                   |
| ⌘/                      | Every shortcut                                                      |
| Click the menu bar icon | Open the chat; right-click it for running and recent chats and more |

Every shortcut can be changed in Settings → Shortcuts.

The window hides when you click into another app, unless you pin it, and replies keep going while
it's hidden. The menu bar icon blinks while a reply runs, and shows a green dot for an unread
reply, amber when one is waiting for you, and a red sign when one failed. A reply that finishes
while the window is hidden sends a notification.

## Your providers and their terms

pockagent has no account or server of its own. It talks from your Mac to the providers you
connect, and each provider's own terms apply to how you use it:

- **API keys** (Anthropic, OpenAI, Gemini, SpaceXSI, OpenRouter, ElevenLabs, Deepgram, Groq): you're
  the provider's customer, and you pay it directly. Keys are encrypted with the macOS Keychain.
- **Your Claude or ChatGPT plan:** pockagent runs the Claude Code or Codex you installed and signed
  in to, and they use your plan. It never sees, copies or stores those logins, and never signs in
  to Claude or ChatGPT itself. Usage counts against your plan's limits.
- **On your Mac** (Apple Intelligence, Ollama, LM Studio): nothing leaves it.
- Gemini, SpaceXSI and OpenRouter are for people 18 or over, and SpaceXSI's API is for business
  use. In the UK, EEA and Switzerland, Google's terms want a Gemini key on a project with billing
  on.

pockagent isn't made or endorsed by, or affiliated with, Anthropic, OpenAI, Google, SpaceXSI, Apple or
any other provider. Their names and logos are their trademarks; most logos are drawn from
[Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). What each provider's terms say about
how pockagent uses it is in [docs/PROVIDER-TERMS.md](docs/PROVIDER-TERMS.md), and what goes to
each is in [PRIVACY.md](PRIVACY.md).

## Building it

You need Node 26, pnpm 12, and the Xcode command line tools (`xcode-select --install`) for
pockagent's Swift helper.

```sh
pnpm install
POCKAGENT_DATA_DIR=/tmp/pockagent-dev pnpm dev   # run with hot reload, away from your own chats
pnpm typecheck && pnpm lint && pnpm test
pnpm package      # builds dist/mac-arm64/pockagent.app (unsigned)
```

pockagent is Electron, React and TypeScript, with Tailwind and shadcn/ui, the Vercel AI SDK, and
SQLite, encrypted. Pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says how to set
up, how the code is laid out and what a change needs, and [docs/README.md](docs/README.md) maps
the rest of the docs. Report a security problem privately, as [SECURITY.md](SECURITY.md) says.

## Licence

The code is open source under the [MIT licence](LICENSE). The licence covers the code only: the
name pockagent and its icon and mascot aren't included, and can't be used without permission. To
release your own build, give it a name and icon of your own. [TRADEMARKS.md](TRADEMARKS.md) says
what you can do without asking. The libraries pockagent is built on keep their own licences: Settings →
About → Licences lists them.
