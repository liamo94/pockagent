# Tools

A model can only write text. **Tools** let it get things done anyway: we describe some functions,
and the model can reply "call `web_search` with `{ query: "..." }`" in place of an answer. We run
the function and send back the result. The model then carries on, now knowing the answer.

The model never runs anything. It asks, and our code decides what happens.

## What the model sees

For each tool, a name, a description and a JSON Schema for its input. In pockagent that's the
`Tool` interface (`core/ai/tools/tool.ts`), with the schema written in zod. The AI SDK converts it
to JSON Schema for the provider.

## How a tool call travels

1. We send the conversation plus the tool definitions.
2. The reply contains a tool call: an ID, a tool name, and input that should match the schema.
3. We run the tool and add a `tool` message with the result, tagged with the same ID.
4. We call the model again with all of that. See [The agent loop](agent-loop.md).

The SDK checks the input against the schema. If it doesn't fit, the SDK sends the model the
validation error itself, and the model usually corrects itself on the next step.

## Approvals

Some tools are safe to run without asking, like reading the time. Others change things or send
your data somewhere. Coding agents ask before running commands or editing files, and so will
pockagent. A tool with `needsApproval: true` waits for an `Approver` (`core/ai/tools/approval.ts`).
The popup can't ask yet, so for now those tools are refused, and the model is told you said no.

## What exists today

The interface, the registry, approvals and the loop are built and tested. No tools ship yet. Web
search and fetching a URL come first (ROADMAP.md, Phase 3), then [MCP](mcp.md) servers.
