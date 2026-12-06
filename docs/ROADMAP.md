# Roadmap

Everything we want to build after v1, in the order we plan to build it, split into small tasks.
[FEATURES.md](FEATURES.md) says what each feature is and why it matters; this file says when, and
in what steps. Phases are a guide, not a contract: pull things forward when they turn out to be
cheap. When a task ships, describe it in [DECISIONS.md](DECISIONS.md) and delete it here.

Add ideas we missed as we go. When a task turns up something worth doing later (a follow-up, a
bug, a better way), add it to [FEATURES.md](FEATURES.md) and give it a task here in the phase it
fits, in the same PR, rather than leaving it in a PR description or a chat. Say so in the PR, so
it gets a look at review.

Each task is roughly one PR. Tasks are numbered by phase (2.4 is Phase 2, task 4) so they can refer
to each other. "Concept page" means the change adds or updates a page in
[concepts/](concepts/README.md).

## The order, and why

1. **Phases 1 to 3 fix what breaks and make the app easier to see into.** Phase 1, done, made long
   chats keep working and errors say what to do. Phase 2, done, put every command in ⌘K and on the
   keyboard. ⌘K and the inspector come early because every later phase adds commands, and every
   AI feature is easier to build and learn from when you can see the exact request.
2. **Phases 4 to 6 improve the everyday loop:** the quick loop, how replies look, and control over
   the model and its context.
3. **Phase 7 adds privacy before Phase 8 starts pulling files into chats,** and Phase 9 lets the
   model act through tools.
4. **Phases 10 and 11 reach further into your Mac and organise a growing history.**

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in Phase 4 turns out to be cheap, pull it forward.

## Phase 3: Tokens, cost and the inspector

See exactly what goes to the model and what it costs. Most of this phase is for learning.

5. **Replay a request** with a different model, reasoning level or system prompt. The record
   leaves attachments out (named by their size), so a replay rebuilds the request from the chat
   rather than resending the record. Let the Diff tab compare a replay with the request it
   replays, not only with the last one in the chat.
8. **Token counter in the composer.** The estimate (`estimateTokens`) as you type, checked with
   the provider's counting endpoint where there is one, against the model's limit. Also start the
   chat's size from the last reply's real count, the provider's own count of what it was sent
   (`contextTokens`; `inputTokens` adds up every call a reply made), and estimate only what's been
   added since, so the bar and compaction drift less. Not for
   Claude Code as is: its count includes its own prompt (about 570 tokens with Haiku) and the way
   the harness wraps the history, which grew faster than the chat.
10. **Usage.** Monthly spend in Settings, a dashboard by model and day, and Usage in ⌘K. Titles
    save no usage yet: record every model call, titles included, somewhere the dashboard can add
    up by model and day.
11. **Check Claude Code's too-long refusal.** Its models have limits now, so the bar and compaction
    work before a refusal. The refusal itself, our backstop, is still untested against the real
    CLI: send Haiku 4.5 (200K) a chat that's too long and see what `classifyError` gets.
12. **Why a request missed the cache.** Anthropic's cache diagnostics (beta
    `cache-diagnosis-2026-04-07`): send the previous reply's message id, and the response says
    where this request stopped matching it. Show that in the inspector next to Prompt cache, so
    "None" comes with a reason. `@ai-sdk/anthropic` 4.0.95 has no option for it, so check a newer
    version first. Concept page: prompt caching.
13. **Keep the cache across a pause.** The cache lasts 5 minutes, so a reply after a longer pause
    writes the whole chat again. Try both ways and compare the cost in the inspector: re-send the
    last request with `max_tokens: 0` shortly before the 5 minutes run out, which Anthropic bills
    as a cache read (not streamed: it refuses `max_tokens: 0` with `stream: true`), or the 1-hour
    cache. A 1-hour write costs 2× input, and models.dev's `cache_write` is the 5-minute price, so
    `ModelPrice` needs a second write price, and usage needs Anthropic's split of writes by TTL
    (`cache_creation.ephemeral_1h_input_tokens`), which `@ai-sdk/anthropic` doesn't pass on yet.
    Only for the chat you're in, and a few times at most. Concept page: prompt caching.
