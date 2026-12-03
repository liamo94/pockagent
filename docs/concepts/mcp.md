# MCP

The **Model Context Protocol** is an open standard for giving AI apps tools and data from other
programs. Anthropic published it in late 2024, and most AI apps and agents now support it.

Without MCP, every app writes its own Gmail tool, its own GitHub tool, and so on. With MCP, someone
writes a GitHub **server** once, and any app with an MCP **client** can use it.

A server can offer:

- **Tools**: functions the model can call, just like [our tools](tools.md).
- **Resources**: data the app can read into context, like files or records.
- **Prompts**: ready-made prompt templates.

Servers run either on your machine, where the app starts them and talks over stdin and stdout, or
remotely over HTTP, usually with OAuth sign-in.

## In pockagent

Not built yet (ROADMAP.md, Phase 9). The plan: an MCP client in `core/ai/` that connects to the
servers you add in Settings, lists their tools, and registers each one in the `ToolRegistry` as a
`Tool` whose `execute` forwards the call to the server. The agent loop doesn't need to change,
because to the loop an MCP tool looks like any other tool.

Claude Code also speaks MCP. pockagent turns it off there for now (`mcpServers: {}` in
`core/ai/harness/claude-code/cli.ts`), because Claude Code runs as plain chat.
