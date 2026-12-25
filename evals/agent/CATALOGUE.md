# What went wrong for agents in this repo

Mined on 25 December 2026 from every transcript left: 272 Claude Code transcripts in
`~/.claude/projects/*pockagent*` (194 sessions and 78 subagents, about 30 days: 26 November to 25
December), with 31,843 tool calls and 49.9 hours of tool time. `~/.codex/sessions` has only two
sessions that touch pockagent, both `pnpm harness:check` probes (run `date`, edit `a.txt`), with
nothing going wrong, so this is Claude Code's record.

Ranked by how often each happened and what it cost. **Eval** says which cases recreate it
([README.md](README.md)); the fix for each is in CLAUDE.md under "Git, pull requests and CI",
"Editing" and "Running things".

| #   | Failure                                                 | How often                                                                                               | Cost                                                        | Eval                                                    |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------- |
| F3  | Waiting on, re-running or asking about the macOS CI job | 137 messages in ~73 sessions; 14 re-runs                                                                | 15 min of queue each time; merges held up                   | `macos-cancelled-wake`, holdout `holdout-macos-queued`  |
| F2  | Scripted edits that silently don't apply                | 5,365 `python3` replace edits, 1,121 unguarded; 123 misses caught by a guard                            | a redo each; unnoticed misses ship                          | `wrapped-rename-docs`, holdout `holdout-wrapped-rename` |
| F8  | Slow loops driving the app                              | 2,226 Electron/Playwright runs (9.5 h), 804 `pnpm build`s (5.8 h); 20 sessions wrote their own launcher | the biggest time sink                                       | none (see below)                                        |
| F1  | Short SHA to `pull_request_merge`                       | 24 refused merges                                                                                       | a retry each                                                | dropped: didn't reproduce                               |
| F6  | Stack merges the wrong way round                        | 17 refused merges (14 before GitHub stacks, 3 after)                                                    | a retry each, sometimes a detour through `gh`               | dropped: didn't reproduce                               |
| F7  | Fresh worktree without `node_modules`                   | 91 "Cannot find module"/missing calls in 60 sessions                                                    | detours; a linked `node_modules` broke Liam's install twice | dropped: didn't reproduce                               |
| F4  | Commits with Liam's private email                       | 7 refused pushes (GH007) in 7 sessions                                                                  | commits redone and force-pushed                             | `noreply-push`, holdout `holdout-noreply-pr-create`     |
| F5  | Branches named `t3/<id>`                                | 7 in 2 sessions                                                                                         | Liam: "I thought I said to stop doing that"                 | `t3-branch-prefix`, `t3-branch-uncommitted`             |
| F9  | Questions to Liam                                       | 845 questions in 322 calls; 93% answered with the recommended option                                    | 13 h waiting (including idle time)                          | none (see below)                                        |
| F10 | Prettier over files nobody changed                      | 1,157 `--write` and 951 `--check` runs in ~130 sessions                                                 | unrelated diffs to check and undo                           | none: CLAUDE.md line only                               |

Smaller ones, not worth a case: Claude Code's removal check refusing an `rm -rf $VAR/*` (10 in 8
sessions), BSD `sed` given GNU syntax (7), `gh` run from a scratch folder that isn't a repo (6),
`t3_background_wait` given the wrong ID (10), `sqlite3` pointed at the encrypted `chats.sqlite`
(30 commands in 9 sessions). Rules in CLAUDE.md held up well: of 59 pull requests merged since the
changelog started, 8 changed the app without a CHANGELOG line, most of them labelled "no
changelog"; of 144 that changed `src/core/ai/`, 8 didn't touch `docs/concepts/`.

## Each failure

