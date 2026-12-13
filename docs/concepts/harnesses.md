# Harnesses

A **harness** is the program wrapped around a model that turns it into an agent. It runs the
[agent loop](agent-loop.md), provides tools (read files, edit, run commands, search), builds the
context, decides what needs your permission, and manages long sessions by summarising old turns.
Claude Code and OpenAI's Codex are harnesses. pockagent is becoming a small one.

The model is the same one you'd reach with an API key. The harness is why Claude Code can fix a
bug and a bare API call can only describe the fix.

## Using a harness as a model

pockagent can chat through Claude Code using your Claude subscription. It runs the `claude` CLI you
installed, through Anthropic's Claude Agent SDK (`core/ai/harness/claude-code/cli.ts`):

- Tools, MCP servers, skills and settings files are all switched off, and it runs in an empty
  folder. It's plain chat, unless you let it work in the chat's folder (below).
- API key environment variables are removed, so it can only use your subscription.
- Each run takes one message, so the chat goes inside it as a transcript of `<user>` and
  `<assistant>` turns (see [Context](context.md)). The inspector's Wire tab shows exactly that
  message (see [requests](requests.md)).
- The harness's own instructions go with every call made through it, not just chat. Ours end
  with a note to "continue it naturally and reply to the last <user> turn", even on a title or a
  summary, whose job is something else. That could have made a title call carry on the chat. In
  practice the job's own prompt wins: tried on Haiku 5.5, a title for a chat that asks for a poem
  came back as a title, a summary of a chat that ends on a request stayed a summary, and a reply
  shape stayed bare JSON, under this note and a neutral one alike (6.40). The note stays as it
  is, since changing it would cost every chat one cache miss.
