# Roadmap

Everything we want to build after v1, in the order we plan to build it, split into small tasks.
[FEATURES.md](FEATURES.md) says what each feature is and why it matters; this file says when, and
in what steps. Phases are a guide, not a contract: pull things forward when they turn out to be
cheap. When a task ships, describe it in [DECISIONS.md](DECISIONS.md), add it to
[HISTORY.md](HISTORY.md) with its PR, and delete it here. A task that moves or is dropped gets a
line in HISTORY.md too. HISTORY.md keeps every finished phase: its order, reviews and tasks.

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
   selected text, screenshots, quick answers and every kind of attachment. Phase 5, done, made
   replies render better and stay fast: diagrams, maths, previews, images and formatted copy.
   Phase 6, done, gave control over the model and its context.
3. **Phase 7, done, added privacy before Phase 8 pulled files into chats.** Phase 8, done, gave
   chats folders, projects and more kinds of files, and made ⌘K the way to all of it. Phase 9
   lets the model act through tools.
4. **Phases 10 and 11 reach further into your Mac and organise a growing history.**

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

## Phase 9: Tools, MCP and agents

pockagent goes from chat to agent.

The order agreed at the start of the phase (13 December 2026), one PR a task, in five groups with a
review after each of the first four and one at the end:

- **A. Tools foundations:** 1, 2, 19, 4, 3 and 5, and Review 1 (done).
- **B. Extensions:** 6, 7, 24 (MCP), 8 and 9, and Review 2 (done).
- **C. Harnesses that edit code:** 12, 16, 17, 13, and Review 3 (done).
- **D. Mac and running on its own:** 10, 22, 21, 14, 15, 11, and Review 4 (done).
- **E. The rest:** 18, 20, 23.

Decided while planning: web search (4) uses each provider's own search tool (Anthropic's, OpenAI's,
Gemini's, OpenRouter's `:online`), so it needs no new key and local models get none; and fetching a
page asks per site, per chat (allow once, allow this site in this chat, or deny), since a page could
steer the model into fetching a URL that leaks the chat.

Code edits go through harnesses (9.12, 9.13). Rather than give chat models edit tools of our own,
pockagent shows what a harness changed and can undo it (9.16), and points you to a harness when a
chat model is asked to change code (9.17). Claude Code and Codex already handle edits, approvals
and recovery better than we would.

1. **Approvals in the popup.** Done (9.1): a card in the reply where the call is, with Allow once,
   Allow in this chat and Deny with a reason the model is told; Settings → Tools lets a tool run
   everywhere; a chat waiting for you says "Needs you".
2. **Keep tool parts of failed replies.** Done (9.2): later requests send a failed reply's finished
   tool calls and results, and Retry goes on from them, so nothing runs twice; Retry from the start
   runs them again.
3. **Tool log.** Done (9.3): every tool call, the provider's searches too, with its input, the
   first 4,000 characters of its output, how it ended and who let it run, kept with its chat; a view
   like Usage, filtered by chat and tool.
4. **Web search and fetch a URL.** Done (9.4): the provider's own search (Anthropic, OpenAI,
   Gemini, OpenRouter), on by default with a Web toggle per chat, its searches shown as rows and
   its sources at the end, each search's fee in the cost; and pockagent's own `fetch_page`, in parts
   of about 10,000 tokens, asking per site. Tools' definitions are counted in Count exactly and in
   the estimate of a reply that broke off.
5. **Agent progress.** Done (9.5): a step line while it runs, tool calls folded into "Used 4 tools
   in 3 steps" once it's done, a message sent while tools run read before the next step, and a
   question at the step limit.
6. **MCP over stdio.** Done (9.6): servers in Settings → MCP servers (a form, or Claude Code's
   JSON pasted in), secrets in the Keychain, started when first needed and again after a crash, on
   in every chat with a plug menu to turn one off; every tool asks first and its result is outside
   text. Concept page: MCP.
7. **MCP over HTTP,** with OAuth sign-in. Done (9.7): Streamable HTTP with the older HTTP+SSE as a
   fallback, headers kept in the Keychain, OAuth (discovery, registration, PKCE, refresh) through
   your browser and a one-time 127.0.0.1 redirect, and a sign-in card in the reply when one is
   needed.
8. **Skills.** Done (9.8): yours, Claude Code's (`~/.claude/skills`) and a linked folder's
   (`.claude/skills`); the system prompt lists their names and descriptions, the model loads one
   with the `skill` tool (and its other files), and / in the composer picks one for a message.
   Scripts wait for 11 or 12. Concept page: skills.
9. **Plugins** in Claude Code's format. Done (9.9): added from a folder or a git address after a
   preview of what they add (that yes covers their MCP servers), plus Claude Code's enabled plugins
   (read only); their commands join / (with `$ARGUMENTS` filled in), skills join skills and MCP
   servers join MCP; agents, hooks and language servers aren't used. Update pulls a git plugin.
10. **Mac tools:** Apple Shortcuts, calendar and reminders, opening URLs and apps. First part done
    (9.10): `list_shortcuts` and `run_shortcut` (each run asks; Allow in this chat per shortcut;
    Settings → Tools allows one shortcut everywhere), `open_link` (asks per site) and `open_app`
    (asks per app). Calendar and Reminders done too: `calendar_events` and `list_reminders` read
    without asking, `add_calendar_event` and `add_reminder` ask on the card, through EventKit in the
    Swift helper, which asks macOS in its own name; each is offered once turned on in Settings →
    Tools (when macOS asks). Concept
    page: tools.
