# Reasoning

Some models can think before they answer: write out working, check it, change their mind, then
reply. Providers call it extended thinking or reasoning effort. It helps with maths, code, and
anything with several steps. For simple questions it mostly costs time.

Thinking is output tokens, so you pay for it. A reply with a lot of thinking can cost several
times what the answer alone would.

## Controlling it

AI SDK v7 has one option for every provider, `reasoning`, with levels from `none` through
`minimal`, `low`, `medium`, `high`, `xhigh` and `max`, plus `provider-default`. The SDK translates
it into each provider's own setting. `AgentRun.reasoning` in `core/ai/loop/agent-loop.ts` passes it
through. Nothing sets it yet: choosing it per chat or per saved prompt is in ROADMAP.md, Phase 6.

Which models can reason comes from models.dev, as `capabilities.reasoning` on each model.

## Seeing it

Thinking streams as `reasoning-delta` parts. We save it as a `reasoning` message part, and the UI
shows it collapsed under "Thought". Providers differ in what they send back. Some return the full
thinking, some a summary, some nothing.

## Two details that matter

- Anthropic signs its thinking blocks. While a tool round is in progress, the model needs those
  blocks back unchanged, so `runAgent` adds the provider's own response messages to the
  conversation, not our stored copy.
- Between turns, old thinking can be dropped, and `buildContext` drops it to save tokens.