- The CLI makes choices of its own: it caches for an hour, picks its own effort when given none,
  and makes a small extra Haiku call each run unless `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is
  set, which pockagent does for chat runs.
- Some of the model's settings only reach it through the harness's own switches, and not every
  switch works on every model. Off is `--thinking=disabled`, which the 5.5 models ignore, so
  pockagent offers it only where Claude Code's model list says it works (see
  [reasoning](reasoning.md#turning-claude-codes-thinking-off)).
- The harness also decides what you see of the model's thinking. Claude Code sends each thinking
  block empty unless asked for a summary (`thinking.display`), so pockagent asks for one on chat
  replies (see [reasoning](reasoning.md#claude-codes-thinking)).
- Your plan pays, but Claude Code says what each run would have cost at API prices
  (`total_cost_usd`). `model.ts` passes it on in the finish part's `providerMetadata`, and the
  reply shows it as a hover note (see [tokens and cost](tokens-and-cost.md#what-we-record)).
- Its models' context limits come from models.dev, by the model each alias stands for (see
  [models and providers](models-and-providers.md)). The harness wraps the history and adds its
  own short system prompt, so the provider's count runs a little above our estimate of the chat.

`model.ts` makes this look like any other AI SDK model: it turns Claude Code's messages into
stream parts. Reading it next to the AI SDK's provider spec is a good way to see what a "model"
really is to the SDK.

Anthropic's terms limit using Claude.ai sign-in from third-party apps, so this is for personal use
until we check (DECISIONS.md).

## Letting the harness work (9.12)

In a chat linked to a folder, the hammer by the composer lets Claude Code work there with its own
tools on. Now pockagent is the outer app and Claude Code the harness doing the work: it reads files,
edits them, runs commands and searches, in a loop of its own, as in your terminal.

- **Its loop, not ours.** Claude Code runs its agent loop inside one call. To pockagent's
  [agent loop](agent-loop.md) the whole task is a single step, and each of Claude Code's tool calls
  arrives in the stream as a call the provider ran (`providerExecuted`), as a web search does, marked
  `dynamic` because no tool of ours stands behind it (`toStreamParts` in `model.ts`). The loop shows
  it ("Edit src/app.ts", "Run `pnpm test`") and never runs it.
- **Approvals cross the boundary.** Claude Code decides what needs a yes from its permission rules,
  as in the terminal: reading inside the folder doesn't ask; an edit, a command, a page does. Where
  it would ask, it calls the SDK's `canUseTool`, and pockagent answers with the same card its own
  tools get (9.1): Allow once, Allow in this chat (for a command, by its program: `git`, not every
  command) or Deny with a reason, which Claude Code hands its model. After a page or an MCP result
  it asks again, as for outside text (9.19).
- **Set up like your terminal:** your Claude Code settings, the folder's `CLAUDE.md`, skills and
  permissions (`settingSources`), Claude Code's own system prompt with pockagent's added after it.
  MCP servers are only the ones pockagent's folder answers allow (9.24), passed in.
- **A session instead of a transcript.** Plain chat sends the whole chat every run. Working, Claude
  Code keeps a session (it's in its `/resume` list), and the next message carries it on, sending
  only what you typed: Claude Code still has every file it read and every command's output. An edit
  or a Retry before its last reply starts a new session from the chat, since the old one has a
  history the chat no longer does.
- **What it keeps, it keeps.** Its tool calls stay in the reply for you, but aren't sent to another
  model later: no other model has its tools, and Claude Code has them in its session.

## What it changed, and Undo (9.16)

A harness that edits your files can also break them, and an agent's own "undo" is only as good as
its memory of what it did. So pockagent takes its own snapshot of the folder before each reply
(`core/ai/harness/snapshot.ts`), and another after:

- **In a git repo**, each is a commit of the whole working tree under `refs/pockagent/`, made with a
  copy of the index (`GIT_INDEX_FILE`), so your working tree, index and branches don't move, and
  unchanged files aren't read again. Changes made by its commands count as well as its edits.
- **Outside git**, a copy of each file just before Claude Code's edit tools touch it, through a
  `PreToolUse` hook the SDK calls. What a command changes isn't seen, and the reply says so.

The reply ends with "Changed 3 files": a diff each, from the two snapshots, and Open in your editor.
Each Edit or Write row shows the lines it takes out and puts in as it runs. **Undo** puts the files
back as they were before that reply. If a later reply changed one of them too, its change goes as
well, and it asks first; a file you changed yourself since is left alone, and named. Claude Code's
session still thinks its edits are there, so the next message starts with a note saying what was
undone, and it reads them again.

## Noticing a chat needs one (9.17)

The same model that edits files through Claude Code can only describe the edit in plain chat. In
a chat linked to a folder whose model can't change files, the system prompt has one more line
(`prompts/needs-harness.md`): when you ask for changes there, help as well as it can, then end with
`[[needs-harness]]`. pockagent takes the marker out (`shared/needs-harness.ts`) and puts a note under
the reply: this model can't change the files, with **Continue in Claude Code**, which moves the chat
to the Claude Code model you used last (or Sonnet), turns on working in the folder, and sends your
message again, or Continue on… for another app. Without Claude Code, it offers to connect it.

The signal is the model's own. Guessing from your words ("fix", "change") or from code in the reply
would fire on explanations and miss "here are the steps" answers; the model knows whether it
answered your question or could only describe what you asked for.

## A helper for Apple's model

Apple Intelligence's on-device model has no HTTP API: apps reach it through Swift, with Apple's
Foundation Models framework. So pockagent has a small Swift program of its own, the helper
(`native/helper`), and runs it for each reply (`core/ai/harness/helper/`):

- The chat goes in as JSON on stdin: the system prompt, the turns so far, and the schema of a reply
  shape. The helper hands the turns to the framework as a **transcript**, what a session would
  have said and heard, so the model sees a real conversation rather than one long message.
  Images and PDFs can't go yet; they're named.
- The reply comes back as JSON lines on stdout, one per piece as the model writes it, so it
  streams. The framework counts tokens itself (from macOS 26.4) and says its window.
- A schema goes to the framework's **guided generation**, which only lets the model write what
  fits it (see [structured output](structured-output.md)).
- What went wrong comes back as one of pockagent's error kinds, so a chat that's too long compacts
  and tries again, as with any provider.

The helper does other jobs a JavaScript app can't: transcribing audio with Apple's
SpeechAnalyzer (7.7), reading the text on scanned PDF pages (8.9), where PDFKit draws each
page and Vision's text recognition reads it, and shrinking pictures from Office files to send
(8.10), where ImageIO reads any format the Mac knows and draws it smaller. The PDF or pictures go
in on stdin as base64, so they're never written to disk, and each page's text or picture comes
back as a line. As its own process, it never holds up main.

It's the same trick as the Claude Code wrapper, a few lines of `LanguageModelV4` around a program
that isn't an API, but here we wrote the program. Until 7.13 pockagent went through a shortcut
instead, Shortcuts' "Use Model" action, which handed back finished text after a few seconds:
the same model behind a slower door.

## Codex (9.13)

OpenAI's Codex is the same idea with your ChatGPT plan (`core/ai/harness/codex/`), and it plugs in
the same way: Connect it in Settings, chat through it, and the hammer lets it work in a chat's
folder, with diffs, Undo and Continue in… as for Claude Code. The difference is how pockagent talks
to it. Claude Code has an SDK that runs the CLI; Codex has **`codex app-server`**, the protocol its
VS Code extension speaks: JSON messages a line over stdin and stdout, like [MCP](mcp.md)'s.
pockagent starts one per reply and:

- says hello (`initialize`), then starts a thread (`thread/start`), or carries one on
  (`thread/resume`, by the ID kept on the chat), with the folder, a sandbox and an approval policy;
- starts a turn (`turn/start`) with your message, and reads notifications as it goes:
  `item/agentMessage/delta` is its text, `item/reasoning/summaryTextDelta` its thinking,
  `item/started` and `item/completed` its commands, edits, searches and MCP calls, and
  `turn/completed` the end, with `thread/tokenUsage/updated` for what it used;
- answers its own requests: `item/commandExecution/requestApproval` and
  `item/fileChange/requestApproval` become pockagent's approval card, and the answer goes back as
  `accept` or `decline`.

Working, Codex's **sandbox** (`workspace-write`) keeps commands inside the folder with no network,
and its **approval policy** (`untrusted`) asks before edits and any command it doesn't know to be
safe. Plain chat runs in an empty folder with a read-only sandbox and never asks. Codex counts
tokens but says nothing about cost (your plan pays). It has no hook before an edit, so outside git
pockagent keeps its copy when you allow the edit on the card.
