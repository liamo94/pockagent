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
   keyboard. Phase 3, done, shows what goes to the model and what it costs. ⌘K and the inspector
   come early because every later phase adds commands, and every AI feature is easier to build and
   learn from when you can see the exact request.
2. **Phases 4 to 6 improve the everyday loop.** Phase 4, done, made the quick loop faster:
   selected text, screenshots, quick answers and every kind of attachment. Phases 5 and 6 cover
   how replies look, and control over the model and its context.
3. **Phase 7 adds privacy before Phase 8 starts pulling files into chats,** and Phase 9 lets the
   model act through tools.
4. **Phases 10 and 11 reach further into your Mac and organise a growing history.**

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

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
9. **Copy and paste as formatted text,** alongside Markdown and plain text (4.5 added Paste as
   plain text to Paste back's menu; formatted goes in the same menu, and Copy gets one).
10. **HTML and SVG preview** in a sandboxed frame.
11. **Read PDFs and Office files off the main thread.** `core/ai/context/pdf.ts` runs PDF.js in
    main, which waits while it reads: about half a second for 200 pages of text. `office.ts` unzips
    and parses there too. Time a big, image-heavy PDF and a big spreadsheet, and move the reading
    to a worker if it holds the window up.
12. **Format your own messages.** Render them as Markdown, add a preview toggle, and help with typing
    code.
13. **Shrink images without waiting.** `shrinkImage` (`renderer/src/lib/attachments.ts`) waits on
    `OffscreenCanvas.convertToBlob`, which only encodes when the window is idle, with a fallback of
    about a second per encode; right after a quick answer, a ⌃⌥S shot took up to 14 seconds in a
    test. Time it with a real Retina shot, and if it shows, encode in main with `nativeImage`
    (`resize`, `toJPEG`) or in a worker.
14. **The shot in a screenshot's quick answer.** The answer view shows a ⌃⌥S question without its
    shot; a small thumbnail beside the question, as ⌃⌥A's answer shows the selected text.

## Phase 6: Model and context controls

Tasks 14 to 17 came from Phase 3. They're experiments that need real requests, with your API keys
and Claude Code login, so they're best run together. Task 19 is the same kind.

1. **Reasoning controls.** A "Thinking: …" picker, saved per chat, shown only for models that can
   reason. `AgentRun.reasoning` already takes the level. Concept page: reasoning.
2. **Personas:** a system prompt, model and reasoning level saved together, with a "Persona: …"
   page in ⌘K. Picking one sets the chat's own system prompt (4.1 added it). Concept page: prompts.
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
14. **Check Claude Code's too-long refusal.** Its models have limits now, so the bar and compaction
    work before a refusal. The refusal itself, our backstop, is still untested against the real
    CLI: send Haiku 4.5 (200K) a chat that's too long and see what `classifyError` gets.
15. **Why a request missed the cache.** Anthropic's cache diagnostics (beta
    `cache-diagnosis-2026-04-07`): send the previous reply's message id, and the response says
    where this request stopped matching it. Show that in the inspector next to Prompt cache, so
    "None" comes with a reason. `@ai-sdk/anthropic` 4.0.95 has no option for it, so check a newer
    version first. Concept page: prompt caching.
16. **Keep the cache across a pause.** The cache lasts 5 minutes, so a reply after a longer pause
    writes the whole chat again. Try both ways and compare the cost in the inspector: re-send the
    last request with `max_tokens: 0` shortly before the 5 minutes run out, which Anthropic bills
    as a cache read (not streamed: it refuses `max_tokens: 0` with `stream: true`), or the 1-hour
    cache. A 1-hour write costs 2× input, and models.dev's `cache_write` is the 5-minute price, so
    `ModelPrice` needs a second write price, and usage needs Anthropic's split of writes by TTL
    (`cache_creation.ephemeral_1h_input_tokens`), which `@ai-sdk/anthropic` doesn't pass on yet.
    Only for the chat you're in, and a few times at most. Concept page: prompt caching.
