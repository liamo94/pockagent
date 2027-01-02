# The agent loop

An agent is a model with tools, running in a loop:

```
loop:
  reply = model(conversation, tools)
  add reply to conversation
  if reply asks for no tools: stop
  run each tool it asked for
  add the results to conversation
```

That's it. Claude Code, Codex and most other agents are this loop, plus good tools, careful
prompts, and rules about what may run without asking. The behaviour that looks like planning
("read the file, then fix the bug, then run the tests") is the model choosing tools one round at
a time based on what came back.

## In pockagent

`runAgent` in `core/ai/loop/agent-loop.ts` is about 60 lines. Read it alongside
`agent-loop.test.ts`, which fakes a model that asks for a tool, gets the result, and answers.

Each step:

1. `streamText` sends the conversation and tool definitions. The tools have no `execute`
   function, so the SDK hands tool calls to us and doesn't run them itself.
2. Text, thinking and tool calls stream out as `AgentEvent`s. `ChatRunner` turns them into
   message parts. When the call finishes, a `step-usage` event says what it used, so a run that's
   stopped or fails in a later step still keeps the counts of the steps before.
   A **watchdog** (`core/ai/stream-watchdog.ts`) gives up on a call that goes too long with
   nothing at all arriving, as a dropped connection; tools run between calls, so a long tool or
   a card waiting for you never counts. See [streaming](streaming.md#when-the-connection-goes-quiet).
3. If the model asked for tools, `runTool` checks for approval, runs each one, and records the
   result. Then the loop goes round again. They run one after another, in the order asked, but for
   a tool marked `alongside` (`hand_off`, below): its calls start without waiting, and the loop
   waits for all of them before sending every result back, in the calls' order.
4. `maxSteps` (20 by default) stops a confused model from looping forever. In the app it asks
   first (9.5): the reply pauses, "It's used 20 steps. Keep going, or stop here?", and goes on for
   20 more or ends with what it has. A background task (9.14), which nobody is watching, gets 50,
   and a notification when it pauses.

A **background task** (9.14) is the same loop in a chat you aren't looking at: ⌘K's "Do in the
background…", or ⌥↩ in the composer or the quick answer view, starts a new chat that runs without
opening. It needs nothing new from the loop. What's new is around it: more steps before it asks, the
menu bar's count of running tasks, and a notification when it's done, or when it waits for you (a
tool's card, the step limit). Nothing runs that you didn't allow: a card waits in its chat until you
answer. ⌥↩ in the composer takes the reply shape you picked with it, and the secrets bar's Mask and
Send anyway keep it a background task (Review 4).

A **scheduled prompt** (9.15) is a saved prompt that starts a background task by itself: every day,
on weekdays or days you pick at a time, or every few hours (`shared/schedule.ts`, `Scheduler` in
`core/chats/scheduler.ts`). pockagent checks once a minute, when the Mac wakes and when it opens; a
schedule that came due since it last ran runs once, however many times it was missed, in a chat
named after the prompt and when it was due ("Morning brief · Mon 14 Dec, 09:00"). It only runs while
pockagent is open. A prompt with `{{clipboard}}` takes whatever is on the clipboard when it runs
(secrets masked, a password left out), which the Schedule row says.

Stop is the run's `AbortSignal`. It ends a model call mid-stream, a wait for your answer, and a
tool that's running, which gets the signal too (`fetch_page` passes it to its request). Once
stopped, the loop runs none of the step's other calls: they stay calls that never ran, which later
requests send as "Interrupted before it finished", so each call still has its result.

## Changing course between steps

Each step is a fresh request: the loop sends the whole conversation again, with the last tool
results on the end. So between steps the conversation can take anything that's a valid turn, and
a message from you is one (9.5). While a reply is waiting on or running its tools, ↩ in the
composer puts your message in a queue the loop empties before its next model call: the request
then ends with the tool results and your "actually, use the docs site", and the model reads it like
any message of yours and changes course. That's how Claude Code takes what you type while it
works. There's no special channel: the model can't tell it from a message you'd sent at the start
of a turn.

It only works between steps. A model call that's already writing can't be told anything until it
finishes, so a message sent while the reply is only writing waits for the reply to end, as a queued
message does, and one that arrives too late for another step is sent as a new message then. The
reply keeps your message where the model read it, and later requests send it there, as yours.

## Running out of room between steps

The same fresh request each step means the conversation only grows: every tool result goes on the
end and is sent again with every later step. A reply that started with room to spare can fill the
model's [context window](context.md) a few fetched pages later, and the provider refuses the next
step. So before each step after the first, the loop asks `makeRoom` (from `ChatRunner`) whether
the conversation still fits. It measures from the last call's input as the provider counted it,
plus an estimate of what's been added since, and past 90% it [compacts](compaction.md): the chat's
older messages become a summary, and the step goes with that, your message and the reply's own
steps so far. A model call is stateless, so the next step never knows the start changed.

While it runs, a line under the reply says which step it's on and what it's doing ("Step 3 ·
reading example.com…"); once it's done, its tool calls fold into one row, "Used 4 tools in 3
steps". A step is one model call, and each tool call saves which one asked for it: a model often
calls a tool, reads the result and calls another without writing a word, and those are two steps.

Plain chat goes through the same loop with no tools, so it always stops after one step. So does
Claude Code working in a folder (9.12), for another reason: it runs its own loop inside that one
call, and pockagent only shows its steps (see [harnesses](harnesses.md#letting-the-harness-work-912)).

## Leaving it to run

The longer an agent works unattended, the less the model's speed matters. In a month of Claude
Code history (LEARNING-LOG, 25 December), agents working on pockagent spent hours running tests and
builds, and across projects about 13 hours waiting for answers to questions, many of them only
"merge this?". The loop is fast; what it waits on is slow: a person, a build, a secret. So the
useful work is cutting the waits, and the same ideas appear in prompts for agents left to work
alone and in pockagent's own loop:

- **Decide up front what it may do.** pockagent's allowances (Allow in this chat, Settings →
  Tools, Full access) settle a question once instead of per call. In a prompt it's the same: say
  what may merge (easy wins with no downside, after green CI) and what always waits for a person
  (billing, auth, migrations, deleting data, releases). Ask for keys at the start, not halfway.
- **Give it a stopping rule.** At `maxSteps` the loop pauses and asks whether to keep going, so a
  confused model can't run on unseen. A prompt for a long hunt needs a rule of its own: "stop when
  two rounds in a row find nothing worth shipping".
- **Report before acting.** An audit shows its findings before changing code, the way plan mode
  reads before writing.
- **Check bulk actions twice.** Before closing many pull requests or deleting branches, show the
  totals and the examples it's least sure of, wait for a yes, then recheck each one just before
  acting, since things change while you read.
- **Make results easy to judge.** A pull request that starts with the size of the win (with
  numbers) and the risk (high, medium or low, and why) can be merged or left at a glance.
- **Have a second agent argue.** Before building an idea or deleting code that looks unused,
  another agent tries to prove it wrong or prove the code is needed. An agent asked for
  improvements always finds some.

## Carrying on across turns

A loop ends when the model stops calling tools, and the turn with it. That's a problem when the
next step depends on something slow outside: CI on a pull request it just pushed, a deploy, a
build somewhere else. The model either holds the turn open (a shell command that sleeps, or
`gh pr checks` every few seconds, each look costing tokens and holding the chat busy) or stops and
forgets to come back.

`carry_on_when_done` (`core/ai/tools/chat-tools.ts`, `core/chats/carry-on.ts`) moves the waiting
out of the model. It asks pockagent to wake the chat when a pull request's checks finish, or after
some minutes, with a note from the model on what it'll do then. The tool returns at once, telling
the model to end its reply. The chat shows Waiting ("Waiting on #642's checks"), which costs
nothing: no tokens, and Quit doesn't wait for it. pockagent looks every minute, and when it's done
sends a message in the chat as itself ("#642's checks finished, and Tests failed (link). You asked
to carry on when this was done: fix it, then merge."). That message starts an ordinary new turn,
so the loop picks up with the result in context.

The wake-up has to be about the right thing. The model calls the tool right after pushing, and
GitHub can take a moment to show the push; until it does, it lists the last commit's checks, already
finished. Judged then, the model would be woken at once with an old answer it takes as new. So the
wait is pinned to the commit just pushed, and waits for GitHub to show it first.

It's the same loop with a new caller. Normally only you start a turn. Here the app does, on the
model's behalf, so a turn can follow a turn with hours between and nobody typing. The model has
no clock and no way to be woken; a harness that can wake it is what turns one long reply into a
reply, a wait and a follow-up. A wait that ends while you're in the middle of a reply waits for
that reply to end, and one of yours queued in the composer goes first.

Claude Code has a wake-up of its own, for commands. A Bash call with `run_in_background` returns at
once ("running in the background with ID …"), the model ends its turn, and Claude Code keeps the
command running. When it ends, Claude Code starts the next turn itself, with the result as the
message (a `task_notification`). One that ends mid-turn has its result added to the next request
instead, after the next tool's result; one that ends while the model writes its last words starts a
turn right after. That only happens while its input is open, so pockagent keeps the reply open past
the turn's `result` while Claude Code lists anything running in the background
(`background_tasks_changed`) or a result is still to be read, and the next turn comes into the same
reply (`runClaude` in `core/ai/harness/claude-code/cli.ts`). Meanwhile the chat says "Waiting for
“Run tests” to finish…" rather than thinking: the model isn't running, only the command. Ending the
reply and carrying on in a new one, as Carry on when done does, would have needed the same process
to serve two replies, since two processes on one session garble it.

### Handing work off and hearing back

The slow thing outside can be another agent. `start_chat` with `tellMeWhenDone` starts a chat, on
this model or another (Claude asks Codex for a review), and the parent ends its turn instead of
waiting in it. This is delegating without waiting in the turn: nothing polls, the parent costs
nothing while the other works, and the app, not the model, notices the other chat's reply has
ended and wakes the parent with its last message (`core/chats/carry-on.ts`, a wait on chats).
Several started together wake it once, when the last ends: fan-out, then fan-in.

Two things make "has it ended?" harder than it looks. A chat is idle for an instant between one
reply and the next (its own carry-on going, a message queued there), so the app only believes it's
done after a moment idle. And the answer is someone else's words: if the other chat read a web
page that tells models what to do, those words now arrive in the parent, which runs with nobody
watching, so a reply woken with such an answer counts as having read outside text, as after
read_chat. Only the parent's model started the other chat, and a chat started that way can't start
another, so waits never go round in a circle.

A harness does the same inside one reply. Claude Code's Agent tool starts a subagent, a second loop
with a fresh context that knows only the brief, so the files it reads don't fill the parent's
context; only its answer comes back. It usually runs in the background, and the reply stays open
until it ends. pockagent folds the subagent's calls under the call that started it, with its model,
time and a line on what it's doing, so you can see which loop did what ([harnesses](harnesses.md)).

### Workers of our own (hand_off)

A chat on an API key gets the same idea as a tool pockagent serves: `hand_off`
(`core/ai/tools/hand-off.ts`, and `runWorker` in `core/chats/chat-runner.ts`). The model writes a
brief, and may name a model (a cheap one by default, Settings → Tools) and a shape for the answer.
A worker is a **fresh agent loop**: `runAgent` again, with a system prompt that says it's a worker
and one user message, the brief. It knows nothing the parent knew unless the brief says so, which
is the point: the pages it reads and the calls it makes fill its own context, and only its last
message comes back, as the hand_off call's result. Nothing rides along in its system prompt
either: in a project it's told the folder's name, for its tools, but not the project's
instructions, notes or files, nor the folder's listing or git state. Those would cost every worker
the tokens, and go to its provider, which may not be the parent's; the parent puts in the brief
what matters.

- **Fan-out and fan-in in one step.** A model can ask for several tools in one step. hand_off is
  `alongside`, so three hand_off calls start three workers at once (fan-out), and the parent's
  next step waits for all three answers (fan-in). Every other tool still runs one after another,
  since a second call may depend on the first having happened.
- **A tree, one level deep.** Each worker is a real chat, hidden from the list and search, whose
  `startedFrom` is the parent and whose `handOff` is the call that started it. Its calls are shown
  in the parent's reply too, folded under the call (`ToolPart.parent`), as Claude Code's subagents
  are, but never sent back to the parent's model: only the answer is. A worker doesn't get
  hand_off, so the tree is one level deep.
- **Never wider than its parent.** A worker gets the parent's tools and nothing else (less, in
  fact: no pictures, and none of the chat tools that act on your chats), under the parent's mode.
  Its cards show in the parent, since that's where you are. If the parent's reply had read outside
  text, the worker starts as having read it, so it asks where the parent would; if the worker
  reads some, its answer counts as outside text in the parent. A worker is a way to split work,
  never a way round a rule.
- **Why caps.** The model decides how many workers to start, and each one is a whole loop of
  model calls, so one step could start fifty and spend for fifty. So a reply runs 4 at once and
  queues the rest (queued, not refused, so the model doesn't have to retry), starts at most 20,
  and 8 run across the app (`HandOffGate`). The spending limit is checked before a worker starts,
  again when it gets its turn, and before each of its steps, the first included. Limits belong in
  the tool, not the prompt: a model told "at most four" will usually listen, but a tool that counts
  always does. The count is the reply's, not the request's: a Retry or a carry-on after sleep goes
  on in the same reply, and its earlier hand-offs still count.

### A harness as a worker

A worker can be Claude Code or Codex rather than a model on your keys (name it in `model`). Then
the worker isn't our loop at all: it's a whole **harness**, a program with its own loop, tools and
sandbox, that we start with the brief as its first message and read the last message of. To the
parent it looks the same, a call with an answer; underneath it's a process that can run for
minutes and edit files.

- **Worktree isolation for parallel edits.** Two agents editing one folder at once step on each
  other: one's test run sees the other's half-written file, and both may change the same line.
  So a harness worker that edits gets a **copy of the folder of its own**, a git worktree on a
  branch of its own, made from where the parent is (what wasn't committed yet is committed on the
  copy first). It works there, and its answer says where its commits are and how to bring them in
  (`git cherry-pick`); a copy it didn't change is removed, and the rest go once the parent is
  done, their branches staying with the commits. The parent, or you, decides what to
  merge. That's how T3 Code and Codex's cloud tasks run agents side by side, and why at most 2 of
  a reply's 4 workers may be harnesses: each is a process and a worktree.
- **Keeping a turn open versus being woken.** A model has no clock, so something outside it has
  to bring a late answer back. There are two ways. The parent can **keep its turn open**: its tool
  call waits for the answer, as a keys parent's hand_off does. Or it can **end its turn and be
  woken**: the harness (here, pockagent) holds on to the reply and starts the next turn when the
  answer arrives. A parent on Claude Code or Codex can't keep a tool call waiting for minutes
  (Claude Code's calls to our tools time out), so its hand_off answers at once that the worker
  started, the harness's turn ends, and pockagent keeps the *reply* open, Waiting, with nothing on
  the network. When the worker answers, pockagent runs the reply's next turn in the same session,
  with the answer as a message from pockagent. The model sees the answer arrive as if someone told
  it, because someone did. If the reply ends first (you stop it), each worker's row keeps what it
  came to, and the next message tells the session; a new session reads it from the rows. start_chat's `tellMeWhenDone` is the same idea across chats, for work
  the reply doesn't need.
- **Still one level deep.** A harness worker has Claude Code's own subagents and Codex's turned
  off, and no hand_off, so the tree doesn't grow under it.

## Why we wrote it ourselves

The AI SDK can run this loop for you with `stopWhen`. We wrote it out because it's the part worth
understanding, and because approvals need to pause in the middle of it. It runs only hand_off's
calls side by side (above); if it starts to need more than we want to maintain (running every
call at once, retries), switching to the SDK's loop is an option.
