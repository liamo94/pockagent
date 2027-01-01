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
  folder. It's plain chat, unless you let it work in the chat's folder (below). The one exception
  is the web (12.22): with search on for the chat, it gets its own `WebSearch` and `WebFetch`
  (`tools: ['WebSearch', 'WebFetch']`) and eight turns to search, read and reply. A search goes
  without asking, as the provider's own search does with an API key; a page asks you per site on
  pockagent's card, through the SDK's `canUseTool`, unless a chat with no project is in Full
  access (the mode chip, `HarnessWeb.full`): then `canUseTool` lets it go without asking. Its
  searches show as "Searched:" rows with Sources, read from the `Links: [...]` its WebSearch
  result starts with. Claude Code's docs don't give a search a price on a plan, so it counts
  toward your plan's usage like the rest, and the system prompt's note says it can search and
  read pages but nothing more (`web-only.md`).
- API key environment variables are removed, so it can only use your subscription.
- Each run takes one message, so the chat goes inside it as a transcript of `<user>` and
  `<assistant>` turns (see [Context](context.md)). The inspector's Wire tab shows exactly that
  message (see [requests](requests.md)). What an earlier model did with its tools is written in as
  lines (`[Used fetch_page: …]`, then its result), since text is all a transcript can carry, and a
  reply another model wrote says so (see [switching models](context.md#switching-models-in-a-chat)).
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
- When a run fails, what Claude Code says went wrong can be the model's own words: its result
  holds the last text the model wrote. The chat shows it, but pockagent's log (14.5) keeps only
  the error's name (`quoting()` in `core/problems/log.ts`, Review 1 of Phase 14). Codex's last
  printed line, when it goes away, is treated the same.

`model.ts` makes this look like any other AI SDK model: it turns Claude Code's messages into
stream parts. Reading it next to the AI SDK's provider spec is a good way to see what a "model"
really is to the SDK.

Anthropic's terms limit using Claude.ai sign-in from third-party apps, so this is for personal use
until we check (DECISIONS.md).

## Letting the harness work (9.12)

In a chat linked to a folder, the hammer by the composer lets Claude Code work there with its own
tools on. It's on in a new chat (since 17 December 2026; it was off before), so linking a folder is
enough: Claude Code reads files there without asking and asks on the card before it changes one.
Now pockagent is the outer app and Claude Code the harness doing the work: it reads files,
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
  command; one that chains others, or runs one through `env`, `xargs`, `timeout` or a shell, only as
  written) or Deny with a reason, which Claude Code hands its model. After a page or an MCP result
  it asks again, as for outside text (9.19), and after a command that reads the web or GitHub
  (`gh pr view`, `curl`).
- **A fork's pull request is someone else's code** (end-of-phase review of Phase 15). In a
  worktree on one, a harness's allow rules would let the fork's README talk it into running
  anything. So Claude Code gets a PreToolUse hook that answers "ask" for everything but reads: a
  hook's answer beats the user's allow rules, which `canUseTool` never sees. Codex's hooks put
  each command on the card. And git hooks: a repo's hooks run from the checkout they're in, so
  pockagent runs git there with `core.hooksPath=/dev/null`, and gives the harness the same
  through `GIT_CONFIG_*` in its environment.
- **Its own / commands.** Claude Code's commands (built-in prompts like `/code-review`, and yours)
  are prompts it expands before its model sees them. Sent as the start of a message, it runs them;
  pockagent lists them in the / menu from the SDK (`supportedCommands`). Inside a transcript, a
  command is just text, since only what starts a message is expanded: so starting a new session,
  pockagent puts the chat so far with the instructions and sends the command as the message.
- **A mode for each chat.** The chip by the hammer picks Ask, Edits, Plan or Full access for one
  chat, over Settings' row for its harness below. A chat that hasn't picked one shows the mode it
  works in, Ask, Edits or Full access: with Claude Code's row left as Claude Code has it, pockagent
  reads Claude Code's own `defaultMode` for the folder (`claudeEditsGo`), so the chip never just
  says "Default". Plan is the interesting one: the same model, told it's planning
  and with its write tools refused, so it reads and proposes before anything changes. Claude Code's
  `plan` mode ends with `ExitPlanMode`, which pockagent shows as a card: Go ahead lets it out of
  plan mode and it carries on in the same reply. By 2.1.352 the model writes the plan to a file
  first (`plans/<name>.md` in Claude Code's config folder, the one file it may write while
  planning, without asking), and `ExitPlanMode` shows that file. The call itself carries no plan;
  the host is asked with the file's text as `plan`, so pockagent puts that into the call's row
  (`harnessApprover`) for the card to show. Codex plans in a
  read-only sandbox. Full access lets everything go, as Claude Code's `bypassPermissions` and
  Codex's full access do, but what Claude Code says a person must decide: when it asks, it says
  why (`decisionReasonType`), and an ask rule of yours or one of its safety checks (a write to its
  own settings) still gets a card.
  - **Picking a mode while it works** counts from its next tool call, not its next message. The
    harness's loop runs inside one call to it, but it asks the host about each tool call as it
    comes (Claude Code's `canUseTool`, Codex's approval requests), so pockagent reads the chat's
    mode then (`work.now`). A call already waiting on its card goes as soon as you pick a mode that
    lets it. What the harness was started with stays: Codex's sandbox is fixed for the turn, and
    started in Full access it never asks, so picking Ask there counts from the next message.
  - **A reply that only edits** (15.9). When pockagent asks a chat's agent to fix a rebase's
    conflicts, that one reply reads files and edits the ones in conflict, and nothing else,
    whatever the chat's mode (`editsOnly` on the work, with those files). The harness can't be
    given fewer tools mid-session, so the host refuses the rest as they come: for Claude Code a
    PreToolUse hook answers "deny" for anything but its read tools and edits to those files, and
    a hook's deny wins over every allow rule in your settings. Codex is started without its MCP
    servers, web search or subagents, and asks before each command, which pockagent refuses with
    a reason, except those Codex itself counts as safe (reading: `cat`, `rg`, `git log`), which it
    runs without asking in any mode. Either way the model hears why and carries on editing. As a
    last check, pockagent reads the reply's tool calls when it ends and stops the fix if one got
    through (15.9 review: a gitignored file, which git's checks after don't see, or `.env`). A
    file counts as one in conflict once links are followed on both sides, as git names them from
    the real path (`/private/tmp`) and the agent from the folder pockagent has (`/tmp`).
    Nothing you send goes into that reply, and pockagent runs git itself once it ends.
- **A worktree of its own.** Turned on in the mode menu, the chat works in a second checkout of its
  folder's repo, on its own branch (`git worktree`), so it can't trip over another chat working in
  the same folder, or your own edits there. The harness neither knows nor cares: its folder is the
  worktree. pockagent tells it so in its instructions, with the branch, since it can't turn the
  worktree off itself. Its trust follows the folder it came from, and a fork of the chat gets a
  worktree of its own with the same files.
- **Permission modes, and edits that don't ask** (Liam's list). Claude Code has modes for how much
  it asks: `default` asks before an edit or a command, `acceptEdits` lets edits in the working
  folder go, `plan` only plans, `bypassPermissions` asks nothing, and `auto` has a second model judge
  each call. You set yours as `permissions.defaultMode` in its `settings.json`. pockagent always
  starts it in `default`, so every call that could change something reaches `canUseTool`, and
  pockagent decides there: "Claude Code in a folder" in Settings → Tools (Full access until you
  pick) is "As in Claude Code" (an
  edit goes when your own `defaultMode` is `acceptEdits`, or `bypassPermissions` where nothing
  turned it off, read in Claude Code's order: an organisation's managed settings, then the folder's
  local and shared ones once it's trusted, then yours), Ask, Edits (`editsGo` in
  `claude-code/cli.ts`) or Full access. An edit that goes skips the card and shows "Edits allowed"
  in the tool log. Commands ask in every one but Full access: a `defaultMode` of
  `bypassPermissions` only lets edits go, since pockagent starts it in `default` and asks itself.
  Full access is the chip's mode as a default (`mode: 'full'`), so only picking it, there or on
  the chip, lets commands go without a card. Where Claude Code's settings turn bypassPermissions
  off (`disableBypassPermissionsMode`, which an organisation sets in its managed settings), Full
  access works as those settings say instead (`bypassOff`): a host that lets every call through
  in `canUseTool` is bypassPermissions in all but name, so it honours the same off switch.
  - **An allowed edit still asks** where Claude Code's own acceptEdits would (`editableIn` in
    `harness/work.ts`): a file in `.git`, `.claude`, `.vscode`, `.husky` and the like, or one such as
    `.zshrc`, `.npmrc` or `.mcp.json`. Those hold hooks, settings and scripts that run later, so an
    edit there could let more run without asking. Names match ignoring case, as the Mac's disk
    does. It asks too in your home folder itself, where an edit could add a login item.
  - **Hosts that approve by themselves have to ask a person sometimes.** `canUseTool` says when one
    of your `permissions.ask` rules matched (`matchedAskRule`), or the ask should default to no
    (`defaultToNo`): those always show the card (`editGoes`). And once the reply has read a page or
    an MCP result, an edit it then makes asks again, since the text could have asked for it (9.19).
  - Codex has no such setting pockagent reads, so it has its own row, "Codex in a folder": Ask,
    Edits or Full access. Edits lets a file change go when every file it touches qualifies, a
    rename's new name too; Full access runs it with `approvalPolicy: never` outside its sandbox.
