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
remotely over HTTP, usually with OAuth sign-in. A third kind runs inside the app that hands it over:
pockagent gives Claude Code its tools for your chats as a server in pockagent's own process (the
Agent SDK passes the calls back), because a server is the one way to add tools to a harness that
has its own ([tools](tools.md#tools-that-act-on-the-app-itself)). Codex can't take one in-process,
so pockagent is a small remote server for it too, on 127.0.0.1 for one reply, with a token only that
reply's Codex has (`harness/our-server.ts`, 15.12).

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

## Servers on the web

A server on the web takes the same messages over HTTP. The current way, **Streamable HTTP**, has one
address: each message is a POST, and the answer to a request comes back as JSON or as a short stream
of server-sent events (SSE) that ends with it. The first answer can carry a session ID
(`Mcp-Session-Id`) to send with every request after. Older servers speak **HTTP+SSE**: a GET opens one
long event stream, whose first event says where to POST, and every answer arrives on that stream.

A server that wants you to sign in answers **401**. MCP's sign-in is OAuth 2.1, with three pieces of
discovery so an app needs nothing set up in advance:

1. The 401's `WWW-Authenticate` header points at the server's **protected resource metadata**
   (RFC 9728), which names its authorization server.
2. That server's **metadata** (RFC 8414) lists where to sign in, where to trade a code for a token,
   and where an app can **register** itself (RFC 7591), which pockagent does on first sign-in.
3. Sign-in is the **authorization code flow with PKCE**: the app makes a random secret, sends its
   hash with you to the sign-in page in your browser, and the page sends the browser back to a
   one-time address on `127.0.0.1` with a code. Only the app holding the secret can trade that code
   for tokens, so a code someone else catches is useless. Each token names the server it's for
   (`resource`, RFC 8707), so one server can't use it at another.

The access token goes with every request (`Authorization: Bearer …`) and runs out after a while; the
refresh token gets a new one without you. When even that's refused, you sign in again.

## In pockagent

MCP over stdio (9.6) and HTTP (9.7) are built, in `core/ai/mcp/`:

- **`client.ts`**, `McpClient`: the JSON-RPC above, over a `Transport`. We wrote it ourselves, about
  200 lines, rather than add the official SDK (which brings a server's dependencies too) or the AI
  SDK's client (which hands back its own tools, where ours need approvals and outside-text marks).
  `http.ts` is the second `Transport`: Streamable HTTP, falling back to HTTP+SSE when a server
  refuses its first POST, and asking `auth` for a token, renewed once on a 401. A server's headers
  and token are for it alone, so a redirect is followed only on its own address, and an older
  server can't name somewhere else to POST to. An answer stream that ends before its answer fails
  the call rather than leaving it waiting.
- **`oauth.ts`** and **`loopback.ts`**: the sign-in above. Tokens and the registration are kept in
  the Keychain (`mcp-secrets.json`), with the server's address: a server whose address changes (one
  of Claude Code's, say) signs in again rather than sending its old token to the new place. A
  refresh that gets no answer (you're offline) keeps the tokens; only a refusal means signing in
  again. A visit to the one-time address that doesn't carry this sign-in's `state` is turned away. A 401 that doesn't ask for a bearer token is a key the server
  didn't take, which signing in won't fix, so it says to check the server's headers instead.
- **`stdio.ts`**: starts the server through your login shell (`zsh -l -c 'exec "$0" "$@"' npx …`),
  because an app opened from the Dock doesn't get your terminal's PATH, so `npx` and `uvx` wouldn't
  be found. Lines that aren't JSON (a profile's greeting) are skipped; what it prints on stderr is
  its log, and the end of it says why it stopped.
- **`servers.ts`**, `McpServers`: each server starts the first time it's needed (a chat that has it
  sends, or Settings lists it), keeps running, starts again after a crash (after 1, 5, then 30
  seconds), and stops when you quit. One that fails to start waits before a send tries it again
  (a minute, 5, then 15), so a broken server costs one toast and one wait, not one per reply. A server runs in a process group of its own, so when it
  stops or crashes, what it started (`npx`'s child) goes too; quitting doesn't wait for one still
  starting.
- **`mcp-tool.ts`**: each server tool becomes one of ours, named `mcp__<server>__<tool>` as Claude
  Code names them, so the agent loop doesn't change: to the loop an MCP tool looks like any other.
  Every one asks first, because a server can do anything, and what it returns is outside text
  ([9.19](tools.md#pages-and-files-are-data-not-orders)). Text goes to the model; images and audio
  are only noted for now, and a result is cut at 50,000 characters.

You add servers in Settings → MCP servers (a form, or Claude Code's `mcpServers` JSON pasted in, with
`"url"` and `"headers"` for one on the web). Environment values and headers that look like keys go to
the Keychain, not settings.json. Every server that's on goes to every chat whose model takes tools;
the composer's plug menu turns one off for a chat. A web server that wants a sign-in shows **Sign in**
in Settings, and a chat that needs it asks in the reply: a card, "Linear needs you to sign in", whose
Sign in opens your browser, and the reply carries on with the server once you're in (Skip goes on
without it). The same card comes up mid-reply when a tool call finds the sign-in has run out.

**Each server costs tokens on every request.** Its tools' definitions go with every call, used or
not, the way ours do. Settings shows roughly how many for each server. A server with 30 tools can
add thousands of tokens, which is why agents increasingly load tools only when they're needed.

## Claude Code's servers

MCP's config has become a shared format: Claude Code, Claude Desktop, Cursor and others describe
servers the same way (`mcpServers`, each with a `command` or a `url`). pockagent reads the ones you
set up for Claude Code (9.24, `claude-code.ts`), without changing them: your user ones in
`~/.claude.json` go to every chat, and a folder's (in `~/.claude.json`, or its `.mcp.json`) to chats
linked to that folder. A `.mcp.json` comes with a repo, so it could start anything: pockagent asks
once per folder before using it, unless you already answered in Claude Code. One name in more than
one place is one server, as in Claude Code: the folder's own, then its `.mcp.json`'s, then the user
one.
A `${VAR}` that looks secret is filled in to run the server, and shown unfilled in Settings. `McpSetup` (`setup.ts`)
decides which servers each chat gets.

Claude Code in plain chat gets none of your servers, only pockagent's own tools for your chats
(`ourServer` in `core/ai/harness/claude-code/cli.ts`). In a folder it gets the servers above, sent
on its input (Agent SDK 0.3.333), not its command line, where anyone on the Mac could read their
keys with `ps`. A Claude Code before 2.1.326 can't read them there, so the chat says to update it
(`tooOld`), and the harness check runs a small MCP server to show it works.

Not supported yet: resources, prompts, and the requests a server can make of the client (sampling,
asking for roots). pockagent answers `ping`, and says it doesn't support the rest.