14. **Automatic caching, to compare.** Anthropic can place the breakpoint itself and move it as the
    chat grows (`cacheControl` as a top-level Anthropic provider option). Try it against our two
    breakpoints on the same chats, compare reads and cost in the inspector, and keep the simpler
    one if it's as good. Concept page: prompt caching.
15. **Tell the model it has no tools.** Asked to check a port, Sonnet 5.5 through Claude Code said
    "I can run the check for you", then wrote `<invoke name="Bash">` markup into its reply as text.
    Claude Code runs with `tools: []`, and no tools ship for API keys either, but the system prompt
    is only your custom instructions, so nothing tells the model it can't act. Add a built-in prompt
    in `core/ai/prompts/`, sent while a chat has no tools: it can't run commands, read files or
    browse, so it gives you the commands to run instead. Put it first in the system prompt, where it
    never changes, so it doesn't break the prompt cache. It goes away when tools arrive (9.4, 9.12).
    A bug fix, so it can go any time. Concept page: prompts.
16. **The biggest messages in Chat info.** A fourth group on the Chat info page: the three or so
    messages that take the most of the next request, by estimate, with their share. Picking one
    closes ⌘K and scrolls to it. Needs a per-message estimate from main (`estimateBreakdown` per
    model message, mapped back to the saved message). Concept page: tokens and cost.

## Phase 4: Faster quick loop

1. **Saved prompts.** Storage and a Settings editor. Each can set its own model, system prompt and
   attachments.
2. **Slash commands.** A `/` menu in the composer with saved prompts and built-ins (`/model`,
   `/new`, `/system`, `/clear`), and a "Prompt: …" page in ⌘K.
3. **Act on selected text.** `platform.selectedText`, a hotkey, and a picker: Rewrite, Translate, Fix
   grammar, Explain, or any saved prompt. The result replaces the selection or opens as a chat.
4. **Screenshot to ask.** `platform.captureScreen`, a hotkey, and the shot attached to a new chat.
   Needs Screen Recording permission.
5. **Paste options:** only the code block, plain text, or pick which reply.
6. **Quick answer mode.** One-line questions get the answer in a small popup that fades.
7. **Message history.** ↑ in an empty composer recalls earlier messages.
8. **Queue a message** while a reply streams.
9. **Format your own messages.** Render them as Markdown, add a preview toggle, and help with typing
   code.
10. **PDFs.** Sent as files to providers that read them, as extracted text to the rest. Concept page:
    context.
11. **Office files and CSV,** turned into text locally.
12. **Folders,** as a file tree plus the files you pick.
13. **Audio,** transcribed before sending.
14. **A page from a link,** attached as text.
15. **Open an attachment** full size or in Quick Look.
16. **Attach… in ⌘K.**

## Phase 5: Better replies

1. **Cheaper streaming.** Parse finished Markdown blocks once and re-parse only the last, and render
   deltas at most once a frame. First, because everything below adds rendering work.
2. **Long chats.** Render only the messages on screen, load older ones as you scroll, and drop chats
   from memory that you haven't looked at in a while. Find in chat (⌘F) searches the page, so it will need to
   search the messages instead.
3. **Code block wrap toggle.**
4. **Tables:** borders, sideways scrolling, copy as Markdown or CSV.
5. **Maths** with KaTeX.
6. **Mermaid diagrams,** drawn once the reply finishes, with a source toggle.
7. **Images in replies:** enlarge, save, copy. Remote images load on click, so reading a reply doesn't
   tell a server you're there.
8. **Links:** the full address on hover, and a warning when the text and the address disagree.
9. **Copy as formatted text,** alongside Markdown.
10. **HTML and SVG preview** in a sandboxed frame.

## Phase 6: Model and context controls

1. **Reasoning controls.** A "Thinking: …" picker, saved per chat, shown only for models that can
   reason. `AgentRun.reasoning` already takes the level. Concept page: reasoning.
2. **Per-chat system prompts, then personas:** a prompt, model and reasoning level saved together,
   with a "Persona: …" page in ⌘K. Concept page: prompts.
3. **Pinned context.** A file, note or snippet pinned to a chat is sent every turn, kept through
   compaction, and can be edited in place. Concept page: context.
4. **Memory across chats.** Facts you ask it to keep, added to every chat, with a Settings page to
   see, edit and delete them. Concept page: memory (new).