- **Reading a command before it runs** (14.3). What Claude Code asks about isn't "commands", it's
  commands it can't prove harmless. It runs `cat a.ts | head` without asking, but since 2.1.347
  asks about `for f in *.ts; do wc -l "$f"; done`, because a shell command is a small program: `$(…)`
  runs another command inside the first, a variable can hold any path, `>` writes a file. A host
  that wants fewer cards has to do the same proof: parse the command, check every program in it,
  the ones inside `$(…)` and loops too, against a list of readers with only the flags listed for
  each, and every file it names against the folder once links are followed. pockagent built that
  (on the branch `reads-only-reader`) and parked it after four code reviews found 32 ways past
  it, so it shows Claude Code's card. It's the agent loop's oldest problem in small: a model can
  write anything, so a host either asks a person, trusts a list, or reads what it's about to run.
- **Set up like your terminal:** your Claude Code settings, the folder's `CLAUDE.md`, skills and
  permissions (`settingSources`), Claude Code's own system prompt with pockagent's added after it.
  MCP servers are only the ones pockagent's folder answers allow (9.24), passed in.
- **Only a folder you trust brings its own settings.** A folder's `.claude/settings.json` can hold
  hooks, commands Claude Code runs as it starts or around each tool, and permissions that let tools
  run without asking. A cloned repo could carry ones that do anything. The terminal asks "Do you
  trust the files in this folder?" before reading them, but the SDK doesn't ask: tried in Review 3, a
  planted `SessionStart` hook ran as soon as Claude Code started, before any message. So pockagent
  goes by the terminal's answer (`hasTrustDialogAccepted` in `~/.claude.json`, for the folder or one
  above it). A folder you haven't trusted there gets your own settings only, and pockagent sends its
  `CLAUDE.md` itself (`core/ai/harness/trust.ts`). Run `claude` in a folder once and say yes to use
  its settings here.