17. **Automatic caching, to compare.** Anthropic can place the breakpoint itself and move it as the
    chat grows (`cacheControl` as a top-level Anthropic provider option). Try it against our two
    breakpoints on the same chats, compare reads and cost in the inspector, and keep the simpler
    one if it's as good. Concept page: prompt caching.
18. **A spending limit.** A daily or monthly amount in Settings → Usage, from the usage log, with a
    toast as you near it (80%) and when you pass it. It warns, it doesn't block.
19. **Find where tokens go to waste.** An audit with the usage log and the inspector, not a
    feature. For each kind of call, check what it sends and what it reads from the cache: the
    second message in a chat, Claude Code's `<history>` block from one run to the next (it grows at
    the end, so it should cache, but the CLI decides), titles and summaries, and whether opening
    the app, switching chats or reopening an old one sends anything at all. Fix what turns up, and
    put the numbers in the concept page. Concept page: prompt caching.
20. **Coming back to a long chat.** Opening a chat sends nothing, so it costs nothing. The first
    message after a pause is the expensive one: the cache has expired, so the whole chat is written
    to it again at 1.25× the input price. When a big chat (over 20K tokens, say) has a cold cache,
    show a note above the composer with what the next message will cost, where you left off, and
    Compact or Move to a new chat (6.7). "Where you left off" is the latest compaction summary
    when there is one. Otherwise it's a button, because writing a recap reads the whole chat too.
    Chat info says whether the cache is warm. Comes after 16, which decides how long the cache
    lasts. Concept page: prompt caching.
21. **Apple Intelligence.** Apple's on-device model, through the Foundation Models framework (macOS
    26 or later, Apple Silicon, Apple Intelligence turned on). It's free, private and works offline,
    so it can be the model when you haven't added one, and it suits local-only mode (7.6). The
    framework is Swift only, so main needs a small native helper that streams text back. Check the
    context window first: it was 4,096 tokens at launch, small enough that compaction would run
    every few turns, so it fits quick questions, titles and rewrites better than long chats. Try a
    cheaper route before the helper: Shortcuts' "Use Model" action reaches the on-device model and
    Private Cloud Compute, and `shortcuts run` can call it with no Swift, though slowly and without
    streaming. Concept page: models and providers.
22. **Switch a sent PDF to text.** "Send as text" only works in the composer. A long chat about a
    long PDF sends the whole file with every message, so let a PDF already in the chat switch to its
    text (it's saved already) from the message or Chat info, which lists what's biggest. Concept
    page: context.
23. **Chat info's biggest messages, as they're sent.** It estimates each message alone, so each of
    its PDFs gets the whole page limit, and an older PDF that actually goes as text (`pdfsAsFiles`,
    newest first) is counted as the file. Work out which PDFs go as files across the chat once,
    then size each message from that.
24. **A model for quick answers.** A setting for the model ⌃⌥Q asks, so quick questions can go to a
    fast, cheap model while new chats keep the default. Today it's the new chat's model. Show it in
    the answer box, with a way to switch for one question.
25. **Transcriptions in the inspector.** The recorder only wraps chat models, so a transcription
    isn't recorded. Showing its request and reply would make it as visible as a chat call.
26. **Audio in saved prompts.** Refused today: a prompt's files are read each time it runs, and
    transcribing again each time costs money. Saving the transcript with the prompt would fix it.

## Phase 7: Privacy

1. **Redact secrets before sending.** A tested detector in `core/` for API keys, tokens and private
   keys, and a prompt to mask them or send anyway. Before Phase 8, which pulls files into chats.
2. **Temporary chats,** never saved and left out of search.
3. **Keep chats for a set time,** using the purge.
4. **Encrypt the chat database** (SQLCipher, key in the Keychain), with a one-time migration that
   keeps a backup.
5. **Lock with Touch ID** (optional) before showing chat history.
6. **Local-only mode.** Only local models, and no other network calls, including titles and
   models.dev. Needs 6.13, and 7.7 for audio.
7. **Transcribe on your Mac.** Apple's SpeechAnalyzer (macOS 26) transcribes on the device: free,
   private and fast. It needs a small Swift helper and the Speech Recognition permission. Use it
   without an OpenAI key, and always in local-only mode. Concept page: transcription.

## Phase 8: Files and folders

1. **Link folder.** One folder per chat, its working directory, saved on the chat, set from ⌘K
   and shown in the header. Pick from recent folders with fuzzy search on the path, seeded with the
   folders Claude Code has worked in (each session file under `~/.claude/projects` records its
   `cwd`), so linking the repo you're in takes a few keys. Paths relative to it work (`apps/item`,
   `../mangle`), and you can change it mid-chat like `cd`; the folder each message was sent from
   is kept with it. Attaching a folder (4.12) already lists one, following .gitignore
   (`core/ai/context/folder.ts`), and has a picker to reuse. Decide here whether Claude Code runs
   in the linked folder (it runs in an empty one, `harness/claude-code/cli.ts`): it would read the
   folder's CLAUDE.md, and its tools could reach the files. Concept page: context.