5. **Edit any message,** which starts a branch from it (`parentId` is ready).
6. **Alternate reply branches.** Keep every regenerated reply and flip between them. The context
   follows the branch on screen.
7. **Fork from a message, and Move to a new chat** (as a summary or the last few turns). Summarise
   a chat too long for the summary model in chunks, each building on the last one's summary
   (`Summariser` already takes an earlier summary), rather than leaving out its middle. Compaction
   and Copy summary use it too. Not with the provider's biggest model: a surprise bill is worse
   than a thinner summary.
8. **Rerun with model,** as a button and in ⌘K. The new reply is a branch.
9. **Side by side.** One prompt to two models, in two columns. Keep the better reply.
10. **Capability checks** before sending: images to a model without vision, a long chat to a small
    window.
11. **Structured output,** used first by saved prompts that set a schema. Concept page: structured
    output (new).
12. **Gemini and OpenRouter,** one provider file each.
13. **Local models.** A third sign-in type (a local server) in `definition.ts` and `registry.ts`,
    then Ollama and LM Studio. Concept page: models and providers.

## Phase 7: Privacy

1. **Redact secrets before sending.** A tested detector in `core/` for API keys, tokens and private
   keys, and a prompt to mask them or send anyway. Before Phase 8, which pulls files into chats.
2. **Temporary chats,** never saved and left out of search.
3. **Keep chats for a set time,** using the purge.
4. **Encrypt the chat database** (SQLCipher, key in the Keychain), with a one-time migration that
   keeps a backup.
5. **Lock with Touch ID** (optional) before showing chat history.
6. **Local-only mode.** Only local models, and no other network calls, including titles and
   models.dev. Needs 6.13.

## Phase 8: Files and folders

1. **Link folder.** One folder per chat, saved on the chat, set from ⌘K and shown in the header.
2. **`@` mentions.** File and folder autocomplete from the chat's folder, or your home folder.
3. **Link code.** `@path:30` and `@path:30-40` in the composer and in pasted text, plus a "Link code"
   dialog with a preview. The lines are copied with their numbers when you send.
4. **Link other chats,** from the `@` menu and ⌘K, as a summary or the full text.
5. **`!` shell commands.** Run in the chat's folder with a timeout, confirm the first time per folder,
   and attach the output. Redaction (7.1) checks the output.
6. **Projects.** Chats that share instructions, files and a folder.

## Phase 9: Tools, MCP and agents

pockagent goes from chat to agent.

1. **Approvals in the popup:** allow once, always for this chat, or deny. Replaces the approver that
   refuses everything, and Settings lists what's always allowed. Concept page: tools.
2. **Keep tool parts of failed replies** in the context. Lands with the first tool.
3. **Tool log:** every tool run, its input and output, and who approved it.
4. **Web search and fetch a URL,** the first tools.
5. **Agent progress:** steps so far, and stop or redirect between steps. Concept page: agent loop.
6. **MCP over stdio.** Servers in Settings, on or off per chat. Concept page: MCP.
7. **MCP over HTTP,** with OAuth sign-in.
8. **Skills.** The model sees each skill's name and description, and loads the rest when it needs
   it. Concept page: skills (new).
9. **Plugins** in Claude Code's format: commands, skills and MCP servers, installed from a folder or
   a git URL.
10. **Mac tools:** Apple Shortcuts, calendar and reminders, opening URLs and apps.
11. **Run code** in a sandbox.
12. **Claude Code with tools on,** in the chat's folder, with approvals from 9.1. Concept page:
    harnesses.
13. **Codex** on your ChatGPT plan, the way Claude Code works.
14. **Background tasks:** "do this and ping me when done", using the menu bar states and
    notifications we have.
15. **Scheduled prompts:** "every weekday at 9, summarise my calendar". Results show up as unread
    chats.

## Phase 10: Context from your Mac

1. **Know where you came from:** the frontmost app, the browser tab's address and title, the Finder
   selection (`platform.frontmostApp`), each one click to attach.
2. **Per-app behaviour:** a default persona or prompt per app.
3. **Clipboard history.**
4. **Voice input,** and reading replies aloud.
5. **Use pockagent from elsewhere:** a `pockagent://` URL scheme and a Shortcuts action.
6. **Suggestions in an empty chat,** from the clipboard or the app you came from.

