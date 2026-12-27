# Reasoning

Some models can think before they answer: write out working, check it, change their mind, then
reply. Providers call it extended thinking or reasoning effort. It helps with maths, code, and
anything with several steps. For simple questions it mostly costs time.

Thinking is output tokens, so you pay for it. A reply with a lot of thinking can cost several
times what the answer alone would.

## Why it helps

A model works out each token with one pass through its layers, the same amount of work for an easy
token as a hard one (see [how a model works](how-a-model-works.md#one-token-at-a-time)). It can't
stop and think between tokens. But each token it writes becomes input for the next, so writing
out working is a way to spend more passes on a problem: step two can build on step one because
step one is there in the text. That's why "think step by step" helped even before reasoning
models.

Reasoning models are trained for it. In [reinforcement learning](how-a-model-works.md#where-its-knowledge-comes-from)
they're given problems with checkable answers (maths, code with tests), and the thinking that led
to right answers is rewarded. They learn to try an approach, notice when it's wrong and back up.
Spending more compute while answering, rather than only on training, is called **test-time
compute**, and more thinking keeps helping on hard problems, up to a point.

It's still text the model wrote, not a log of how it got there. It's usually a fair guide to its
reasoning, but not always: a model can reach an answer one way and explain it another.

## Controlling it

AI SDK v7 has one option for every provider, `reasoning`, with levels from `none` through
`minimal`, `low`, `medium`, `high`, `xhigh` and `max`, plus `provider-default`. The SDK translates
it into each provider's own setting:

- **Anthropic's newer models** pick their own thinking budget (adaptive thinking), so the level
  becomes `output_config.effort`: low, medium, high, xhigh or max. Older ones take a token budget
  instead, `thinking.budget_tokens`, worked out as a share of the longest reply. Off is
  `thinking: { type: 'disabled' }`, except on models that can't stop thinking, which get the
  lowest setting they have.
- **OpenAI** takes `reasoning.effort` (or `reasoning_effort` on the older Chat Completions API).
- **Gemini** takes `thinkingConfig` in its `generationConfig`: a `thinkingLevel` on Gemini 3 and
  later, a `thinkingBudget` in tokens before that, where 0 is off.
- **SpaceXSI** (formerly xAI) takes `reasoning.effort` too, on the Responses API (12.9), but only some models take
  one: Grok 4.5 Low to High, 4.6 and later up to Extra high, and none of them Off, so pockagent
  offers Default, Low, Medium and High (`xaiThinking`, from the AI SDK's table of xAI's models;
  Extra high is left out of the picker for every provider). Grok 4 and 4.20's reasoning models
  think at their own pace, with no level to set, and the non-reasoning ones don't think. Grok
  sends a summary of its thinking without being asked, so it shows.
- **OpenRouter** takes `reasoning.effort` and passes it on to each model in its own terms. Its AI SDK
  provider doesn't read the SDK's `reasoning` option, so a small middleware moves the level into
  OpenRouter's own provider option (`withReasoning`). Its model list says which efforts each
  model takes (`reasoning.supported_efforts`), Max on some, and whether it has to think, so
  pockagent offers only those levels: a model that can't stop gets no Off, and refuses one with
  "Reasoning is mandatory".
- **Ollama** takes `think`, only true or false, so its thinking models offer Off and Medium (on).
  Its AI SDK provider sends `false` unless given a level, so for Default pockagent sends `true` to
  a model that thinks (`ollamaParams`).
- **LM Studio** takes `reasoning_effort` on its OpenAI-style API, but only as on or off: `none`
  turns thinking off, and any other level leaves it on. So its thinking models offer Off and
  Medium too. The thinking comes back in `reasoning_content`, a field OpenAI's own API doesn't
  have, so `@ai-sdk/openai` drops it; `@ai-sdk/openai-compatible`, made for servers that copy
  OpenAI's API, reads it.
- **Claude Code** takes `effort`, set on the run through the Agent SDK (`--effort` on the command
  line). With no level given it picks its own, Medium on the 5.5 models. Off is a separate
  switch, the SDK's `thinking: { type: 'disabled' }` (`--thinking=disabled`), and only some
  models honour it: its model list says which, as `supportsThinkingOff` (see below).

A model that doesn't take a level gets the nearest one below it, or above if there's nothing
below: Max on a model whose highest is High is sent High. Never down to Off, though: a level that
asks for thinking goes up instead, or to the model's default. The SDK warns, but the reply still
comes.

Each chat saves its level (`Chat.reasoning`), and the "Thinking: …" picker beside the model
changes it. It's only there for models that can think, which models.dev says as
`capabilities.reasoning`. Claude Code says itself, model by model, along with the levels each
takes (`capabilities.reasoningLevels`), so its picker leaves out what it can't do and
`levelToSend` steps a level down before it's sent. `shared/reasoning.ts` has the levels and
these rules; `ChatRunner` passes the level to `AgentRun.reasoning` in
`core/ai/loop/agent-loop.ts`.

### Side jobs think as little as they can

Titles, summaries, recaps and image descriptions ask for the least thinking the model takes
(`leastThinking`), whatever the chat's level: Off, or Low on a Claude Code model that can't stop. The reason is the output cap: thinking counts against `maxOutputTokens`, and a title
gets 30 tokens. A model that thinks by default, like gpt-5-nano (Medium), could spend all 30
thinking and write no title at all. gpt-5-nano can't turn thinking off, so the SDK raises Off to
its lowest, Minimal, as the stepping rule above says. A model that can't think is sent nothing.

Even Minimal thinks a little, and that still counts against the cap: on OpenRouter, a title on a
model that has to think spent 28 of its 30 tokens thinking and stopped with no title (7.8). So a
side job on a model whose least is above Off gets room for it, 1,024 tokens more (`roomFor`).

### Turning Claude Code's thinking off

Claude Code had two ways to turn thinking off: an environment variable,
`CLAUDE_CODE_DISABLE_THINKING=1`, and the Agent SDK's `thinking` option. We tried both on every
model it lists (6.39), at High, with a question worth thinking about:

| Models                                  | Variable          | `thinking: disabled` |
| --------------------------------------- | ----------------- | -------------------- |
| Haiku 4.5, Sonnet 4.6, Opus 4.6–4.8     | stops thinking    | stops thinking       |
| Sonnet 5, Opus 5                        | thinks a bit less | stops thinking       |
| Haiku, Sonnet and Opus 5.5, Fable 5–5.2 | goes on thinking  | goes on thinking     |

None refused. The newest models just went on thinking, as Anthropic's API does for a model that
can't stop. Claude Code's own model list says which ones can, in a field its SDK types don't
have yet, `supportsThinkingOff`, and it matched the runs exactly. So pockagent sends the SDK's
option and offers Off only where the list says it works (`thinkingOf` in
`core/ai/harness/claude-code/model.ts`). Haiku 4.5 has no effort levels, so it used to show no
picker, but it thinks unless told not to, so now its picker has Default and Off. A reply on Off
records it in Anthropic's words, `thinking: { type: 'disabled' }`, so it reads back as Off.

### Claude Code's thinking

A model's thinking can come back in full, summarised, or not at all, and the API request says
which (`thinking.display`). Claude Code, unless told, keeps it: each thinking block arrives with
its signature but no text. We tried every model on a Pro plan (7.14): with `thinking: { type:
'adaptive', display: 'summarized' }` all of them sent thinking. The 4.x models (Haiku 4.5, Sonnet
4.6) sent it in full, streaming in many pieces. The 5.x ones sent a short summary ("I'm checking
the numbers: the ball is $0.05…"), in one burst just before the reply. Adaptive is what Claude
Code uses anyway, and Haiku 4.5, which has no adaptive thinking of its own, took it too.

The summary costs time. Haiku 5.5's first words came 0.7 s later (median of five runs: 1.4 s
without, 2.1 s with). A reply that didn't think, as Sonnet 5.5 chose not to on the test
question, comes as fast as before. So chat replies ask for the summary, and their thought opens,
saying "Thinking…", as soon as the block starts (`reasoning-start`), so the wait shows something.
Titles, summaries and recaps (the model's `doGenerate`) don't ask: nothing shows their thinking.
`toStreamParts` in `core/ai/harness/claude-code/model.ts` turns `thinking_delta` into reasoning
parts. Claude Code's per-model usage also says how many tokens were thinking (`thinkingTokens`),
which the reply's usage now carries, as an API key's does.

## What was actually sent

The level you pick isn't always what goes out, so we read it back. The request body is the
provider's own words, after the SDK has translated and maybe stepped down, and `sentReasoning`
finds the setting in it for each provider. The agent loop reads it from the stream's
`start-step` part, which carries the body. AI SDK v7 leaves the body out unless `streamText` is
given `include: { requestBody: true }`, to save memory.

The reply saves both (`Message.reasoning`: `{ asked, sent }`). When they differ, its notes say
what was sent. The inspector shows the same for every request, with the budget when the
provider was sent tokens rather than a level.

### When a harness has the last word

Claude Code is a [harness](harnesses.md): it sits between pockagent and the model and makes its
own choices. It can send a different effort from the one it was given: lower, for its model or an
organisation's limit, or its own default when given none. It doesn't say so in the reply. But the
Agent SDK can ask it before the message goes: `getSettings()` returns `applied.effort`, the level
it will really send (null for a model without effort, like Haiku 4.5). The harness asks as each
run starts and reports that level in the body, so `sentReasoning` finds it like any other. Asked
for Extra high, Opus 4.6 is sent High. If it can't say within five seconds, or you stop the reply
first, the level asked for stands, so a stopped reply never waits on it.

## Seeing it

Thinking streams as `reasoning-delta` parts. We save it as a `reasoning` message part, and the UI
shows it collapsed under "Thought". Providers differ in what they send back. Some return the full
thinking, some a summary, some nothing. Where the text comes late or never, the start of a
thinking block (`reasoning-start`) already opens an empty thought that says "Thinking…" while
it's the latest part. A retry isn't ruled out by it, since nothing has been said yet.

Thinking takes time as well as tokens, and the time shows even when the text doesn't: the first
words wait until it's done. So each thought is timed, from its `reasoning-start` until anything
else arrives (12.13), and the reply says "Thought for 12s". An empty thought is saved only when it
took a second or more (`partsToSave`): then the time is all there is to show, as a plain row.

### Asking to see it

Thinking that happens isn't always sent back. Each provider sends the text only when the request
asks, and each asks in its own words. Without them a reply can think for a while and show nothing:

| Provider    | What asks for the thinking                                   | Without it (7.18's baseline)          |
| ----------- | ------------------------------------------------------------ | ------------------------------------- |
| Anthropic   | `thinking: { type: 'adaptive', display: 'summarized' }`      | Haiku 5.5 thinks at Default, sends "" |
| OpenAI      | `reasoning: { summary: 'detailed' }`                         | gpt-6-luna thinks, sends nothing      |
| Gemini      | `thinkingConfig: { includeThoughts: true }`                  | thinks at every level, sends nothing  |
| OpenRouter  | `reasoning: { enabled: true }` (it then asks Claude to show) | Claude as on a key: ""                |
| Claude Code | the Agent SDK's `thinking` option, as Anthropic's            | every block empty (7.14)              |

The AI SDK asks at a level for Anthropic and OpenAI, but not at Default, where it sends no setting
at all and leaves everything to the provider. The Claude 5 models (Sonnet 5, Opus 5, Haiku 5.5
and later) think at Default anyway, deciding for themselves how much (adaptive thinking), but
leave the text out (`display: 'omitted'` is their default). Opus 4.7 and 4.8 leave the text out
by default too, but don't think at all unless asked, like older Claude models. Those are two
separate defaults: whether a model thinks, and whether you see it. 7.18 took the second for the
first and turned Opus 4.7's thinking on at Default; the checkpoint review after it put that back.

So chat replies ask, at every level, wherever the model thinks: `ProviderDefinition.showThinking`
says how for each provider, and `core/ai/show-thinking.ts` adds it to replies, continues and
replays as middleware outside the recorder, so the inspector's Sent and Wire show it. At Default,
Anthropic asks for exactly the thinking the model does anyway, adaptive with no effort, just
shown; OpenRouter's `enabled: true` does the same for its Claude. Never at Off. Titles,
summaries and recaps don't ask: nothing shows their thinking, and a summary costs a little time.

What comes back is a **summary**, written by another model from the real thinking, which stays
hidden: Anthropic's newer models, OpenAI and Gemini all work this way. The thinking tokens are
billed whether you see the summary or not. And for OpenAI and Gemini the summary is best effort:
in 7.18's runs gpt-6-luna wrote one at Default once in three (the run that thought longest,
68 tokens) and every time at Low or Medium, and Gemini 3.5 Flash once in two at Default and
never at Low, for the same request. Short thinking often gets no summary.

## Two details that matter

- Anthropic signs its thinking blocks. While a tool round is in progress, the model needs those
  blocks back unchanged, so `runAgent` adds the provider's own response messages to the
  conversation, not our stored copy.
- Between turns, old thinking can be dropped, and `buildContext` drops it to save tokens. It
  costs the cache, though: a reply that thought in one of its tool calls had that thinking in the
  requests after it, so the next message's request differs from there and writes the rest of the
  reply to the cache again (see [prompt caching](prompt-caching.md#a-reply-goes-back-as-it-went)).