11. **Run code** in a sandbox. Done (9.11): `run_code` takes JavaScript (QuickJS, WebAssembly, in a
    worker thread) and Python (the Mac's `python3` under `sandbox-exec`: no network, no home folder,
    no other programs, writes only to scratch), with copies of the chat's attached files; it doesn't ask, stops after
    30 seconds, and returns what it prints. Concept page: tools.
12. **Claude Code with tools on.** Done (9.12): the hammer by the composer, in a chat linked to a
    folder, lets Claude Code work there with its own tools, set up as in your terminal; where its
    permissions would ask, pockagent's card asks (Allow once, Allow in this chat, by program for a
    command, Deny); its session carries on from message to message. Concept page: harnesses.
13. **Codex.** Done (9.13): a provider for your ChatGPT plan through `codex` (on your PATH, else
    Codex.app's), plain chat, and working in a chat's folder with the hammer, through
    `codex app-server`: its commands and edits show and ask on pockagent's card (`untrusted`
    policy, `workspace-write` sandbox), its thread carries on, and 9.16's diffs and Undo and 9.17's
    Continue in… cover it. Concept page: harnesses.
14. **Background tasks.** Done (9.14): ⌘K's "Do in the background…", ⌥↩ in the composer (with
    that chat's model, instructions, folder and Web toggle) or in the quick answer view starts a new
    chat that runs without opening; the menu bar shows how many are running; a card waits in its
    chat and pings you; it gets 50 steps before asking (and pings then); when it's done a
    notification (its text and first line) opens it, and the sidebar marks it. Concept page: agent loop.
15. **Scheduled prompts.** Done (9.15): a saved prompt's Schedule row (every day, weekdays, days
    you tick at a time, or every few hours); each run is a background task (9.14) in a new chat
    named after the prompt and when it was due, with its text, model, instructions, files and shape;
    a run missed while asleep or closed runs once when pockagent is back. "Summarise my calendar"
    waits for 9.10's Calendar tool. Concept page: agent loop.
16. **Show what changed.** Done (9.16): Claude Code's Edit and Write rows show the lines they change;
    the reply ends with "Changed N files" (a diff each, Open in your editor) and Undo, from
    pockagent's own snapshot (a commit under `refs/pockagent/` in a git repo, copies of edited files
    outside git). Undo takes later replies' changes to those files too (asking first), leaves files
    you changed since, and the next message tells Claude Code. Concept page: harnesses.
17. **Notice when a chat needs a harness.** Done (9.17): in a chat linked to a folder whose model
    can't edit files, the system prompt asks it to end a reply that needed changes there with a
    marker (`prompts/needs-harness.md`); pockagent takes it out and shows a note with Continue in
    Claude Code (the chat moves to Claude Code working in the folder, your message again) or
    Continue on… (8.8), or Connect Claude Code. Concept page: harnesses.
18. **Search long documents.** Done (9.18): a document whose text is over a quarter of the model's
    room goes as its outline; a model with tools searches it (`search_document`, `read_document`,
    keyword search with BM25), and one without gets the passages that match each message (RAG).
    The chip's menu can send all of it. Concept page: retrieval.
19. **Pages and files as data, not instructions.** Done (9.19): every system prompt says files,
    pages and tool results are material, not orders; their text can't end its own tag; and once a
    reply has read outside text, even an allowed tool asks again.
20. **Pages that need JavaScript.** Done (9.20): a page whose plain fetch has under 50 words is
    loaded again in a hidden window that runs its scripts, signed out with a session cleared after
    each page, and read once its text settles; for links you attach and `fetch_page` (which can't
    leave the site). On by default, Settings → Tools can turn it off. Concept page: context.
21. **A remember tool.** Done (9.21): the model saves a lasting fact with `remember`, shown as
    "Remembered: …" with Undo, without asking, except after outside text, when it asks on a card
    (memory goes into every chat). Not in temporary chats or ones that leave memory out. Memory by
    relevance (embeddings, the closest few facts with each request) is its own task, for when
    memory passes a few dozen facts. Concept page: memory.
22. **Act on a structured reply.** Done (9.22): a shape names what its card's
    button does: Add to Calendar (an `.ics` in Calendar's own Add dialog), Add to Contacts (a `.vcf`
    in Contacts' import dialog) or Run a shortcut with the reply's JSON; built-in Event and Contact
    shapes come with theirs, your own shapes pick one in the editor (fields matched by name). Only
    you press it. Add to Reminders (built-in Reminder shape) adds at once through 9.10's EventKit,
    with Undo. Concept page: structured output.
23. **What Apple's framework added in macOS 27** (was 7.21). Done for images (9.23): the
    on-device model (AFM 3) sees them, at about 150 tokens each. Private Cloud Compute needs a
    managed entitlement from Apple, so it and tools for it are a follow-up (Ongoing → Better UX),
    with Liam's answers and the tool bridge, proven on-device, in DECISIONS.
24. **Share setup with Claude Code** (Liam: keeping in step with your agents). Done for MCP (9.24):
    Claude Code's servers (`~/.claude.json`, a folder's `.mcp.json`) are read, never written, user
    ones in every chat and a folder's in chats linked to it (a `.mcp.json` asks once), on by default,
    with Copy to pockagent; changes show up without a restart. Skills and plugins come with 8 and 9.
    Concept pages: MCP, skills.

