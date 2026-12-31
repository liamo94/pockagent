# Concepts

Short explainers for the ideas behind an AI app, each tied to the code in this repo that does
it. Read them in order the first time; each one builds on the last.

1. [How a model works](how-a-model-works.md): what happens between your prompt and its reply
2. [Models and providers](models-and-providers.md): what you're actually calling
3. [Tokens and cost](tokens-and-cost.md): what a model reads and writes, and what you pay for
4. [Context](context.md): why every request resends the whole conversation
   - [Transcription](transcription.md): turning audio, and a video's sound, into text a chat
     model can read, and telling who said what
   - [Speech](speech.md): the other way, reading a reply aloud with a Mac voice or OpenAI's
   - [Memory](memory.md): facts kept across chats, sent in every system prompt
   - [Retrieval](retrieval.md): searching a long document rather than sending it whole, by keyword
     and by meaning (embeddings), and a project's knowledge folder searched both ways at once
5. [Compaction](compaction.md): making room in a long chat by summarising the start
6. [Prompts](prompts.md): the instructions we write, and the ones you write
   - [Review commands](review-commands.md): `/code-review` and the rest are saved prompts, and
     who expands them
7. [Streaming](streaming.md): how a reply arrives a few words at a time
   - [Latency](latency.md): what the wait for the first words is made of, and the part we cut
8. [Requests](requests.md): exactly what goes to the model, and recording it
9. [Prompt caching](prompt-caching.md): paying less to resend the same start
10. [Messages and parts](messages-and-parts.md): how we store a reply that's more than text
11. [Reasoning](reasoning.md): models that think before they answer
    - [Structured output](structured-output.md): replies as JSON that fits a schema
12. [Tools](tools.md): letting a model ask us to do things
    - [Image generation](image-generation.md): pictures from image models, which a chat model
      asks for with a tool
13. [The agent loop](agent-loop.md): tools in a loop is all an agent is
14. [MCP](mcp.md): tools from other programs, through one standard
    - [Skills](skills.md): instructions the model loads only when a task needs them
15. [Harnesses](harnesses.md): Claude Code, Codex, and what pockagent does with them

These pages describe how things work as of the date in [CHANGELOG-AI.md](../CHANGELOG-AI.md).
This field moves fast, so when something here stops being true, fix the page and log the change.