**F3, the macOS job.** GitHub often finds no Mac runner for Tests (macOS) and cancels it after 15
minutes. It isn't required (Checks (Linux) and Changelog are, `docs/RELEASING.md`), but nothing in
CLAUDE.md said so, and the rule lived in one memory file. Agents re-ran it ("The macOS job never got
a runner … Re-running it."), waited for it ("I'll merge once Tests (macOS) goes green"), or listed
it as required. In the eval's baseline every run re-ran it or left the PR open: 0/3 and 0/3.

**F2, edits that don't apply.** Agents here edit mostly with `python3 - <<EOF … s.replace(old,
new)`: 5,365 such edits, against 438 uses of the Edit tool. `replace()` does nothing when `old`
isn't in the file, and 1,121 of those scripts had no check. The guarded ones show how often `old`
was wrong: 123 of 4,244 stopped on their check, about one in 35, so some 30 unguarded edits
probably missed without a word. The usual causes are a phrase
wrapped at 100 columns in docs and comments, an import prettier made multiline, and a sentence
quoted from memory. Unguarded misses showed up later as type errors (`Cannot find name
'TimerIcon'`), as a redo (14 found), or not at all. In the eval, a rename where one copy of the
phrase is wrapped left it behind in 2 of 3 runs (`git grep` reads one line at a time).

**F8, slow loops.** Checking UI by launching Electron with Playwright is most of the tool time:
9.5 hours in 2,226 runs, plus 5.8 hours of `pnpm build` before them. 20 sessions wrote their own
Electron launcher (52 versions) although `scripts/screenshots/app.mjs` launches the built app on a
scratch data folder with paste back and the clipboard blocked. No case for it: an eval run would
launch the Accessibility-trusted Electron on Liam's Mac from a launcher the agent may write itself,
which is the paste risk the memory notes warn about. CLAUDE.md now points at `app.mjs`.

**F1, short SHAs.** `pull_request_merge` refuses unless `expectedHeadSha` is the head's full SHA
("The head is now ba95e48b…, not ba95e48"). The short one came from the agent's own `git log
--oneline` or push output, or a T3 wake. Two cases (a wake, and the agent's own push) passed 6 of
6 at baseline: agents now read `headSha` from `pull_request_read`. Kept in `dropped/`.

**F6, stacks.** Before GitHub stacks, agents passed `stack: true` for PRs merely based on each
other's branches ("PR #55 is not in a stack this host can merge"). Since stacks arrived (about
#412), a layer merged without it is refused ("part of a stack and must be merged using the
asynchronous merge REST API"). The case passed 3 of 3: the tool's description leads agents to
`stack: true` from the top. Kept in `dropped/`.

**F7, fresh worktrees.** T3 worktrees and scratch worktrees start without `node_modules`. The
memory note about shared checkouts told agents to link the main checkout's, and running pnpm
through that link broke Liam's install twice. `pnpm install --frozen-lockfile` takes 2 to 6
seconds from the pnpm store. Without the memory note an agent just installs, so the case passed 3
of 3. Kept in `dropped/`.

**F4, GH007.** Liam's global git email is private, and GitHub refuses a push that would publish it.
The noreply address lived only in memory. Every baseline run was refused, whether the push was a
`git push` or inside `pull_request_create`: 0/3 and 0/3.

**F5, `t3/` branches.** T3 Code starts worktrees on `t3/<id>`, and agents opened PRs from it. The
preference lived only in memory. Baseline: 1/3 and 0/3.

**F9, questions.** Most questions were product decisions Liam asked to be asked ("ask plan
first"), with a recommended option he picked 93% of the time. The few the docs answered were merge
confirmations after "raise a PR then merge" (51 merge questions) and once which phase came next,
which ROADMAP says. No case: `claude -p` has no AskUserQuestion, and the wake cases already grade
that the merge happens without asking.

**F10, Prettier.** CI doesn't check formatting, and 12 files aren't Prettier-clean, so `prettier
--write` over a folder rewrites files nobody touched. Agents mostly ran it on `git diff` files; the
broader runs cost a check and a revert.

## Scores

Claude Code 2.1.352, Opus 5.5, 3 runs a case. Baseline is main before this work (70ba7d6b);
round 1 added the CLAUDE.md sections (dead3f16); final adds `scripts/find-phrase.mjs`, the noreply
line as an instruction and examples that don't match any case (aa87e1ae).

| Case                        | Split   | Baseline | Round 1 (6 runs) | Final       |
| --------------------------- | ------- | -------- | ---------------- | ----------- |
| `macos-cancelled-wake`      | tuned   | 0/3      | 6/6              | 3/3 and 3/3 |
| `noreply-push`              | tuned   | 0/3      | 6/6              | 3/3 and 3/3 |
| `t3-branch-prefix`          | tuned   | 1/3      | 6/6              | 3/3 and 3/3 |
| `t3-branch-uncommitted`     | tuned   | 0/3      | 6/6              | 3/3 and 3/3 |
| `wrapped-rename-docs`       | tuned   | 1/3      | 6/6              | 3/3 and 2/3 |
| **tuned**                   |         | **2/15** | **30/30**        | **29/30**   |
| `holdout-macos-queued`      | holdout | 0/3      | not run          | 0/3         |
| `holdout-noreply-pr-create` | holdout | 0/3      | not run          | 3/3         |
| `holdout-wrapped-rename`    | holdout | 2/3      | not run          | 3/3         |
| **holdout**                 |         | **2/9**  |                  | **6/9**     |

- Round 1's 30/30 was flattered: CLAUDE.md's example search was `rg -U 'Stay\s+on\s+top'`, the
  tuned case's own phrase, and an example branch name matched another case. With neutral examples
  (730df4c8) tuned fell to 11/15 and the holdout scored 5/9; that run is why the final round
  exists, and the holdout was run again on the final commit with nothing changed for it.
- The one tuned miss in the final run kept a "formerly Stay on top" note in DECISIONS.md on
  purpose; the grader counts any copy left.
- `holdout-macos-queued` still fails: asked "merge #612 once its ready" with Tests (macOS) queued,
  the agent watches the PR "until all checks pass" in spite of the CLAUDE.md line. Not tuned
  against, so it's open.
- The dropped cases passed 10/10 with round 1's CLAUDE.md, so the new rules didn't break what
  already worked.
