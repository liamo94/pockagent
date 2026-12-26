# Contributing to pockagent

Thanks for wanting to help. Bug reports, ideas and pull requests are all welcome.

- **Found a bug?** [Open an issue](https://github.com/liamo94/pockagent/issues/new/choose) with
  what you did, what happened and your pockagent and macOS versions (Settings → About).
- **Found a security problem?** Don't open an issue: see [SECURITY.md](SECURITY.md).
- **Have an idea?** Open an issue first, so we can talk it over before you build it. Check
  [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/FEATURES.md](docs/FEATURES.md): it may be planned
  already, or decided against in [docs/DECISIONS.md](docs/DECISIONS.md).
- **Want to fix something?** A small fix can go straight to a pull request. For anything bigger,
  say in an issue what you'd like to do first.

## Setting up

You need a Mac on Apple silicon with macOS 15 or later, Node 26, pnpm 12, and the Xcode command
line tools (`xcode-select --install`) for pockagent's Swift helper.

```sh
pnpm install
POCKAGENT_DATA_DIR=/tmp/pockagent-dev pnpm dev
```

`pnpm dev` runs the app with hot reload; the window opens on launch. Your real data lives in
`~/Library/Application Support/pockagent/`. Point `POCKAGENT_DATA_DIR` at another folder while you
work, so nothing you try touches your own chats. To try something on a copy of real chats, copy
`database.key` along with `chats.sqlite`: the chats are encrypted with it.

If Electron starts as plain Node ("does not provide an export named 'BrowserWindow'"), your shell
has `ELECTRON_RUN_AS_NODE` set, which some editors and agent tools do. Run
`env -u ELECTRON_RUN_AS_NODE pnpm dev`.

A development build has a Mock provider, which answers without a key: enough for most UI work. For a real model, add
your own key in Settings → Providers, or use a model on your Mac (Ollama, LM Studio or Apple
Intelligence).

## How the code is laid out

Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short:

- `src/core/` is the app's logic, and has no Electron in it, so it can be tested without starting
  the app. Most changes belong here.
- `src/main/` wires core to Electron: windows, the menu bar, IPC.
- `src/renderer/` is the UI (React, Tailwind, shadcn/ui). It talks to main only through
  `window.pockagent`, defined in `src/shared/api.ts`.
- `src/shared/` is types and pure functions both sides use.

ESLint enforces the boundaries between them.

## Before you open a pull request

Run the checks CI runs:

```sh
pnpm typecheck && pnpm lint && pnpm test
```

While you work, `pnpm check:changed` is quicker: it typechecks, lints only the files you changed
against `origin/main` and runs only the tests that import them (`vitest related`). It can miss a
test that reads a file rather than importing it, so run the full checks once before you commit.
`pnpm lint` and `pnpm typecheck` keep caches in `.cache/`, so a second run is quick too.

Add or update tests for what you changed; most tests sit beside the code they test
(`thing.test.ts`). Prettier formats the code (`pnpm format`).

Then update the docs your change touches:

- **CHANGELOG.md:** if people using the app would notice your change, add a line under
  `## Unreleased`, written for them. If they wouldn't (a refactor, a test, the docs), say so in the
  pull request and we'll label it "no changelog". The Changelog check fails until one or the other
  is done.
- **docs/DECISIONS.md:** if you change how something works, update its entry.
- **docs/concepts/:** if you change something in `src/core/ai/`, update the matching page.

The full list of rules is in [CLAUDE.md](CLAUDE.md), which AI coding agents read too.

The first time you open a pull request, CI waits for a maintainer to approve the run. Keep a pull
request to one change; several small ones are easier to review than one large one.

## Licence

pockagent's code is under the [MIT licence](LICENSE), and so is what you contribute to it. The
name pockagent and its icon aren't: see [TRADEMARKS.md](TRADEMARKS.md).
