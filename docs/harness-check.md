# Keeping up with the harnesses

Claude Code, the Claude Agent SDK, Codex and the AI SDK each ship every week or two, and pockagent
leans on how they behave: the CLIs' flags and output, the app-server protocol, the SDKs' types and
messages. Two checks keep up with them (12.6):

- **The weekly check.** A Claude Code routine reads their release notes every Monday and opens
  one issue when something touches us. It follows this file, so to change what it does, change
  this file.
- **The check before an upgrade.** `pnpm harness:check` drives the Claude Code and Codex you
  have installed against fake model servers. It sends nothing, costs nothing and asks for nothing.

Each issue ends as an entry in `docs/CHANGELOG-AI.md`, a task in `docs/ROADMAP.md`, or closed as
not touching us after all.

## The weekly check (for the routine)

You're a cloud agent with this repo checked out at `main`. Work through these steps and change no
files: the only thing you leave behind is one GitHub issue, or nothing.

1. **Find what's new.** For each package below, find the versions published in the last 7 days
   with `npm view <package> time --json`. Also note where `package.json` is behind the latest
   version.
   - Claude Code: `@anthropic-ai/claude-code`. Release notes:
     https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md
   - Claude Agent SDK: `@anthropic-ai/claude-agent-sdk`. Release notes:
     https://raw.githubusercontent.com/anthropics/claude-agent-sdk-typescript/main/CHANGELOG.md
   - Codex: `@openai/codex`. Release notes: one page per version, read with WebFetch:
     `https://github.com/openai/codex/releases/tag/rust-v<version>`. Skip the alphas.
   - AI SDK: `ai`, `@ai-sdk/provider`, `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google`,
     `@ai-sdk/xai` and `@ai-sdk/openai-compatible`. Release notes: each package's changelog,
     `https://raw.githubusercontent.com/vercel/ai/main/packages/<folder>/CHANGELOG.md` (`ai` is
     in `packages/ai`, `@ai-sdk/openai` in `packages/openai`, and so on).

   **Reaching them from the cloud:** `gh` and `api.github.com` only reach this repository, and
   `curl` on github.com pages is refused (the first run, 15 December 2026, got 403s for both).
   `curl` works on `raw.githubusercontent.com` and the npm registry, and WebFetch on github.com
   pages. If you can't read a version's notes, carry on with the rest and list what you missed
   under "Not read" at the end of the issue, or in your summary if there's no issue.

2. **Read the notes for those versions** against "What pockagent relies on" below. Open the files
   it names when you need to see how we use something.
3. **Decide what touches us.** Count something that changes, removes or deprecates anything on
   the list, a new option that would fix one of our workarounds (the comments in the code say when
   one is), and a change to what a harness sends or reaches on its own. Leave out the rest: new
   features we don't use, fixes elsewhere, and Windows or Linux changes.
4. **Skip what's already raised.** Read the open issues labelled `harness-check`
   (`gh issue list --label harness-check`) and leave out anything one of them already covers.
5. **If something is left, open one issue**, labelled `harness-check` and titled
   `Harness check: week of <Monday's date>`. List each change in its own section:
   - The package and version, and a link to its release note.
   - What changed, in a sentence or two.
   - What it touches: the files and lines, and how.
   - What to do: a suggested CHANGELOG-AI entry, or a ROADMAP task with what it would change.
   - Whether `pnpm harness:check` needs a new check for it.

   If nothing is left, open nothing. A quiet week is the usual case.

6. **End with a short summary** of what you read and what you decided: which versions came out,
   and the issue's link, or why nothing touched us.

If `gh` can't open the issue, put the whole issue in your summary instead, and say so at its top.

## What pockagent relies on

### Claude Code

Through the Agent SDK, which starts the `claude` you have installed
(`src/core/ai/harness/claude-code/`, `harness/trust.ts`; see `docs/concepts/harnesses.md`).

- **Signing in.** `claude auth status --json` prints `loggedIn`, `authMethod` (`claude.ai` for a
  plan), `subscriptionType` and `email`, and exits non-zero when signed out (`readAccount`).
  `claude auth login --claudeai` prints `visit: <url>` when the browser doesn't open, and
  `Login failed: …` (`signIn`, `signInUrl`).
