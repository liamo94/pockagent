# Messages and parts

A chat is a list of messages, each from the `user` or the `assistant`. In plain chat a reply is
just text. Once reasoning and tools come in, one reply holds several kinds of content, in order:

```
reasoning   "The user wants the time. I'll check."
text        "Let me check."
tool        get_time({}) → "12:00"   (state: done)
text        "It's noon."
```

So pockagent stores each message as a list of **parts** (`MessagePart` in `shared/types.ts`):

| Part        | What it holds                                                                |
| ----------- | ---------------------------------------------------------------------------- |
| `text`      | Something to show you. Copy, Paste back and search use only these.           |
| `reasoning` | The model's thinking before it answered. Shown collapsed.                    |
| `tool`      | One tool call: name, input, state (running, done, error, denied), and output |

The AI SDK and the providers use the same idea, which is why this maps neatly onto them. We merge
a tool call and its result into one part because that's how you'd want to see it. `buildContext`
splits them apart again for the model.

## Storage

Parts are saved as JSON in the `messages.parts` column. The plain text also goes in
`messages.content` so full-text search keeps working. Each message also records:

- `parentId`: the message before it. A chat is a tree, not a list: editing a message adds a new
  one with the same parent, so the two are siblings and each starts its own branch. The chat
  remembers which branch is on screen by its last message (`chats.leaf_id`), and `listMessages`
  walks up the parents from there. Everything that builds a request reads that list, so the model
  only ever sees one branch, as if the others never happened.
- `branch`: which version of itself a message is ("2 of 3"), worked out whenever a message is read.
  Deleting a version (`deleteVersion`) soft-deletes it and everything below it, then shows a
  sibling; Undo clears `deleted_at` on just those rows.
- `comparedWith`: side by side, two models answer one message at once, as two siblings that name
  each other. Only one is on the branch, so the model never sees the other; the screen shows both
  until you keep one, which turns them into ordinary versions.
- `usage`: tokens the reply used. See [Tokens and cost](tokens-and-cost.md).
- `finishReason`: why the model stopped writing, e.g. `length` when it was cut off. See
  [Streaming](streaming.md#why-a-reply-ends).

Migration 2 in `core/storage/sqlite-chat-store.ts` converted v1's text-only messages.