## Phase 11: Organizing chats

1. **Pin and star,** in the sidebar and ⌘K. ⌘1 to ⌘9 jump to pinned chats.
2. **Folders or tags.**
3. **Search filters:** by model, date, and chats with attachments.
4. **Export everything as JSON,** and import ChatGPT and Claude exports.

## Ongoing: accessibility

Check these with every phase, not at the end.

- VoiceOver labels on everything, and a finished reply announced through a polite live region.
- Respect Reduce Motion and Increase Contrast.
- Follow the system text size.

## Ongoing: UX and UI polish

The app works, but it still looks put together from parts. The goal is for it to feel like one
native Mac app. Pick tasks from here between phases, or alongside a phase that changes the same
screen.

- **Fix first:**
  - **Smooth expand and collapse.** ⌘⇧E animates the window with `setBounds(…, true)` while the page
    lays itself out again on every frame, so text rewraps as the window grows. The sidebar also
    pops in partway through, when the `window-mode` message arrives. Options: tell the UI first and
    let the sidebar slide in over a message column that keeps its width, or resize without the
    animation and cross-fade the content. Try it with a long chat open.
  - **Turn on the existing menu animations.** The shadcn components already use `animate-in` and
    `fade-in-0`, but `tw-animate-css` isn't installed. Until it is, menus, dialogs and tooltips
    appear with no transition.
- **Consistency:**
  - Write down one spacing scale, type scale and set of corner radii as theme tokens, and move the
    one-off sizes (`text-[11px]` and friends) onto them.
  - Give every button, row and menu item the same hover, pressed, focus and disabled states.
  - Use one spinner, one empty-state layout and one error box everywhere.
  - Check every screen in light and dark, in the small and expanded window.
  - A dev-only gallery page that shows each component in each state (streaming, error, empty, long
    title), so a change can be checked in one place. The Mock provider feeds it.
- **Provider logos:** in the provider picker, Settings, ⌘K, the add-key form and on replies that
  name their model. Use one-colour SVGs that take the text colour, and keep each logo next to its
  provider's definition so a new provider brings its own. Check each brand's logo rules first.
- **Better UX:**
  - Keep each chat's scroll position when you switch away and back.
  - Empty states that help: a new chat suggests what to try, no search results offers to clear the
    search, no providers goes straight to adding one.
  - Loading states for model lists, key tests and Claude Code's slow start (about 1.5 seconds), so
    nothing looks frozen.
  - Every icon button has a tooltip with its shortcut.
  - Search snippets highlight the "…" at their end as if it matched.
  - Long chat titles, model names and error messages truncate or wrap cleanly in the small window.
- **Animations:** short (under 200 ms), on purpose, and off when Reduce Motion is on.
  - The window fades and scales in when it opens and out when it hides, like Spotlight.
  - New messages ease in, and streamed text doesn't make the list jump. Goes with 5.1.
  - A calmer waiting state before the first words than a bare spinner, with "Thinking" while the
    model reasons.
  - Sidebar rows animate when a chat is added, archived, restored or deleted.
  - The composer grows and shrinks smoothly as you type, and attachments animate in and out.
- **A black and red look.** Change the theme from Mangle's teal to black and red, with a light
  version as well as the dark one. Decide whether Mangle stays as a second theme; if it does,
  that's when "Theme: …" goes into ⌘K.
- **Settings and customization:**
  - Themes beyond Mangle, accent colour, font and font size, compact mode. With a second theme,
    add a "Theme: …" page to ⌘K next to "Appearance: …".
  - Window size, position and opacity, and whether it opens at the cursor or under the icon.
  - Choose the title model, notification style and menu bar icon style.
  - Default model per provider and per persona.
- **Onboarding:** add a key or connect Claude Code, try the hotkey, try paste-back.
- **Faster first words:** warm up connections when the window opens.

## Ongoing: learning

The repo is also how we keep up with AI. See [concepts/](concepts/README.md) and
[CHANGELOG-AI.md](CHANGELOG-AI.md).

- Update the concept page whenever its code changes, and log outside changes in CHANGELOG-AI.md.
- Add a concept page with each new idea we build. The tasks above say which.
- When upgrading the AI SDK or Agent SDK, read their changelogs and note what's new and worth trying.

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
