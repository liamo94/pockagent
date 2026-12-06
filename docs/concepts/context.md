# Context

Models remember nothing between requests. Each call starts from zero, so to continue a chat you
send the whole thing again: the system prompt, every earlier message, and the new one. That bundle
is the **context**.

This has consequences:

- Long chats get slower and more expensive with every turn, because each turn resends everything.
- Editing an earlier message is easy. You change what you send next time, and the model never
  knows it was different.
- Anything the model should know has to be in the context. "Memory" features in chat apps are just
  text that gets added to the context for you.

## How pockagent builds it

`core/ai/context/build-context.ts` turns saved messages into the request:

- Your custom instructions, or the chat's own system prompt, become the **system prompt**
  (`instructions` in the AI SDK). While a chat has no tools, which is every chat for now, the
  system prompt starts with a note saying so (`no-tools.md`, see [prompts](prompts.md)).
- Your messages become `user` messages. Text attachments are pasted in, wrapped in
  `<file name="...">` tags. Images go as image files, which vision models can read.
- Replies become `assistant` messages. A reply that used tools becomes several messages, because
  models expect tool use as a back-and-forth (see [Tools](tools.md)).
- Thinking from earlier turns is left out. Providers don't need it once the turn is over, and it
  would cost tokens on every request.
- Failed replies are left out, even if some text arrived before the error, so the model never
  sees half an answer as something it said. Empty replies are left out too. Replies you stopped
  stay in: you saw them and carried on.
- Once a chat has been compacted, the latest summary stands in for every message before it, and
  goes in the system prompt (see [compaction](compaction.md)).

`build-context.test.ts` shows the exact shapes. `estimateTokens` measures roughly how big the
result is; see [tokens and cost](tokens-and-cost.md#estimating).

## Summarising

A chat can't grow forever: every model has a limit on how much context it reads. One way to make
room is to replace older turns with a **summary**: a few hundred words that keep the gist (what
you're trying to do, what was decided, the exact names and numbers) and drop the wording.

`core/ai/context/summariser.ts` writes them. `Summariser` takes messages as `buildContext` makes
them and writes them out as a plain **transcript** ("User: …", "Assistant: …"), with stand-ins
like `[an image]` for things a text model can't read. That goes to a model as one document, under
the `summary.md` prompt, rather than as a conversation. Sent as a conversation, a model tends to
carry on chatting instead of stepping back to describe it.

- **Which model.** Summarising is easy, so it uses the same small, cheap model as titles
  (`pickSmallModel`). If the chat is too long for that model, it uses the chat's own model, which
  has read the whole chat before.
- **When even that's too small,** turns are left out of the transcript, and the transcript says
  so. The newest stay, and so does the first, which usually says what the chat is for. Better a
  summary of most of the chat than none.
- **An earlier summary** can be passed in with the turns that came after it. The prompt asks the
  model to fold it in, so summaries can build on each other as a chat keeps growing.

Summaries lose detail by design, so we only use them where that's the point: Copy summary, Move to
a new chat, and [compaction](compaction.md), which swaps old turns for a summary before a request
would overflow.

## Claude Code is different

Claude Code takes one new message per run, not a conversation. So for Claude Code we put the
earlier turns inside a `<history>` block at the top of your latest message
(`core/ai/harness/claude-code/model.ts`, `toClaudeInput`). Same idea, different packaging.
