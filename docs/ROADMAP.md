# Roadmap

Everything we want to build after v1, roughly in the order we plan to build it. Phases are a guide, not a
contract: pull things forward when they turn out to be cheap. When something ships, move it into
[DECISIONS.md](DECISIONS.md) and delete it here.

The core loop stays the priority: hotkey in, ask, paste the answer back. Each phase should make that loop
faster or let it reach further into what you're doing.

## Phase 1: Faster quick loop

Small to build, and they make every chat better.

- **Act on selected text:** select text in any app, press a hotkey, and pick Rewrite, Translate, Fix grammar,
  Explain, or any saved prompt. The result can replace the selection in place or open as a chat.
- **Saved prompts as slash commands:** `/tldr`, `/reply-email`, `/fix-code` and your own. Each can set its
  own model, system prompt and attachments. Run them from the composer, ⌘K, or the selected-text hotkey.
- **Screenshot to ask:** a hotkey that captures a region of the screen and attaches it to a new chat.
- **Paste options:** paste only the code block, paste as plain text, or pick which reply to paste.
- **Quick answer mode:** one-line questions get the answer in a small popup that fades away, without
  opening the full chat.
- **Drag and drop more file types:** PDFs, folders, and audio (transcribed before sending).

## Phase 2: Model controls

- **Reasoning controls:** turn extended thinking on or off and set its effort per chat or per saved prompt.
  The plumbing is done: `AgentRun.reasoning` takes the AI SDK's level, and thinking already shows in a
  collapsible block. What's left is the picker and saving the choice.
- **Per-chat system prompts and personas:** save a system prompt and model together as a persona and switch
  personas from ⌘K or the header.
- **Token and cost counts** on each message, a running total per chat, and monthly spend in Settings. Usage is
  already saved on every reply.
- **Inspector:** a panel (dev mode, or opt-in) showing exactly what went to the model and what came back: system
  prompt, history, tool definitions, tool calls, thinking, token counts, timing and cost. The fastest way to see
  how context and the agent loop really behave.
- **Alternate reply branches:** keep every regenerated reply and flip between them. Fork a new chat from
  any message.
- **Side by side:** send one prompt to two models and compare the replies.
- **More providers:** Gemini, OpenRouter, and local models through Ollama or LM Studio.

## Phase 3: Tools, MCP and agents

The big step: pockagent goes from chat to agent.

- **First tools:** web search and fetch a URL. They're low risk and useful in almost every chat.
- **MCP servers:** add local and remote MCP servers (Calendar, Gmail, Notion, files) in Settings, and turn
  them on or off per chat.
- **Claude Code with tools on,** and **Codex** on your ChatGPT plan, the same way Claude Code works today.
- **Skills and plugins:** load Claude Code skills, plugins and slash commands, and let users install their own.
- **Approvals:** when an agent wants to run a command, edit a file or send something, ask in the popup.
  Settings controls what's always allowed.
- **Project folders:** point a chat at a directory so the agent works there.
- **Background tasks:** "do this and ping me when done." Uses the menu bar states and notifications we
  already have.
- **Scheduled prompts:** "every weekday at 9, summarize my calendar." Results show up as unread chats.

## Phase 4: Context from your Mac

- **Know where you came from:** the frontmost app, the browser tab's URL and title, the Finder selection.
  Attach any of them with one click.
- **Per-app behaviour:** pick a default persona or prompt per app (Mail gets an email tone, Xcode gets code).
- **Clipboard history:** attach anything you copied recently, not just the latest item.
- **Voice input:** hold a key and speak. Optionally read replies aloud.

## Phase 5: Organizing chats

- Pin and star chats.
- Folders or tags, and archive.
- Better search: filter by model, date, and chats with attachments.
- Export a chat as Markdown, or copy a share link once accounts exist.

## Ongoing: learning

The repo is also how we keep up with AI. See [concepts/](concepts/README.md) and
[CHANGELOG-AI.md](CHANGELOG-AI.md).

- Update the concept page whenever its code changes, and log outside changes in CHANGELOG-AI.md.
- Add a concept page with each new idea we build (compaction, prompt caching, MCP, structured output).
- When upgrading the AI SDK or Agent SDK, read their changelogs and note what's new and worth trying.

## Ongoing: UX and UI polish

Do these alongside every phase, not at the end.

- **Settings and customization:**
  - Themes beyond Mangle, accent colour, font and font size, compact mode.
  - Window size, position and opacity, and whether it opens at the cursor or under the icon.
  - Every shortcut rebindable, including in-app ones.
  - Choose the title model, notification style and menu bar icon style.
  - Default model per provider and per persona.
- **UX:**
  - Onboarding for new users: add a key or connect Claude Code, try the hotkey, try paste-back.
  - Clearer errors with a suggested fix (bad key, rate limit, out of credit).
  - Keyboard access for everything, and VoiceOver labels.
  - Faster first words: warm up connections when the window opens.
- **UI polish:** smoother streaming and animations, better code blocks (language label, copy, wrap toggle),
  tables and maths in Markdown, image previews, empty states.
- **Usage dashboard:** spend by model and day.

## Before a public release

- Signing, notarization and auto-update.
- Check Anthropic's terms on Claude.ai login in third-party apps (see DECISIONS.md) before shipping Claude
  Code support publicly.
- Crash reporting (opt-in) and a feedback link.
- A website and a download page.

## Later

- Accounts and sync across Macs, through the `ChatStore` interface.
- Windows and Linux, through `src/main/platform/`.
- An iPhone companion that shares chats.
