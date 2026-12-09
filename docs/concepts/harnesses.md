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
  folder. It's plain chat.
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

## A shortcut as a model

Apple Intelligence's on-device model has no HTTP API: apps reach it through Swift (the Foundation
Models framework) or through Shortcuts' "Use Model" action. pockagent takes the second route for
now (`core/ai/harness/shortcuts/model.ts`). You make a shortcut called "Ask pockagent" once (text in,
Use Model, its response out), and each reply runs `shortcuts run "Ask pockagent"` with the chat
written to a file:

- Like Claude Code, it takes one text, so the system prompt, earlier turns (in `<history>`) and your
  latest message go as one piece (`shortcutPrompt`). Images and PDFs can't go; they're named.
- It gives one text back when it's done, so the reply arrives all at once: no streaming, and no
  token counts, so usage is estimated.
- A schema can only be asked for in words (`holdsToSchema: false`, see
  [structured output](structured-output.md)).
- What went wrong comes as text on stderr, so `shortcutError` sorts it into pockagent's kinds:
  a missing shortcut, a chat too long for the 4K window, Apple Intelligence turned off.

It's the same trick as the Claude Code wrapper, a few lines of `LanguageModelV4` around a program
that isn't an API, and the slowest way to reach the model. A small Swift helper would stream and
know the real window; that's on the roadmap.

## Later

Codex works the same way with a ChatGPT subscription, and is a planned `CliProvider`. Turning
Claude Code's own tools on would let pockagent hand whole tasks to it. Then pockagent would be the
outer app and Claude Code the harness doing the work (ROADMAP.md, Phase 9).
