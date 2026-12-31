# Review commands

`/code-review`, `/security-review` and `/init` look like features of Claude Code and Codex, but
most of each is a **saved prompt**: a page of instructions someone expands before the model sees
it. "Review these changes for bugs: …", with the changes attached or named. The model doing the
review is the same model that answers anything else; what changes is the prompt, and what the
model can read.

So the question for pockagent isn't how to review code. It's who expands the prompt, and how the
model gets at the changes.

## Who expands it

Whoever works in the chat (`shared/review.ts`, `reviewWay`):

- **Claude Code** has all three as its own commands. pockagent sends `/code-review` as you typed
  it, at the start of the message, and Claude Code expands it into its prompt (see
  [harnesses](harnesses.md): only what starts a message is expanded). Its model then runs git
  itself to see the changes.
- **Codex** has a review mode of its own, not a prompt: `review/start` (below). pockagent's
  prompts do `/security-review` and `/init`, which Codex then carries out, reading the folder
  itself.
- **Any other model** can't run git, so pockagent reads the diff itself (`core/folders/
  review-diff.ts`), attaches it to the message as a file, `changes.diff` or `<branch>.diff`, and
  sends the prompt from `core/ai/prompts/` that names it. The diff is a chip you can open before it
  goes, and the prompt asks for each problem as a link to the file and line, which opens at the
  line (code links, #519). Past 200,000 characters the diff is cut, with a line
  saying how much more there was. `/init` isn't offered: it writes a file, and only a harness can.

What a review looks at, in every case: the changes not committed yet, if there are any; otherwise
the branch's commits since it left its base, its pull request's base or the repo's default branch.
With neither, nothing is sent and a toast says there's nothing to review. A project in part of a
bigger repo reviews only its own folder.

## Codex's review mode

Codex's `/review` isn't a prompt in the chat's turn. `review/start` runs a separate reviewer: a
turn in **review mode**, whose model is told to report its findings as JSON, each with a priority from
P0 to P3 and a file and lines, and Codex formats them as text. The turn's items show
it:

1. `enteredReviewMode`, saying what it reviews ("current changes").
2. The reviewer reading, as commands.
3. The reviewer's own message, the JSON. Codex starts it and never completes it, so pockagent,
   which shows whole messages, never shows it.
4. `exitedReviewMode`, with the findings formatted: `[P1] The average divides by zero…` and the
   file's full path and lines.
5. An `agentMessage` with the same text, which is what the chat shows.

The target is `uncommittedChanges`, or `baseBranch` with the branch to compare against. A
`custom` target takes instructions in place of the changes, so text after `/code-review` doesn't
go with the review: it goes as the next turn of the same reply, once the review is done, so
"/code-review mind the loop" reviews, then answers "mind the loop" with the findings in view.

On a branch, Codex compares with the repo's default branch, not the pull request's base, which the
chat's model doesn't know: a branch stacked on another reviews both. pockagent's check that there's
something to review uses the pull request's base.

## Why a command is cheap to add

Each of these is a prompt and a way to get the changes to the model. The model, the request and
the reply are the same as any other message: what changed between a chat and a code review is the
words. That's why Claude Code's and Codex's commands, plugins' commands (`/` in pockagent) and
your saved prompts are all the same thing underneath (see [prompts](prompts.md)).

In the code: `core/ai/review.ts` (the prompts), `core/folders/review-diff.ts` (what to review),
`harness/codex/cli.ts` (`review/start` and the follow-up) and the Composer's `sendReview`.
