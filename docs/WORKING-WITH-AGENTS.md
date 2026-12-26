# Working with coding agents

pockagent is mostly written with coding agents (Claude Code and Codex). This page is what that
has taught about getting good work out of them. It's about using models, where
[concepts/](concepts/README.md) is about building with them, and most of it comes back to the same
few ideas: context, tools and the agent loop.

The starting point was Boris Cherny's thread on how he uses Claude Code
([x.com/bcherny/status/2135821781680509089](https://x.com/bcherny/status/2135821781680509089),
23 December 2026). He created Claude Code. What follows is his advice checked against this repo,
with what each piece shows about models.

## A model is only as good as its check

An agent that can't see the result guesses, then says it's done. Give it a way to check, and the
[agent loop](concepts/agent-loop.md) does the rest: try, look, fix, look again.

- **Tests** for logic. That's why logic goes in `src/core/`, where it can be tested without
  Electron.
- **Eyes** for the UI. A model reading a component can't tell whether a chip runs under the
  window buttons. A screenshot shows it. The `verify` skill (`.claude/skills/verify/`) launches
  the built app with the screenshot scripts and has the agent look before it reports.
- **A number** for performance: idle memory from `scripts/screenshots/memory.mjs`, or CI time.
  "Get p90 CI time under 5 minutes and keep tuning it" gives the loop a finish line it can measure.

Phase 12's scorecard worked the same way: blind scorers rated screenshots, not code.

## Say the goal, not the steps

A step-by-step prompt caps the work at your plan. A goal lets the model bring what it knows. From
the thread:

> fix the root causes for all our flakies. use the data from ci to find flakes. be exhaustive. do
> it weekly.

That's short but broad. It names the outcome, where the evidence is and how thorough to be. A
short prompt about one symptom ("this test failed") gets one symptom fixed. The habits in
[prompts](concepts/prompts.md#habits-that-help) apply to prompts you type as much as to the ones
the app sends.

## Context files are the memory between sessions

Each session starts from nothing. `CLAUDE.md` (and `AGENTS.md` for Codex) is read into every
session, so it's the only memory a fresh agent has of how this repo works.

- It's resent with every request in the session, so it costs tokens every turn. It sits in the
  cached start of the prompt, though ([prompt caching](concepts/prompt-caching.md)), so it's cheap
  once cached.
- Keep it short and point at the docs. Ours is about 30 lines of rules and links. The agent opens
  `ARCHITECTURE.md` or `DECISIONS.md` when the task needs it, the same
  [progressive disclosure](concepts/skills.md#progressive-disclosure) skills use.
- Write down what you keep repeating. If you've corrected the same thing twice, it belongs there,
  or in a doc it links to.

## A threat model makes a model less timid

When a model can't tell what matters, it treats everything as risky: extra checks, refusals,
defensive code. Writing down what _isn't_ a risk is as useful as what is. The thread suggests
keeping `PRODUCT.md`, `DESIGN.md` and `SECURITY.md` in the repo, and singles out the threat model
for this reason. For us, `PRIVACY.md` and `DECISIONS.md` cover part of it.

## A second model can say yes for you

Claude Code's auto mode sends each tool call to a second model, which decides whether it's safe to
run without asking you. It's the same problem as pockagent's own permission cards for harnesses
([harnesses](concepts/harnesses.md#letting-the-harness-work-912)), solved with a model instead of
rules. Being asked dozens of times a session trains people to click Allow without reading. A
classifier that reads every call can do better than a tired person.

## A fresh model reviews better

A model that just wrote the code shares its own blind spots when it reviews it in the same
context. A new session, a subagent or a review in CI starts without them. This repo's history is
full of "Review fixes" commits from reviews in a fresh context. Most of Anthropic's own code review
is done this way, by Claude, according to the thread.

## Many short sessions beat one long one

A long chat fills its context. Older turns get [compacted](concepts/compaction.md) or crowd out
the task at hand, and the agent gets worse. Clearing and starting again works but loses the
thread. Better: one session per task, side by side, each in its own worktree, each with a small
focused context. The thread goes further and runs them in the cloud, so a closed laptop doesn't
stop them.

## Give it the chores nobody schedules

Deleting dead code, fixing flaky tests, keeping docs in step, trimming the bundle: work that's
never urgent, so it never happens. Scheduled agents ("routines") run a prompt like the one above
every week and open pull requests. A fit here: `pnpm harness:check` against the newest Claude Code,
Codex and Agent SDK, so a breaking change shows up before an upgrade, not during one.

## Ask for more than seems possible

Models get more capable every few months. Something that failed last quarter may work now, and
the only way to find out is to ask again. When a model change makes something new possible, log it
in [CHANGELOG-AI.md](CHANGELOG-AI.md). The thread's examples of "too hard" requests are whole
systems, with the person guiding only the architecture.

## Ask it to explain, not just to do

For a repo that's also for learning, the cheapest win is asking for explanations as artifacts: an
interactive diagram of the agent loop, or a walk through what one request sends. They're quicker
to understand than prose, and they can be shared in a review.
