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
- Each run takes one message, so earlier turns go in a `<history>` block (see [Context](context.md)).
  The inspector's Wire tab shows exactly that message (see [requests](requests.md)).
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

## Later

Codex works the same way with a ChatGPT subscription, and is a planned `CliProvider`. Turning
Claude Code's own tools on would let pockagent hand whole tasks to it. Then pockagent would be the
outer app and Claude Code the harness doing the work (ROADMAP.md, Phase 9).