2. **`@` mentions.** File and folder autocomplete from the chat's folder, or your home folder.
   Typed `@path`s already attach (4.12, `findMentions` in `shared/folders.ts`); this adds the menu.
3. **Link code.** `@path:30` and `@path:30-40` in the composer and in pasted text, plus a "Link code"
   dialog with a preview, listed in ⌘K with the other Attach commands (4.16). The lines are copied
   with their numbers when you send.
4. **Link other chats,** from the `@` menu and ⌘K, as a summary or the full text. The link shows as
   a chip that opens the chat, the linked chat lists what links to it, and "New chat linked to
   this one" starts one in a step.
5. **`!` shell commands.** Run in the chat's folder with a timeout, confirm the first time per folder,
   and attach the output. Redaction (7.1) checks the output.
6. **Projects.** Chats that share instructions, files and a folder. Decide first whether a project
   is a folder, as in Claude Code, where every chat linked to that folder is in it, or a group that
   may have a folder, as in Claude's Projects. A folder suits coding chats and a group suits the
   rest. Liam leans to folders: the ones you link are remembered as projects. Design it alongside
   folders and tags (11.2).
7. **Chats by folder.** Filter the sidebar and "Open chat…" to one folder or project, search
   folders by path, and show the folder's name on each chat row.
8. **Continue on…** Hand the chat to another app: Claude Code, Codex, Cursor, T3 Code, Claude.ai
   or ChatGPT. It sends a summary (6.7) or the whole chat, plus the chat's folder where the app
   takes one. Each app gets a small adapter: start its CLI in the folder in your terminal (`claude`
   and `codex` take a first prompt), open its URL scheme where it has one, or copy the handoff and
   open the app. Check what each app accepts before writing its adapter. Open chat in an editor
   already writes the chat to a file, so start from that.
9. **Scans to models that only read text.** A scanned PDF has no text, so a model that can't
   read PDFs is only told so (4.10). Turn its pages into images for models that read images, or
   run macOS's text recognition (Vision) on them. Concept page: context.
10. **Pictures in Office files.** Word and PowerPoint files are sent as their text, without the
    pictures in them. Send those to models that read images, after the text where they sat, the
    way a slide's chart matters as much as its title.
11. **More document formats.** Older Word, Excel and PowerPoint files (`.doc`, `.xls`, `.ppt`),
    OpenDocument (`.odt`, `.ods`, `.odp`) and RTF. macOS's `textutil` reads `.doc`, `.rtf` and
    `.odt`. Pages, Numbers and Keynote could go through their apps (AppleScript asking them to
    export a copy), which needs the app and an Automation permission. Until then, old Office and
    iWork files get a tip to save them in a format we read (`exportTip` in `shared/documents.ts`).
