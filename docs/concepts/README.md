# Concepts

Short explainers for the ideas behind an AI app, each tied to the code in this repo that does
it. Read them in order the first time; each one builds on the last.

1. [Models and providers](models-and-providers.md): what you're actually calling
2. [Tokens and cost](tokens-and-cost.md): what a model reads and writes, and what you pay for
3. [Context](context.md): why every request resends the whole conversation
   - [Transcription](transcription.md): turning audio into text a chat model can read
   - [Memory](memory.md): facts kept across chats, sent in every system prompt
4. [Compaction](compaction.md): making room in a long chat by summarising the start
5. [Prompts](prompts.md): the instructions we write, and the ones you write
6. [Streaming](streaming.md): how a reply arrives a few words at a time
7. [Requests](requests.md): exactly what goes to the model, and recording it
8. [Prompt caching](prompt-caching.md): paying less to resend the same start
9. [Messages and parts](messages-and-parts.md): how we store a reply that's more than text
10. [Reasoning](reasoning.md): models that think before they answer
    - [Structured output](structured-output.md): replies as JSON that fits a schema
11. [Tools](tools.md): letting a model ask us to do things
12. [The agent loop](agent-loop.md): tools in a loop is all an agent is
13. [MCP](mcp.md): tools from other programs, through one standard
14. [Harnesses](harnesses.md): Claude Code, Codex, and what pockagent does with them

These pages describe how things work as of the date in [CHANGELOG-AI.md](../CHANGELOG-AI.md).
This field moves fast, so when something here stops being true, fix the page and log the change.
