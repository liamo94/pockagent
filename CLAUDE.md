# pockagent

A macOS menu bar chat app (Electron + React + Vercel AI SDK). Start with `docs/ARCHITECTURE.md`;
`docs/README.md` says what the other docs are for. `AGENTS.md` is this file, for Codex and other agents.

## Rules

- `src/core/` must not import Electron, `src/main/` or the UI. ESLint enforces it. Logic goes in
  `core/` so it can be tested; `main/` only wires it to Electron.
- The UI only talks to main through `window.pockagent` (`src/shared/api.ts`).
- Run `pnpm typecheck && pnpm lint && pnpm test` before committing.
- For a change you can see, look at it in the built app before calling it done. The `verify`
  skill (`.claude/skills/verify/`) launches it on scratch data and takes screenshots.
- A change people using the app would notice adds a line under `## Unreleased` in `CHANGELOG.md`,
  written for them (`pnpm changelog pr` checks). HISTORY.md is for us.
- Run `pnpm harness:check` before upgrading Claude Code, Codex or the Agent SDK
  (`docs/harness-check.md`).
- Never run the dev app against real data to try something risky. Use
  `POCKAGENT_DATA_DIR=/tmp/somewhere pnpm dev` with a copy. `chats.sqlite` is encrypted, so copy
  `database.key` with it.
- Product decisions live in `docs/DECISIONS.md`. Update them there when they change.
- When a roadmap task ships, moves or is dropped, add a line to `docs/HISTORY.md` with its PR.

## This repo is also for learning

Liam uses pockagent to learn how AI apps work: models, context, streaming, reasoning, tools, the
agent loop, MCP and harnesses.

- Keep the AI pieces in `src/core/ai/` named after the concept they implement.
- When you change something in `core/ai/`, update the matching page in `docs/concepts/`.
- When an SDK, provider or model change affects us, add an entry to `docs/CHANGELOG-AI.md`.
- When you introduce a new AI idea in a change, explain it briefly in your summary.
- When a task teaches something about how models work, not just about our code, add it to
  `docs/LEARNING-LOG.md`.
