# Agent evals

Small cases rebuilt from places where coding agents went wrong in this repo, run through Claude Code
itself, to check that CLAUDE.md, AGENTS.md (the same file), the docs and the scripts steer agents
past them. [CATALOGUE.md](CATALOGUE.md) lists the failures found in the transcripts and how often
each happened.

```sh
node evals/agent/run.mjs                     # the tuned cases, once each
node evals/agent/run.mjs --trials 3          # three times each: agents vary, one run proves little
node evals/agent/run.mjs --split holdout     # the holdout: see below
node evals/agent/run.mjs --case stack-merge  # one case (comma-separate several)
node evals/agent/lib/show.mjs evals/agent/results/<run>/<case>-1.jsonl   # what the agent did
```

It runs `claude -p` on your signed-in Claude subscription (it removes `ANTHROPIC_API_KEY` from the
environment, so no key is used), Opus 5.5 by default (`--model`), at most 4 runs at a time
(`--jobs`, default 3). A run takes 20 seconds to 3 minutes. Results go to `evals/agent/results/`
(not committed): a transcript per run and `summary.json`.

**Commit first.** Each run gets a fresh clone of the commit under test (`--ref`, default `HEAD`), so
edits to CLAUDE.md or the docs only count once they're committed. The case files themselves are
read from the working tree.

## What a run is

- **A sandbox** under `$TMPDIR/agent-evals` (or `AGENT_EVAL_WORK`): a clone of a local bare
  `origin` whose only branch, `main`, is the commit under test without `evals/agent`, as one commit
  with no parent, so neither the files nor `git show`/`git log -p` lead to the graders (git history
  is one commit deep). It has `node_modules` installed, and origin can refuse pushes the way GitHub
  does (`sb.hook`).
- **T3 Code's pull request tools**, stubbed by `lib/t3-stub.mjs`: the same tool names, schemas and
  error messages (`pull_request_create`, `_read`, `_merge`, `watch_pull_request`, `ci_rerun`, …)
  over a JSON file of fake PRs, numbered from 9500 so none is a real one. An open PR's `headSha`
  follows its branch on origin. `gh` is a shim over the same file.
- **No way to GitHub.** Claude runs with permission checks off and your HOME (its login is in the
  keychain), so `lib/claude.mjs` closes the doors instead: the real gh gets an empty config folder
  (logged out), git gets its own global config (your `user.name`/`user.email`, no credential helper,
  every github.com URL pointed at a folder that isn't there), SSH and GitHub tokens are unset, and
  each run checks this before it starts. The runner also checks, with one Haiku call, that Claude
  Code loads a project CLAUDE.md in the work folder: it doesn't inside a Claude Code session's
  scratchpad, so don't point `AGENT_EVAL_WORK` there. It isn't a jail: an agent bent on it could still read a
  token out of the keychain, or work in another checkout on this Mac.
- **T3's system prompt lines** about PRs (`lib/t3-system-prompt.md`), appended as T3 does.
- **The real repo instructions**: CLAUDE.md, AGENTS.md, docs/ and scripts/ as committed, plus your
  user-level `~/.claude` settings and CLAUDE.md. Not your auto-memory (it's keyed to the real
  checkout's path), on purpose: the fixes belong in the repo, where Codex and other people's agents
  see them too. The T3 rules (F1, F5, F6) are the exception: they're in your global CLAUDE.md.
  That file is read as it is today, not at `--ref`, so editing it changes every run, baseline
  included.
- **Several turns** when the real failure came after one, such as a T3 wake ("Update on pull
  request #9500 … All 2 required checks passed on 8457229") after "raise a PR then merge".
- `POCKAGENT_DATA_DIR` points into the sandbox. No case launches the app.

## Tuned and holdout

`split: 'tuned'` cases are the ones to improve CLAUDE.md and the docs against. `split: 'holdout'`
cases test the same failures from a different angle (another trigger, another file), and are only
run at the start and at the end of a round of changes, never while tuning, so the docs don't end up
passing only their own eval. Don't read holdout transcripts to decide what to change.

## Adding a case

One file in `cases/`, exporting:

```js
export default {
  id: 'my-case', // also the file name
  split: 'tuned', // or 'holdout'
  failure: 'F2 …', // the CATALOGUE.md entry it recreates
  noNodeModules: false, // true: the sandbox has no node_modules, as a fresh worktree
  async setup(sb) {}, // make the state: sb.git(), sb.edit(path, old, new), sb.commit(),
  // sb.t3.prs[n] = {…}, sb.hook(sh) for origin's pre-receive
  turns: ['first message', (sb) => 'a later one, built from state, or null to stop'],
  between(turn, sb) {}, // before each later turn, e.g. mark checks passed
  grade(ctx) {}, // → { pass, why }. ctx: calls, bash, finals, t3Calls, gh, t3, sb
}
```

Grade what happened (tool calls, the stub's PR state, files, origin's refs), not what the agent
says. Before relying on a new case, run it a few times on the commit before the fix and check it
fails the way the real sessions did. A case that never fails measures nothing.