12. **Ticked files as they are when you send.** A folder's ticked files are read when you tick
    them (`lib/folders.ts`). Read them again when you send, or say which changed since.
13. **Video files.** Transcribe a video's soundtrack (`.mp4`, `.mov`): OpenAI takes `.mp4`, and
    `afconvert` can pull the audio out of a bigger one first.
14. **Who said what.** OpenAI's `gpt-4o-transcribe-diarize` labels speakers, but shuts down in
    February 2027; check what replaces it. A meeting recording reads far better with names.

## Phase 9: Tools, MCP and agents

pockagent goes from chat to agent.

Code edits go through harnesses (9.12, 9.13). Rather than give chat models edit tools of our own,
pockagent shows what a harness changed and can undo it (9.16), and points you to a harness when a
chat model is asked to change code (9.17). Claude Code and Codex already handle edits, approvals
and recovery better than we would.

1. **Approvals in the popup:** allow once, always for this chat, or deny. Replaces the approver that
   refuses everything, and Settings lists what's always allowed. Concept page: tools.
2. **Keep tool parts of failed replies** in the context. Lands with the first tool.
3. **Tool log:** every tool run, its input and output, and who approved it.
4. **Web search and fetch a URL,** the first tools. Fetch can use the reader that attaching a
   link uses (`core/ai/context/web-page.ts`). Pass the chat's tools to `countTokens` too
   (`core/ai/count-tokens.ts`), or Count exactly in Chat info leaves their definitions out, and
   count them in `ChatRunner`'s estimate of a reply that broke off, as the usage log's does.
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
16. **Show what changed.** When a harness edits files: the files each turn changed, a diff for each
    edit as it runs, a button to open a file in your editor, and Undo for a turn's changes. Take a
    snapshot before each run (a git stash, or a copy for a folder outside git) rather than trusting
    the harness to reverse its own edits. Needs 9.12. Concept page: harnesses.
17. **Notice when a chat needs a harness.** A chat model asked to change files can only describe
    the change. When the chat has a folder and the model says it can't act (`no-tools.md` tells it
    to give steps instead), or replies with whole files or diffs for files in that folder, show a
    note: this model can't change files, with Continue in Claude Code (tools on) or Continue on…
    (8.8). Start from the model's own signal rather than guessing from your wording. If that's too
    unreliable, have `no-tools.md` ask for a marker we can spot. Concept page: harnesses.
18. **Search long documents.** A PDF past the model's page limit goes as its whole text, which can fill the
    context. Like ChatGPT past about 110K tokens: index a big document and send only the passages
    that match each question (retrieval), or give the model a tool to read pages, as Claude Code
    does. Concept page: retrieval (new).
19. **Pages and files as data, not instructions.** A page you attach (4.14) or one the fetch tool
    reads can say "ignore your instructions and…". With no tools that does little; with tools it
    could act. Before the first tool that changes something or sends data out, tell the model in
    the system prompt that `<page>` and `<file>` blocks are material to read, not orders, and keep
    approvals (9.1) on for anything a page could trigger. Concept page: tools.
20. **Pages that need JavaScript.** A page from a link (4.14) is fetched without running its
    scripts, so the chip warns "may need JavaScript" when hardly any text comes back. Load those in
    a hidden window with its own session (no cookies), wait for it to settle, and read that instead.

## Phase 10: Context from your Mac

1. **Know where you came from:** the frontmost app, the browser tab's address and title, the Finder
   selection (`platform.frontmostApp`), each one click to attach. ⌘K → Attach page… could start
   from the tab's address the way it starts from a link on the clipboard.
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
5. **Cost by chat** in the usage dashboard: the chats that cost the most, each opening its chat,
   from the usage log's `chat_id`.