- **Logins.** One login per `CLAUDE_CONFIG_DIR`, kept in the keychain under a name made from
  it (8.16b). `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` stops its own small Haiku call per run.
  `CLAUDE_AGENT_SDK_CLIENT_APP` names us. Any API key or session variable is removed first
  (`claudeEnv`).
- **Where it's installed.** `~/.local/bin/claude`, `~/.claude/local/claude`, Homebrew, or your
  login shell's PATH (`findClaude`).
- **Trust.** `~/.claude.json`'s `projects` say which folders you trusted (`claudeTrusts`).
- **Its tool names.** `Bash`, `Edit`, `MultiEdit`, `Write`, `NotebookEdit`, `Read` and the rest
  are what we describe and ask about (`claude-code/tools.ts`, the `PreToolUse` hook's matcher).

### Claude Agent SDK

`@anthropic-ai/claude-agent-sdk` (`claude-code/cli.ts`, `claude-code/model.ts`).

- **`query` options.** These are `tools: []` and the `claude_code` preset, `mcpServers` with
  `strictMcpConfig`, `settingSources`, `skills`, `persistSession`, `resume`, `forkSession` (a
  side question's fork, with `persistSession: false`, which the check says leaves the session as it
  was), `maxTurns`, the
  `claude_code` system prompt preset with `append` and `snapshot: false` (Claude Code otherwise
  sends a session's first system prompt on every resume), `permissionMode`, `canUseTool`, `hooks`
  (`PreToolUse`), `effort`, `thinking` (`{ type: 'adaptive', display: 'summarized' }` and
  `{ type: 'disabled' }`), `includePartialMessages`, `abortController`, `cwd`, `env` and
  `pathToClaudeCodeExecutable`. `mcpServersDelivery` is left as the SDK's `'initialize'`, which
  needs Claude Code 2.1.326 or newer (`tooOld` says so).
- **What reaches `canUseTool`.** Claude Code runs plain reads itself and asks about a command with
  shell syntax (2.1.347), which pockagent shows on its card.
- **`supportedModels()`**: `value`, `displayName`, `description`, `resolvedModel` and the
  effort levels each takes (`listModels`, `thinkingOf`).
- **`getSettings()`**: `applied.effort`, which the SDK has but doesn't type yet
  (`appliedEffort`).
- **Its messages** (`toStreamParts`):
  - `stream_event` with `message_start`, `content_block_start`, `content_block_delta`
    (`text_delta`, `thinking_delta`) and `content_block_stop`.
  - `assistant`, with its `error` codes. `PROBLEMS` turns them into words.
  - `user`, with its `tool_result` blocks.
  - `result`, with `subtype`, `is_error`, `usage`, `modelUsage`, `total_cost_usd`,
    `stop_reason`, `errors` and `session_id`.

### Codex

`codex app-server`, its JSON-RPC protocol over stdin and stdout (`src/core/ai/harness/codex/`).

- **Where it's installed.** Your login shell's PATH, else
  `/Applications/Codex.app/Contents/Resources/codex` (`findCodex`). `OPENAI_API_KEY` and
  `CODEX_API_KEY` are removed (`codexEnv`).
- **Requests we send**:
  - `initialize` and the `initialized` notification.
  - `account/read`: `account.type` is `chatgpt`, with `planType` and `email`.
  - `model/list`: `id`, `displayName`, `description` and `supportedReasoningEfforts`.
  - `config/read`: `projects.*.trust_level` and `mcp_servers`.
  - `thread/start` and `thread/resume`, with `cwd`, `approvalPolicy`, `approvalsReviewer`
    (`user`, so Codex's own reviewer, `auto_review`, never answers for you), `sandbox`,
    `baseInstructions`, `developerInstructions`, `ephemeral` and `config`.
  - `thread/fork` for a side question (/btw), with the same and `excludeTurns: true`, which 0.179
    needs for an ephemeral fork. The check says the thread carries on without it.
  - `turn/start` with `input` and `effort`, plus `turn/interrupt` and `turn/steer`. `input` takes
    `text`, `image` and `skill` (`name` and `path`: Codex reads the SKILL.md itself).
  - `review/start` for `/code-review`, with `target` `uncommittedChanges` or `baseBranch` and its
    `branch`. The review's findings come as a whole `agentMessage` after `exitedReviewMode`; the
    check answers as the reviewer (JSON findings) and says the text typed after the command goes
    as the next turn.
  - `skills/list` with `cwds`: each entry's `skills`, with `name`, `description`, `path` and
    `enabled` (the `$` menu in a Codex chat).
- **Plain chat's config** (`PLAIN_CHAT`). It turns off the features `shell_tool`,
  `view_image`, `multi_agent`, `goals`, `image_generation`, `apps` and `plugins`, sets
  `web_search: 'disabled'` and `skills.include_instructions: false`, and disables each MCP server
  by name. A new feature that gives the model something to run would need adding here.
- **A secret's hooks** (15.12b, `codex/secret-gate.ts`). `config.features.hooks: true` and
  `config.hooks` (PreToolUse and PostToolUse, one `command` hook each, `matcher: null`), trusted
  by `hooks.state.<key>.trusted_hash` with the hashes `hooks/list` gives for a throwaway thread
  (in an empty folder, marked untrusted; cached per Codex binary, so they must not depend on the
  folder).
  We rely on the hook's stdin (`hook_event_name`, `tool_name`, `tool_input`, `tool_use_id` as the
  item's id), a `permissionDecision: 'deny'` output blocking under `approvalPolicy: never`,
  `hook/started` coming before the hook runs (its run id ends in the item's id), and
  `item/commandExecution/terminalInteraction` for `write_stdin`, which fires no hook, and
  `/bin/zsh -lc` quoting the command as one shell word (`unwrapCommand`). If
  `hooks/list` stops saying both are trusted and on, `request_secret` refuses; the check fails.
- **Our tools' server** (15.12, `harness/our-server.ts`). `config.mcp_servers.pockagent` on each
  `thread/start` and `thread/resume`: `url` (127.0.0.1), `http_headers` (the reply's
  `Authorization: Bearer` token), `default_tools_approval_mode: 'approve'` (without it, a call
  under `approvalPolicy: never` fails), `startup_timeout_sec` and `tool_timeout_sec`. Codex speaks
  Streamable HTTP to it, takes plain JSON answers, sends its call's item id as
  `tools/call`'s `_meta.callId`, and lists the server to the model as one deferred namespace,
  `mcp__pockagent`, described by our `initialize` result's `instructions`. We read
  `mcpServer/startupStatus/updated` for ours failing, and `mcpToolCall` items with
  `server: 'pockagent'`. The check runs it in plain chat, and at work in the Default mode
  (`approvalPolicy: untrusted`) over a `thread/resume`.
- **Notifications we read**: `item/agentMessage/delta`, `item/reasoning/summaryTextDelta`,
  `item/started`, `item/completed`, `thread/tokenUsage/updated`, `error` (with `willRetry`) and
  `turn/completed`, each with its `threadId`: a subagent's (`multi_agent`) come on the same
  connection under its own thread, and only its calls are the reply's (15.12 review).
- **Requests it sends us**, each answered or refused (`refusal`):
  `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`,
  `item/permissions/requestApproval`, `mcpServer/elicitation/request`,
  `item/tool/requestUserInput`, `applyPatchApproval` and `execCommandApproval`.
- **Trust.** `config.toml`'s `[projects."<folder>"] trust_level` (`codexTrusts`).

### AI SDK

`ai` and `@ai-sdk/*` (`src/core/ai/`; see `docs/concepts/models-and-providers.md`).

- **Our own models.** Claude Code, Codex, Apple's model and the transcription models implement
  `LanguageModelV4` and `TranscriptionModelV4` from `@ai-sdk/provider`. That includes their call
  options, prompt, stream parts and usage (`inputTokenDetails`). A new specification version
  means each one changes.
- **Calls**: `streamText`, `generateText` (with `Output`), `transcribe`, `wrapLanguageModel`
  (middleware) and `jsonSchema`.
- **Errors**: `APICallError`, `RetryError` and `StreamProviderError` (`errors.ts`, `retry.ts`).
- **Providers**: `createAnthropic`, `createOpenAI`, `createGoogleGenerativeAI` and
  `createOpenAICompatible`.
  - Provider options: Anthropic's `cacheControl` (with `ttl: '1h'`), OpenAI's
    `strictJsonSchema` and OpenRouter's `provider`.
  - Web search: `anthropic.tools.webSearch_20250305`, `openai.tools.webSearch` and
    `google.tools.googleSearch`, with Google's `groundingMetadata`.

### GitHub's gh and git

Phase 15's git work (`src/core/folders/`; see `docs/FEATURES.md`). Neither comes from npm, so
the weekly check doesn't read their notes: `pnpm harness:check` checks the ones you have.

- **gh 2.50 or newer**, for `gh pr checks --json`. Its JSON fields: `pr list` and `pr view`
  (`number`, `state`, `headRefOid`, `headRefName`, `baseRefName`, `isCrossRepository`,
  `mergeStateStatus`, `reviewDecision`, `url`), and `pr checks` (`name`, `workflow`, `bucket`,
  `link`, and `--required`).
- **What gh says in words**: "no pull requests found" is none, not a failure; "known GitHub host"
  or "no git remotes found" is a repo that isn't on GitHub; "gh auth login" is signed out
  (`ghProblem`).
- **git 2.38 or newer** for Update branch and Rebase (`--no-update-refs`), and 2.40 for bringing
  changes back (`merge-tree --merge-base`). Older ones are refused, saying so (`needsGit`).
- **git's reflog**: a push is logged in the remote-tracking branch's reflog as "update by push",
  and the commit in the pushing worktree's own HEAD reflog (`pushedFrom`). git runs with
  `LC_ALL=C`, so what it says is in English.

## The check before an upgrade

```sh
pnpm harness:check
```

It runs `src/core/ai/harness/check/*.check.ts` with `vitest.harness.config.ts`. It isn't part of
`pnpm test`, since it needs the CLIs installed and takes about 20 seconds.

To try a Claude Code or Codex before you upgrade, install it in a scratch folder and point the
check at it:

```sh
npm install --prefix /tmp/cc @anthropic-ai/claude-code@latest
HARNESS_CLAUDE=/tmp/cc/node_modules/.bin/claude pnpm harness:check
npm install --prefix /tmp/codex @openai/codex@latest
HARNESS_CODEX=/tmp/codex/node_modules/.bin/codex pnpm harness:check
```

- **How it sends nothing.** Each CLI gets its own scratch config folder (`CLAUDE_CONFIG_DIR`,
  `CODEX_HOME`), so none of your settings or logins come into it. Its model API points at a fake
  server on 127.0.0.1 (`ANTHROPIC_BASE_URL`, or a `model_provider` in Codex's `config.toml`), and
  a proxy refuses every other connection and notes where it was going.
- **What it checks, for each CLI**:
  - Its version.
  - That signed out reads as signed out.
  - That its model list has what we show.
  - That a chat's reply streams, with its thinking and usage. It prints how long the first words
    took against a fake API that answers at once, which is the CLI's own start (12.15: 45 to
    170 ms then). A jump there after an upgrade slows every reply.
  - What a chat sends: our system prompt, the effort, and the tools it offers.
  - That in a folder it asks before a command, runs the one you allow, and tells the model why
    you said no to the other. For Codex, with your `config.toml` set to its own reviewer
    (`approvals_reviewer = "auto_review"`), and each thread it starts or resumes saying it will
    ask you.
  - Which commands Claude Code asks about (14.3): plain reads it runs itself; one with shell
    syntax, a read outside the folder and a write ask on the card. A Claude Code that asks about
    more, or less, fails it.
  - That your MCP servers work in a folder (14.3): a small one over stdio, which the Agent SDK
    sends on Claude Code's input. A Claude Code before 2.1.326 fails it, with `tooOld`'s message.
  - That it tries to reach no host it didn't before.
- **What it checks for gh and git** (`gh.check.ts`), only reading, about pockagent's own public
  repo and a pull request that merged long ago (#610). Skipped when `gh` is missing or signed out:
  - git's version, and that a push reads as "update by push".
  - gh's version, and the fields above from `pr list`, `pr checks` (with Checks (Linux) and
    Changelog required) and `pr view`, and that a pull request reads for a model.
  - "no pull requests found" as none, and a GitLab remote as not on GitHub.
- **When it fails**, its message says what changed. Some failures only mean the check needs
  updating: a new host it reaches, or a new tool plain chat offers. Decide whether pockagent
  should turn it off, then update `KNOWN_HOSTS` or `PLAIN_CHAT_TOOLS` in the check.

Run it after installing a new Claude Code or Codex, and before raising the Agent SDK in
`package.json`. A failure means pockagent's code needs changing before the upgrade ships.
