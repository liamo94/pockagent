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
   selected text, screenshots, quick answers and every kind of attachment. Phase 5, done, made
   replies render better and stay fast: diagrams, maths, previews, images and formatted copy.
   Phase 6 covers control over the model and its context.
3. **Phase 7, done, added privacy before Phase 8 starts pulling files into chats,** and Phase 9
   lets the model act through tools.
4. **Phases 10 and 11 reach further into your Mac and organise a growing history.**

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

## Phase 6: Model and context controls

The order agreed at the start of the phase, one PR a task: a review (done, after 1 to 9 and 24);
then 10, 12, 13, 11, 21 and 28 (done); then 23 with 22, 25 with 26, 18, 29 and 34 (done); a second
review (done); then the experiments with real keys (14, 15, 16, 17, 19 and 27), 20 and 37 (done);
and a review at the end (done). 38 and 39 came from the experiments and 40 from that review;
they finished the phase (done). Trying group C's providers for real moved to Phase 7 (7.8 to
7.13), and two follow-ups went there too (7.14 and 7.15). Every Phase 6 task has shipped.

## Phase 7: Privacy

Tasks 8 to 13 came from Phase 6, which built Gemini, OpenRouter, Ollama, LM Studio and Apple
Intelligence without trying them against the real thing: trying each for real, and what waits on
that. Tasks 14 and 15 were follow-ups from Phase 6's last tasks. All are free, but 8 needs keys, so
ask before using one. Liam added Gemini and OpenRouter keys at the end review; 8 used only free
models (done), and 9 had up to $1 on OpenRouter for its paid Claude calls (done, $0.0016).

The order agreed at the start of the phase, one PR a task: the privacy tasks 1 to 4 (done; 5,
Touch ID, moved to Later); a review (done); then one sitting with keys and the Claude Code plan for 15 and 14 (done), with 8 and 9 put off until there are Gemini and OpenRouter keys to try them with, to be placed again then; then
17, since losing the Keychain entry lost every chat (done); then the local ones, 10 and 11 (done), then 13 and 7 (done) next to each other since both need a
Swift helper (12, trying the shortcut, was dropped when 13 replaced it), and 6, since it needs local
models that really work (done); then 16 (done); and a review at the end (done). 16 came from 1 and 17 from 4, placed by the first
review. 18 came from 14, 19 and 20 from 17, 21 from 13, and 22 from the review at the end. Liam
placed them at that review: 8 (done), 9 (done) and 18 (done) in one sitting with the keys, then
20 (done) and 22 (done), finish the phase; 19 moved to Later and 21 to Phase 9 (9.23). 8 widened 18 to every provider.
23 came from 9 and 24 from a checkpoint review after 18 (done). Both stayed in this phase, after 20
and 22: 23 because spending limits on a key ran low without it, and 24 since it's small and also
about a chat's cost (both done). Every Phase 7 task has shipped.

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
15. **A more powerful ⌘K** (Liam, before Phase 8). Most of this phase's features are ⌘K pages
    (Link folder, Link chats, Continue on…), so its foundations go first. Start with an audit:
    every command's name, icon, `when` and shortcut; everything you can click is also in ⌘K (a
    test can check `COMMANDS` against the buttons); a command that doesn't apply now shows why
    ("Compact: needs more messages") rather than vanishing, where that helps. Then:
    - **Ranking** by how often and how recently you pick something (recent commands are saved
      already), with aliases so "dark", "theme" and "night" all find Appearance, and typo
      tolerance.
    - **Suggested first:** with nothing typed, what fits the moment: Stop while a reply runs,
      Retry after an error, the selected message's actions, Paste reply after ⌃⌥A.
    - **Actions on a result:** → or ⌘↩ on a chat opens its menu (rename, pin, archive, export,
      fork, delete), on a model its own (make default, side by side), on a saved prompt edit or
      run. Like Raycast's action panel, so a result is a noun you then act on.
    - **Typed arguments:** "Rename to …", "Remember …", "Ask Haiku …": Tab after a command takes
      the rest of the line as its input, instead of opening a page for it.
    - **Ask from ⌘K:** when nothing matches, the last row sends what you typed as a new chat or a
      quick answer.
    - **Every setting reachable:** typing a setting's name ("cache", "notifications") jumps to
      its row in Settings, or flips a switch in place.
    - **Scopes:** a prefix narrows the list (`>` commands, `@` chats, `/` saved prompts, `#`
      models), shown as a chip you can Backspace away.
    - **Previews** in the expanded window: a chat's last messages, a prompt's text, a model's
      price and limits, beside the list.
    - **Fast with a long history:** virtualize long pages and keep typing smooth with thousands of
      chats.
16. **More than one key or account per provider** (Liam, before Phase 8; design first). A work
    and a personal Anthropic key, two OpenRouter keys with their own budgets, a free and a paid
    Gemini key, two Claude Code logins. Decide first:
    - **The shape.** Each extra key as its own provider ("Anthropic · Work"), so everything keyed
      by provider (model lists, refused models, shown models, spending, the prompt cache) keeps
      working, or an account inside a provider, which touches every `ModelRef` and saved chat. The
      first looks far cheaper; check what it does to the pickers.
    - **Which one a chat uses.** A default per provider, a choice per chat, and per persona or
      project (8.6), which is where it pays: a work folder always bills the work key.
    - **What's kept apart:** Usage and spending limits per account; the prompt cache is per
      organisation, so switching a chat's account makes its next message cold; each account's model
      list can differ (Gemini's free tier refuses some).
    - **Claude Code:** one login per config folder, so a second account is a second
      `CLAUDE_CONFIG_DIR` that pockagent sets when it runs the CLI.
    - **Not falling over to another key by itself** when one hits a limit, unless you turn that on:
      it moves the bill somewhere you didn't choose.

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
  - **Back to the chat from Settings, by keyboard** (Liam, before Phase 8). Esc already goes back
    when no menu or dialog is open, but nothing says so. Make ⌘, a toggle (again goes back), add
    ⌘[ as Back for every view that covers the chat (Settings, Usage, the inspector), and show both
    on the "Back to chat" button's tooltip and in the shortcut sheet.
  - **Switch models in a key** (Liam, before Phase 8). Changing model takes the picker or ⌘K →
    Model: …, and Choose model has no default shortcut. Give it one, and add "Previous model",
    which swaps the chat between its model and the one before, the way ⌃Tab does for chats, with a
    toast naming the model. Later, starred models could get ⌘⌥1 to ⌘⌥9. Check the keys against
    macOS and our menu, as the other defaults were.
  - **Remember Pin window** (Liam). Pinning lives in `ChatWindow`'s memory (`pinned` in
    `main/window.ts`), so quitting unpins it. Save it in `state.json` with the window sizes, and
    restore it at launch.
  - **Active chats first in search** (Liam). Search ranks archived chats with the rest (`ORDER BY
    rank LIMIT 50` in `core/storage/sqlite-chat-store.ts`), so an old archived chat can come above
    the one you use, and enough archived matches push active ones past the 50. List active chats
    first, then archived ones, each by rank, in the sidebar and ⌘K, keeping the Archived icon on
    those rows. Matters more once chats archive by themselves (11.13).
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