## Phase 10: Context from your Mac

1. **Know where you came from:** the frontmost app, the browser tab's address and title, the Finder
   selection (`platform.frontmostApp`), each one click to attach. ⌘K → Attach page… could start
   from the tab's address the way it starts from a link on the clipboard.
2. **Per-app behaviour:** a default persona or prompt per app.
3. **Clipboard history.**
4. **Voice input,** and reading replies aloud.
5. **Use pockagent from elsewhere:** a `pockagent://` URL scheme and a Shortcuts action.
6. **Suggestions in an empty chat,** from the clipboard or the app you came from.
7. **Spotlight, Raycast and Alfred** (Liam). Ask pockagent from the launcher you already use.
   Raycast and Alfred extensions can call the URL scheme (10.5) or the command-line tool (10.8).
   Spotlight in macOS 26 runs apps' App Intents, which need native code in the app bundle (an App
   Intents extension): check whether the Swift helper's build (Apple Intelligence, 6.21) can make
   one, which would give Shortcuts actions too. Listing chats in Spotlight's own search (Core
   Spotlight) would copy their text into macOS's index, outside the encrypted database (7.4), so
   that's off by default and titles only, if we do it at all.
8. **A command-line tool** (Liam). `pockagent ask "…"` prints the reply, piped input goes as an
   attachment (`git diff | pockagent ask "review this"`), `--model` picks the model and `--chat`
   carries on a chat; `pockagent open` shows one. It talks to the running app over a local socket
   in the data folder that only you can open, rather than reading keys and the database itself:
   those are locked to the app through the Keychain. Its chats go in your history like any other.

## Phase 11: Organizing chats

1. **Pin and star,** in the sidebar and ⌘K. ⌘1 to ⌘9 jump to pinned chats.
2. **Folders or tags.**
3. **Search filters:** by model, date, and chats with attachments.
4. **Export everything as JSON,** and import ChatGPT and Claude exports.
5. **Cost by chat** in the usage dashboard: the chats that cost the most, each opening its chat,
   from the usage log's `chat_id`. A temporary chat's (7.2) is logged too, but the chat is gone:
   show those as "Temporary chats", with nothing to open.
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
10. **Export part of a chat.** An Export… page in ⌘K: what (the last reply, the message selected
    with ⌥↑, everything from a message on, the whole chat), then where (copy as Markdown, save as
    `.md`, open in another app, save to the vault). Builds on `chatToMarkdown`
    (`shared/markdown.ts`) and Open chat in an editor. Decide whether a reply goes alone or with
    the question it answers.
11. **A vault.** A folder of Markdown files you pick in Settings, one file for each thing you save,
    with front matter (chat title, model, date) and a way back to the chat. A "Saved…" page in ⌘K
    searches it; decide whether chat search does too. An Obsidian vault should work as one as it
    is. Goes with 11.10.
12. **Bookmarks** (Liam). Bookmark a reply, one of your messages or an image in one, and find them
    on a "Bookmarks…" page in ⌘K that opens the chat at that message. A bookmark points into the
    chat, where the vault (11.11) keeps a copy outside the app; one could lead to the other.
    Starring (11.1) covers whole chats. The header's bookmark icon already means Keep this chat
    (temporary chats), so one of them needs another icon. Decide what a bookmark does when its
    message is edited, regenerated or erased (7.3).
