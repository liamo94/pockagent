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
3. **Phase 7, done, added privacy before Phase 8 starts pulling files into chats,** and Phase 9
   lets the model act through tools.
4. **Phases 10 and 11 reach further into your Mac and organise a growing history.**

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

## Phase 8: Files and folders

The order agreed at the start of the phase, one PR a task, in four groups with a review after
each of the first three and one at the end:

- **A. ⌘K first,** since most of this phase's features are ⌘K pages: the Fix-first items that
  touch its keys and search (back from Settings, no default Delete shortcut, active chats first
  in search, switching models by key, and Remember Pin window), then 15's foundations: the audit,
  ranking, scopes with suggestions, and the action panel.
- **B. Folders:** 1, 2, 3, 12, 5 and 4.
- **C. Accounts, projects and handing off:** 16 (API keys, then a second Claude Code login), 6,
  7, 8, then the rest of 15 (typed arguments with asking from ⌘K, every setting, previews).
- **D. Documents and audio:** 9, 10, 11, then 13 and 14 in one sitting with the OpenAI key.

Decided while planning: a project (6) is a folder, not a group; linking a folder sends the model
nothing by itself; Claude Code keeps running in an empty folder until Phase 9 decides whether it
runs in the linked one, since loading a repo's own settings would load its hooks; and 16 makes
each extra key its own provider.

6. **Projects.** Done (8.6): a project is a folder you named and gave instructions, notes and
   defaults for new chats; chats linked to it, or a folder inside it, are in it. Folders Claude
   Code or Codex work in become projects when linked.
7. **Chats by folder.** Done (8.7): the sidebar shows one project's or folder's chats until you
   clear it, rows name their project or folder, and ⌘K finds chats by folder and lists one's.
8. **Continue on…** Done (8.8): ⌘K hands the chat, as a summary or in full, to Claude Code,
   Codex, Claude, ChatGPT, T3 Code, or claude/codex in Ghostty, in its folder where the app takes
   one, ready to send.
9. **Scans to models that only read text.** Done (8.9): a PDF's pages without text of their own
   are read on your Mac with Vision when you attach it, up to 100, and their text goes with the
   typed pages', marked as read from a scan.
10. **Pictures in Office files.** Done (8.10): Word's and PowerPoint's pictures go to models that
    see, each after the text where it sat (up to 20 a file, 50 a request), and their charts go to
    every model as tables of their numbers.
11. **More document formats.** Done (8.11): `.doc` and RTF through `textutil`, OpenDocument read
    in full, old Excel and PowerPoint and Pages, Numbers and Keynote as Spotlight's text, and
    "Read with Pages" (Numbers, Keynote) exporting a copy as Office's own format for all of it.
13. **Video files.** Done (8.13): a `.mp4`, `.mov` or `.m4v` video's soundtrack is taken out on
    your Mac (`avconvert`, from its path), shrunk to speech quality and transcribed like audio;
    the soundtrack is kept, not the video.
14. **Who said what.** Done (8.14): OpenAI's speaker model shuts down with no replacement, so
    "Who said what" on a recording asks Google's `gemini-transcribe-1` to label its speakers, in
    15-minute parts for longer ones, and "Name speakers…" puts names in their place.
15. **A more powerful ⌘K** (Liam, before Phase 8). Most of this phase's features are ⌘K pages
    (Link folder, Link chats, Continue on…), so its foundations go first. The audit is done:
    every chat- and app-level button has a command, ⌘K finds a command by its name as well as its
    label, a command that doesn't apply says why once you search for it, and the palette is one
    file per page (`components/palette/`). Ranking by how often and lately you pick, aliases,
    typo tolerance (`nearmatch`) and a fast "Open chat…" with thousands of chats are done too,
    and so are scopes (`>` `@` `/` `#`), a Suggested group before you type, and actions on a
    result (⌘↩), typed arguments with asking from ⌘K (8.15e), every setting (8.15f), and
    previews beside the list in the expanded window (8.15g). All done.
16. **More than one key or account per provider** (Liam, before Phase 8). Done: several API keys
    per provider (8.16a) and a second Claude Code login (8.16b). Each extra key or login is a
    provider of its own, "Anthropic · Work" or "Claude Code · Work", with its own models, usage
    and limit, and nothing falls over between them. A project (8.6) will pick its key, which is
    where it pays: a work folder always bills the work key.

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
21. **A remember tool.** Memory (6.4) only grows when you add to it. With tools, give the model a
    `remember` tool it can call when you say something worth keeping, shown as a chip you can undo,
    and send memory by relevance once it's past a few dozen facts: embeddings of each fact, and
    only the closest few with each request. Concept page: memory.
22. **Act on a structured reply.** A reply shape (6.11) makes a reply data. Let a shape name an
    action for its card: an Event adds to Calendar, a contact to Contacts, a list to Reminders,
    through the same approvals as tools. Concept page: structured output.
23. **What Apple's framework added in macOS 27** (was 7.21). The Foundation Models framework
    there takes images in a transcript (attachments), has a model that reasons, calls tools, and
    reaches Private Cloud Compute, Apple's bigger model on its servers
    (`PrivateCloudComputeLanguageModel`). The helper uses none of it yet: Apple Intelligence gets
    text only. Try each, and offer what works, keeping the on-device model where macOS 26 is all
    there is. Private Cloud Compute leaves the Mac, so decide how it sits with local-only mode
    (7.6). Found by 7.13; moved here at Phase 7's end review, with the other tools work.
24. **Share setup with Claude Code** (Liam: keeping in step with your agents). Read the MCP
    servers, skills and plugins you've set up for Claude Code (`~/.claude.json`, `~/.claude/skills`,
    and a folder's `.mcp.json` and `.claude/skills`) rather than adding them again in Settings, and
    watch those files so a change shows up without a restart. Decide whether pockagent only reads
    them or can change them too. Concept pages: MCP, skills.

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
