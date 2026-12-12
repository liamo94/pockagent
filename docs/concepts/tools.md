# Tools

A model can only write text. **Tools** let it get things done anyway: we describe some functions,
and the model can reply "call `web_search` with `{ query: "..." }`" in place of an answer. We run
the function and send back the result. The model then carries on, now knowing the answer.

The model never runs anything. It asks, and our code decides what happens.

## What the model sees

For each tool, a name, a description and a JSON Schema for its input. In pockagent that's the
`Tool` interface (`core/ai/tools/tool.ts`), with the schema written in zod. The AI SDK converts it
to JSON Schema for the provider.

The provider writes those definitions into the prompt as text, near the system prompt (see
[a chat is one long document](how-a-model-works.md#a-chat-is-one-long-document)). Three things
follow:

- **The description is a prompt.** It's all the model knows about when to use a tool. "Search the
  web" gets used less well than "Search the web for anything that may have changed since your
  training, like news, prices or versions".
- **Every tool costs tokens on every request**, used or not. Ten tools with long schemas can be
  thousands of tokens. They come first in the request, so they're cached with the system prompt,
  and adding or changing one starts the [cache](prompt-caching.md) over.
- **More tools, more mistakes.** With many similar tools the model picks the wrong one more often.
  That's why agents tend to load tools only when they're needed.

The model learned to call tools in post-training, from examples in its chat template. A call is
the model writing text in that format, and the provider turning it back into JSON.

## How a tool call travels

1. We send the conversation plus the tool definitions.
2. The reply contains a tool call: an ID, a tool name, and input that should match the schema.
3. We run the tool and add a `tool` message with the result, tagged with the same ID.
4. We call the model again with all of that. See [The agent loop](agent-loop.md).

The SDK checks the input against the schema. If it doesn't fit, the SDK sends the model the
validation error itself, and the model usually corrects itself on the next step.

A reply can ask for **several tools at once**, say three searches. Each gets its own ID, and all
the results go back together before the next call. `runAgent` runs them one after another, so an
approval can't be asked twice at once; running them side by side would be faster.

## Choosing whether to call one

By default the model decides: it can answer, or call a tool, or both. The API also has
**tool choice**: `auto` (the default, what pockagent uses), `required` (must call one), `none`
(mustn't, though it can still see them) or a named tool (must call that one). Forcing a tool is
how some apps get [structured output](structured-output.md) from a model that has no JSON mode:
define one tool whose input is the shape you want, and make the model call it.

## Approvals

Some tools are safe to run without asking, like reading the time. Others change things or send
your data somewhere. Coding agents ask before running commands or editing files, and so will
pockagent. A tool with `needsApproval: true` waits for an `Approver` (`core/ai/tools/approval.ts`).
The popup can't ask yet, so for now those tools are refused, and the model is told you said no.

## Before tools: you run the command

A tool result is only text that says what happened. pockagent's `!` commands (8.5) show it from
the other side: `!git diff` in the composer runs on your Mac, and its output joins your message
as `$ git diff` with its exit code, which is what a shell tool would hand back. The difference
is who picks the command. With tools the model asks for one, and the loop runs it and sends the
result; with `!` you do, before the model sees anything. Both need the same care, which is why
`!` asks the first time in each folder, the way tools will ask for approval.

## What exists today

The interface, the registry, approvals and the loop are built and tested. No tools ship yet. Web
search and fetching a URL come first (ROADMAP.md, Phase 9), then [MCP](mcp.md) servers.