13. **Archive by itself** (Liam). Settings → Archive chats: Never (the default), or after 7, 30 or
    90 days without a message. Pinned chats (11.1), and ones with a draft, a queued message or a
    running reply, stay. It runs with the purge (at launch and once a day), and a toast says how
    many went, with Undo. Archived chats stay in search, below active ones (see Fix first), and
    sending a message in one already brings it back.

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
  - The composer's row of pickers: with a persona it has four (persona, provider, model,
    thinking), and long names squeeze the small window. Fold the provider into the model picker,
    or the persona and thinking into one control.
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
  - Keep each chat's scroll position when you switch away and back.
  - **More than 20 matching chats** (from 8.15b). Search returns at most 20 title matches and 50
    message matches (`search` in `core/storage/sqlite-chat-store.ts`), so on "Open chat…" a word
    in 1,000 titles shows 20 of them. Page the results there (more as you scroll), keeping the
    top level's five.
  - **A linked chat that has moved on** (from 8.4). A link's summary is written once, so a chat
    that has carried on since sends an old summary. Say so on the chip ("5 new messages since")
    and offer "Write the summary again" there, rather than only in its menu.
  - **Longer `!` commands** (from 8.5). `SHELL_TIMEOUT_MS` in `core/shell/shell-command.ts` stops
    every command after 30 seconds, too short for `pnpm test` or a build. Let one run longer
    when you ask, with its chip showing the time so far.
  - **Ask for `!` folders from main** (from Review 2 of Phase 8). Main refuses a folder that
    isn't allowed (`main/api/shell.ts`), but `shell.allow` and the "Run commands in …?" question
    (`CommandConfirm.tsx`) are the window's, so script running in the window could allow a folder
    and run there. Ask in `shell.run` with `dialog.showMessageBox` on the window instead, keep
    `allow` for Settings' Remove only, and drop the window's dialog.
  - **Recent folders without the worktrees** (from 8.1). Link folder…'s list and the `@` menu
    without a folder (`recentFolders` in `core/folders/working-folder.ts`) fill with git
    worktrees, one per branch, which go once it merges: Liam's had 56 folders, most of them T3
    Code worktrees. Show each under its main repo (a worktree's `.git` file names it), or leave
    them out.
  - **Attach folder… starts in the linked folder** (from 8.1). Pass the chat's folder as the
    dialog's `defaultPath` (`folders.choose` in `main/api/folders.ts`).
  - **Actions for what's inside a message** (from Review 1 of Phase 8). 8.15d's "Actions for
    selected message…" covers the message's own buttons, but not a table's (Copy and Paste as
    CSV or for a spreadsheet, in `Markdown.tsx`), an image's Save image (`ReplyImage.tsx`) or an
    attachment's Describe (`AttachmentChip.tsx`). Add them there, one group per table or image.
  - **Move a removed key's chats in one go** (from 8.16a). Removing a key leaves its chats on
    it, and each one says so when you send. Offer "Move its 12 chats to Anthropic" with the
    removal, which puts each on the same model on the key you pick (`chats.setModel`), so you
    don't switch them one at a time. Their next messages start cold.
  - **A new chat's audio on the key picked for it** (from 8.16a). Audio attached before a new
    chat's first message is transcribed with the default model's key (`transcribe` gets `''` for
    its chat), not the one you picked for the draft. Pass the draft's model with it.
  - **Clear a key's name** (from 8.16a). Rename can't empty a first key's name back to plain
    "Anthropic": `useInlineEdit` doesn't save an empty draft. `renameKey` already takes `''`.
  - **Recent folders from a second Claude Code login** (from 8.16b). 8.1's recent folders read
    `~/.claude/projects`; a login used in Terminal keeps its projects in `~/.claude-work/projects`.
    Read each login's folder too (`claudeCodeFolders` in `core/folders/working-folder.ts`).
  - **Each shortcut as a setting in ⌘K** (from 8.15f). ⌘K finds "Shortcuts in pockagent" as a
    whole; "shortcut for new chat" could jump to that command's row. Add an entry per command
    in `SETTING_ENTRIES` (`shared/setting-entries.ts`), labelled as its row is.
  - **More commands that take what you type** (from 8.15e). System prompt ›, Find in chat › and
    Run saved prompt › with its input are the next ones; each is an entry in
    `ARGUMENT_COMMANDS` (`shared/command-args.ts`) and a page.
  - **More places to continue on** (from 8.8). Cursor (not installed when 8.8 was built: check its
    prompt deep link, `cursor://anysphere.cursor-deeplink/prompt?text=`, against the app),
    Terminal and iTerm beside Ghostty, and T3 Code's own prompt link if it gets one. Each is an
    entry in `HANDOFF_APPS` and a case in `handoffUrl` (`shared/handoff.ts`).
  - **Chats without a folder** (from 8.7). The sidebar's filter lists projects and folders, but
    not "No folder", for the chats you haven't linked anywhere. Add it last in `filterChoices`
    (`shared/chat-filter.ts`).
  - **CLAUDE.md files further down** (from 8.6). A project sends the CLAUDE.md and AGENTS.md at
    its folder's top; Claude Code also reads one in the folder you're working in, and
    `~/.claude/CLAUDE.md`. Send the chat's own folder's too when it's deeper than the project's
    (`readAgentFiles` in `core/folders/projects.ts`).
  - **A project's notes in the pin strip** (from 8.6). A chat's pins show as chips above the
    composer, but its project's notes only show in Settings. Show them there too, marked as the
    project's, so you can see everything the chat sends.
  - **Scanned pages as pictures** (from 8.9). A scan going as text gets the text Vision read.
    For a model that sees images but can't read PDFs (local vision models, many on OpenRouter),
    its scanned pages could go as pictures instead (PDFKit draws them already, in
    `native/helper/scans.swift`), so charts and handwriting count, at about 1,000 tokens a page
    and so fewer pages. A choice on the chip, or by itself when they fit.
  - **Stop reading a scan when its chip goes** (from Review 4 of Phase 8). Removing a scanned
    PDF's chip leaves Vision reading up to 100 pages in the helper (`ScanReader` in
    `core/ai/context/scans.ts` takes no signal). Stop the helper once no chip or send is waiting
    for that reading, as × stops a transcription (7.22).
  - **Read a failed scan again** (from Review 4 of Phase 8). When Vision fails, the PDF is saved
    with the text it has (`read: 0`), so a sent one never gets its scans read: `readOldScans`
    only looks at PDFs saved before 8.9. Offer "Read scan again" on its chip, or try again on the
    next send while the app is open.
  - **Read with Pages for sent files** (from 8.11). "Read with Pages/Numbers/Keynote" is only on
    the composer's chip (`readDraftWithApp` in `renderer/src/lib/attach.ts`). A text-only file
    already in a chat could be exported the same way and its text saved
    (`store.setDocumentText`), like 8.10's old files.
  - **Pictures in OpenDocument files** (from 8.11). `odf.ts` leaves `draw:image` out; `.odt` and
    `.odp` keep pictures in `Pictures/`, so 8.10's placing (`pictureMark`, `keepPictures`) could
    work for them too.
  - **iWork files saved as packages** (from 8.11). A Pages, Numbers or Keynote "package" is a
    folder, so dropping one attaches a folder. Zip it (or read it with Spotlight from its path)
    when its name ends in `.pages`, `.numbers` or `.key`.
  - **Numbers' export summary in other languages** (from 8.11). The "Export Summary" sheet Numbers
    adds is recognised by its English text (`NUMBERS_SUMMARY` in `core/ai/context/office.ts`).
  - **Who said what for sent recordings** (from 8.14). "Who said what" and "Name speakers…" are
    composer-only (`labelDraftSpeakers` in `renderer/src/lib/attach.ts`, `NameSpeakersDialog`).
    For a sent one, save the new transcript (`store.setAttachmentText`) and names on the message.
  - **The same speaker across parts** (from 8.14). Each 15-minute part of a long recording is
    labelled on its own (`joinParts` in `core/ai/diarization.ts`). Overlapping the parts by a
    minute and matching the voices in the overlap would carry Speaker 1 across.
  - **Video frames as pictures** (from 8.13). A video goes as its soundtrack only. A few frames
    (AVFoundation's image generator, in the helper) could go to models that see, placed in the
    transcript by time, as 8.10 places Office pictures, for screen recordings and talks.
  - **Videos in saved prompts** (from 8.13). Saved prompts transcribe audio in their own editor
    (`SavedPrompts.tsx`); a video there says it can only be attached to a message.
  - **Office pictures in more formats** (from 8.10). EMF and WMF pictures can't go: no model
    takes them and ImageIO can't draw them, so their line says so (`pictureType` in
    `core/ai/context/office-pictures.ts`). Quick Look (`qlmanage -t`) or LibreOffice, when it's
    installed, could turn them into PNGs in the helper's `shrink`.
  - **SmartArt and newer charts** (from 8.10). SmartArt keeps its text in
    `ppt/diagrams/data*.xml`, which `slideText` (`core/ai/context/office.ts`) never reads, so a
    diagram's labels are missing; and chartEx charts (waterfall, treemap, funnel) are named
    without their numbers (`chartText` in `office-charts.ts` reads only the older chart XML).
  - **What the model reads before sending** (from 8.10). The composer's Office chip has no What the
    model reads, since main reads the text only as the message goes. Read it at attach (the
    worker caches it) and show the text with its pictures and chart tables, as a sent chip does.
  - **Remember a project you deleted** (from Review 3 of Phase 8). Linking a folder Claude Code or
    Codex works in makes it a project (`agentProject` in `core/folders/projects.ts`), even one you
    deleted, so it comes back with its CLAUDE.md switch on. Keep the folders of deleted agent
    projects (state.json) and skip them, until you make one a project yourself.
  - **Stop a Claude Code sign-in after leaving Settings** (from Review 3 of Phase 8). Add login's
    form (`AddLoginForm.tsx`) holds the only Stop, so leaving Settings while it waits leaves the
    sign-in running until it times out, and Add login again says "Finish signing in to the other
    login first." Stop it when the form goes, or show the waiting sign-in again when Settings opens.
  - **Paste a sign-in code** (from 8.16b). When the browser can't hand the login back to Claude
    Code (signing in on another device), Claude's page shows a code that `claude auth login`
    reads on stdin. Add a field for it beside the sign-in page link (`signIn` in
    `harness/claude-code/cli.ts` keeps stdin open already).
  - **Bold what matched in ⌘K** (from 8.15b). `nearmatch` returns the ranges it matched; show
    them in each row, the way search snippets already mark theirs.
  - **Starred models on keys** (from switching models by key, Phase 8). Star models in the
    picker and give them ⌘⌥1 to ⌘⌥9, for moving between more than the two ⌃⌘M swaps. Check the
    keys against macOS and our menu first.
  - **Window size from the keyboard** (Liam). A "Window size: …" page in ⌘K (small, medium, large,
    or a share of the screen such as 60%), "size 60%" typed straight in once ⌘K takes arguments
    (8.15), and a pair of keys that grow and shrink it a step at a time. Sizes stay separate for
    the small and expanded window, as they are now (`state.json`). Not ⌘+ and ⌘−, which belong to
    text size (Accessibility): ⌥⌘= and ⌥⌘− perhaps, checked first.
  - **Outside text from earlier replies** (from Review 1 of Phase 9). An allowed tool asks again
    after outside text only within the reply that read it (9.19), but the page stays in the chat:
    the next reply can call fetch on a site you allowed in the chat without asking, with whatever
    the page planted in the URL. Decide whether a chat that has read outside text (a fetch or a
    search in an earlier reply, not your own attachments) asks again for tools allowed in the chat,
    and how the card says so without asking every time. Since Review 4 of Phase 9, `remember`
    does (`AgentRun.outsideEarlier`); the rest is still open.
  - **Older Claude models' thinking after tools** (from Review 1 of Phase 9). With manual thinking
    (a budget: Haiku 4.5, Sonnet 4.x), Anthropic wants the last assistant turn of a request to
    start with its thinking, and pockagent doesn't send old thinking back. So Retry that picks up
    after tools (9.2), a send after a failed reply that ran tools, or after Stop here (9.5) may be
    refused on those models with Thinking on. Adaptive thinking (Claude 5) doesn't ask for it.
    Check with a paid call; if it's refused, send that request without thinking.
  - **Pictures from MCP tools** (from 9.6). A tool result that's an image (a screenshot, a chart) is
    only noted to the model. Send it as a picture to models that see (the AI SDK takes tool results
    with media), and its description to those that don't.
  - **A server's own instructions** (from 9.6). `initialize` can return `instructions`, the
    server's advice on using its tools. They aren't sent; decide whether they go in the system
    prompt (as outside text) for chats that have the server.
  - **MCP servers from ⌘K** (from 9.6). "Turn GitHub off for this chat" and "MCP servers…" in ⌘K,
    as the composer's plug menu does.
  - **Plugin marketplaces** (from 9.9). Read a marketplace's list (`.claude-plugin/marketplace.json`)
    and add a plugin from it, as Claude Code's `/plugin` does, rather than by git address.
  - **More of a plugin command** (from 9.9). A Claude Code command can run `!` lines and pull in
    `@file`s; pockagent sends them as written. Run them as `!` commands (8.5) and attach the files,
    asking as `!` does.
  - **A saved prompt with a skill** (from 9.8). A prompt can't keep a skill picked from / yet, as it
    can't keep a page or a linked chat. Let it, by the skill's name, loaded when the prompt runs.
  - **Servers whose sign-in won't register apps** (from 9.7). Dynamic registration is optional for a
    sign-in service; one without it can't be signed in to. Let the server's form take a client ID
    (and secret) made in the service's settings, registered for `http://127.0.0.1/callback`.
  - **A web server's own messages** (from 9.7). Open Streamable HTTP's optional GET stream after
    connecting, so a server can say its tools changed (`tools/list_changed`) without a request.
  - **Tools by need** (from 9.6). Every server's tool definitions go with every request. Once
    servers add thousands of tokens, send a short list and let the model load a server's tools when
    it needs them, as Claude Code's tool search does.
  - **Clear a chat's snapshots when it's erased** (from 9.16). Since Review 3 of Phase 9, snapshots
    older than 30 days are cleared as new ones are taken (`Snapshots.clearOld`, `KEPT_DAYS`). Also
    remove a chat's refs under `refs/pockagent/<message>-before|after` and its copies in the data
    folder's `snapshots/` when it's erased (`eraseChat`, `purgeDeleted`).
  - **Talk to Claude Code while it works** (from 9.12). Working in a folder, Claude Code runs its loop
    in one call, so a message you send waits for the reply to end. Its SDK takes more messages while
    it runs (streaming input), as its terminal does: send them in, as 9.5 does between steps.
  - **Claude Code's calls waiting their turn** (from 9.12). Claude Code can ask for several tools in
    one message; each shows Running at once, though one may be waiting for another's card. Its SDK
    says nothing when a call starts, so show the later ones as queued until the earlier finish.
  - **Claude Code's subagents in the reply** (from 9.12). Since Review 3 of Phase 9 a Task call's
    own tool calls are rows of their own (`parent_tool_use_id`). Fold them under the Task.
  - **Trust a folder from pockagent** (from Review 3 of Phase 9). Claude Code and Codex use a folder's
    own settings (`.claude/settings.json`, `.codex/config.toml`) only when you trusted it in their
    terminal (`core/ai/harness/trust.ts`). Ask on a card instead, naming its hooks, permissions and
    servers, remember the answer per folder, and list it in Settings with Remove.
  - **Keep Codex's allowed commands in its sandbox** (from Review 3 of Phase 9). Under `untrusted`, a
    command you allow runs outside the sandbox. Decide (Liam) between a policy that keeps it in
    (`on-request`, granular) and saying so on the card.
  - **Codex's other questions on a card** (from Review 3 of Phase 9). `item/permissions/requestApproval`,
    `mcpServer/elicitation/request` (which its own MCP servers' approvals use) and
    `item/tool/requestUserInput` are declined (`refusal` in `codex/cli.ts`). Ask them in the reply.
    Subcommand approvals that share one `itemId` (`approvalId`) need their own rows too.
  - **Scheduled prompts while pockagent is closed** (from 9.15). The `Scheduler` only runs while the
    app is open; a missed run waits for it to open. A launch agent (`launchd`) could open it at the
    time. Also show each prompt's schedule in the Saved prompts list.
  - **Memory by relevance** (from 9.21). Every fact goes with every chat that uses memory. Once it
    passes a few dozen facts, keep an embedding of each (Apple's on-device ones through the helper,
    or a provider's) and send only the closest few to each message. Ask Liam which first.
  - **Private Cloud Compute** (from 9.23; waits on Apple). Liam requests the managed entitlement
    `com.apple.developer.private-cloud-compute` (developer.apple.com/contact/request/private-cloud-compute).
    Once granted, sign the helper with it and offer a second Apple model: says it runs on Apple's
    servers, off in local-only mode, quota in Chat info, pockagent's tools through the bridge in
    DECISIONS, reasoning from the chat's thinking level.
  - **Search long documents by meaning** (from 9.18). `retrieval.ts` ranks passages by keywords
    (BM25), so "income" misses "revenue". With embeddings (the same choice as memory by relevance),
    rank by meaning too, and mix the two (hybrid search), which beats either alone.
  - **Say "searched" before sending** (from 9.18). The composer's chip doesn't say a long document
    will be searched until it's in the chat, where its menu can send all of it. Say so on the
    composer's chip, with Send all of it there.
  - **A searched document's pictures** (from 9.18). A long Word or PowerPoint file's outline goes
    without its pictures. Send the pictures in the passages the model reads.
  - **A flaky snapshot test** (seen in 9.18). `snapshot.test.ts` ("undoes later turns' changes…")
    failed once in a full run and passed alone; probably file times under load. Make it not depend
    on them.
  - **Undo the rest of a later reply** (from Review 3 of Phase 9). An Undo that takes some of a later
    reply's files marks that reply undone (`changesApi.undo`), so its other files can't be. Mark only
    the files, and keep Undo for the rest.
  - **A new session that knows what the last run did** (from Review 3 of Phase 9). A failed run drops
    the session, and the transcript a new one starts from leaves out the harness's tool calls. Add
    the Changed list (or a line per call) to it.
  - **Choose which tools a chat or model gets** (from Review 4 of Phase 9). Every request in a chat
    with tools carries pockagent's seven (about 1,100 tokens, `docs/concepts/tools.md`) plus MCP
    servers'. Let Settings → Tools turn one off, and leave the Mac tools and `run_code` out for a
    small local model unless you turn them on for it.
  - **Ask before quitting with background tasks running** (from Review 4 of Phase 9). Quitting stops
    them (`chats.stopAll()` in `main/index.ts`) without a word. Say how many are running and offer
    Quit anyway, as the menu bar already counts them.
  - **Only the task counts as a task** (from Review 4 of Phase 9). A task's chat stays `task`, so a
    message you send there later also runs with 50 steps and shows in the menu bar's count. Count a
    reply as a task only when the task started it (`QuickChats.task`, a schedule).
  - **Undo what the model added to Calendar or Reminders** (from 9.10). `add_calendar_event` and
    `add_reminder` ask first, but once added there's no way back from pockagent, while a card's Add to
    Reminders has Undo. Show "Added: …" with Undo (and Open in Calendar) on the call's row, as
    `remember`'s chip does, removing only what pockagent added.
  - **Shortcuts in local-only mode** (from Review 4 of Phase 9). A shortcut may reach the internet,
    and local-only mode still offers `run_shortcut` (each run asks). Decide whether it should leave
    Shortcuts out, or say on the card that the shortcut may go online.
  - **Sites that turn away a plain fetch** (from 9.20). Some answer a request that isn't a
    browser's with 403 or a bot check, so attaching fails though the page opens in Safari. When
    `webGet` gets a 403 or 429, try the hidden window (`main/rendered-page.ts`) before giving up.
  - **Pages behind a sign-in** (from 9.20). The hidden window is signed out every time, so a page
    you read signed in comes back as its sign-in page. A kept session you sign in to on purpose,
    per site, in a window you can see, would reach them; those sites would then know it's you.
  - **Notice when an MCP server's tools change** (from Review 2 of Phase 9). A tool's description
    is a prompt the server writes, sent with every request, and a server can change it after you
    added it (`tools/list_changed`, an update, a new version from `npx`). pockagent marks a tool's
    results as outside text but not its description. Keep each server's descriptions as first seen,
    and when they change, show what changed in Settings → MCP servers and leave the server's tools
    out until you look.
  - **A plugin's update asks before new servers run** (from Review 2 of Phase 9). Update pulls, then
    says when an MCP server now runs something else (`PluginLibrary.update`), but the new one starts
    on the next send. Fetch first, show what would change (commands, skills, what each server
    runs), and pull on your yes, as adding does.
  - **Don't retry a server that just failed to start** (from Review 2 of Phase 9). `McpServers`
    restarts a crashed server after 1, 5 and 30 seconds, but one that fails to start is tried again
    on every send: a missing command adds a toast each time, and one that never answers holds each
    reply for 30 seconds. Wait a while before trying again, unless you press Restart.
  - **Claude Code's `${VAR}`s from your shell** (from Review 2 of Phase 9). pockagent fills in
    `${GITHUB_TOKEN}` in Claude Code's config from its own environment, which an app opened from
    the Dock doesn't share with your terminal, so it comes out empty. Read the variables from the
    login shell, as the servers' PATH is.
  - **Forget the sign-ins of servers that went away** (from Review 2 of Phase 9). Removing one of
    your servers deletes its Keychain sign-in; one of Claude Code's or a plugin's that goes away
    leaves its sign-in in `mcp-secrets.json`. Clear them when their server isn't there any more.
  - **Tools described for people in Settings → Tools** (from Review 1 of Phase 9). Each tool's row
    shows its description, which is written for the model ("Use it to read a link the user
    gives…"). Give tools a short line for people too.
  - Empty states that help: a new chat suggests what to try, no search results offers to clear the
    search, no providers goes straight to adding one.
  - Loading states for model lists, key tests and Claude Code's slow start (about 1.5 seconds), so
    nothing looks frozen.
  - Every icon button has a tooltip with its shortcut.
  - Search snippets highlight the "…" at their end as if it matched.
  - Long chat titles, model names and error messages truncate or wrap cleanly in the small window.
  - A sent PDF's chip and Chat info count the composer's PDFs too, which go first: once sent, they
    can push an older PDF past the page limit to text, though its chip said the file (6.22).
  - Hide Describe (the composer chip's button and the ⋯ item) when no connected model can see.
    That needs `pickDescriber` in `shared/` so the UI can ask it (6.29). Then a saved prompt's
    new image (6.37) can skip describing, rather than toast for each image.
- **Animations:** short (under 200 ms), on purpose, and off when Reduce Motion is on.
  - The window fades and scales in when it opens and out when it hides, like Spotlight.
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

## Ongoing: providers and models

Add a provider when it's worth it, each in its own small PR (`core/ai/models/providers/`).

- **xAI (Grok)** (Liam). Grok models already work through OpenRouter (tick them in its Choose
  models). A direct provider would use your xAI key, through `@ai-sdk/xai`. Check its models.dev
  entry for prices and long-prompt tiers (7.23), how its reasoning effort maps to our Thinking
  levels, and whether its prompt cache needs anything from us. Its web and X search tools wait for
  Phase 9.

## Ongoing: learning

The repo is also how we keep up with AI. See [concepts/](concepts/README.md) and
[CHANGELOG-AI.md](CHANGELOG-AI.md).

- Update the concept page whenever its code changes, and log outside changes in CHANGELOG-AI.md.
- Add what each task taught about how models work to [LEARNING-LOG.md](LEARNING-LOG.md).
- Add a concept page with each new idea we build. The tasks above say which.
- When upgrading the AI SDK or Agent SDK, read their changelogs and note what's new and worth trying.
- **Keep up with the harnesses** (Liam). Claude Code, the Agent SDK, Codex and the AI SDK change
  every few weeks, and pockagent leans on how they behave (the CLI's flags and model list, what it
  sends). A weekly scheduled check that reads their release notes against what we rely on and
  opens an issue when something touches us, plus a short run against the real CLI before we
  upgrade it. Each issue ends as a CHANGELOG-AI entry or a task here.

## Before a public release

- Builds and releases: a CI job that builds, signs and notarizes the app, a version number and
  release notes for each release, and releases on GitHub, which auto-update reads.
- A licence: pick one (MIT, Apache 2.0 or another), add `LICENSE`, and check what we bundle (fonts,
  icons, libraries) allows it.
- A README for people installing it, not only for us: what it is, screenshots, how to install,
  the main shortcuts, providers and keys, and how to build it.
- A contributing guide (`CONTRIBUTING.md`): setup, the checks to run, the rules in CLAUDE.md
  (core/main/UI, which docs to update), plus issue and pull request templates and a code of
  conduct.
- `SECURITY.md`, saying how to report a vulnerability, and a privacy note saying what leaves your
  Mac and where it goes.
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
- **Lock with Touch ID** (was 7.5), optional and off by default, locking chat history but not
  quick answers. Moved here at the start of Phase 7's first review: locking the Mac covers most of
  what it guards against (someone at your unlocked Mac), a prompt in the hotkey loop costs more
  than it saves, and it only hides the window, since anything running as you can still open the
  database while the Keychain is unlocked. Worth doing if screen sharing or a shared Mac makes it
  matter. Electron's `systemPreferences.promptTouchID` makes it small.
- **A new recovery code without the wait** (from Phase 7's final review). 7.20 rekeys
  chats.sqlite on main's thread: measured at about 9.5 seconds a GB, and attachments live in the
  file, so a long history with images or PDFs freezes the app for several seconds (the question
  says how long when it's over about 3). Run `PRAGMA rekey` from a worker thread on its own
  connection instead. Main's connection can't read pages on the new key, so it has to close and
  reopen with it (re-preparing statements), and writes from replies running meanwhile would hit
  the worker's lock (better-sqlite3 waits 5 seconds, then throws), so they need holding back. Here
  because New code is rare and the dialog already says how long; move it up if a real history
  takes long enough to matter.
- **Bring back chats set aside** (was 7.19). Starting fresh when the app can't unlock the chats
  (7.17) moves them aside as `chats-locked-<date>.sqlite`. Putting that back means giving up the
  chats made since. Offer to merge it instead: enter its recovery code, and its chats join the
  ones you have (same IDs, so nothing doubles). Moved here at Phase 7's end review: it needs a
  lost Keychain and a Start fresh, and putting the file back already works.
- **Plugins for pockagent itself** (Liam). 9.9 installs Claude Code's plugins: commands, skills and
  MCP servers, which run as their own processes. Plugins that change the app (⌘K commands, a
  renderer for a file type, a provider, a panel) would run their code inside an app holding your
  keys and decrypted chats, so they'd need a sandboxed process, a narrow API and a way to decide
  which to trust. Wait until MCP, skills, saved prompts and the URL scheme show what's still
  missing.