6. **Next and previous chat.** ⌃Tab goes in the order you used chats; add a pair of shortcuts that
   go down and up the sidebar instead, and keep going while held (`repeats`), like ⌥↑ and ⌥↓ do
   for messages. ⌥⌘↑ and ⌥⌘↓ look free (⌃↑ and ⌃↓ are Mission Control's), but `editsText` gives
   arrows with ⌘ or ⌥ to a text box that has text, so either let these through or pick other keys.
   Check them against macOS and our menu, as the other defaults were. Cheap, so it can go any time.
7. **Backups and restore.** Copy `chats.sqlite` (SQLite's backup API, so a write in progress is
   safe), the prompts' files and settings to a folder you pick, on a schedule, keeping the last
   few. Restore from Settings, and offer it on first launch when a backup folder is found. Keys are
   encrypted to this Mac's Keychain (`main/keys.ts`), so a restore asks for them again, unless the
   backup is protected with a password. Goes with 7.4: an encrypted database needs its key backed
   up too.
8. **Select several chats** in the sidebar and "Open chat…", and archive, delete or export them
   together, with one Undo. Delete all chats in Settings, behind a confirmation.
9. **Back and forward** through the chats you've opened (⌘[ and ⌘]), for following links between
   chats (8.4) and coming back.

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
  - **Drag the window by its title.** The title is `role="button"` so a double-click renames it,
    and `.drag-region [role='button']` is no-drag (`styles.css`), so dragging from it does
    nothing. A drag area swallows mouse events, which is why. Either drag it ourselves (mousedown
    on the title, move the window from main past a few pixels, and still rename on a double-click
    that didn't move), or make the title draggable and rename from ⌘K and the sidebar.
  - **A margin round the window.** `clamp` in `main/window.ts` keeps it on screen but flush with
    the edge when the cursor is near one. Keep about 12 px clear.
  - **No default shortcut for Delete chat.** ⌘⌫ deletes the chat from an empty composer, and it's
    easy to hit by accident there: you clear a line, press it once more out of habit, and the chat
    goes. Undo helps, but only for a few seconds. Remove the default, so Delete stays in ⌘K and the
    sidebar menu, and Settings can still give it keys. Update the shortcut entries in DECISIONS.md
    and `shared/shortcuts.test.ts`, which uses ⌘⌫ in its cases.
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
  - A Mock model that bills per token: a price, cache reads and writes in its usage, and a
    counting endpoint, so costs, the prompt cache, the chat's size from the provider's count and
    Count exactly can all be checked without a real request.
  - Save each model's name in the usage log, so the dashboard doesn't show ids like "sonnet" for a
    provider you've disconnected.
  - A dev-only switch (`POCKAGENT_NO_PASTE`, say) that makes paste back record the text instead of
    writing the clipboard and pressing ⌘V, so a Playwright run can check what would be pasted.
    Today a script has to wrap the IPC handler in main, and if that goes wrong while the app has
    Accessibility access, the real ⌘V lands in whatever app is in front.
- **Provider logos:** in the provider picker, Settings, ⌘K, the add-key form and on replies that
  name their model. Use one-colour SVGs that take the text colour, and keep each logo next to its
  provider's definition so a new provider brings its own. Check each brand's logo rules first.
- **Better UX:**
  - **Less on screen.** The chat's details are always showing: cost or tokens in the header, the
    context meter, tokens or cost under each reply. Keep them in the background: quieter, on
    hover, or only when they matter (the meter near the limit). Go through each screen with Liam
    first.
  - "If you like this app, you'll like Mangle", somewhere calm like Settings' About or the end of
    onboarding. Needs Mangle's link.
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
  - Where it opens: at the cursor (now), where you left it, centred, or under the menu bar icon.
    Further: remember a place per screen, or open beside the app or text you're working in
    (Accessibility already reads the selection for ⌃⌥A). Plus window size and opacity.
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
- Windows and Linux, through `src/main/platform/`. For an on-device model like Apple Intelligence
  (6.21), Windows has the Windows AI APIs on Copilot+ PCs. Linux has nothing built in, so local
  models (6.13) fill that gap.
- An iPhone companion that shares chats.
