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

- Your custom instructions become the **system prompt** (`instructions` in the AI SDK).
- Your messages become `user` messages. Text attachments are pasted in, wrapped in
  `<file name="...">` tags. Images go as image files, which vision models can read.
- Replies become `assistant` messages. A reply that used tools becomes several messages, because
  models expect tool use as a back-and-forth (see [Tools](tools.md)).
- Thinking from earlier turns is left out. Providers don't need it once the turn is over, and it
  would cost tokens on every request.
- Failed replies are left out, even if some text arrived before the error, so the model never
  sees half an answer as something it said. Empty replies are left out too. Replies you stopped
  stay in: you saw them and carried on.

`build-context.test.ts` shows the exact shapes. `estimateTokens` measures roughly how big the
result is; see [tokens and cost](tokens-and-cost.md#estimating).

## Claude Code is different

Claude Code takes one new message per run, not a conversation. So for Claude Code we put the
earlier turns inside a `<history>` block at the top of your latest message
(`core/ai/harness/claude-code/model.ts`, `toClaudeInput`). Same idea, different packaging.
