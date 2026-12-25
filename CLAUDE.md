# pockagent

A macOS menu bar chat app (Electron + React + Vercel AI SDK). Start with `docs/ARCHITECTURE.md`;
`docs/README.md` says what the other docs are for. `AGENTS.md` is this file, for Codex and other agents.

## Rules

- `src/core/` must not import Electron, `src/main/` or the UI. ESLint enforces it. Logic goes in
  `core/` so it can be tested; `main/` only wires it to Electron.
- The UI only talks to main through `window.pockagent` (`src/shared/api.ts`).
- Run `pnpm typecheck && pnpm lint && pnpm test` before committing.
- A change people using the app would notice adds a line under `## Unreleased` in `CHANGELOG.md`,
  written for them (`pnpm changelog pr` checks). HISTORY.md is for us.
- Run `pnpm harness:check` before upgrading Claude Code, Codex or the Agent SDK
  (`docs/harness-check.md`).
- Never run the dev app against real data to try something risky. Use
  `POCKAGENT_DATA_DIR=/tmp/somewhere pnpm dev` with a copy. `chats.sqlite` is encrypted, so copy
  `database.key` with it.
- Product decisions live in `docs/DECISIONS.md`. Update them there when they change.
- When a roadmap task ships, moves or is dropped, add a line to `docs/HISTORY.md` with its PR.

## Git, pull requests and CI

These come from mistakes agents kept making here (`evals/agent/CATALOGUE.md`).

- Name a branch after the change, like `export-markdown-tables`, with no `t3/` or other tool
  prefix. T3 Code starts a worktree on `t3/<id>`: rename it (`git branch -m <name>`) before you
  commit, push or open a pull request.
- Every commit you make for Liam, even a one-line fix:
  `git -c user.email=9355016+liamo94@users.noreply.github.com commit …`. His git config has his
  private email, and GitHub refuses a push with it (GH007). (Not working for Liam? Use your own.)
- Checks (Linux) and Changelog are the required checks. Tests (macOS) isn't: GitHub often finds no
  Mac runner and cancels it after 15 minutes, or leaves it queued. Once the required checks pass,
  merge: don't re-run the macOS job, wait for it or ask about it (`docs/RELEASING.md`).
- `pull_request_merge` wants the full 40-character SHA (`headSha` from `pull_request_read`), not
  the 7 characters in a T3 wake or `git log --oneline`.
- A pull request opened on another one's branch joins a GitHub stack: merge the top one with
  `stack: true`, which merges every layer below it.

## Editing

- Docs and comments wrap at 100 columns, so a phrase can start at the end of one line and finish
  on the next, where grep, sed and `replace()` don't see it. To rename text, list every copy with
  `node scripts/find-phrase.mjs "<phrase>"` (it finds wrapped ones too), and run it again when
  you're done: it should find none.
- A scripted replace (`s.replace(old, new)` in Python, `sed`) does nothing when `old` isn't there.
  Make the script fail unless `old` is found exactly once, or use the Edit tool, which does.

## Running things

- A fresh worktree has no `node_modules`: `pnpm install --frozen-lockfile` takes a few seconds,
  from the pnpm store. Don't link another checkout's `node_modules`.
- To look at the app, `scripts/screenshots/app.mjs` launches the built app (`pnpm build`) on a
  scratch data folder, with paste back, the clipboard and opening links blocked. Use it rather
  than writing your own launcher.
- CI doesn't check formatting, and not every file is Prettier-clean: run Prettier only on the
  files you changed.

## This repo is also for learning

Liam uses pockagent to learn how AI apps work: models, context, streaming, reasoning, tools, the
agent loop, MCP and harnesses.

- Keep the AI pieces in `src/core/ai/` named after the concept they implement.
- When you change something in `core/ai/`, update the matching page in `docs/concepts/`.
- When an SDK, provider or model change affects us, add an entry to `docs/CHANGELOG-AI.md`.
- When you introduce a new AI idea in a change, explain it briefly in your summary.
- When a task teaches something about how models work, not just about our code, add it to
  `docs/LEARNING-LOG.md`.
