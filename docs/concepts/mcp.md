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

## What goes over the wire

MCP is **JSON-RPC 2.0**: each side sends small JSON messages. A request has an `id` and gets a
response with the same `id`; a notification has none and gets no answer. Over stdio each message is
one line. A session with a server that has tools looks like this:

```
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"pockagent","version":"…"}}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"github"}}}
→ {"jsonrpc":"2.0","method":"notifications/initialized"}
→ {"jsonrpc":"2.0","id":2,"method":"tools/list"}
← {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"create_issue","description":"…","inputSchema":{…}}]}}
   … later, when the model asks for the tool …
→ {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_issue","arguments":{…}}}
← {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Created #42"}]}}
```

That's all a tools-only client needs. The names and schemas from `tools/list` are what the model
sees, exactly like our own tools' definitions; `tools/call` is our `execute`. A result can say the
tool failed (`isError: true`), which is different from the call failing (a JSON-RPC `error`). A
stopped call is a notification, `notifications/cancelled` with the request's `id`.

## In pockagent

MCP over stdio is built (9.6), in `core/ai/mcp/`:

- **`client.ts`**, `McpClient`: the JSON-RPC above, over a `Transport`. We wrote it ourselves, about
  200 lines, rather than add the official SDK (which brings a server's dependencies too) or the AI
  SDK's client (which hands back its own tools, where ours need approvals and outside-text marks).
  HTTP (9.7) is a second `Transport`.
- **`stdio.ts`**: starts the server through your login shell (`zsh -l -c 'exec "$0" "$@"' npx …`),
  because an app opened from the Dock doesn't get your terminal's PATH, so `npx` and `uvx` wouldn't
  be found. Lines that aren't JSON (a profile's greeting) are skipped; what it prints on stderr is
  its log, and the end of it says why it stopped.
- **`servers.ts`**, `McpServers`: each server starts the first time it's needed (a chat that has it
  sends, or Settings lists it), keeps running, starts again after a crash (after 1, 5, then 30
  seconds), and stops when you quit.
- **`mcp-tool.ts`**: each server tool becomes one of ours, named `mcp__<server>__<tool>` as Claude
  Code names them, so the agent loop doesn't change: to the loop an MCP tool looks like any other.
  Every one asks first, because a server can do anything, and what it returns is outside text
  ([9.19](tools.md#pages-and-files-are-data-not-orders)). Text goes to the model; images and audio
  are only noted for now, and a result is cut at 50,000 characters.

You add servers in Settings → MCP servers (a form, or Claude Code's `mcpServers` JSON pasted in).
Environment values that look like keys go to the Keychain, not settings.json. Every server that's
on goes to every chat whose model takes tools; the composer's plug menu turns one off for a chat.

**Each server costs tokens on every request.** Its tools' definitions go with every call, used or
not, the way ours do. Settings shows roughly how many for each server. A server with 30 tools can
add thousands of tokens, which is why agents increasingly load tools only when they're needed.

Claude Code also speaks MCP. pockagent turns it off there for now (`mcpServers: {}` in
`core/ai/harness/claude-code/cli.ts`), because Claude Code runs as plain chat. Reading the servers
you set up for Claude Code is 9.24.

Not supported yet: resources, prompts, and the requests a server can make of the client (sampling,
asking for roots). pockagent answers `ping`, and says it doesn't support the rest.
