# Latency

How long you wait for a reply's first words. It's usually called **time to first token** (TTFT),
and it's what makes an app feel quick or slow, more than how fast the rest of the reply streams
in. The wait has several parts, and only the first is ours to shorten.

## What the wait is made of

1. **Getting the request ready.** pockagent builds the context (`core/ai/context/`), and the AI SDK
   turns it into the provider's format. A few milliseconds.
2. **Opening a connection.** A request goes over HTTPS, which needs a connection first:
   - **DNS** looks up the host's address. Usually cached by macOS, so about 1 ms; tens of ms
     when it isn't.
   - **TCP** connects: one round trip to the provider's nearest server.
   - **TLS** agrees on encryption: one more round trip with TLS 1.3.
3. **Sending it, and the provider accepting it.** The request travels up, the provider checks the
   key, picks a server and starts the answer: its headers come back.
4. **Queueing and prefill.** The model reads the whole prompt before it writes anything. A long
   chat or a big system prompt takes longer, and a prompt-cache hit skips most of the reading
   ([prompt caching](prompt-caching.md)). Busy hours add a queue.
5. **Thinking.** A model that thinks does it before its first words, or before its first words of
   answer if its thinking is shown ([reasoning](reasoning.md)). Seconds, depending on the level.

Then the first token, and the rest stream in ([streaming](streaming.md)).

## The part we can take out: the connection

A connection can be reused for the next request, so it only costs anything the first time. Two
things made that rare:

- **Node closes an idle connection after 4 seconds.** Main's `fetch`, which the AI SDK uses, comes
  from undici, Node's HTTP client, and its default `keepAliveTimeout` is 4 s, unless the server
  says how long it keeps one. The providers' servers don't say, so every message you sent more
  than 4 s after the last one opened a new connection.
- **Nothing connected before you asked.** The first request after opening the window always paid
  for the connection.

So since 12.15 (`core/ai/latency.ts`):

- **Connections stay open a minute** (`keepConnectionsOpen`): undici's global dispatcher keeps an
  idle one for 60 s. A server that says it keeps them for less still wins.
  - **Why a minute is safe:** if a server closed an idle connection first, a request could be
    written into it just as it closed, and fail. Review 3 opened one to each provider (no key)
    and left it idle: Anthropic, OpenAI, Gemini, xAI and OpenRouter all still had it open after
    150 s, and none sends a `Keep-Alive` header saying how long it would wait.
- **The window opens one** (`warmConnection`): when the window opens, and again as you start
  typing if it has gone, main sends a GET to one of the provider's own URLs (its definition's
  `warmUrl`), with no key and no body. The small error that comes back is read and thrown away,
  which leaves the connection open in undici's pool for your request. It's skipped while a
  connection to that host was used in the last 50 s, for local models (on your Mac already),
  for Claude Code and Codex (which make their own requests), and in Local only mode.
  - **Not HEAD:** undici closes a connection after answering a HEAD request, so warming with one
    did nothing. Nor any path the server answers by closing (xAI's root did); each provider's
    `warmUrl` was checked to leave the connection open.

## What it saves

Measured on 15 December 2026, from a home connection in the UK where a round trip to the
providers' nearest servers is about 17 ms.

Opening a connection, without a key (median of 5): DNS 1 to 2 ms (cached), TCP 16 to 17 ms, TLS
21 to 28 ms. A request's answer (a small error) came back 30 to 100 ms sooner on an open
connection than on a new one.

First words, cold (a new connection) against warm (one already open), with a real "Say hi" and
thinking off (median of 3, 2 for xAI; about $0.025 in all):

| Model                     | Connecting | First words cold | First words warm | Saved  |
| ------------------------- | ---------- | ---------------- | ---------------- | ------ |
| Claude Haiku 5.5          | 42 ms      | 500 ms           | 433 ms           | 67 ms  |
| GPT-5.4 nano              | 39 ms      | 713 ms           | 579 ms           | 134 ms |
| Gemini 3.5 Flash-Lite     | 79 ms      | 580 ms           | 528 ms           | 52 ms  |
| Grok 4.20 (non-reasoning) | 134 ms     | 916 ms           | 715 ms           | 201 ms |

Two things to notice:

- **A new connection costs more than its handshake.** OpenAI's took 39 ms to open but its first
  words came 134 ms later than on an open one, and xAI's 134 ms against 201 ms. A fresh
  connection starts slow (TCP sends little at first until it knows the line is good), and the
  provider's edge may open its own connection inward for it.
- **Most of the wait is the model.** Even warm, 430 to 720 ms pass before the first words, for a
  tiny prompt with thinking off. With a long chat, a cold cache or thinking, that part grows to
  seconds, and nothing on our side touches it. Prompt caching (a warm cache) and a smaller model
  are the levers there.

On a slower network, or one far from the providers' servers, a round trip can be 100 ms or more,
and the connection's share grows with it: two round trips before anything is sent.

## Harnesses

Claude Code and Codex run as programs pockagent starts for each reply. `pnpm harness:check` times
them against a fake API that answers at once: their first words came 45 to 170 ms after asking,
from a scratch config folder with no login to check online. So starting the program is not what
makes Claude Code's replies slow to start in everyday use (DECISIONS says about 1.5 s to the first
words), since its plain chat already turns your MCP servers, skills and settings files off. The
rest is most likely the real API's own wait (the 430 to 720 ms above, more for Sonnet than
Haiku) and the requests the CLI makes for itself before it sends yours, such as checking its
login. That hasn't been measured yet: it's the first step of starting them early, a task of its
own (ROADMAP).

## Seeing it

With Record requests on, the inspector splits each request's wait (`timeConnection`, which listens
to undici's diagnostics channels for the request it's timing):

- **Connecting:** how long opening a connection took, or **Already open** when one was reused.
- **Answer began:** when the provider's answer started (its headers). It has the request now.
- **First words:** when the first text or thinking arrived. The gap from Answer began is the model
  queueing, reading the prompt and thinking.

A harness's requests aren't timed this way: the CLI makes them, not main's `fetch`.