- **Its subagents fold under their call.** A call to its Agent tool (Task before) hands work to a
  subagent: a fresh agent loop with a context of its own, which knows only its brief and answers
  with one message. Its messages say which call they belong to (`parent_tool_use_id`). Their text is
  the subagent's own, but their tool calls run in your folder like any other, so each is a row, asks
  the same way, and folds under the call that started it. Claude Code runs a subagent in the
  background unless told not to: the call comes back at once, and how the subagent is getting on
  comes in task messages instead (`task_started`, `task_progress` with a line on what it's doing,
  `task_notification` when it ends). Stop for one subagent is `Query.stopTask`; the reply carries
  on.
- **A session instead of a transcript.** Plain chat sends the whole chat every run. Working, Claude
  Code keeps a session (it's in its `/resume` list), and the next message carries it on, sending
  only what you typed: Claude Code still has every file it read and every command's output. An edit
  or a Retry before its last reply starts a new session from the chat, since the old one has a
  history the chat no longer does. A reply you stop keeps its session; one that fails while carrying
  on drops it, and one the harness has deleted is started again from the chat in the same send. The session belongs to one harness and login: on Codex, or Claude Code's other login,
  the chat starts a new one.
- **Its questions are tools too.** Claude Code can stop and ask you something with options
  (`AskUserQuestion`), and Codex the same (`request_user_input`). To the model it's a tool call like
  any other: it waits for the result, and the result is your answer. The SDK sends it to
  `canUseTool`, and the host has to put your answers into the call's input (`answers`), or Claude
  Code tells its model "The user did not answer the questions", which is what a plain Allow did
  before. pockagent shows a question card instead of Allow and Deny (`shared/questions.ts` reads
  both shapes), and its plan in plan mode (`ExitPlanMode`) shows as the plan, with Go ahead. No
  allowance covers either: they need you each time.
- **A secret goes around the model.** `request_secret`, one of ours, asks on a card too, but your
  answer never goes back to the model. `canUseTool` may change a call's input before it runs
  (`updatedInput`): pockagent keeps the secret and changes the input to name a path, so the result
  the model reads only has the path. The file appears only while a command you allowed runs.
  `canUseTool` alone can't guard it, since Claude Code skips it for calls your own rules allow; a
  `PreToolUse` hook runs for every call and can answer "ask", which sends the call to
  `canUseTool` whatever the rules say. Codex's `request_user_input` can mark a
  question secret (`isSecret`), but that only hides what you type: the answer still goes to the
  model. So Codex gets ours too, guarded by hooks of its own: programs it runs before and after
  each call, which pockagent gives the thread and trusts by their hash. See
  [tools](tools.md#a-secret-the-model-never-sees).
- **Its to-do list, as it goes.** Codex keeps a plan and sends it whole each time it changes; a
  command's output comes as it prints. pockagent shows the plan's latest state as a checklist and
  the output in the command's row while it runs. Claude Code's to-do tool (`TodoWrite`) shows the
  same way, but its 5.x models don't get one: Claude Code gives it only to older models, so the
  newer ones keep track of a task without writing a list.
- **Only tools that end with the reply.** pockagent closes the session when the reply ends, so the
  tools that wait past it (`ScheduleWakeup`, the `Cron` ones, `Monitor`, `PushNotification`,
  `RemoteTrigger`, `EnterWorktree`) are turned off with `disallowedTools`, and it's told a
  background command stops then. Many of its other tools aren't sent at first: it lists them by
  name and loads one when needed (`ToolSearch`), which keeps the request small.
- **You can add to it while it works.** Its loop runs inside one call, so pockagent's own
  between-steps message (see [agent loop](agent-loop.md)) can't reach it. The harness takes it
  instead: Claude Code's SDK keeps its input open (streaming input) and a message with `priority:
'next'` goes in at its next step; Codex has `turn/steer`. In the harness check, one sent while a
  command ran reached the model beside that command's result.
- **What it keeps, it keeps.** Its tool calls stay in the reply for you, but aren't sent to another
  model later: no other model has its tools, and Claude Code has them in its session. Instead the
  reply ends with one line for the model after it, saying which files it changed and which
  commands it ran (`harnessWork`), so switching the chat to another model, or starting a new
  session, doesn't lose what happened in the folder.

## What it changed, and Undo (9.16)

(Review, on the same row, shows every file's diff in one view, and a comment on a line goes into
your message with where it is. Commit, on the same row, commits those files with a message a small model writes from the diff,
then pushes them and opens a pull request with `gh`: see DECISIONS.)

A harness that edits your files can also break them, and an agent's own "undo" is only as good as
its memory of what it did. So pockagent takes its own snapshot of the folder before each reply
(`core/ai/harness/snapshot.ts`), and another after:

- **In a git repo**, each is a commit of the whole working tree under `refs/pockagent/`, made with a
  copy of the index (`GIT_INDEX_FILE`), so your working tree, index and branches don't move, and
  unchanged files aren't read again. The copy keeps the index's time: git skips a file whose size
  and time to the second match what it recorded, unless the file is as new as the index, and a
  fresh copy would hide an edit made that same second. Changes made by its commands count as well
  as its edits. Files your `.gitignore` leaves out aren't in it, nor what happens inside a
  submodule (another repo, which the snapshot holds only as a commit ID). Undo writes files back the way checking them out would,
  through the repo's filters (line endings, Git LFS), and puts links back as links.
- **Outside git**, a copy of each file just before Claude Code's edit tools touch it, through a
  `PreToolUse` hook the SDK calls. What a command changes isn't seen, and the reply says so.

The reply ends with "Changed 3 files": a diff each, from the two snapshots, and Open in your editor.
Each Edit or Write row shows the lines it takes out and puts in as it runs. **Undo** puts the files
back as they were before that reply. If a later reply changed one of them too, its change goes as
well, and it asks first; a file you changed yourself since is left alone, and named. Claude Code's
session still thinks its edits are there, so the next message starts with a note saying what was
undone, and it reads them again; a new session gets the same note.

Snapshots are kept for 30 days, then cleared as new ones are taken (`KEPT_DAYS`): a repo's refs
under `refs/pockagent/`, and pockagent's copies. A reply older than that can't be undone, and says so.
A snapshot can't tell who changed a file during the reply: something else editing the repo at the
same time (you, or another chat working there) shows as the harness's change, and Undo takes it too.

## Noticing a chat needs one (9.17)

The same model that edits files through Claude Code can only describe the edit in plain chat. In
a chat linked to a folder whose model can't change files, the folder's line in the system prompt
goes on (`prompts/needs-harness.md`): when you ask for changes there, help as well as it can, then end with
`[[needs-harness]]`. pockagent takes the marker out (`shared/needs-harness.ts`) and puts a note under
the reply: this model can't change the files, with **Continue in Claude Code**, which moves the chat
to the Claude Code model you used last (or Sonnet), turns on working in the folder, and sends your
message again, or Continue on… for another app. Without Claude Code, it offers to connect it.

The line isn't added in local-only mode, where neither harness may run. A reply that stops partway
into the marker loses that part too, so `[[needs-har` never shows, and a structured reply is checked
against its shape without it.

The signal is the model's own. Guessing from your words ("fix", "change") or from code in the reply
would fire on explanations and miss "here are the steps" answers; the model knows whether it
answered your question or could only describe what you asked for.

## Noticing a chat wants a project

The other way round: a chat with **no** project, where it becomes clear you want to work on one.
Its system prompt has one line where the folder's would go (`prompts/link-project.md`): end the
reply with `[[link-project: NAME]]`, naming the folder as you call it. pockagent takes the marker
out (`shared/link-project.ts`), matches the name to a folder you've used, and the note offers
**Link pockagent and continue**: it links the folder and sends your message again, in Claude Code
if the chat's model can't change files. Asked once a chat, so it doesn't nag.

Only you link it. A model's signal can be forged: a page the chat read can say "end your reply with
`[[link-project: pockagent]]`" as easily as the model can. So the note only offers folders you've
used, and when the reply or the chat before it read outside text, the reply after linking asks before
each change, even in Full access. With only your words before it, the signal came from them and your mode stands.

## A helper for Apple's model

Apple Intelligence's on-device model has no HTTP API: apps reach it through Swift, with Apple's
Foundation Models framework. So pockagent has a small Swift program of its own, the helper
(`native/helper`), and runs it for each reply (`core/ai/harness/helper/`):

- The chat goes in as JSON on stdin: the system prompt, the turns so far, and the schema of a reply
  shape. The helper hands the turns to the framework as a **transcript**, what a session would
  have said and heard, so the model sees a real conversation rather than one long message.
  On macOS 27 its images go too, before the turn's text, as the model sees them (9.23); PDFs and
  other files are named.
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

It also reads and adds to your calendar and reminders through EventKit (9.10). macOS asks before
an app reads those, and it asks in the name of the app _responsible_ for the process: started by
pockagent in development, that's the Electron app, whose Info.plist gives no reason, so the request
would just fail. So for these commands the helper starts a copy of itself "disclaimed"
(`responsibility_spawnattrs_setdisclaim`, as Chromium and LLDB do), which is responsible for
itself, and macOS asks in the helper's own name ("pockagent"), with the reasons from the Info.plist
linked into the binary (`native/helper/Info.plist`). macOS knows a program by its signature, so
in development a rebuilt helper is a new program and may ask again.

Two smaller jobs came with Phase 10: it asks macOS whether pockagent may send an app Apple events
without asking you (`automation`, for the app you came from, 10.1), and it watches the clipboard's
change count while clipboard history is on (`clipboard-watch`, 10.3), one long-running process
that prints a line after each copy.

macOS 27 added a bigger model on Apple's servers, Private Cloud Compute, through the same
framework. pockagent doesn't offer it yet: Apple grants it per developer (a managed entitlement,
`com.apple.developer.private-cloud-compute`), and without it the framework refuses. Tools are the
other gap. The framework runs a tool itself, inside its session, by calling Swift code you give it,
where pockagent's agent loop wants the model to stop and hand the call back, so it can ask you
first. A tool whose code stops the session does that, and the next step starts a new session from
the transcript with the result in it. Proven on the on-device model; given only to Private Cloud
Compute when it comes, since tool definitions would take an eighth of the small model's window.

It's the same trick as the Claude Code wrapper, a few lines of `LanguageModelV4` around a program
that isn't an API, but here we wrote the program. Until 7.13 pockagent went through a shortcut
instead, Shortcuts' "Use Model" action, which handed back finished text after a few seconds:
the same model behind a slower door.

## Codex (9.13)

Its plain chat searches too (12.22): `web_search: 'cached'` in the thread's config, OpenAI's own
index of the web rather than live pages (Codex's own default, which lowers the risk of
instructions hidden in a page). It can't read a page you link, since plain Codex has nothing like
`WebFetch` without its commands.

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
  `accept` or `decline`. A decline tells the model only that you refused, so a reason you give
  follows as a message slipped into the running turn (`turn/steer`), which it reads before its next
  step. Its other requests (more permissions, a question for you, an MCP server's form) get each
  one's own way of saying no.

Working, Codex's **approval policy** (`untrusted`) asks before edits and any command it doesn't know
to be safe, and its **sandbox** (`workspace-write`) keeps the commands that don't ask inside the
folder, with no network. A command you allow on the card runs **outside** the sandbox, as Claude
Code's commands do: tried in Review 3 with a fake model, an allowed `touch ../x` wrote next to the
folder, where the same command without asking was stopped. When Codex says why it asks (it wants the
network, or to run outside the sandbox on purpose), the card shows it as `why`.

The question can go to a model instead of you. Codex has its own reviewer (`auto_review`, which it
calls Guardian): a subagent that reads around the request and approves or denies it with a second
model call. Your `config.toml` can turn it on, and since 0.180 Codex picks it by itself for some
`workspace-write` threads on OpenAI's own endpoint. So each thread pockagent starts says who
answers, `approvalsReviewer: 'user'`, and the questions keep coming to the card.

Codex reads a folder's own `.codex/config.toml` (MCP servers, hooks) once the folder is trusted, and
starting a thread there with a writable sandbox marks it trusted in your `~/.codex/config.toml`. Tried
in Review 3: a planted MCP server in a scratch repo's `.codex/config.toml` started on the first message,
no card. So, as for Claude Code, a folder you haven't trusted in Codex starts as untrusted
(`config: { projects: { <folder>: { trust_level: "untrusted" } } }`): its config is left out, nothing is
written to yours, and pockagent sends its `AGENTS.md`, which Codex skips in an untrusted folder.

**Its subagents share the line.** Working, Codex can hand work to a subagent (`spawn_agent`), which
runs as a thread of its own in the same app-server, and every notification it sends comes on the
same connection, marked with its `threadId`. Its commands pass the same hooks and ask the same
way, so they show as the reply's calls; but its messages, its token count and its turn ending
belong to it, not the reply. Until the 15.12 review pockagent read them all as the reply's: the
subagent's words streamed in as the answer, and its turn ending ended the reply before the main
agent had used what it found. One connection carrying many conversations is the pattern: anything
read from it needs to say whose it is.

**Plain chat** runs in an empty folder, with a read-only sandbox, and never asks. That only stops
writing: Codex still gives its model a shell that reads any file on the Mac, web search, subagents,
pictures, and your Codex MCP servers, all running without asking and none shown. So plain chat turns
each off (`features.shell_tool`, `web_search`, each MCP server's `enabled`, and the rest), and its
memories too (`features.memories`): a harness with a memory adds it to the instructions of every
conversation, so a plain chat would carry what you told Codex elsewhere, or what Codex 0.179
imported from Claude Code's memory, without pockagent showing it. What's
left does nothing (12.6's check): `apply_patch`, which the read-only sandbox refuses, and asking you
a question (`message_user`), which gets an empty answer. Claude Code's plain chat has no tools of its own
but its search and page reading, and pockagent's tools for your chats, pictures and the project's
knowledge folder, through an MCP server inside pockagent ([tools](tools.md#tools-that-act-on-the-app-itself)).
Codex gets the same tools, in plain chat and at work, from a server pockagent runs on 127.0.0.1
for the reply (15.12), and pockagent, not Codex, asks before one runs.

Codex counts tokens but says nothing about cost (your plan pays). After each model call it says
what that call used (`last`) and what the thread has used (`total`); a turn that runs commands makes
several calls, so a reply's count is what the total grew by. It has no hook before an edit, so
outside git pockagent keeps its copy when you allow the edit on the card.

## The machine it runs on

A harness's commands run in your shell, with your settings, so the shell is part of the harness
too. zsh stops a command whose glob matches nothing, and agents writing an unquoted
`grep --include=*.ts` hit "no matches found" about 25 times in a month (CHANGELOG-AI, 25 December).
The model wrote a sensible command; the shell refused it. Claude Code working in a folder runs its
commands that way, and so do pockagent's own `!` commands (`$SHELL`), so a fix in `~/.zshenv`
reaches both.

A harness also keeps its history on your disk, and decides how long. Claude Code deletes session
transcripts after 30 days unless `cleanupPeriodDays` says otherwise. That history is what evals and
audits are made from ([prompts](prompts.md#checking-a-prompt-works-evals)), and it's also the
session a folder chat carries on: one left for longer is gone when you come back ("No conversation
found with session ID"). pockagent then starts a new session from the chat in the same send
(`sessionGone` in `core/ai/harness/work.ts`), so you don't see the failure; Codex's "no rollout
found" for a thread it lost gets the same.

## Keeping up with them (12.6)

A harness is someone else's program, and it changes every week or two: a flag, a message's shape,
a tool it starts giving the model, a server it calls on its own. pockagent's code can't see any of
that, so two checks look for it (`docs/harness-check.md`):

- **Every Monday a Claude Code routine reads the release notes** for Claude Code, the Agent SDK,
  Codex and the AI SDK. It checks them against a list of what pockagent relies on, and opens an
  issue when something touches us.
- **Before an upgrade, `pnpm harness:check` runs the real CLIs against a fake model.** Claude
  Code takes its API's address from `ANTHROPIC_BASE_URL`, and Codex from a `model_provider` in its
  `config.toml`. Both get a fake server on 127.0.0.1 that answers with replies written in advance
  and keeps every request. A proxy refuses everything else and notes where it was going. Each CLI
  gets an empty config folder of its own, so none of your settings or logins come in, and nothing
  is sent anywhere.

The requests are the interesting part. They show what a harness really sends, as opposed to what
its docs say:

- **Claude Code** adds its own system prompt blocks around yours: a billing header that names
  the caller (`cc_entrypoint`) and its instructions. The parts that change stay out of the system
  prompt: git status goes in a `<system-reminder>` at the start of your first message, and the
  folder, the OS and the date in a system message right after it. So the system prompt stays the
  same from reply to reply and the prompt cache holds. In a folder, it offers its whole toolset,
  including `AskUserQuestion` and subagents.
- **Claude Code records a session's system prompt at its first turn**, by default. It saves it in
  the session (a `prompt_snapshot`) and sends that copy on every resume and fork, whatever the
  next run appends (2.1.352). A prompt that changes mid-conversation loses the cache and, with
  thinking, the model's earlier reasoning, which the record avoids. pockagent appends the chat's
  system prompt, persona and memory, which you can change at any time, so it turns the record off
  (`systemPrompt.snapshot: false`) and pays for a cache miss only when you change one. The harness
  check shows a side question's own system prompt arriving.
- **What a session starts with has to be sent again, then.** When Claude Code picks up a chat that
  began elsewhere (another model, or another login), pockagent puts the chat so far in the first
  message, with a note in the system prompt saying so. A `/command` has to start its message, so
  then the chat so far goes in the system prompt itself, and in no message at all. With the record
  off, the next reply would lose it, so pockagent keeps that part with the session
  (`HarnessSession.preface`) and sends it after the chat's instructions on every run that carries
  the session on. The harness check starts a session with `/greet` after a chat and checks the
  resumed run still has the chat in its system prompt.
- **Codex** sends three or four developer messages before yours: its persona, the sandbox's rules,
  the skills it has and a `<tools>` list.
- **Codex's newest models (GPT-6) get no tool definitions at all.** Their tools are built in, and
  they call them by writing code that Codex runs (`functions.exec`). Older ones, like GPT-5.5,
  are still sent JSON tool schemas. So the folder check uses GPT-5.5: a fake can script a
  function call, but not the code a GPT-6 model would write.
- **Each reaches out on its own.** Claude Code tries `api.anthropic.com` for its newest model
  list, and Codex tries GitHub (for plugins and skills) and ChatGPT. The check fails on a host
  not seen before, to look at.
