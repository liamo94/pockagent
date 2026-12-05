# The agent loop

An agent is a model with tools, running in a loop:

```
loop:
  reply = model(conversation, tools)
  add reply to conversation
  if reply asks for no tools: stop
  run each tool it asked for
  add the results to conversation
```

That's it. Claude Code, Codex and most other agents are this loop, plus good tools, careful
prompts, and rules about what may run without asking. The behaviour that looks like planning
("read the file, then fix the bug, then run the tests") is the model choosing tools one round at
a time based on what came back.

## In pockagent

`runAgent` in `core/ai/loop/agent-loop.ts` is about 60 lines. Read it alongside
`agent-loop.test.ts`, which fakes a model that asks for a tool, gets the result, and answers.

Each step:

1. `streamText` sends the conversation and tool definitions. The tools have no `execute`
   function, so the SDK hands tool calls to us and doesn't run them itself.
2. Text, thinking and tool calls stream out as `AgentEvent`s. `ChatRunner` turns them into
   message parts. When the call finishes, a `step-usage` event says what it used, so a run that's
   stopped or fails in a later step still keeps the counts of the steps before.
3. If the model asked for tools, `runTool` checks for approval, runs each one, and records the
   result. Then the loop goes round again.
4. `maxSteps` (20 by default) stops a confused model from looping forever.

Plain chat goes through the same loop with no tools, so it always stops after one step.

## Why we wrote it ourselves

The AI SDK can run this loop for you with `stopWhen`. We wrote it out because it's the part worth
understanding, and because approvals need to pause in the middle of it. If it starts to need more
than we want to maintain (parallel tool calls, retries), switching to the SDK's loop is an option.
