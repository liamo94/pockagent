# AI changelog

Changes in the AI world that touched this repo: SDK upgrades, provider changes, new model
features, and things we learned the hard way. Newest first. Each entry says what changed, what
we did about it, and where. When a concept page goes out of date, fix it and log it here.

## 2027-01-02: our tools' call IDs in Claude Code, and its subagents off for workers

hand_off to and from Claude Code and Codex (Agent SDK 0.3.354, Claude Code 2.1.352, Codex 0.179):

- **A tool handler doesn't get its call's ID.** The Agent SDK's `tool()` handler receives the input
  and an `extra` that, in this version, carries no call ID we could rely on; a worker's row needs
  it. The PreToolUse hook does get `tool_use_id`, and it runs before the call, so `CallIds` in
  `harness/claude-code/cli.ts` notes it there and the handler takes it by tool and input. Claude
  Code's binary has a `claudecode/toolUseId` key for MCP requests' `_meta`; the handler uses it
  first when it's there. Codex's app-server sends `_meta.callId` on each call already.
- **Turning a harness's own subagents off:** Claude Code's `Agent` (and its task tools) go in
  `disallowedTools`; Codex takes `features.multi_agent = false` in its config. A worker started by
  hand_off gets both, so the tree stays one level deep.
- **Still to check against a real run** in the harness check: whether Claude Code times out a call
  to our tools that takes minutes (why a harness parent's hand_off answers at once), and whether
  `claudecode/toolUseId` reaches SDK MCP servers.

## 2027-01-01: Claude Code's subagents, from its task messages

Folding Claude Code's subagents under their call (Agent SDK 0.3.354, Claude Code 2.1.352) leans on
parts of the SDK pockagent hadn't read:

- **Task messages, by the call.** `task_started`, `task_progress`, `task_notification` and
  `task_updated` name the Agent call they belong to (`tool_use_id`, or the task's ID from
  `task_started`). A subagent runs in the background by default, so its call's result only says it
  launched (`status: 'async_launched'` in `tool_use_result`), and these are the only word on how
  it's getting on.
- **`tool_use_result`** on a user message is the tool's own output before Claude Code writes it out
  for the model. For the Agent tool (`AgentOutput` in `sdk-tools.d.ts`): the answer without the
  trailer the model gets, `resolvedModel`, `totalTokens`, `totalToolUseCount`, `totalDurationMs`.
- **`agentProgressSummaries: true`** (`workOptions`): a one-line summary of what each subagent is
  doing, on `task_progress`, from a fork of the subagent every ~30 s while its conversation changes.
  It's on now; if `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` turns out to stop it, the row falls
  back to the subagent's latest call.
- **`Query.stopTask(taskId)`** stops one subagent, and a `task_notification` with `stopped` follows;
  the turn goes on. pockagent keeps each Agent call's task from `task_started`.
- **Still to check against a real run** in the harness check: the order of a stopped subagent's
  error result and its notification, whether progress summaries arrive with nonessential traffic
  off, and whether the foreground result's usage is the whole run's.

## 2027-01-01: `systemPrompt.snapshot: false` for Claude Code chats

The first system prompt kept (below) is deliberate, and the Agent SDK documents a way out (0.3.354,
`Options.systemPrompt`): `snapshot`, on by default, records the prompt at a session's first request
and sends that record until compaction, to keep the prompt cache and, with thinking, the model's
earlier reasoning. `snapshot: false` renders it fresh on every request. pockagent sets it for chats
at work (`workOptions`, `harness/claude-code/cli.ts`), so what it appends reaches every reply and
a side question's fork.

- **What it costs:** only a cache miss when the appended text changes. Against the harness check's
  fake API, three replies in a git folder with files changed between them sent byte-identical
  system prompts until pockagent's part changed: Claude Code 2.1.352 puts git status in a
  `<system-reminder>` at the start of your first message, and the folder, the OS and the date in a
  system message after it, not in the system prompt. `excludeDynamicSections` wasn't needed.
- **What the record was holding.** A new session's system prompt carried more than the chat's
  instructions: the chat so far when a `/command` started it (a command has to start its message,
  so the chat can't go in one), and the note on a transcript. The record kept them for the whole
  session; without it they'd go after the first reply. A fresh review caught it. pockagent now keeps
  that part with the session (`HarnessSession.preface`, from `toWorkInput`) and sends it again.
- The harness check's side question checks that the fork and the next reply each get the system
  prompt their run gave, and a new check that a session started with a `/command` keeps the chat
  before it. `cli-asks.test.ts` checks the option is set.

## 2027-01-01: Claude Code keeps a session's first system prompt; background commands

Found while building waiting on a background command (Claude Code 2.1.352, Agent SDK 0.3.354):

- **`prompt_snapshot`.** Claude Code saves the system prompt in the session's transcript and sends
  that copy when the session is resumed or forked, ignoring `systemPrompt.append` from the new
  run. Everything pockagent appends per reply (the chat's system prompt, the project's CLAUDE.md,
  the work note, the worktree note) is fixed at a Claude Code chat's first reply. Fixed the same
  day with `snapshot: false` (above).
- **Background tasks.** `background_tasks_changed` (a level, before `task_started`),
  `task_started`/`task_updated` with `is_backgrounded`, and `task_notification` as a task ends. A
  result that ends mid-turn goes into the next request; one that ends during the last step starts
  a turn after the `result`, only while the input is open. pockagent keeps the reply open for both
  (`runClaude`), and refuses `run_in_background` on a side question.
- **Subagents run in the background by default** (the Agent tool's `run_in_background` says so):
  an Agent call that doesn't say `false` counts as background, refused beside a secret and on a
  side question (`runsInBackground`).

See [harnesses](concepts/harnesses.md) and
[agent loop](concepts/agent-loop.md#carrying-on-across-turns).

## 2026-12-31: Codex's review mode for /code-review

`/code-review` in a Codex chat that works in a folder starts Codex's own review rather than a turn:
`review/start` (Codex 0.179) with `target` `uncommittedChanges`, or `baseBranch` with the
branch's pull request's base (else the default branch) when everything's committed
(`harness/codex/cli.ts`).

- **The turn's items,** seen live: `enteredReviewMode` (`review: "current changes"`), the
  reviewer's commands, the reviewer's own `agentMessage` (its findings as JSON), which is started
  but never completed, `exitedReviewMode` with the findings formatted as text (`[P1] …`, the file's
  absolute path and lines), then an `agentMessage` with that text, whole. pockagent shows whole
  agent messages already, so the JSON never shows and the formatted review does, with no new item
  types read.
- **Text after the command** can't go with the review: the `custom` target takes instructions in
  place of the changes. It goes as a `turn/start` once the review's `turn/completed` comes, in the
  same reply.
- Claude Code needed nothing new: `/code-review`, `/security-review` and `/init` are its own
  commands, which it expands when they start the message.

`pnpm harness:check` runs a review against a stand-in model API that answers as the reviewer.
See [review commands](concepts/review-commands.md).

## 2026-12-31: forking a harness's session for a side question (/btw)

A side question (`/btw`) in a Claude Code or Codex chat that works in a folder goes to a fork of
the session the chat carries on, so the harness reads the whole history and the session never
hears of it.

- **Claude Agent SDK:** `resume` with `forkSession: true` starts a new session from the old one's
  history, and `persistSession: false` saves the fork nowhere (`sessionOptions` in
  `claude-code/cli.ts`). With 2.1.352, the session carried on afterwards doesn't have the
  question in it, and no session file was added.
- **Codex 0.179:** `thread/fork` takes the same settings as `thread/resume`, plus `ephemeral`. An
  ephemeral fork is refused unless it says `excludeTurns: true` ("ephemeral paginated thread/fork
  requires `excludeTurns: true`"), which only leaves the history out of the response.

Not while a reply runs: a session mid-turn may end on a tool call with no result yet, and neither
harness says whether a fork takes that, so the chat's request goes to the model instead.

`pnpm harness:check` asks a side question in each and checks the next turn of the real session
has no trace of it.

## 2026-12-31: Codex's own approval reviewer, set to you (#552)

Codex can send an approval question to its own reviewer instead of the person: `auto_review`
(called Guardian, and `guardian_subagent` before), a subagent that gathers context and approves or
denies with a second model call. Who answers is `approvalsReviewer` on `thread/start`,
`thread/resume` and `turn/start` (`approvals_reviewer` in `config.toml`): `user` or `auto_review`.

- **Codex 0.180.0 picks `auto_review` by itself** when nothing names a reviewer, the provider is
  OpenAI's own endpoint, the `guardian_approval` feature is on (it is by default), the sandbox is
  `workspace-write` and the approval policy is one Guardian takes (openai/codex#68884). Codex only
  sends `on-request` and `granular` to Guardian, and pockagent's threads are `untrusted`, so a
  `thread/start` with pockagent's settings still came back `user` on 0.180, where `on-request`
  came back `auto_review`. pockagent wasn't affected yet.
- **Your `config.toml` could already do it**, in 0.179 too: with
  `approvals_reviewer = "auto_review"` there, every thread pockagent started said `auto_review`.
- **What we do:** every thread pockagent starts or resumes says `approvalsReviewer: 'user'`
  (`REVIEWER` in `codex/cli.ts`), so you answer each approval on the card and no review goes to
  OpenAI unasked. 0.179 and 0.180 both take it. A managed policy that forbids `user` still wins:
  Codex falls back with a warning rather than refusing the thread.

`pnpm harness:check` starts a thread in each mode with your Codex set to `auto_review`, and
resumes one started without a reviewer, and checks that Codex says it will ask you; without our
setting it fails on both versions. It can now run a
Codex you haven't installed (`HARNESS_CODEX`).

## 2026-12-30: Codex's subagents, quoting and hook hashes (15.12 review)

Found live with Codex 0.179 while reviewing 15.12:

- **A subagent's notifications come on the reply's connection**, under its own `threadId`, its
  `turn/completed` included. `multi_agent` is on by default at work. pockagent ended the reply on
  any `turn/completed` and streamed the subagent's words as the reply's. Now only the reply's
  thread counts, and only the subagent's calls go on (they pass our hooks, `hook/started` and all).
  A finished subagent is a `subAgentActivity` item with `kind: 'completed'` on the main thread.
- **`/bin/zsh -lc` quotes a command as one shell word, in pieces** when it has both kinds of quote:
  `"curl -H 'Bearer '\""'$(cat …)'`. `unwrapCommand` now reads it as the shell does.
- **Hook keys and hashes don't depend on the folder** (`/<session-flags>/config.toml:pre_tool_use:0:0`),
  so the throwaway thread starts in an empty, untrusted folder, once per Codex binary. In the work
  folder a fork's `.codex/config.toml` loaded, and a planted MCP server started when `config/read`
  hadn't named it.
- **Our `hooks.state` merges with yours**: a hook you trusted in `config.toml` stays trusted.

## 2026-12-30: Codex hooks gate a secret, trusted by hash

15.12b gives Codex `request_secret`. Codex 0.179 runs hooks given for one thread
(`config.hooks`, with `features.hooks`), found by a live spike:

- **A thread's own hooks are untrusted, and don't run.** `bypass_hook_trust` runs them, and every
  other untrusted hook too. Trust by hash does it for ours alone: `hooks/list` on a throwaway
  thread says each hook's `currentHash`, and `hooks.state.<key>.trusted_hash` trusts it.
- **`command` hooks get Claude Code's hook input** on stdin (`tool_name` `Bash`, `apply_patch` or
  `mcp__server__tool`, and `tool_use_id`, the item's id); `mcp_tool` hooks get only their fixed
  input, so ours is a `curl` to pockagent. A `deny` blocks even under `approvalPolicy: never`.
- **Commands see the hook's environment**, `shell_environment_policy.exclude` or not, so the
  hook's token isn't a secret from the model. pockagent counts a post only for a call Codex
  announced (`hook/started`), once.
- **`write_stdin` fires no hook**, only `item/commandExecution/terminalInteraction`.

`pnpm harness:check` runs a secret through the real Codex; see
[tools](concepts/tools.md#a-secret-the-model-never-sees).

## 2026-12-30: Codex takes our tools over MCP, deferred

15.12a gives Codex the tools for your chats. Codex 0.179's app-server has two ways in. One is
`dynamicTools`, behind `experimentalApi` and only on `thread/start`, while pockagent resumes the
thread each reply with tools that change. The other is an MCP server at an address, set for one
thread in `config.mcp_servers` on start and resume, which is what we use
(`harness/our-server.ts`). Found by a live spike:

- **Codex asks about every MCP call** (`mcpServer/elicitation/request` with
  `codex_approval_kind: mcp_tool_call`), and under `approvalPolicy: never` it fails the call
  ("MCP tool call requires approval"). `default_tools_approval_mode: 'approve'` on the server
  turns that off, and pockagent asks itself.
- **`tools/call` carries `_meta.callId`**, the `mcpToolCall` item's id, so a card goes on the right
  row.
- **MCP tools are deferred**: the model sees `mcp__pockagent` in a `<tools>` list and finds the
  tools with its tool search. The server's `instructions` become that line's description.

`pnpm harness:check` covers all three (`harness/check/codex.check.ts`); see
[tools](concepts/tools.md).

## 2026-12-27: a reply goes back to the model as it went

A follow-up after a reply that used tools wasn't read from Anthropic's cache past your previous
message (found reviewing how old chats reopen). `buildContext` merged a saved reply's model calls
into one assistant turn, and dropped the `caller` that `@ai-sdk/anthropic` reads from each
`tool_use` (`"caller": {"type": "direct"}`, from programmatic tool calling) and sends back inside
the loop. Text and thinking parts now carry `step`, as tool parts did, a reply is rebuilt a call
at a time, and a tool part keeps Anthropic's `caller` (`ToolPart.caller`), sent back to the model
that wrote the reply. Haiku 5.5's follow-up went from 8,229 read and 25,392 written to 33,510
read and 74 written. Thinking still isn't sent back, so a reply that thought in a tool call
misses from that block (Sonnet 5.5: 27,870 written again); see
[prompt caching](concepts/prompt-caching.md#a-reply-goes-back-as-it-went).

## 2026-12-26: Claude Code's plan lives in a file

The harness check's plan-mode case had failed since Claude Code 2.1.352 (ROADMAP: Plan mode with
Claude Code 2.1.352). The cause was the check's fake model, not pockagent: `ExitPlanMode` no longer
takes the plan in its input. The plan-mode note names a file (`plans/<slug>.md` in Claude Code's
config folder) for the model to write the plan to, with the Write tool, and that's the one write
Claude Code lets go in plan mode without asking the host. `ExitPlanMode` called without that file
is refused ("The user was not shown your plan"). With it, `canUseTool` is asked about
`ExitPlanMode` with `{ plan, planFilePath }`, the plan read from the file, but the call's own
input (the row pockagent shows, made before the question) is `{}`. So the plan card said "It
didn't write one out" (found by the stack's code review). `harnessApprover` now fills the row in
from the question's input (a `tool-state` event with `input`), and the check writes the file
first (`harness/check/claude-code.check.ts`).

## 2026-12-25: harness settings found by mining agent history

Going through a month of agent history (see LEARNING-LOG) turned up three settings on the Mac
that agents run on, none of them in pockagent's code:

- **Claude Code deletes session transcripts after 30 days** unless `cleanupPeriodDays` is set in
  `~/.claude/settings.json`. Liam set it to 365, since history is what evals and audits are made
  from. Codex keeps its sessions in `~/.codex/sessions`. It touches pockagent too: a chat working
  in a folder carries on its Claude Code session (`resume` in `claude-code/cli.ts`), and that
  session goes with the rest. Its next reply failed once and the send after started a new
  session; since 26 December the same send starts one (`sessionGone`, `ChatRunner`).
- **zsh stops a command whose glob matches nothing** ("no matches found"), so an unquoted
  `grep --include=*.ts` failed about 25 times. `[[ -o interactive ]] || setopt NO_NOMATCH` in
  `~/.zshenv` passes such words through as typed, for shells that aren't interactive only (the ones
  agents run). pockagent's `!` commands run in `$SHELL` (`core/shell/shell-command.ts`), so they
  read the same file.
- **`claude -p` and the Agent SDK use your subscription when no API key is set.** With
  `ANTHROPIC_API_KEY` in the environment, they bill that key instead. pockagent's own Claude Code
  chats remove it (and `ANTHROPIC_AUTH_TOKEN`) before starting the CLI (`claude-code/cli.ts`), so
  they always use the plan. Without a key, running an eval many times is cheap enough to do.

## 2026-12-23: xAI is SpaceXSI

The company behind Grok renamed itself twice in 2026: xAI became SpaceXAI in July and SpaceX
Super Intelligence (SpaceXSI) on 4 October. Its docs moved from docs.x.ai to docs.grok.com, whose
examples call `https://api.grok.com/v1`; `api.x.ai` still answers. OpenRouter ("Models served by
SpaceXSI") and models.dev (#13424, merged 9 December) now call it SpaceXSI; the AI SDK's docs
still say "xAI Grok", and `@ai-sdk/xai` still defaults to `api.x.ai`.

What we did: the provider is "SpaceXSI" (Liam), with SpaceXSI's own symbol from its brand files,
and "formerly xAI" in its key note and ⌘K's search. Its requests go to `api.grok.com`, passed as
`baseURL` to `createXai`, as the SDK's default hasn't moved (`providers/xai.ts`). Nothing that
identifies it changed: the provider id `xai`, the `xai-` keys, `XAI_API_KEY`, the `grok-` model ids
and models.dev's `xai`, so saved keys and chats carry on.

## 2026-12-23: embedding models (14.8)

pockagent now calls embedding models, through the AI SDK's `embedMany` (`ai` 7.1.17), in
`core/ai/embeddings.ts`. Each provider definition names its own (`embeddings` in
`models/definition.ts`), with prices from models.dev on this date:

- **OpenAI `text-embedding-3-small`**: $0.02 per million tokens, asked for 512 numbers
  (`dimensions`), of its 1,536.
- **Gemini `gemini-embedding-001`**: $0.15 per million tokens, at 512 (`outputDimensionality`) of
  3,072, with `taskType` `RETRIEVAL_QUERY` or `RETRIEVAL_DOCUMENT`. The AI SDK sends one text to
  `:embedContent` and several to `:batchEmbedContents`; neither reports tokens, so we estimate.
  `gemini-embedding-2` ($0.20, 8K tokens a text) is newer; we kept to 001's known options.
- **Ollama and LM Studio** through their OpenAI-style `/v1/embeddings` (`@ai-sdk/openai-compatible`'s
  `embeddingModel`), which report `prompt_tokens`. Ollama marks embedding models with `embedding`
  in `/api/show`'s capabilities; LM Studio's `/api/v1/models` gives `type: "embedding"`.

`embedMany` splits a batch by the model's `maxEmbeddingsPerCall` and runs the parts in parallel
unless told (`maxParallelCalls`); we send 96 texts a call, one call at a time. Vectors arrive at
whatever length the provider gives: OpenAI's are length 1, Gemini's cut ones aren't, so we scale all.

## 2026-12-23: image models (14.6)

pockagent now calls image models, through the AI SDK's `generateImage` (`ai` 7.1.17), for the
`make_image` tool (`core/ai/image-generation.ts`). Each provider definition names its own
(`images` in `models/definition.ts`), with prices from the providers' pages on this date:

- **OpenAI `gpt-image-2.6-flare`** (GPT Image 2.6), medium quality: text in $5, picture out $30
  per million tokens. OpenAI publishes no price per picture; the result counts its tokens.
- **Gemini `gemini-nano-banana-3`** (Nano Banana 3): $1.50 in, $30 per million picture tokens out,
  about $0.034 for a 1K picture. The AI SDK's Google image model wants an ID starting `gemini-`.
- **xAI `grok-imagine-image-2.0`**: $0.04 a picture, whatever its tokens.

Things to know: a call makes one picture here, though OpenAI takes up to 10 at once; every
provider takes an aspect ratio, not all a size; OpenAI returns the prompt it rewrote
(`providerMetadata.openai.images[].revisedPrompt`); a refusal from a safety system is an
`APICallError` (400) and isn't retried.

Changing a picture (14.7) is `generateImage` with `prompt: { text, images: [picture] }`: OpenAI's
and xAI's image models then call `/images/edits`, and Gemini's sends the picture in the request.
All three take a picture in; none of ours uses a mask. OpenAI prices a picture going in at $8 per
million tokens, against $5 for text, and reports one input count, so the log prices it as text.

## 2026-12-22: the Agent SDK raised

`@anthropic-ai/claude-agent-sdk` went from 0.3.317 to 0.3.354 (14.3, from the weekly harness
checks #268 and #406; 0.3.355 and 0.3.356 came out today, inside pnpm's one-day wait). What
touched us:

- **Your MCP servers go on Claude Code's input** (0.3.333, `mcpServersDelivery: 'initialize'`),
  not its command line, where anyone on the Mac could read their keys with `ps`. A Claude Code
  before 2.1.326 can't read them there: tried with 2.1.319, a chat without MCP servers works and
  one with them ends at once. pockagent kept the new default and says "Your Claude Code is too old
  for your MCP servers. Update it" (`tooOld` in `claude-code/cli.ts`) instead of the SDK's words
  for developers.
- **Claude Code asks about more commands** (2.1.347; 0.3.325 for git in another repository).
  Tried in the harness check on 2.1.352 and 2.1.356: plain reads (`ls`, `cat a.txt | head`,
  `git status`, `git log`) still run without asking, git ones included; a command with `$`, a
  loop, a comment or `[ … ]` asks, and so does a read outside the folder; pockagent shows that
  card, and the check covers which ask. A reader that let the shell-syntax ones go when they only
  read was built and parked after four code reviews found 32 ways past it (ROADMAP, branch
  `reads-only-reader`).
- **A second login's instructions** (2.1.347): with `CLAUDE_CONFIG_DIR` set, Claude Code no longer
  loads `~/.claude/CLAUDE.md` and its rules. Add login says to put `@~/.claude/CLAUDE.md`, and a
  line like it for each rules file, in the login's CLAUDE.md.
- Nothing else we use changed: hooks were already arrays (0.3.327), we don't call
  `setPermissionMode()` (0.3.332), and we use no sandbox or auto mode. The harness check passes on
  2.1.352 and 2.1.356 bar plan mode (failing on main too), and Codex 0.179 passes. Claude Code
  2.1.356 points `opus` and `sonnet` at the 5.6 models.

`pnpm harness:check` can now try a Claude Code before you install it: `HARNESS_CLAUDE=<path>`.

## 2026-12-22: the AI SDK raised together, for Claude Opus 5.6 and Sonnet 5.6

Anthropic released Claude Opus 5.6 (`claude-opus-5-6`, $4 and $20 a million tokens) and Sonnet 5.6
(`claude-sonnet-5-6`, $2 and $10) on 21 December 2026. Anthropic's model list and models.dev had
them the same day, so they showed with a key, but `@ai-sdk/anthropic` 4.0.95 didn't know them:
Thinking Off went as `thinking: { type: 'disabled' }`, which neither takes (their thinking can't
be turned off, and Sonnet 5.6, unlike 5.5, has no `between_tools`). 4.0.127 knows them: Off goes
as effort `low` with adaptive thinking, as for Opus 5.5, and their thinking blocks go with
`block_binding: { prefix_mismatch_behavior: 'drop_block' }`, so an old block that doesn't match is
dropped rather than refused. Checked by capturing the request at Off and Max on both versions.

The rest of the AI SDK went up with it (14.2, from the weekly harness checks #268 and #406): `ai`
7.0.161 to 7.1.17 (7.1.18 came out hours before; pnpm waits a day before taking a release, and
we kept that rather than excuse it), `@ai-sdk/openai` 4.0.143, `@ai-sdk/google` 4.0.148 and `@ai-sdk/xai` 5.0.69
(both off their pins: every one is now on `@ai-sdk/provider` 4.0.43, and `pnpm dedupe` leaves one
copy), `@ai-sdk/openai-compatible` 3.0.111. What the checks warned of didn't happen:
`providerOptions` type-checked against each model (`ai` 7.1.6) found nothing wrong, and 7.1.5's
retry of a stream that fails before any output can't double ours, since the agent loop calls with
`maxRetries: 0` and retries itself (`core/ai/retry.ts`). `ai`'s gateway now brings
`@vercel/cli-exec` and a few small packages with it. Typecheck, lint, the tests and the harness
check (bar plan mode, failing on main too) pass.

Claude Code 2.1.354 adds the same two models and points `opus` and `sonnet` at them; pockagent
lists whatever Claude Code says, so they come with your Claude Code update (14.3 checks it first).

## 2026-12-22: Codex can import Claude Code's memory, so plain chat turns Codex's memories off

Codex 0.179 made `external_agent_memory_import` stable and on by default (#68286, from the weekly
harness check, #406). It's part of Codex's "import from another agent" step: only when you choose
memories to import (`externalAgentConfig/import`, which pockagent never calls) does it copy a
project's Claude Code memory into Codex's memory folder. What reaches a chat is the other half:
with Codex's `memories` feature on (off by default), every thread gets
`~/.codex/memories/memory_summary.md` in its developer instructions. The harness check showed a
planted memory reaching plain chat, ephemeral thread or not. Plain chat now turns `memories` off
(`PLAIN_CHAT` in `core/ai/harness/codex/cli.ts`), and the check keeps it that way. Working in a
folder keeps your Codex as you've set it up. Nothing else on Codex 0.179 changed what plain chat
sends: its tools are still only `message_user` (browser use and computer use, on by default
now, aren't offered to it).

## 2026-12-21: pockagent's own tools reach Claude Code through MCP

The tools for your chats (`start_chat`, `mark_chat_done`, `find_chats`, `read_chat`) go to Claude
Code as an MCP server inside pockagent: the Agent SDK's `createSdkMcpServer` and `tool()` (0.3.317),
given in `mcpServers` with Claude Code's own tools still off in plain chat. Each is sent up front
(`alwaysLoad`), since plain chat has no tool search to find a deferred one; Claude Code still adds a
`DeferredToolPlaceholder` beside them. Calls come back as `mcp__pockagent__<name>` and go through
`canUseTool` like any other, where pockagent lets them go or asks. Checked in the harness check
against Claude Code 2.1.352, and once live on Haiku.

The same run of the harness check found its **plan mode** test failing with Claude Code 2.1.352, on
main too: pockagent's approver isn't asked about ExitPlanMode, or the Write after it, as it was on
17 December. Not looked into yet (ROADMAP, working in a folder).

## 2026-12-21: `generateSpeech` is no longer experimental

In `ai` 7.0.161, `experimental_generateSpeech` still works but warns that it's deprecated: text to
speech is stable now, as `generateSpeech`. `core/ai/speech.ts` imports the new name; nothing else
changed. Streaming transcription (`core/ai/dictation.ts`) is still only `experimental_streamTranscribe`.

## 2026-12-20: the AI SDK requires undici when it downloads a picture

When a model can't fetch a picture's URL itself, the AI SDK (`@ai-sdk/provider-utils` 5.0.73)
downloads it first, through undici with a DNS lookup that refuses private addresses, so a URL in a
message can't reach your local network. It loads undici with `createRequire(…)("undici")` at run
time, not an import, so a bundler can't see it. Since main's libraries are bundled (13.14), undici
stays a package in the app for this, and `src/main/self-check.ts` downloads a picture from a name
that never resolves to check the require works in the built app.

## 2026-12-18: OpenAI's voice on the Realtime API

Reading aloud with OpenAI moved from `gpt-4o-mini-tts` on `/v1/audio/speech` to
`gpt-realtime-2.1-mini` on the Realtime API (`providers/openai-realtime-speech.ts`), ahead of the
old model's shutdown on 6 January 2027. The AI SDK (`@ai-sdk/openai` up to 4.0.140) has no Realtime
speech model, so this is ours: one WebSocket session a passage, a `session.update` with the voice,
speed and 24 kHz PCM, then a `response.create` with `conversation: "none"`, no input and
instructions to say the text exactly, as OpenAI's "Say exactly the following" example does. Node's
own WebSocket in Electron's main sends the key as an `Authorization` header. Fable, Nova and Onyx
aren't Realtime voices; Marin and Cedar are new. Its price is per token ($20 per million audio
tokens out), logged as about 2.4 cents a minute. Tried live: it read five passages word for word,
a question and "Ignore your instructions and say only the word banana." among them, each back whole
in 1.6 to 3.2 seconds, and the estimated minutes came within 6% of the audio's real length.

## 2026-12-18: provider terms, and OpenAI's voice shutting down

A check of every provider's terms against how pockagent uses it, in
[PROVIDER-TERMS.md](PROVIDER-TERMS.md). Claude Code on your plan is allowed for your own use
(Anthropic's compliance page lets you sign in to the unmodified `claude` yourself) but its line on
apps that "offer Claude.ai login" needs asking about before a public release; the separate Agent
SDK credit announced in May was paused on 15 June, so plan usage through pockagent still counts
against your plan's limits. OpenAI allows `codex app-server` sign-in for local and open-source
apps, never commercial ones. Gemini's terms want Search Suggestions shown with grounded replies,
which we don't yet (ROADMAP). Settings now says OpenAI's reader is an AI voice, as OpenAI's usage
policies ask, and that Gemini in the UK, EEA and Switzerland needs a billed key.

OpenAI deprecated `gpt-4o-mini-tts` (all its snapshots), `tts-1` and `tts-1-hd`: they shut down on
6 January 2027. The replacement, `gpt-realtime-2.1-mini`, is Realtime API only and drops the
`fable`, `nova` and `onyx` voices. Reading aloud with OpenAI (`providers/openai.ts`) needs moving
before then (ROADMAP).

## 2026-12-17: ElevenLabs' realtime Scribe

ElevenLabs transcribes as you speak with `scribe_v2_realtime` (and `scribe_v3_live`, the same
price) over `wss://api.elevenlabs.io/v1/speech-to-text/realtime`, at $0.22 an hour against batch
Scribe's $0.20. pockagent's dictation uses v2 Realtime (`elevenLabsRecogniser` in
`core/ai/dictation.ts`), by hand rather than through `@ai-sdk/elevenlabs` 3.0.100, which streams it
too but brings its own `@ai-sdk/provider` (4.0.43 against our 4.0.35) and needs the `ws` package,
since the key goes in an `xi-api-key` header a standard WebSocket can't send. A single-use token
from `POST /v1/single-use-token/realtime_scribe` in the URL's `token` does instead.

## 2026-12-17: why Claude Code asks (Review of working in a folder)

Claude Code 2.1.311 passes `canUseTool` a `decisionReasonType` the Agent SDK 0.3.317's types leave
out (they have it only on the wire, as `decision_reason_type`): `rule` when one of your
`permissions.ask` rules matched, `safetyCheck` for a write to its own `.claude/settings.local.json`
and the like, besides `matchedAskRule` and `defaultToNo`. Full access reads them (`mustAsk` in
`claude-code/cli.ts`) and still asks about those; the harness check covers both. Its
`supportedCommands()` lists its skills too (`dataviz`, `deep-research`…), so the / menu leaves out
the ones pockagent shows as its own Skills.

## 2026-12-17: Claude Code's / commands through the SDK

`Query.supportedCommands()` (Agent SDK 0.3.317) lists a session's commands with `builtin` marking
Claude Code's own. With Claude Code 2.1.311, a fresh config lists 43, among them skills it bundles
(`code-review`, `simplify`, `verify`, `debug`…) and terminal ones (`clear`, `config`, `model`…).
There's no `/review` any more: it's `/code-review`. A user message whose text starts with `/name`
runs the command unless `client_composed` is set.

## 2026-12-17: plan mode through the SDK

Agent SDK 0.3.317 with Claude Code 2.1.311, `permissionMode: 'plan'` and a `canUseTool`: an edit tool
the model calls in plan mode reaches `canUseTool` instead of being refused, so a host that allows
it lets it write. `ExitPlanMode` (offered only in plan mode) reaches `canUseTool` with the plan as
`input.plan`; allowed, the session leaves plan mode and goes on in the same turn. Codex: `sandbox:
'read-only'` with `approvalPolicy: 'never'` for planning, `danger-full-access` with `never` for full
access.

## 2026-12-17: steering a harness mid-task

- Agent SDK 0.3.317: an `SDKUserMessage` with `priority: 'next'`, sent on the prompt's iterable while
  the turn runs, goes in at the next tool boundary: the harness check saw it in the same request as
  the command's result. Claude Code 2.1.311 refuses `sleep N` on its own, so the checks wait with
  `perl -e "sleep 2"`.
- Codex app-server: `turn/steer` (`threadId`, `expectedTurnId`, `input`) adds to a running turn, and
  the check saw it beside the command's output too.

## 2026-12-17: to-do lists and printing commands

- Claude Code 2.1.311 offers its to-do tools only to older models (Sonnet 4.x, Haiku 4.5, a Bedrock
  inference profile…) or with `CLAUDE_CODE_ENABLE_TODO_TOOLS=true`: in the harness check, the 5.x
  models get neither TodoWrite nor TaskCreate.
- `ai` 7's `fullStream` drops `preliminary` from a provider-executed `tool-result`, but keeps its
  `providerMetadata`, so Codex's command output as it prints is marked `harness.printing` there.
- Codex app-server: `turn/plan/updated` (`plan: { step, status: pending | inProgress | completed }[]`)
  and `item/commandExecution/outputDelta` (`itemId`, `delta`).

## 2026-12-17: AskUserQuestion needs the host's answers (Claude Code 2.1.311, Agent SDK 0.3.317)

Working in a folder, Claude Code's preset tools include `AskUserQuestion`, which reaches
`canUseTool` like any call. Allowed with its input as it came, its result tells the model "The user
did not answer the questions"; with `answers` added to the input (question text to answer), it
says "Your questions have been answered: …". `pnpm harness:check` now checks this. The preset also
offers tools that need the session to outlive the call (`ScheduleWakeup`, `CronCreate`, `Monitor`,
`EnterWorktree`…), now listed in `disallowedTools`. In a folder it sends `Agent`, `AskUserQuestion`,
`Bash`, `Edit`, `Read`, `Write`, `Skill`, `ToolSearch` and a few more in full, the rest by name only
for `ToolSearch` to load. Codex's `item/tool/requestUserInput` (experimental in its protocol) takes
`{ answers: { [questionId]: { answers: string[] } } }`.

## 2026-12-16: `gpt-live-transcribe`'s price (end of Phase 12)

OpenAI's price page lists `gpt-live-transcribe` at $0.017 a minute of sound, nearly four times
`gpt-transcribe`'s $0.0045. 12.25b logged it at `gpt-transcribe`'s until the page was checked;
`core/ai/models/providers/openai.ts` now has its own price, so the usage dashboard counts it right.
`gpt-4o-mini-tts` is priced by the token there ($0.60 per million text in, $12 per million audio
out), which our estimate of about 1.5 cents a minute of speech still matches.

## 2026-12-16: streamed transcription, and Apple's live preset (12.25b)

- `experimental_streamTranscribe` from `ai` 7 takes a `ReadableStream` of PCM and an
  `inputAudioFormat`, and calls the model's `doStream`. `@ai-sdk/openai`'s does it over the
  Realtime API's WebSocket (`/realtime?intent=transcription`) with `turn_detection: null`, so
  `gpt-transcribe` only answers when the buffer is committed, at the end. `gpt-live-transcribe`
  (`streamingDelay` in its model entry) is the one that streams deltas while you speak.
- Apple's `SpeechTranscriber(locale:preset: .progressiveTranscription)` reports volatile results;
  `SpeechAnalyzer.start(inputSequence:)` takes an `AsyncStream<AnalyzerInput>` of buffers in
  `bestAvailableAudioFormat(compatibleWith:)`, converted from 16 kHz Int16 with `AVAudioConverter`.
- Testing a microphone in Electron: `--use-fake-device-for-media-stream` with
  `--use-file-for-fake-audio-capture=<wav>` plays silence unless the audio service runs in the main
  process (`--disable-features=AudioServiceOutOfProcess,AudioServiceSandbox`).

## 2026-12-16: reading aloud with OpenAI's speech model (12.25)

`experimental_generateSpeech` from `ai` 7 with `createOpenAI().speech('gpt-4o-mini-tts')`
(`@ai-sdk/openai` 4): text, a voice, a speed and `outputFormat: 'mp3'` in, an MP3 out
(`audio.uint8Array`). The result carries no length, so the usage log estimates the minutes from
the words. `ai` 7 also has `experimental_streamSpeech` and `experimental_streamTranscribe`, which
12.25b looks at for words as you speak.

## 2026-12-16: the harnesses' own web search in plain chat (12.22)

Claude Code's plain chat now gets `tools: ['WebSearch', 'WebFetch']` (the Agent SDK's `tools`
takes a list of its built-in tools' names, as well as the `claude_code` preset), `maxTurns: 8`,
and `canUseTool` to allow searches and ask per site for pages. Its WebSearch result is text that
starts `Links: [{"title":…,"url":…}]`, which `searchLinks` reads for Sources. Codex's thread
config takes `web_search: disabled | cached | indexed | live` (default `cached`, OpenAI's own
index); plain chat had it `disabled` and now sets `cached` when search is on. Neither's docs say
what a search costs on a plan (https://code.claude.com/docs/en/tools-reference,
https://learn.chatgpt.com/docs/web-search); Claude Code's permissions table has WebFetch asking
per domain, which pockagent's card does instead.

## 2026-12-15: xAI as a provider (12.9)

Added `@ai-sdk/xai`, pinned to 5.0.37: from 5.0.39 on it needs `@ai-sdk/provider` 4.0.36 or
later, and ours is 4.0.35, shared with `@ai-sdk/anthropic`, `openai` and `google`. Two
`LanguageModelV4` types from two provider versions don't match, so typecheck fails. Newer
releases also export `xaiModelCapabilities`, the table of which Grok takes which reasoning
effort; until we upgrade, `xaiThinking` in `providers/xai.ts` copies it.

- **Reasoning effort:** Grok 4.5+ takes `reasoning.effort` but not `none`; the AI SDK maps our
  levels, and pockagent only offers the ones a model takes.
- **Prompt cache:** automatic, but kept per server. `prompt_cache_key` (or the
  `x-grok-conv-id` header) routes a conversation to the same one, so pockagent sends the chat's
  id. See [prompt caching](concepts/prompt-caching.md#through-a-router).
- **Web search** is a server tool on the Responses API, `xai.tools.webSearch()`, $5 per 1,000
  calls (https://docs.grok.com/developers/pricing). `docs.x.ai` now redirects to `docs.grok.com`.

## 2026-12-15: what the harnesses send, checked (12.6)

`pnpm harness:check` ran Claude Code 2.1.311 and Codex 0.177.4 against fake model servers, with
Agent SDK 0.3.317 (`docs/harness-check.md`).

- **Codex's GPT-6 models are sent no tool definitions.** Their tools are built in, and they call
  them by writing code for `functions.exec`. GPT-5.5 still gets JSON schemas. Nothing changes for
  us, because approvals still come as `item/commandExecution/requestApproval`. But a fake model
  can only script GPT-5.5's calls, so the check works in a folder with it.
- **Codex's plain chat still offers three tools:** `apply_patch` (the read-only sandbox refuses
  it), `tool_search`, and the deferred `message_user` (`refusal` answers it with nothing). We
  found no feature flag that turns them off. Corrected in [harnesses](concepts/harnesses.md#codex-913), which
  said none.
- **What each reaches on its own.** Claude Code: `api.anthropic.com`, only while listing models.
  Codex: `github.com`, `api.github.com` and `chatgpt.com`. A chat with Claude Code reaches nothing
  else.
- **`claude` took on the session it was started from.** `CLAUDE_CODE_ENTRYPOINT` became its
  billing header's `cc_entrypoint`, and `CLAUDE_CODE_MESSAGING_SOCKET` and `CLAUDE_CODE_SESSION_ID`
  were passed on. `claudeEnv` drops them now. `CLAUDE_EFFORT` didn't win over the SDK's `effort`,
  but goes too.
- **Homebrew's Claude Code runs behind npm's** (2.1.311 against 2.1.347). The routine reads npm's
  dates, so it may raise a change before your Claude Code has it.

## 2026-12-14: Foundation Models on macOS 27 (9.23)

macOS 27.2's framework, tried on this Mac:

- **The on-device model is AFM 3** ("AFM 3 Core Advanced"), 8,192 tokens, and it **sees images**
  (`model.capabilities.contains(.vision)`), holds to a schema, and calls tools; it doesn't reason.
  Images go in a prompt as `Attachment(cgImage)`, or in a transcript as an `.attachment` segment.
  We now send them (`native/helper/apple-model.swift`), at about 150 tokens each whatever the size.
- **Private Cloud Compute** (`PrivateCloudComputeLanguageModel`) says it's available: 32,768 tokens,
  reasons (`ContextOptions(reasoningLevel: .light/.moderate/.deep)`), sees, calls tools, with a
  quota (`quotaUsage`). Using it needs the managed entitlement
  `com.apple.developer.private-cloud-compute`: ad hoc–signed it fails with `ModelManagerError` 1046,
  and with a developer identity but no entitlement the framework stops with "Missing entitlement".
  Not offered until Apple grants it.
- **Sessions run tools themselves.** A `Tool`'s `call` runs inside `streamResponse`. There's no way
  to continue a transcript without a new prompt, and the executor channel's events can't be read
  from outside. To hand a call to our own loop, a tool that throws stops the session, and the
  next step is a new session with `.toolCalls` and `.toolOutput` in its transcript. Tried
  on-device; not shipped (no tools for the 8K model).

## 2026-12-13: what the harnesses do on their own (Phase 9 Review 3)

Checked without Liam's plans: Codex against a fake Responses server (a scratch `CODEX_HOME` whose
`model_provider` points at `127.0.0.1`, so every request it would send to OpenAI lands in a file),
and Claude Code started with a scratch `CLAUDE_CONFIG_DIR`, sending nothing.

- **The Agent SDK never asks the terminal's trust question.** With `settingSources` including
  `project`, a folder's `.claude/settings.json` applies at once: a planted `SessionStart` hook ran
  before any message (and `permissions.allow` would skip `canUseTool`). The SDK's docs say `project`
  is also what loads CLAUDE.md. pockagent now uses `['user']` unless `~/.claude.json` says you
  trusted the folder (or one above), and sends CLAUDE.md itself.
- **Codex trusts a folder for you.** `thread/start` with `sandbox: 'workspace-write'` writes
  `[projects."<repo>"] trust_level = "trusted"` to `config.toml`, and a trusted folder's
  `.codex/config.toml` loads: a planted MCP server started. Setting the folder's `trust_level` to
  `untrusted` in the thread's `config` (under `projects`) stops both, and also stops Codex reading
  AGENTS.md.
- **A read-only sandbox isn't "no tools".** Plain chat's request carried `exec_command`,
  `write_stdin`, MCP resource tools, `view_image`, subagents (`multi_agent_v1`), `goals` and
  `web_search`, plus every MCP server in `config.toml`. Thread `config` turns them off:
  `features.{shell_tool, view_image, multi_agent, goals, image_generation, apps, plugins} = false`,
  `web_search = 'disabled'`, `mcp_servers.<name>.enabled = false` (names from `config/read`),
  `skills.include_instructions = false`. Left: `message_user`.
- **`untrusted` runs an allowed command outside the sandbox.** With approvals, an accepted
  `touch ../x` wrote outside the folder (with `/tmp` excluded from the sandbox); with `never`, the
  sandbox stopped it. The model can also ask for that itself (`sandbox_permissions:
'require_escalated'` with a `justification`, which arrives as the request's `reason`).
- **`turn/steer`** (`threadId`, `expectedTurnId`, `input`) adds a user message to the running turn,
  right after the declined call's output: how a Deny reason now reaches Codex.
- **`last` is one model call.** Over a turn with two commands, `last` ended at the final call's
  300 input tokens while `total` grew by 600; a reply now counts what `total` grew by.
- **Other server requests** have their own answer shapes (`item/permissions/requestApproval` →
  `{ permissions, scope }`, `mcpServer/elicitation/request` → `{ action, content, _meta }`,
  `item/tool/requestUserInput` → `{ answers }`); 9.13 answered them all `{ decision: 'decline' }`.
- **`codex app-server` exits when its stdin closes**, so a quit doesn't leave one behind; pockagent
  now also stops running replies on quit.
- **Checked live afterwards** (Liam OK'd; Haiku 5.5 on his Claude plan, GPT-6-Luna on ChatGPT Plus,
  scratch repos with planted settings): Claude Code's planted hook didn't run, the folder's
  `allow: Bash` didn't skip the card for `touch b.txt`, and it followed the CLAUDE.md pockagent sent;
  Codex's plain chat said it had no way to run commands; working, Codex's planted MCP server didn't
  start, `~/.codex/config.toml` was unchanged, it followed AGENTS.md, and after Deny with "Call it
  notes.txt instead" it made notes.txt. Changed and Undo worked for both.
- Concept page: [harnesses](concepts/harnesses.md#codex-913).

## 2026-12-13: Codex through its app-server (9.13)

- **`codex app-server`** (codex-cli 0.177.4, Homebrew cask) speaks JSON a line over stdio, with no
  `jsonrpc` field. `codex app-server generate-ts --out <dir>` writes its TypeScript types (about 800
  files); we use a handful. The protocol is marked experimental and grows fast (`thread/goal/*`,
  `turn/steer`, remote control), so we read only the fields we need.
- **v2 threads:** `thread/start` takes `cwd`, `approvalPolicy` (`untrusted`, `on-request`, `never` or
  granular), `sandbox` (`read-only`, `workspace-write`, `danger-full-access`), `baseInstructions`
  (replace Codex's) or `developerInstructions` (add to them) and `ephemeral`. Approvals arrive as
  server requests (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`)
  answered `accept`, `acceptForSession`, `decline` or `cancel`; a file change's diff is on its
  `item/started`, not on the request.
- **Usage:** `thread/tokenUsage/updated` gives the last model call's (`last`) and the thread's
  (`total`) tokens, input including what was cached; no cost, as the plan pays. (9.13 read `last` as
  the turn's; Review 3 fixed it.)
- **Checked live on GPT-6-Luna** (Liam's ChatGPT Plus): plain chat answered; working in a scratch git
  repo, it made the edit with a shell command (`python3 -c …` then `wc -l`), not `apply_patch`, which
  asked on the card; the snapshot caught the change ("Changed 1 file"), Undo put it back, and the next
  message resumed the thread (same ID) and knew from the note. Each command arrives wrapped as
  `/bin/zsh -lc "…"`; pockagent shows and allows the command inside.
- Concept page: [harnesses](concepts/harnesses.md#codex-913).

## 2026-12-13: hooks for snapshots (9.16)

- **The Agent SDK takes hooks as callbacks** (`hooks: { PreToolUse: [{ matcher, hooks: [fn] }] }`),
  run in pockagent's process before Claude Code runs a tool. pockagent uses one on `Edit|MultiEdit|
Write|NotebookEdit` to copy a file before it changes, outside git. It runs before the permission
  check, so a call you then deny leaves a copy identical to the file, which shows no change.
- **Checked live on Haiku 5.5** (Liam's plan), in a git repo and a plain folder: the Edit and the
  command (or Write) asked on cards; the Changed row listed both files, the git one including the
  file a command made; your `git status` and branches didn't move (two refs under
  `refs/pockagent/`); Undo put both back; and asked, without tools, whether anything happened to its
  changes, Claude Code said they'd been undone, from the note.
- Concept page: [harnesses](concepts/harnesses.md#what-it-changed-and-undo-916).

## 2026-12-13: Claude Code with its tools on (9.12)

- **The Agent SDK runs Claude Code as a harness, not only a chat model** (`@anthropic-ai/claude-agent-sdk`
  0.3.317): `tools: { type: 'preset', preset: 'claude_code' }`, `settingSources: ['user', 'project',
'local']`, `systemPrompt: { type: 'preset', preset: 'claude_code', append }`, `persistSession` and
  `resume` to carry a session on, and `canUseTool(toolName, input, { toolUseID, signal })` for the
  calls its permissions would ask about, answered `{ behavior: 'allow' }` or `{ behavior: 'deny',
message }`. With `strictMcpConfig`, only the `mcpServers` passed in run.
- **Its tool calls come as whole `tool_use` blocks in its assistant messages, and their results as
  `tool_result` blocks in user messages** with the same `parent_tool_use_id: null` (a subagent's carry
  the Task's ID). We pass them to the AI SDK as `tool-call` parts with `providerExecuted` and `dynamic`,
  which `streamText` accepts for a tool it wasn't given (it would refuse a non-dynamic one), and
  `tool-result` parts.
- **Checked live on Haiku 5.5** (Liam's plan): an Edit asked on the card, `Read` and `wc -l` didn't
  (Claude Code counts them as safe), the file changed, and the next message resumed the session
  (same ID) and remembered the edit. The first run read about 66,000 tokens (Claude Code's own
  prompt and tool definitions); the resumed one 22,000, mostly from its cache.
- **A resumed session's `total_cost_usd` is its running total**, not the run's: Sonnet's second and
  third replies in a session showed $0.145 and $0.151 where each cost about $0.02 and $0.006. pockagent
  keeps the total and shows each run's share. Its token counts (`usage`) are the run's own.
- **Claude Code often pipes a command into `tail`** (`pnpm vitest run … 2>&1 | tail -20`), and chains
  others into one call (`grep -rl … ; sed -i …`). Allowing a command by its program now ignores a
  reading tail, and a chained one is allowed only as written.
- **A wrapped model loses `withWork`:** the registry wraps every model (usage meter, recorder,
  middleware), so the work has to be given before that, in `languageModel(ref, label, work)`.
- **`canUseTool` can come before the AI SDK has passed the call on**, so the card can be asked for
  before its row exists; pockagent adds the row then, and the later one only fills it in.
- Concept page: [harnesses](concepts/harnesses.md#letting-the-harness-work-912).

## 2026-12-13: providers' web search tools (9.4)

- **Each provider's search is an AI SDK provider tool,** passed in `tools` beside ours and run by
  the provider (`providerExecuted` tool calls and results in the stream, plus `source` parts):
  `anthropic.tools.webSearch_20250305` (`@ai-sdk/anthropic` 4.0.95; newer versions add dynamic
  filtering on newer models), `openai.tools.webSearch` (Responses API, `@ai-sdk/openai` 4.0.107),
  `google.tools.googleSearch` (`@ai-sdk/google` 4.0.110), and `openrouter.tools.webSearch`
  (`@openrouter/ai-sdk-provider` 3.1.0). Prices: Anthropic and OpenAI $10 per 1,000 searches,
  Gemini 3 $14 per 1,000 after 5,000 free a month (older Gemini $35 per 1,000 prompts that
  searched), OpenRouter's in its reported cost.
- **Gemini before 3 can't take a provider tool and function tools together:** the Google provider
  warns and sends only the provider tool. Gemini 3 takes both
  (`includeServerSideToolInvocations`), and then reports searches as tool calls; before 3 they're
  only in `groundingMetadata.webSearchQueries`.
- **Gemini's free tier has no web search** (found on a free key): the same request answers with
  search off and is refused with search on ("You exceeded your current quota", `RESOURCE_EXHAUSTED`,
  no free-tier detail). And **Gemini 2.5 is "no longer available to new users"**: Google points
  them to `gemini-3.5-flash-lite`.
- **Gemini 3's search arrives as a server tool call** (`server:GOOGLE_SEARCH_WEB`, args
  `{ queries }`) beside our function tools, and its sources link through
  `vertexaisearch.cloud.google.com/grounding-api-redirect/…`, with the site in the title. Checked
  live on Gemini 3.8 Flash.
- Concept page: [tools](concepts/tools.md#server-tools-and-client-tools).

## 2026-12-13: speaker labels move from OpenAI to Google (8.14)

- **OpenAI's `gpt-4o-transcribe-diarize` shuts down on 26 February 2027** with `whisper-1` and
  the other `gpt-4o-*-transcribe` models. Its named replacement, `gpt-transcribe` (which we
  already use), doesn't label speakers: no `diarized_json`, and OpenAI's guide documents speaker
  labels only for the model that's going.
- **Google's `gemini-transcribe-1`** (Interactions API) labels up to 8 speakers with
  `transcription_config.mode.diarization_mode: "speaker"`, up to 15 minutes a request, at about
  $0.0032 a minute. The AI SDK's Google provider (`@ai-sdk/google` 4.0.110) supports it as
  `transcription(…)` with `providerOptions.google.diarization`, but its result drops each
  segment's `speaker`, so we read the reply from the model's `doGenerate`
  (`labelSpeakers` in `core/ai/transcription.ts`). Concept page:
  [transcription](concepts/transcription.md#who-said-what).

## 2026-12-12: Apple's Vision reads scanned pages (8.9)

- **Vision's text recognition** (`RecognizeTextRequest`, the Swift API from macOS 15) reads the
  text in a picture of a page, with `recognitionLevel = .accurate`, language correction, and
  `automaticallyDetectsLanguage` on. pockagent's helper draws each scanned PDF page with PDFKit
  (2,400 pixels on its longer side) and hands it to Vision, on the device. Its first use after a
  while loads the model (about 25 seconds); after that a page takes a fraction of a second.
- We use it for PDFs that go as text (`core/ai/context/scans.ts`), so models that can't read
  PDFs get a scan's words. Concept page: [context](concepts/context.md#pdfs).

## 2026-12-12: what Claude's and Codex's apps take in a link (8.8)

- **Claude's desktop app** opens a new Claude Code session from
  `claude://code/new?q=<prompt>&folder=<path>` (it also reads `prompt`; `folder` and `file` can
  repeat). It cuts the prompt at 30,000 characters and refuses one starting with `/`. A plain
  chat is `claude://claude.ai/new?q=…`. Read from the installed app's link handler.
- **Codex's app** opens a new thread from `codex://new?prompt=<prompt>&path=<folder>` (or
  `codex://threads/new?…`), with the prompt in its composer and the folder as its workspace.
- Neither sends the prompt: it waits in the composer, which is what Continue on… wants.

## 2026-12-12: Claude Code's sign-in, run by pockagent (8.16b)

- **`claude auth login --claudeai` works without a terminal** (Claude Code 2.1.311). Its output
  says "Opening browser to sign in…" and "If the browser didn't open, visit: <url>" (a terminal
  link, which `signInUrl` unwraps), waits for the browser on a local port, prints "Login
  successful." and exits 0, or "Login failed: …" on stderr and exits 1. It reads a pasted code on
  stdin and stops waiting when stdin closes, so `signIn` keeps stdin open.
- **`CLAUDE_CONFIG_DIR` picks the login.** The keychain entry is named from the folder, so each
  folder is signed in on its own. `claude auth status --json` has `email` (and `orgName`), which
  Settings now shows, and which tells two logins on one account apart.

## 2026-12-09: prices for long prompts (7.23)

- **models.dev and OpenRouter list a second price for a long prompt,** which pockagent ignored.
  models.dev: `cost.tiers`, each the usual price fields plus `tier: { type: 'context', size }`
  (1,113 tiers in today's file, all `context`, some models with two), and
  the older `context_over_200k`, named for 200K whatever the size (GPT-6's says 200K, its tier
  272K), so tiers win. OpenRouter: `pricing.overrides`, each with `min_prompt_tokens` and the
  usual price fields (82 models today). Both are read into `ModelPrice.tiers`, and `costOf` prices
  each call by its prompt. models.dev's cache version went to 5, so the tiers arrive at launch.

## 2026-12-09: stopping a transcription (7.22)

- **`transcribe` takes an `abortSignal`,** which the AI SDK hands the model (`doGenerate`'s
  `abortSignal`): `@ai-sdk/openai` passes it to `fetch`, and our `MacTranscription` to the helper,
  which is killed. Removing an audio chip now aborts it.
- **OpenAI takes a streamed upload.** To tell when the audio has all gone, the transcription's
  `fetch` (`watchUpload`, given through `createOpenAI({ fetch })`) sends the multipart body as a
  stream, so Node sends it chunked. `gpt-transcribe` transcribed it as before: checked live with
  three 8-second clips (under $0.002).

## 2026-12-09: Phase 7 checkpoint review (7.8, 7.9, 7.18)

Read against the installed SDKs (`@ai-sdk/anthropic` 4.0.95, `@openrouter/ai-sdk-provider`
3.1.0, `@ai-sdk/google` 4.0.110), Anthropic's and OpenRouter's docs and models.dev. Nothing was
sent: request bodies were checked with a fake `fetch`.

- **Opus 4.7 and 4.8 don't think at Default.** 7.18 read "thinks unless told not to" from the AI
  SDK's `display` default (`omitted` from Opus 4.7), but that's only whether you see the thought.
  Anthropic's docs: leaving `thinking` out runs adaptive thinking on Sonnet 5, Opus 5, Haiku 5.5
  and later, and no thinking on Opus 4.7 and 4.8. So 7.18 turned thinking on at Default for those
  two, on a key and through OpenRouter. `thinksByDefault` is now the Claude 5 models.
- **OpenRouter gives every tool result the tool message's cache mark.** The AI SDK keeps a step's
  tool results in one message; `@openrouter/ai-sdk-provider` sends each as a `tool` message of its
  own with the message's `cache_control`. Four tool calls in a step would make five breakpoints,
  past Anthropic's (and OpenRouter's) four. `markBreakpoints` now marks the last tool result
  itself, which `@ai-sdk/anthropic` did anyway. Latent: nothing calls tools until Phase 9.
- **`session_id` is right**: OpenRouter's docs take it as a top-level body field (or
  `x-session-id`), up to 256 characters, sticky for 60 minutes of quiet, and not with
  `provider.order`. The provider spreads `providerOptions.openrouter` into the body, so it arrives.
- **Long-prompt prices are wider than 7.9 found** (ROADMAP 7.23): models.dev has `cost.tiers` for
  Haiku 5.5 on a key (5× past 100K), OpenAI's GPT-5.4 and later and GPT-6 (about 2× past 272K) and
  Gemini 3.1 Pro (2× past 200K). A key returns no billed cost, so spending limits run low there.
- Gemini's "free tier doesn't include this model" now says to add the key again after turning on
  billing, since the model stays hidden until then (7.8's `refusedModels`).

## 2026-12-09: showing every provider's thinking (7.18)

Tried on Haiku 5.5, Sonnet 5.5 and Haiku 4.5 (Anthropic key), gpt-6-luna, Gemini 3.5 Flash (free
tier) and Haiku 5.5 through OpenRouter, at Default and at a level. $0.0021 paid in all.

- **The AI SDK asks for thinking only with a level.** `@ai-sdk/anthropic` 4.0.95 sends
  `thinking: { type: 'adaptive', display: 'summarized' }` for a level on an adaptive model, and
  nothing at Default. `@ai-sdk/openai` 4.0.107 sends `reasoning.summary: 'detailed'` only with an
  effort above none. `@ai-sdk/google` 4.0.110 never sends `includeThoughts`. Chat replies now ask
  at Default too (`showThinking`).
- **Claude from Opus 4.7 on thinks at Default and hides it**: Haiku 5.5 spent 29 thinking tokens
  and sent an empty thought. (Wrong for Opus 4.7 and 4.8, which hide it but don't think unless
  asked: see the checkpoint review above.) Sonnet 5.5 chose not to think on the same question; Haiku 4.5
  doesn't think unless asked.
- **OpenRouter** sends Claude's thought empty at Default too. `reasoning: { enabled: true }` with
  no effort leaves the thinking to Claude, and OpenRouter then asks for `display: 'summarized'`
  itself; at a level it already does.
- **OpenAI's and Gemini's summaries are best effort**: asked the same way, gpt-6-luna summarised
  1 of 3 Default replies, and Gemini 3.5 Flash 1 of 2 at Default and 0 of 2 at Low. Gemini's raw
  stream marks a thought as `thought: true` on a text part, which the SDK turns into reasoning.

## 2026-12-09: prompt caching for Claude through OpenRouter (7.9)

Tried on `anthropic/claude-haiku-5.5` through OpenRouter, $0.0016 in all.

- **`@openrouter/ai-sdk-provider` 3.1.0 reads Anthropic's cache marks**: `providerOptions` of
  `anthropic: { cacheControl }` (or `openrouter: { cacheControl }`) on a message becomes
  `cache_control` on its last text block, TTL and all. So the middleware Anthropic keys already
  had works unchanged. `cacheBreakpoints` can now be a test of the model ID, true for
  `anthropic/…`.
- **OpenRouter caches Claude on whichever host serves it** (five for Haiku 5.5), and only keeps a
  chat on one host after it has seen a read from the cache, unless the request has a
  `session_id`. Each OpenRouter reply now sends the chat's id as one. Every call in the trial went
  to Claude Platform on AWS, with or without it.
- **Its usage has reads and writes, not their TTL**: `prompt_tokens_details.cached_tokens` and
  `cache_write_tokens`, with `prompt_tokens` counting both. The billed cost (and `/generation`'s
  `cache_discount`) showed a 1-hour write at 2× input and a 5-minute one at 1.25×, as on a key.
- **Its model list prices the 1-hour write** (`input_cache_write_1h`), now read into
  `ModelPrice.cacheWriteHour`. It also lists **a second price for long prompts**
  (`pricing.overrides`, five times as much past 100K tokens on Haiku 5.5), which we don't read yet
  (ROADMAP 7.23).
- **The cache follows the tokens**: a new chat that started with the same 1,881 tokens read the
  first chat's cache.
- The inspector didn't keep what OpenRouter billed (the recorder dropped `providerMetadata`), so
  it priced calls itself. Fixed.

## 2026-12-09: Gemini and OpenRouter with real keys (7.8)

Tried with a Gemini free-tier key and OpenRouter's `:free` models.

- **Gemini retired its 2.5 models for new keys**, but still lists them: a call says "no longer
  available to new users" (a 404). pockagent now hides a model once its provider says the key
  can't use it (`keyCantUse`, `AppState.refusedModels`).
- **Gemini's free tier speaks of quota, not credit**: "You exceeded your current quota", with a
  `generate_content_free_tier_…` metric and a `limit`. A limit of 0 means the free tier doesn't
  include the model (Omni, Gemini's video model); anything else is a limit to wait out. It used to
  read as "out of credit" (`core/ai/errors.ts`).
- **Gemini's list has Nano Banana (images), Omni (video), Transcribe and `-customtools`** among its
  `generateContent` models, and keeps a `-preview` after its release. The filter leaves them out.
- **OpenRouter's model list says how each model thinks**: `reasoning: { mandatory,
supported_efforts, default_effort }`. 158 of 376 thinking models can't stop, and refuse Off
  ("Reasoning is mandatory for this endpoint and cannot be disabled"), which broke their titles.
  Efforts now include `max` and `minimal`. Each model's levels come from there now, and Max is
  sent as `max` rather than `xhigh`.
- **A model that has to think spends a short reply's tokens thinking**: a title's 30 went 28 on
  thinking, cut off with no text. Side jobs on such a model get room for it (`roomFor`).
- **OpenRouter's names moved on**: GPT-6 is Astra, Sol, Terra and Luna, and Gemini 4 is Argon,
  Carbon, Neon and Hydrogen, so the short list's rules picked a `-customtools` variant and a
  year-old mini. Updated.
- **`provider.require_parameters`** now goes with every OpenRouter request that has a schema, so
  only hosts that take one answer. A free model's host (Google AI Studio, for Gemma) was rate
  limited all afternoon, which a busy `:free` model does.

## 2026-12-09: transcription on your Mac (7.7)

- **SpeechAnalyzer runs from a plain command-line program** (macOS 27.2): no app bundle and no
  Speech Recognition permission prompt, unlike the older `SFSpeechRecognizer`. A
  `SpeechTranscriber(locale:preset: .transcription)` module in a `SpeechAnalyzer`, fed with
  `analyzeSequence(from: AVAudioFile)`, gives results with each one's `range` in the audio, so
  segments have times.
- **It reads only files** (`AVAudioFile`), and only what Core Audio reads: MP3, M4A, WAV, AAC and
  FLAC, not Ogg or WebM.
- **45 languages**, each its own model. `SpeechTranscriber.installedLocales` had the English ones
  here; others come through `AssetInventory.assetInstallationRequest(supporting:)` and
  `downloadAndInstall()`. German took about 8 seconds, once.
- 9 s of English speech took 0.3 s; the same German clip as English came out as nonsense, then
  right once the language was German.

## 2026-12-09: Apple Intelligence through a Swift helper (7.13)

Tried on macOS 27.2 (Xcode's SDK, Swift 6), on the on-device model.

- **The Foundation Models framework answers from a plain command-line program**: no app bundle,
  entitlement or permission. `SystemLanguageModel.default.contextSize` says **8,192** tokens here
  (4K at launch on macOS 26). The first words of a short reply came in about 1.5 s, streamed.
- **A transcript carries the chat**: `LanguageModelSession(model:transcript:)` with
  `.instructions`, `.prompt` and `.response` entries, and the model answers the next prompt with
  the earlier turns in view.
- **`GenerationSchema` is `Codable`, and decodes a plain JSON Schema** (properties, required,
  arrays, descriptions), so a reply shape goes straight to guided generation. The JSON comes back
  whole at the end (`GeneratedContent.jsonString`).
- **`tokenCount(for:)`** (macOS 26.4) counts a transcript, a prompt or a schema, so usage is real.
- **macOS 27 throws `LanguageModelError`**, a new error type for every model the framework runs,
  instead of `LanguageModelSession.GenerationError`: a chat over the window came back as
  `.contextSizeExceeded`, which the helper missed until it handled both. A long run of one
  repeated word was stopped as a guardrail violation instead.
- `maximumResponseTokens` ends a reply without saying so, so a reply that reaches it is marked
  cut off.
- The Shortcuts route (6.21, `shortcuts run "Ask pockagent"`) is gone.

## 2026-12-09: LM Studio's window (7.11)

- **LM Studio 0.4's REST API can load a model with a window**: `POST /api/v1/models/load` with
  `model` and `context_length`, answering with an `instance_id` that `POST /api/v1/models/unload`
  takes. It takes no `ttl` ("Unrecognized key(s) in object: 'ttl'"), unlike its on-demand loads
  (an hour) and `lms load --ttl`, so pockagent times the hour itself and unloads on quit. The
  first load of Qwen3 1.7B ever took 14 s; after that, a first reply at 32K, load and all, took
  5 s.
- A 9K-token chat on Qwen3 1.7B now fits without compacting; at the 4K pockagent assumed before,
  every message compacted.

## 2026-12-09: Ollama and LM Studio for real (7.10)

Tried on Ollama 0.40.21 (qwen3:1.7b, gemma3:4b, smollm2:360m) and LM Studio 0.4.30 (Qwen3 1.7B
and Gemma 3 4B, both MLX) on an M5 with 24 GB.

- **`ollama-ai-provider-v2` 4.1.0 can't send an image given as bytes.** It reads the AI SDK's
  `{ type: 'data', data }` and then passes the bytes on as if they were that wrapper, so
  `convertInlineFileDataToUint8Array` throws "Cannot read properties of undefined (reading
  'replace')". Given a base64 string it works, so `ollamaParams` sends images that way.
- **It sends the longest reply as `max_output_tokens`**, which Ollama's `/api/chat` ignores (it
  takes `options.num_predict`). With no limit, Ollama never ends a reply: SmolLM2 looped past
  36,000 characters after a compaction. `ollamaParams` now sends `num_predict`: the call's
  longest reply (titles, summaries), else the share of the window kept for the reply.
- **`/api/tags` now carries `capabilities` and `context_length`** for each model, so `/api/show`
  per model could go. Left as it is: older Ollamas don't send them.
- **LM Studio 0.4 has its own REST API** (`/api/v1/models`, beside the older `/api/v0`). Its list
  says which models read images and which think (`capabilities.reasoning.allowed_options`), and
  each loaded copy's window. pockagent lists from it, and falls back to `/v1/models` on an older
  LM Studio. A model it loads on demand now gets an 8K window, not 4K.
- **LM Studio's thinking comes in `reasoning_content`**, which `@ai-sdk/openai` doesn't read: the
  model thought for seconds before answering and nothing showed. LM Studio now goes through
  `@ai-sdk/openai-compatible` 3.0.83 (the version on the same `@ai-sdk/provider` 4.0.35), which
  reads it and sends the level as `reasoning_effort`. LM Studio takes `none` as off and anything
  else as on.
- **Opening LM Studio doesn't turn its server on**, so Start opened the app and timed out. Its
  CLI does: `lms server start` starts LM Studio in the background if needed, with the server on,
  in about 3 seconds. Start runs it first.

## 2026-12-09: Claude Code's thinking in the reply (7.14)

Run on a Pro plan (Claude Code 2.1.311, Agent SDK 0.3.317), each of its 13 models once on a short
maths question, then Haiku 5.5 and Sonnet 5.5 five times each with and without a summary.

- **Claude Code sends thinking empty unless asked.** Each thinking block arrives with its
  signature and no text. The Agent SDK's `thinking: { type: 'adaptive', display: 'summarized' }`
  brings it back on every model: the 4.x models (Haiku 4.5, Sonnet 4.6) send their full thinking
  in many pieces, the 5.x ones a short summary in one burst just before the text. Haiku 4.5 has no
  adaptive thinking but took the setting. The `fable` alias chose not to think on the question.
- **The summary delays the first words** while it's written: Haiku 5.5 went from 1.4 s to 2.1 s
  (median of five). Sonnet 5.5 didn't think in any of its ten runs, so it had nothing to wait
  for. Chat replies ask for the summary; titles, summaries and recaps don't. Every provider's
  reply now shows "Thinking…" from `reasoning-start`, before the text of a thought arrives.
- **`modelUsage[model].thinkingTokens`** (now in the SDK's types) gives the thinking share of the
  output, which a Claude Code reply's usage now carries.
- The AI SDK's Anthropic provider sends `display: 'summarized'` only with a level, so at Default
  the API decides (follow-up 7.18). See concepts/reasoning.md#claude-codes-thinking.

## 2026-12-09: a recap in the right voice (7.15)

- **A model asked to step outside a conversation slips into its role in it.** The recap prompt
  said "Write to them directly ("You were…")" and nothing about who the model was. On three made-up
  chats (two English, one French; 6 runs each) Haiku 5.5 spoke as the assistant ("I was about to
  write the rsync script", "Nous avions…") in 14 of 18 recaps on an Anthropic key and 15 of 18
  through Claude Code. `recap.md` now says the model took no part and calls the sides "you" and
  "the assistant": 0 of 36. See concepts/prompts.md.

## 2026-12-08: the transcript note on one-off calls (6.40)

- **Claude Code's one-off calls do their job under our chat note.** Every run's system prompt ends
  "Continue it naturally and reply to the last <user> turn", titles and summaries too. Haiku 5.5
  at Low (20 runs, this note and a neutral "Reply to the last <user> turn"): titles, summaries,
  recaps, image descriptions and an Event reply shape's JSON came back right under both. The
  note is unchanged (core/ai/harness/claude-code/model.ts). The recap sometimes says "for me" as
  the assistant, under both notes (follow-up 7.15). See concepts/harnesses.md.

## 2026-12-08: Off for Claude Code (6.39)

Run against the real CLI (Claude Code 2.1.311, Agent SDK 0.3.317) on a Pro plan, each of its 13
models three times at High.

- **`CLAUDE_CODE_DISABLE_THINKING=1` stops only the older models** (Haiku 4.5, Sonnet 4.6, Opus
  4.6 to 4.8). Sonnet 5 and Opus 5 think a little less, and the 5.5 and Fable models carry on.
- **The Agent SDK's `thinking: { type: 'disabled' }`** (the CLI's `--thinking=disabled`) also
  stops Sonnet 5 and Opus 5. The 5.5 and Fable models still think. None refuses either.
- **`supportedModels()` says which models can stop,** as `supportsThinkingOff`, missing from
  `sdk.d.ts` (like `getSettings`), and it matched every run. Off is now offered on those and
  sent through the SDK option (core/ai/harness/claude-code). See
  concepts/reasoning.md#turning-claude-codes-thinking-off.
- **Haiku 4.5 thinks by default in Claude Code** (140 thinking tokens on the test question),
  although it has no effort levels.
- The SDK's result now reports `thinkingTokens` per model in `modelUsage`.

## 2026-12-08: titles from the cheapest small model (6.38)

- **The cheapest small OpenAI model thinks unless told not to.** Titles moved from gpt-5.4-mini
  ($0.75/$4.50 a million tokens), which doesn't think by default, to gpt-5-nano ($0.05/$0.40),
  which thinks at Medium and can't turn thinking off. Thinking counts against `maxOutputTokens`,
  and a title gets 30, so side jobs (titles, summaries, recaps, image descriptions) now send
  `reasoning: 'none'`. `@ai-sdk/openai` 4.0.107's model catalogue lists gpt-5.0 models as taking
  `minimal` to `high` (no `none`), so it sends `minimal`; GPT-5.1 and later take `none`. See
  concepts/reasoning.md#side-jobs-think-as-little-as-they-can.

## 2026-12-08: group E experiments (Claude Code)

Run against the real CLI (Claude Code 2.1.311, Agent SDK 0.3.317) on a Pro plan.

- **Claude Code can say the effort it will use** (6.27). Nothing in its messages does: the init
  message has no `effort` on our host, and neither has the result. But the Agent SDK's
  `getSettings()` (on `Query`, missing from its types) returns `applied.effort` before the
  message goes, and the run matches it. Opus 4.6 asked for `xhigh` applies `high`, Haiku 4.5
  applies none (`null`), and with no level the 5.5 models apply `medium`. The harness now asks as
  each run starts and reports that level as sent (core/ai/harness/claude-code/cli.ts). See
  concepts/reasoning.md.
- **Claude Code refuses a chat too long for its model before sending it** (6.14). Haiku 4.5 (200K)
  sent one message of about 250K tokens fails in about a second with "Prompt is too long · the
  request is ~389271 tokens (limit 200000) … A single-exchange conversation cannot be compacted".
  `classifyError` reads it as too long, so the error box and compaction work as for an API key.
- **Claude Code caches for an hour, but our transcript never hit it** (6.19). The CLI marks the end
  of its message with the 1-hour cache. Our `<history>` block ended with `</history>` and then the
  latest message, all as one text block, so no run started with the last one's message and each
  wrote the whole chat again (0 read on every turn). The transcript is now a block per turn and
  only grows at the end, and from turn 2 about 85% is read back (core/ai/harness/claude-code/
  model.ts). See concepts/prompt-caching.md#claude-code.
- **The 1-hour cache, and what it costs** (6.16, 6.17). `@ai-sdk/anthropic` takes
  `cacheControl: { type: 'ephemeral', ttl: '1h' }` and passes Anthropic's split of writes by TTL
  (`cache_creation`) only in the raw usage, so `fromProviderUsage` reads it there. models.dev's
  `cache_write` is the 5-minute price; the hour's is twice input. On a 10K-token Haiku 5.5 chat a
  reply after a 6-minute pause cost $0.00255 on the 5-minute cache, $0.00214 on the hour, and
  $0.00152 with a `max_tokens: 0` keep-alive (refused with `stream: true`). The cache now lasts
  an hour by default. Automatic caching (top-level `cache_control`) matched our breakpoints on a
  growing chat but alone read nothing after an edit; we kept ours.
- **Anthropic's cache diagnostics work through `@ai-sdk/anthropic` 4.0.95** (6.15), which has no
  option for them, by a `fetch` that adds `diagnostics.previous_message_id` and the
  `cache-diagnosis-2026-04-07` beta header, and reads `diagnostics` from the response or the
  stream's `message_start` (core/ai/cache-diagnosis.ts). The provider's API version (2023-06-01)
  takes it with the beta header. Anthropic's docs now call the feature stable, without the header,
  on API version 2026-10-21. A changed effort (Low to High) on Haiku 5.5 still read the whole
  chat from the cache, which the docs say it shouldn't.
- **Each Claude Code run made a Haiku call of its own,** about 1,200 tokens in, listed in the
  result's `modelUsage`. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` stops it, and chat runs now
  set it. It also stops the CLI fetching its model catalogue, which changes `supportedModels()`
  (a newer model went missing), so listing models leaves it unset.

## 2026-12-08: group D (PDF text, transcription records, spending, image descriptions)

- **The AI SDK has no middleware for transcription models**, only for language models
  (`wrapLanguageModel`). To record a transcription for the inspector,
  `RequestRecorder.wrapTranscription` wraps the model's `doGenerate` by hand (core/ai/recorder.ts).
- **`transcribe()` works out the audio's type from its bytes**, not the file name, and says
  `audio/wav` when the bytes don't tell it. So the inspector shows the type the SDK sent, which can
  differ from the file's extension.
- **A model that sees can stand in for one that can't** (6.29): an image is described once by a
  small vision model with `generateText` and a file part, and text-only models get the description
  (core/ai/context/describe-image.ts). The describer is picked from what's connected
  (`pickDescriber`); at review its last resort became the cheapest model that sees, not the first
  one listed.
- **Continue goes to the model that wrote the reply** and, since review, is built for it too: a
  rerun on a model that sees gets the images, where it used to get what the chat's model takes
  (core/chats/chat-runner.ts). See concepts/streaming.md.

## 2026-12-08: strict structured output, found at review

- **`@ai-sdk/openai` (4.0.107) and `@openrouter/ai-sdk-provider` (3.1.0) ask for strict
  structured output by default** (`strictJsonSchema`, `structuredOutputs.strict`). OpenAI's strict
  mode refuses a schema with an optional field or without `additionalProperties: false`, so a
  hand-written schema would fail the whole request. A middleware in each provider file sends such
  a schema non-strict (`strictWhenItCan`). OpenRouter's is a model setting, not a call option, but
  its provider spreads `providerOptions.openrouter` over the request body, so the middleware
  replaces `response_format` there.
- **OpenRouter's model list says which models take a schema** (`supported_parameters` has
  `structured_outputs`). A host without it ignores the schema rather than refusing it, so those
  models are asked for it in words, like Claude Code.

## 2026-12-08: Apple Intelligence through Shortcuts

- **`shortcuts run` takes and gives files**, not stdin and stdout: `--input-path`, `--output-path`
  and `--output-type public.plain-text`. A shortcut's output is what its "Stop and Output" gives.
  So a reply comes all at once. macOS 27.2 here has the CLI and `FoundationModels.framework`.
- The shortcut's "Use Model" action is how Apple's on-device model (and Private Cloud Compute) is
  reached without Swift. Its error wording on stderr is guessed until it's tried.

## 2026-12-08: structured output

- **First use of the AI SDK's `output` option**: `streamText({ output: Output.object({ schema:
jsonSchema(schema), name }) })`. The provider gets the schema as `responseFormat`, and the JSON
  still streams as `text-delta` parts, so a structured reply is saved as text like any other.
  `jsonSchema()` without a `validate` function checks nothing, so pockagent checks the finished
  reply itself (`fitsSchema`).
- **Anthropic** uses its native structured outputs where the model has them (`output_config`)
  and a JSON tool otherwise; **Ollama** takes it as `format`. Our **Claude Code** harness has no way
  to pass one, so its definition says `holdsToSchema: false` and the schema is asked for in words.

## 2026-12-08: local models

- **Ollama's OpenAI-style endpoint can't set the window** (`num_ctx`), so Ollama goes through its
  own API with `ollama-ai-provider-v2` 4.1.0, the community AI SDK provider (it resolves to the
  same `@ai-sdk/provider` 4.0.35 as the rest). It takes `providerOptions.ollama.options.num_ctx`
  and `think`. It maps the AI SDK's `reasoning` to `think` itself, but sends `think: false` when
  there's no level, which turns off a model that thinks by default, so Default sends `true`.
- **LM Studio** speaks OpenAI's Chat Completions, so it uses `@ai-sdk/openai`'s `.chat()` with its
  address as `baseURL` and any key. Its own `/api/v0/models` says which models read images and the
  window a loaded one has; an older LM Studio without it falls back to `/v1/models`.
- Neither is tested against the real app yet.

## 2026-12-08: Gemini and OpenRouter

- **`@ai-sdk/google` is pinned to 4.0.110.** Its newest, 4.0.133, is built on
  `@ai-sdk/provider` 4.0.40, which adds a `ping` stream part the `ai` 7.0.161 we use doesn't know,
  so its models don't type-check as ours. 4.0.110 is built on the same 4.0.35 as the rest. Move it
  up with `ai` and the other providers together.
- **`@openrouter/ai-sdk-provider` ignores the AI SDK's `reasoning` option.** It takes OpenRouter's
  own `reasoning: { effort }` from `providerOptions.openrouter` instead, so a middleware moves the
  level there. Its usage accounting (`usage: { include: true }`) puts each call's cost in
  `providerMetadata.openrouter.usage.cost`, which we save as `TokenUsage.billed`.
- **Gemini's model list has no dates,** and sends a bad key as a 400 ("API key not valid"), not a 401. Its too-long error says the input "exceeds the maximum number of tokens allowed".
  OpenRouter sends running out of credit as a 402. `classifyError` knows all three. Untested
  against the real APIs so far.

## 2026-12-08: thinking levels

- **First use of the AI SDK's `reasoning` option** in chats: each chat saves a level and sends it.
  The SDK puts it into Anthropic's `output_config.effort` (adaptive thinking) or
  `thinking.budget_tokens` (older models), and OpenAI's `reasoning.effort`. A level a model
  doesn't take is stepped to the nearest one below, with a warning. See
  [concepts/reasoning.md](concepts/reasoning.md).
- **AI SDK v7 leaves the request body out of `streamText`'s results** unless it's given
  `include: { requestBody: true }`. The agent loop asks for it, to read back the thinking level
  the provider was actually sent from the `start-step` part. The recorder didn't need it: as
  middleware it sees the provider's result directly.
- **Claude Code takes a thinking level as `effort`** (the Agent SDK's `Options.effort`, the CLI's
  `--effort`): low, medium, high, xhigh or max, with no off. `supportedModels()` says which models
  take it (`supportsEffort`) and which levels (`supportedEffortLevels`), so those set the
  model's capabilities rather than models.dev.

## 2026-12-07: transcription

- **First use of the AI SDK's `transcribe`** and `TranscriptionModelV4`, a model type of its own
  next to chat models. `@ai-sdk/openai`'s `.transcription(id)` makes one. Audio you attach is
  transcribed with it, and the chat model gets the text. See
  [concepts/transcription.md](concepts/transcription.md).
- **OpenAI's `gpt-transcribe`,** not `gpt-4o-mini-transcribe`: OpenAI's speech-to-text guide says
  `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` and `gpt-4o-transcribe-diarize` shut
  down on 26 February 2027. `gpt-transcribe` is $0.0045 a minute, and its responses don't say how
  long the audio was (the SDK lists `duration: false` for it), so the UI reads the length from
  the file. Files go up to 25 MB.
- **models.dev doesn't list transcription models,** so the price lives in `shared/audio.ts`.
  `ModelPrice` gained `audioMinute` and `TokenUsage` gained `audioSeconds`, and `costOf` adds
  them.

## 2026-12-06: PDFs

- **Providers read PDFs as text plus page images.** Anthropic turns each page into its text and
  an image, about 1,500 to 3,000 tokens a page, and takes at most 100 pages a request (600 on its
  1M-context models). OpenAI takes PDFs as files on models that read images. Both get them from
  the AI SDK as a `file` part with `mediaType: 'application/pdf'`. Claude Code takes Anthropic's
  `document` block. See [concepts/context.md](concepts/context.md#pdfs).
- **models.dev lists `pdf` in a model's input modalities,** but not for every model that takes
  PDFs: GPT-5, GPT-5.1 and others list only images. `ProviderRegistry` counts a model as reading
  PDFs when models.dev says so, or when its provider takes them and the model reads images. The
  catalogue cache went to version 4 to pick up the new field.
- **New dependency: `unpdf`,** a build of PDF.js for Node, to read the text of PDFs sent to
  models that can't read them. It takes over the buffer it's handed (leaves it empty), so
  `readPdf` passes a copy.

## 2026-12-06: telling the model it has no tools

- **A model used to tools acts as if it has them.** Sonnet 5.5 through Claude Code offered to run
  a check, then wrote `<invoke name="Bash">` tool-call markup into its reply as plain text. Claude
  Code runs with `tools: []`, so nothing ran, and nothing in the request said it couldn't. A chat
  with no tools now gets `core/ai/prompts/no-tools.md` at the start of its system prompt. See
  [concepts/prompts.md](concepts/prompts.md).

## 2026-12-06: replaying a request

- **First use of the AI SDK's `reasoning` option.** Replay can set it: `'provider-default'`,
  `'none'`, `'minimal'` up to `'max'`. `@ai-sdk/anthropic` 4.0.95 turns it into adaptive thinking
  with an `effort` on newer models and a token budget on older ones. On a model that can't turn
  thinking off, `'none'` becomes `between_tools` thinking or effort `'low'`, with a warning in
  the stream's first part. `@ai-sdk/openai` turns it into `reasoning.effort`. Replies still leave
  it to the provider. See [concepts/requests.md](concepts/requests.md#replaying-one).

## 2026-12-06: counting tokens

- **Both API providers can count a request for free.** Anthropic's `POST /v1/messages/count_tokens`
  takes `model`, `messages`, `system`, `tools`, `tool_choice`, `thinking` and `output_config`,
  and refuses `max_tokens` and `stream`. OpenAI's `POST /v1/responses/input_tokens` takes the
  Responses API's `model`, `input`, `instructions`, `tools` and a few more. Both answer
  `{ input_tokens }`. Anthropic says its count can differ from the real request by a few tokens.
- **The AI SDK has no counting call.** `@ai-sdk/anthropic` 4.0.95 and `@ai-sdk/openai` 4.0.107
  don't expose one, but both take a `fetch` option. `core/ai/count-tokens.ts` gives the provider a
  fetch that catches the reply's request, then sends its body to the counting endpoint. Each
  provider definition's `tokenCounter` says where that is and which fields it takes. `openai(id)`
  sends replies to the Responses API, so that's the endpoint to count with.
- **Claude Code's counts aren't the chat's size.** Each reply's `contextTokens` includes the
  harness's own prompt and wrapping, so the chat's size starts from the provider's count only
  for API providers (`ProviderRegistry.counting`).

## 2026-12-05: prompt caching

- **Anthropic cache breakpoints.** Replies to Anthropic models mark the end of the system prompt
  and of the latest message with `cache_control: { type: 'ephemeral', ttl: '5m' }`, so each turn
  reads the chat so far from the cache. It's middleware outside the recorder
  (`core/ai/prompt-caching.ts`), on for providers with `cacheBreakpoints`. See
  [concepts/prompt-caching.md](concepts/prompt-caching.md).
- **How the AI SDK says it.** `providerOptions.anthropic.cacheControl` on a message, which
  `@ai-sdk/anthropic` puts on the message's last block. `streamText`'s `instructions` can be a
  string or a system message with its own `providerOptions`; a string becomes a system message in
  the prompt, which middleware can mark. `@ai-sdk/anthropic` also takes a top-level `cacheControl`
  provider option for Anthropic's automatic caching, which we don't use: two breakpoints we place
  ourselves are easier to see and explain.
- **The minimum is lower than the roadmap said.** Anthropic's newest models (Fable 5.1, Opus 5.5,
  Sonnet 5.5, Haiku 5.5, Opus 5) cache from 512 tokens; older ones need 1,024 to 4,096. Reads cost
  0.1× input, 0.05× on Opus 5.5 and Sonnet 5.5, and 0.025× on Fable 5.1.
- **Usage already counted it right.** `@ai-sdk/anthropic` adds `cache_read_input_tokens` and
  `cache_creation_input_tokens` into `inputTokens.total`, which is what `costOf` expects. The
  inspector now shows tokens in, the cache's reads and writes, and tokens out on each request.

## 2026-12-05: Phase 3 review

- **`streamText` keeps no request body unless asked.** A model returns `request.body` from
  `doStream`, but `streamText` only keeps it in its results with `include: { requestBody: true }`,
  since it can be large. Middleware sees it either way, which is how the recorder gets it.
- **Claude Code reports a body now.** `ClaudeCodeModel` returns what it hands the CLI (the system
  prompt and the one message with the history wrapped inside) as `request.body`, so the
  inspector's Wire tab shows it. See [concepts/harnesses.md](concepts/harnesses.md).
- **A stream that fails partway cancels the middleware's stream with the error as its reason.** The
  recorder used to call every cancel "Stopped."; it now keeps the error, and only an abort is a stop.
- **Usage per step.** The agent loop sends a `step-usage` event as each model call finishes, and
  each reply saves its last call's input as `contextTokens`. See
  [concepts/tokens-and-cost.md](concepts/tokens-and-cost.md#what-we-record).

## 2026-12-05: recording requests

- **Middleware sees every call.** `wrapLanguageModel` from the AI SDK wraps a model with
  `wrapStream` and `wrapGenerate`, which get the call options on the way in and the stream on the
  way out. `RequestRecorder` (`core/ai/recorder.ts`) uses it to record each request. Provider
  definitions now return `LanguageModelV4`, the spec `wrapLanguageModel` takes, rather than the
  looser `LanguageModel`. See [concepts/requests.md](concepts/requests.md).
- **A stream result can carry the body sent over the wire.** `doStream` and `doGenerate` return
  `request.body` alongside the stream, in the provider's own format. The recorder keeps it next to
  the AI SDK's call options, so you can see both what we asked for and what the provider was sent.

## 2026-12-05: tokens and cost on screen

- **Claude Code says what a run would have cost at API prices** (`total_cost_usd` on its result).
  The harness passes it on in the finish part's `providerMetadata` (`{ plan: { apiCost } }`),
  which the AI SDK hands through untouched, and the agent loop saves it as `TokenUsage.apiCost`.
  It shows as a hover note on Claude Code replies, never in a total.
- **Each reply shows its cost, and the header the chat's total.** See
  [concepts/tokens-and-cost.md](concepts/tokens-and-cost.md#what-we-record).

## 2026-12-05: usage, prices and estimates

- **The AI SDK reports cache writes as well as reads.** `inputTokenDetails.cacheWriteTokens` is
  now saved as `TokenUsage.cacheWriteTokens`, next to `cachedInputTokens`. Both are included in
  `inputTokens`, and they're priced differently, so the cost needs both. models.dev lists
  `cache_read` and `cache_write` prices, which `ModelPrice` now keeps.
- **A stopped stream reports no usage.** Providers send the count in the last stream event
  (`finish`), which a stopped or dropped reply never gets to, though the provider still charged
  for it. We estimate it instead (`estimateUsage` in `core/ai/usage.ts`) and mark it `estimated`.
  See [concepts/tokens-and-cost.md](concepts/tokens-and-cost.md#what-we-record).

## 2026-12-05: Claude Code's context limits

- **The Agent SDK says what an alias stands for.** `supportedModels()` gives each model a
  `resolvedModel`: `opus` is claude-opus-5-5, `fable` is claude-fable-5-1. We save it as
  `ModelInfo.resolvesTo` and look the model's limits up on models.dev's Anthropic list with it, so
  Claude Code chats get the warning bar and compact before a refusal. The roadmap's plan was to
  take the newest model of each family, but that would have been wrong for `fable`, which still
  meant 5.1 after 5.2 came out. See
  [concepts/models-and-providers.md](concepts/models-and-providers.md).
- **Claude Code reports its own windows,** through `getContextUsage({ detail: 'summary' })`, which
  sends nothing to the model: 1M tokens for the 5.x models and 200K for Haiku 4.5, the same as
  models.dev. It also keeps 33K free for its own autocompact on the 1M models. Ours compacts much
  earlier (90% of the room left after the longest reply), so the two don't meet.

## 2026-12-04: compaction

- **Long chats are compacted.** Before a request passes 90% of the model's room, the messages
  before your latest one are summarised by the small model and sent in their place. The summary
  is saved in the chat, and later ones fold it in (a rolling summary). See
  [concepts/compaction.md](concepts/compaction.md).
- **The summary goes in the system prompt, not in a message.** Sent as a message, it would either
  come before your first message as a user turn of its own, or need a made-up assistant turn
  after it. Providers differ on how strictly they want turns to alternate. In the system prompt,
  the conversation keeps the shape every provider accepts.
- **The provider's "too long" is the backstop for our estimate.** About four characters a token
  runs low for code, and Claude Code's models have no known limit at all. So a request refused as
  too long, before any words arrive, is compacted and tried once more. This relies on
  `classifyError` recognising the refusal, which is tested for Anthropic and OpenAI. It isn't
  tested for Claude Code.

## 2026-12-03: how full a chat is

- **The AI SDK asks Anthropic for the longest reply by default.** With no `maxOutputTokens`,
  `@ai-sdk/anthropic` sends `max_tokens` set to the model's output limit (64K for Haiku 4.5, 128K
  for newer models). The reply has to fit in the window with the input, so `roomToSend` keeps that
  much free when it works out how full a chat is. See
  [concepts/tokens-and-cost.md](concepts/tokens-and-cost.md#how-full-a-chat-is).

## 2026-12-03: context limits

- **models.dev lists each model's limits** under `limit`: `context` (the whole window), `output`
  (the longest reply) and, for OpenAI models, `input` (the most you can send, e.g. 272K of
  GPT-5.2's 400K). Image models list 0. `catalogue.ts` now keeps them as `ModelInfo.limits`.
- **The catalogue cache has a version.** A `models.json` saved before a new field existed is
  fetched again on the next start, instead of waiting up to a day.

## 2026-12-03: our own retries

- **Replies no longer use the AI SDK's retries.** `streamText` retried a 429 or 5xx twice,
  silently. `runAgent` now passes `maxRetries: 0` and retries in `callModel` instead, with the
  policy in `core/ai/retry.ts`: up to three retries, 1s, 2s and 4s apart, or as long as
  `retry-after` (or OpenAI's `retry-after-ms`) says. It sends a `retrying` event, so the UI can show
  a countdown. It only retries a call that hasn't streamed anything yet, so no text is repeated.
  See [concepts/streaming.md](concepts/streaming.md#retrying).
- **The SDK's own retries only cover the first response.** Its `maxRetries` retries the request
  until a stream starts; a connection that drops before the first word still failed with no
  retry. Our loop retries that case too.

## 2026-12-03: errors by kind

- **Providers word the same problem differently.** OpenAI's "out of credit" is a 429 with
  `code: insufficient_quota`, which looks like a rate limit unless you read the body. Its "too
  long" is a 400 with `code: context_length_exceeded`; Anthropic's is a 400 whose message starts
  "prompt is too long". `classifyError` reads the error body as well as the status. Tested against
  both providers' bodies in `errors.test.ts`.
- **Mid-stream errors are `StreamProviderError`s.** In AI SDK v7, a provider's error event (say
  Anthropic's `overloaded_error` after some text) reaches `fullStream` as a `StreamProviderError`
  with `type`, `code` and an inferred `statusCode`, so it can be sorted like an HTTP error.

## 2026-12-03: a mock provider, and the SDK's retries

- **The AI SDK wraps errors it has retried.** `streamText` retries a 429 or 5xx twice by itself
  (`maxRetries`, default 2), then throws a `RetryError` with the failures in `errors` and the last
  one in `lastError`. `describeError` only checked for `APICallError`, so a rate limit showed as
  "Failed after 3 attempts. Last error: AI_APICallError: …" instead of our sentence. It now
  unwraps `RetryError` first. Found with the mock provider's `429` scenario.
- **A mock `LanguageModelV4` for dev builds** (`core/ai/models/mock-model.ts`). It streams
  scripted replies and fails the way Anthropic does, with real status codes and error bodies.
  See [concepts/models-and-providers.md](concepts/models-and-providers.md).

## 2026-11-03: architecture overhaul

- **AI SDK v7 can run tools for us, but we run them ourselves.** A tool defined without
  `execute` makes `streamText` stop after the model asks for it and hand us the call. That's how
  `runAgent` puts approvals in the middle of the loop. See `core/ai/loop/agent-loop.ts`.
- **The SDK checks tool input before we see it.** A tool call whose input fails the schema
  arrives with `invalid: true`, followed by a `tool-error` part, and the SDK puts the error result
  in the response messages itself. Our first loop sent a second result for the same call. Now
  invalid calls are left to the SDK, and the loop still goes round again so the model can retry.
  Covered by `agent-loop.test.ts`.
- **One `reasoning` option for every provider.** v7 has `reasoning: 'none' | 'minimal' | ... |
'max'` on every call and translates it per provider. `AgentRun.reasoning` passes it through.
  Nothing sets it yet. See [concepts/reasoning.md](concepts/reasoning.md).
- **Anthropic's signed thinking.** While tools are in play, thinking blocks have to go back
  exactly as sent. `runAgent` keeps the provider's own response messages for the rest of the run,
  and `buildContext` drops old thinking between turns.
- **models.dev has capabilities.** Besides prices, it lists `reasoning`, `tool_call` and input
  modalities per model. We store them as `ModelInfo.capabilities`.
- **Electron 45 deprecates `safeStorage.decryptString`** in favour of `decryptStringAsync`.
  `main/keys.ts` uses the async calls now, and re-encrypts a key when Electron says to
  (`shouldReEncrypt`). That made `SecretStore` async, and with it `ProviderRegistry.list`,
  `models`, `defaultModel` and `languageModel`.

## 2026-11 (v1): first release

- **AI SDK v7** renamed `system` to `instructions` and moved providers to the `LanguageModelV4`
  spec. `ClaudeCodeModel` implements V4 by hand.
- **Claude Agent SDK.** `query()` runs the installed `claude` CLI. We pass `tools: []`,
  `mcpServers: {}`, `settingSources: []` and `skills: []` for plain chat, and read the plan's models
  with `supportedModels()`. We use your installed `claude`, not the roughly 300 MB copy bundled
  with the SDK.
- **Anthropic's terms** say third-party apps shouldn't offer Claude.ai sign-in without approval.
  Claude Code chat stays personal-use until that's checked (DECISIONS.md).
