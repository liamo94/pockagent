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
   chats folders, projects and more kinds of files, and made ⌘K the way to all of it. Phase 9,
   done, let the model act through tools: MCP, skills, harnesses that edit code, the Mac's own
   apps, and running on its own.
4. **Phase 10, done, reached further into your Mac:** where you came from, voice, the clipboard's
   history, links and a command-line tool. Phase 11, done, organised a growing history: pins,
   tags, search filters, a vault, bookmarks, export and import, selecting several chats, and
   backups.
5. **Phase 12, done, polished what's there before more people see it:** one look (black and
   red), the same sizes, states and components everywhere, motion, onboarding and faster first
   words. It aimed for 9 out of 10 on every page and closed with most pages at 7 and 8; what keeps
   each below 9 is in [HISTORY.md](HISTORY.md).
6. **Phase 13, done, released it:** signed and notarized builds, auto-update, a public repo with
   its licences and guides, crash reports that go through no service, and a pre-release security
   review. 0.9.0 came out on 21 December 2026 and 0.9.1 the next day, also through Homebrew; the
   first update through GitHub worked. What it left is under Ongoing: releases.
7. **Phase 14, done, made 0.9 solid, then added making pictures and searching your own files:**
   spending limits that stop, a log file for Report a problem, 0.9.2, `make_image` and Edit this,
   embeddings and a project's knowledge folder, searched by meaning and by keyword. What it left is
   under Ongoing: images and knowledge.
8. **Phase 15 makes git finish the job:** a worktree for each chat that goes when the chat is
   done, every worktree and branch in one list, pull requests that merge themselves when their
   checks pass, conflicts the agent fixes, and git you can ask for in words. The phase after comes
   from [What could come next](#what-could-come-next), at the end of this file; Windows and Linux
   stay after 1.0 (Phase 16).

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

## Ongoing: accessibility

Check these with every phase, not at the end.

- **VoiceOver run by a person** (from 12.32). 12.32 checked what VoiceOver reads, not how it
  sounds: the reply announcements, the menus and the welcome are still untried with it on.

- **The composer's hidden Markdown, for VoiceOver** (composer review, 28 Dec). The composer hides
  the marks you're not editing (`composer-markdown.ts`), and hidden text is gone from what
  VoiceOver reads: `[docs](https://…)` is heard as "docs", its URL only with the cursor in it.
  Hearing the marks would mean the arrow keys stepping through text you can't see, so try it
  with VoiceOver on first: maybe a link's URL as its description is enough.

- **A keyboard walk, checked by a test** (Liam, 26 December 2026). Tab from the composer through
  the sidebar, the header and a reply, in both windows, and check by script that the focus ring
  always shows, that the sidebar scrolls to the row in focus, and that ↑↓ move within a list
  rather than each row being its own Tab stop. Liam won't run it by hand, so it's an ariaSnapshot
  and focus-order test, not a checklist.

- VoiceOver labels on everything, and a finished reply announced through a polite live region.
- Respect Reduce Motion and Increase Contrast.
- Follow the system text size.

## Ongoing: UX and UI polish

The goal is for pockagent to feel like one native Mac app. Phase 12 took the look, consistency,
motion, onboarding and the loose ends on the same screens; pick the rest from here between phases,
or alongside a phase that changes the same screen.

- **Resizing keeps your place** (from the review of the wider column, 28 December 2026). Scrolled
  up in a chat, a resize of the expanded window reflows the replies now the column grows with the
  pane, and the scroll stays at the same pixel, so the text under you moves several paragraphs (at
  the bottom it stays at the bottom). Toggling small and expanded already did this. Keep the first
  visible row and its offset across a width change (the virtualiser's `scrollToIndex`).

- **A shell command labelled "css"** (from retaking the README's screenshots, 27 December 2026).
  A finished code block that names no language has one guessed (`detect: true` in
  `Markdown.tsx`), and Haiku's bare `git reset --soft HEAD~1` came out as css, coloured as css.
  Guess among fewer languages, or show no label and no colour below some confidence.
- **Keep going past a spending limit from anywhere** (Phase 14 Review 1, 23 December 2026). Past
  a limit, the composer, Regenerate, Rerun with model, Continue and an edit can keep going, but a
  quick answer, a selection action, ⌘K's Do in the background and `pockagent chat` only say "Keep
  going from the chat". A Keep going in their toast (and a `--keep-going` for the command line)
  would save opening a chat to send something first. A picture past the image model's limit (Phase
  14 Review 2) can't keep going at all, only raise the limit, when the chat's own model didn't ask
  (Claude Code, or another key): a Keep going on its failed row would make it.
- **Spending limits for the rest of what costs money** (Phase 14 Review 1). Past a limit, an
  inspector replay, Describe image, transcribing audio and voice still go: things you do and see
  go as they happen, so 14.4 left them. Decide with Liam whether they should ask first as a send
  does.
- **Right-click acts on the picked chats** (from right-clicking a chat, 21 December 2026). Today a
  right-click lets go of picked chats and acts on the one row, as its items only do one. In Finder
  it acts on all of them: Mark done, Tags…, Delete for the selection, with its count in the menu.
- **What Phase 12 left below 9** (closing review). Each page's reasons are under Phase 12 in
  [HISTORY.md](HISTORY.md) and in `docs/scorecard/closing.json`. The ones that cost most: a segmented control's
  picked chip is 1.1:1 against its track (measured, both themes); in the expanded window tables
  and code break out of the reading column; the unlock window looks like another app; Settings'
  hard sentences and unclear names (Clipboard chip, Folders that can run ! commands); the tool
  log's two ways back in the small window.

- **From 8 to 9** (the review of Liam's UI changes, 17 December 2026; Liam's list). Four blind rounds took the
  chat, ⌘K and toasts to 8 on every criterion, and Liam merged there, to come back to. What the
  fourth round said stands between them and 9 (`docs/scorecard/liams-ui-4.json`), then a fifth
  round:
  - **Small chat:** a toast, the chip and the composer stack about 140px high in a 580pt window. (The came-from
    chip's × outside its pill and red hover edge went in #325.)
  - **Expanded chat:** a wide table hides a column beside wide margins (eased in a big window,
    where the reading column grows to 48rem now; still so in the default expanded one); pointing
    at a running chat's row hides its spinner with its time.
  - **⌘K:** its height changes from page to page, so the footer moves as you type; a command's
    preview is a line in a wide pane; nothing says what a model row's globe and wrench mean.
  - **⌘K, after the tidy** (18 December): OpenRouter's model names repeat the maker ("Mistral:
    Mistral Large 4"); a setting's preview pane is empty; a model's name doesn't bold the letters
    your search matched, as commands and chats do.
  - **Dialogs and toasts:** a disabled Save is a heavy grey block, and its ⌘↩ tooltip can't show
    on it; maths that can't be drawn is red text, where a diagram's error is grey with a red
    icon; the light pill's edge is 1.1:1 (Liam chose white over black for it).

- **Checking it:**
  - A dev-only gallery page that shows each component in each state (streaming, error, empty, long
    title), so a change can be checked in one place. The Mock provider feeds it.
  - A Mock model that bills per token: a price, cache reads and writes in its usage, and a
    counting endpoint, so costs, the prompt cache, the chat's size from the provider's count and
    Count exactly can all be checked without a real request.
  - A dev-only switch (`POCKAGENT_NO_PASTE`, say) that makes paste back record the text instead of
    writing the clipboard and pressing ⌘V, so a Playwright run can check what would be pasted.
    Today a script has to wrap the IPC handler in main, and if that goes wrong while the app has
    Accessibility access, the real ⌘V lands in whatever app is in front.
  - **Screenshots without your own skills** (from Review 1). `scripts/screenshots/` keeps your
    clipboard and the app you came from out, but Settings → Skills and the system prompt in the
    inspector still list the Claude Code skills in your own `~/.claude`. Read skills from the
    scratch folder when the scripts run, so the scorecard shows only seeded data.
- **Better UX:**
  - Save each model's name in the usage log, so the dashboard doesn't show ids like "sonnet" for a
    provider you've disconnected.
  - **More than 20 matching chats** (from 8.15b). Search returns at most 20 title matches and 50
    message matches (`search` in `core/storage/sqlite-chat-store.ts`), so on "Open chat…" a word
    in 1,000 titles shows 20 of them. Page the results there (more as you scroll), keeping the
    top level's five.
  - **A linked chat that has moved on** (from 8.4). A link's summary is written once, so a chat
    that has carried on since sends an old summary. Say so on the chip ("5 new messages since")
    and offer "Write the summary again" there, rather than only in its menu.
  - **Longer `!` commands** (from 8.5). `SHELL_TIMEOUT_MS` in `core/shell/shell-command.ts` stops
    every command after 30 seconds, too short for `pnpm test` or a build. Let one run longer
    when you ask, with its chip showing the time so far (`RunningTime` and `formatRunning`, from
    12.19b).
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
  - **Live dictation that fails while you speak** (from the review of ElevenLabs live). OpenAI's
    and ElevenLabs' live words say a refused key, an empty account or a dropped connection only
    when you stop (`stopListening` rejects), and nothing was recorded to fall back on. Send the
    error to the window as it happens (a `heard` event with an error), and keep the sound so the
    recording can go to the usual transcriber instead.
  - **A new chat's audio on the key picked for it** (from 8.16a). Audio attached before a new
    chat's first message is transcribed with the default model's key (`transcribe` gets `''` for
    its chat), not the one you picked for the draft. Pass the draft's model with it.
  - **Recent folders from a second Claude Code login** (from 8.16b). 8.1's recent folders read
    `~/.claude/projects`; a login used in Terminal keeps its projects in `~/.claude-work/projects`.
    Read each login's folder too (`claudeCodeFolders` in `core/folders/working-folder.ts`).
  - **More commands that take what you type** (from 8.15e). System prompt ›, Find in chat › and
    Run saved prompt › with its input are the next ones; each is an entry in
    `ARGUMENT_COMMANDS` (`shared/command-args.ts`) and a page.
  - **More places to continue on** (from 8.8). Cursor (not installed when 8.8 was built: check its
    prompt deep link, `cursor://anysphere.cursor-deeplink/prompt?text=`, against the app),
    Terminal and iTerm beside Ghostty, and T3 Code's own prompt link if it gets one. Each is an
    entry in `HANDOFF_APPS` and a case in `handoffUrl` (`shared/handoff.ts`).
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
  - **Skills in ⌘K** (Liam, after Phase 12's end review). ⌘K only jumps to Settings → Skills. Give
    it a Skills page like Models: search every skill by name and description, see where each comes
    from (yours, Claude Code's, a folder's, a plugin's), and ↩ to add it to the message as / does,
    with ⌘↩ for its actions (turn it off, show its SKILL.md, open its folder).
  - **The skills a chat can use** (Liam, after Phase 12's end review). Nothing in a chat says which
    skills its model can load right now, or what their list costs: every name and description goes
    in the system prompt of each request. Show it in ⌘K's Chat info, beside where the chat's
    tokens go: the skills listed for this chat's model and folder, the tokens the list takes, and
    which ones this chat has loaded so far, each with a switch for this chat.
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
  - **Codex's other questions on a card** (from Review 3 of Phase 9). `item/permissions/requestApproval`
    and `mcpServer/elicitation/request` (which its own MCP servers' approvals use) are declined
    (`refusal` in `codex/cli.ts`); its `request_user_input` has its card since December 17. Ask them in
    the reply. Subcommand approvals that share one `itemId` (`approvalId`) need their own rows too.
  - **Scheduled prompts while pockagent is closed** (from 9.15). The `Scheduler` only runs while the
    app is open; a missed run waits for it to open. A launch agent (`launchd`) could open it at the
    time. Also show each prompt's schedule in the Saved prompts list.
  - **Memory by relevance** (from 9.21). Every fact goes with every chat that uses memory. Once it
    passes a few dozen facts, keep an embedding of each (Apple's on-device ones through the helper,
    or a provider's) and send only the closest few to each message. Ask Liam which first.
  - **Spotlight, Siri and Shortcuts actions** (from 10.7; needs release signing). An "Ask pockagent"
    App Intent: built and indexed without Xcode, but macOS only runs a signed, installed app's
    (DECISIONS, From elsewhere). With release signing, add it to the app bundle (a small native app
    or extension that asks over the command-line socket), so Spotlight and Siri ask and Shortcuts
    gets the reply back.
  - **Search a project's chats in SQL** (from Review 2 of Phase 11). With the sidebar showing a
    project or folder (8.7), its search runs over every chat and the window then keeps that
    project's, so the store's limits (20 title matches, 50 message matches, 200 for filters
    alone) count other chats too, and in a long history a project's matches can be cut. A tag
    is passed to the store as `#tag`; pass a project or folder too, as the folder paths it covers.
  - **Export a reply while it streams** (from Review 3 of Phase 11). Export… and Save to your
    vault read the chat from the store (`chatPart` in `core/chats/export.ts`), where a streaming
    reply's parts are saved only when it ends, so its text is left out until then. Read it as
    `ChatService.listMessages` does, with the parts streamed so far (`withLiveParts`).
  - **Saved… finds moved notes** (from Review 3 of Phase 11). `searchVault` reads the vault's top
    level, the 500 newest `.md` files by time changed, yours included, before keeping pockagent's
    (`source: pockagent`). A note filed into a subfolder, or older than 500 others, drops out.
    Walk subfolders, read only each file's front matter first, and cap pockagent's notes rather
    than all files.
  - **Import a big export without holding it** (from the end-of-phase review of Phase 11).
    Importing reads the whole zip into main (`readFile`), then `unzipSync` unpacks every file
    beside it (`readExport` in `core/storage/export-file.ts`), so a 2 GB export of images takes
    4 GB and can bring main down. Read the zip's directory first and unpack each attachment as
    it's inserted (fflate's `Unzip`, or `yauzl`). Exporting builds `pockagent.json` as one
    string, which V8 caps at about 500 MB: write the rows a table at a time too.
  - **Safari's private windows** (from 10.1). Safari's AppleScript doesn't say whether a window is
    private, so its tab can be offered from one. Find a way to tell (the window's Accessibility
    attributes, say) and offer nothing from one, as for Chromium browsers and Arc.
  - **Run a skill's scripts** (from 9.8; found at Phase 9's end review). 9.8 said scripts would run
    with 9.11 or 9.12, but `run_code` gets copies of the chat's files, not a skill's. Give it a loaded
    skill's files too, so the model can run its Python or JavaScript in the sandbox.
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
  - **Claude Code's `${VAR}`s from your shell** (from Review 2 of Phase 9). pockagent fills in
    `${GITHUB_TOKEN}` in Claude Code's config from its own environment, which an app opened from
    the Dock doesn't share with your terminal, so it comes out empty. Read the variables from the
    login shell, as the servers' PATH is.
  - **Forget the sign-ins of servers that went away** (from Review 2 of Phase 9). Removing one of
    your servers deletes its Keychain sign-in; one of Claude Code's or a plugin's that goes away
    leaves its sign-in in `mcp-secrets.json`. Clear them when their server isn't there any more.
  - A sent PDF's chip and Chat info count the composer's PDFs too, which go first: once sent, they
    can push an older PDF past the page limit to text, though its chip said the file (6.22).
- **Settings and customization:**
  - Where it opens, further than Phase 12's choices (17): remember a place per screen, or open
    beside the app or text you're working in (Accessibility already reads the selection for ⌃⌥A).
    Plus the window's opacity.
  - Choose the title model, notification style and menu bar icon style.
  - Default model per provider and per persona.
- **Tool rows, the next step** (Liam, 26 December 2026; his screenshot of a PR being merged). Tool
  calls, thoughts and searches became grey lines without a border (PR on `quieter-tool-rows`).
  Still loud in a long run: "Done" on every row (show only Failed, Running and the like); every
  call a row while it runs (show the last three, the rest folded into "and 6 more"); the step line
  under the reply repeating the row that's running; a whole command as the label (`Run gh pr view 7
  --json body -q .body | sed …`: name the program and cut the rest). Compare T3 Code's and Claude
  Code's.
- **The question card's look** (Liam, 26 December 2026). Look again at how Claude Code's
  AskUserQuestion card looks and feels next to T3 Code's and Claude Code's own, with its keys
  (under working in a folder) in the same PR.

## Ongoing: providers and models

Add a provider when it's worth it, each in its own small PR (`core/ai/models/providers/`). SpaceXSI
(then xAI) was Phase 12's 9.

- **Send thinking back to the model that wrote it** (from the review of reopening chats, 27
  December 2026). A reply that thought in a tool call had that thinking in the requests after it,
  and we leave old thinking out, so the next message misses the cache from there: Sonnet 5.5
  wrote 27,870 tokens again after a reply that read two pages (prompt-caching.md: A reply goes back
  as it went). Anthropic recommends sending thinking back unchanged, and Claude 5 models keep it.
  The catch: every chat gets longer by its thinking, a block signed for one account fails with a
  400 on another (a key swapped under the same provider, a chat imported on another Mac), and a
  changed system prompt or tool list invalidates later blocks. If we do it: Anthropic keys only
  (OpenRouter has no way to drop a bad block), only to the model the request goes to, save each
  thought's `signature` and keep empty thoughts that have one (hidden as now), set
  `thinking.blockBinding.prefixMismatchBehavior: 'drop_block'` through `providerOptions` beside
  what show-thinking sets, retry once without thinking on a signature 400, count the blocks in the
  size estimate, and measure how much longer chats get first.

  Left for now (Liam, 27 December 2026). What we worked out before parking it:
  - The miss is paid once per reply that both thought and used tools, about the size of what its
    tools brought in. The message after that matches again. Replies with no tools, and Claude Code
    chats (it keeps its own cache), lose nothing.
  - It's all or nothing: keeping only the latest reply's thinking breaks the cache at the same
    place a turn later, when it's dropped.
  - Start with no paid calls: count, across saved chats, how many replies thought and used tools
    and how much thinking they hold. If they're rare, or the thinking would bring compaction
    noticeably sooner, stop there. Otherwise build it as above and run the paid Sonnet check again
    for before and after.

- **Checks Phase 12 left for Liam**, each needing his plan, a key or the Mac itself: Claude
  Code's and Codex's web search tried live (12.22); OpenAI's voice played aloud, and Deepgram,
  Groq and ElevenLabs on an attached recording transcribing with real keys (12.25; ElevenLabs
  live was tried with Liam's key, #347); a real sleep with Claude Code and Codex
  mid-reply (12.26: the test's `pmset sleepnow` didn't sleep the Mac, as a `caffeinate`
  assertion was held).
- **Anthropic's answer** (13.8). Liam sends the question in
  [PROVIDER-TERMS.md](PROVIDER-TERMS.md#the-question-for-anthropic) through Anthropic's sales
  form: Connect, plain chat and side jobs on your Claude plan. Claude Code stays as it is
  meanwhile, as T3 Code, Happy and Zed's adapter do. If Anthropic objects, plain chat on Claude
  Code goes and working in a folder stays.
- **Codex stays on `codex app-server` only while pockagent is free and open source** (13.8).
  Selling it means applying for Sign in with ChatGPT.
- **OpenAI's inline citations** (same check). OpenAI wants sources from its web search shown
  inline, as prominent clickable links, not only in the Sources row at the end. Its model usually
  writes the links into the text; check a few replies, and if they don't, turn its `url_citation`
  annotations into links where they point.
- **Start Claude Code and Codex before you ask** (from 12.15). Their replies take about 1.5 s to
  start, yet `pnpm harness:check` times the programs themselves at 45 to 170 ms against a fake
  API. First find where the rest goes, with a real login (the CLI's own requests, checking its
  login, the API's own wait), then start the CLI when the window opens on a harness chat, if
  that's where it is. What a process kept waiting costs (memory, a stale login) is part of it.
- **Grok's thinking levels from the AI SDK** (from 14.2). `xaiThinking` (`providers/xai.ts`) copies
  the AI SDK's table of xAI's (now SpaceXSI's) models as it was in 5.0.37. 5.0.69 exports it (`xaiModelCapabilities`),
  but says Grok 4.5 takes Extra high, which ours leaves out. Check against SpaceXSI's docs, then use the
  SDK's table, so a new Grok gets its levels without a change here.
- **Wispr Flow** (Liam's list, 16 December 2026). Make sure the dictation app works with
  pockagent: with "Use your own dictation app" on, Flow's key puts its words in the composer, and
  Flow's pill showing doesn't hide the window. Try it with Liam's Flow, so ask first.

## Ongoing: working in a folder

Follow-ups from the review of how pockagent works with Claude Code and Codex (17 December 2026),
whose eight PRs are in HISTORY.md. Concept page for each: harnesses.

- **A link chip from your own `@`** (from the link-project note's review, 28 December 2026). In a
  chat with no project, a message that `@`-mentions a project (the `@` menu lists them) or names
  one in Settings → Projects offers "Link pockagent?" by the composer, before it's sent. Costs no
  tokens, and outside text can't trigger it. Beside the link-project note, not instead of it.
- **Working in more than one folder** (Liam's question, 28 December 2026: "what happens if claude
  acts on multiple projects"). "Also in: …" folders on a chat, passed to Claude Code as
  `additionalDirectories` and to Codex as extra writable folders, each snapshotted for Undo and
  listed in the changed files. Until then edits outside the project ask in Ask and Edits but go in
  Full access, and aren't in Undo.
- **More git, after the branch chip** (Liam, 24 December 2026: "advanced stuff we can add to
  ROADMAP"). The branch and pull request chips cover where you are; these go further (the
  worktree, stack, stash and branch-for-the-model items moved to Phase 15):
  - **Push from the chip.** Push is on the Changed row only, for a reply's files. Add Push branch
    to Switch branch… when it's ahead, never on the default branch (`pushBranch` already refuses).
  - **Behind without fetching.** "To pull" counts from the last fetch, which only Switch branch…
    and Pull do. Fetch in the background every few minutes while a folder chat is open, quietly.
  - **Review state on the pull request chip.** Approved, changes asked for, waiting on review
    (`reviewDecision`), and unresolved comments, in the tooltip and the stack's list.
  - **Worktrees from the chip.** Switch branch… marks a branch checked out in another worktree;
    offer "Link that folder" or "New chat there" for it, and New worktree… beside New branch.
  - **Diff against the base.** "What's changed on this branch" as a Changes view: `git diff
    base...HEAD`, the same view the Changed row opens.
  - **Watch HEAD rather than poll.** The chip asks git every 15 s while the window shows. Watch
    `.git/HEAD` and the index with `fs.watch` in main and tell the window instead.
- **The mode in ⌘K and on the keyboard** (from the mode chip). The chip by the hammer is the only
  way to change a chat's mode. Add "Mode: Plan" and the rest to ⌘K, and a key that steps through
  them as Shift-Tab does in Claude Code's terminal (not Shift-Tab itself, which moves focus).
- **Undo after a commit** (from Commit on the Changed row). Undo puts the files back in the working
  tree, but a reply already committed keeps its commit, so the undo shows as a new change. Offer a
  revert commit instead once its files are committed, and say so.
- **Fewer cards for commands that only read** (from 14.3, parked 23 December 2026). Claude Code
  asks about a reading command with shell syntax in it (`for f in *.ts; do wc -l "$f"; done`,
  `echo "$HOME"`). A reader that lets such commands go when every program only reads files inside
  the folder is on the branch `reads-only-reader` (`harness/reads-only.ts`, its tests, and the
  fixes from four code reviews, which found 10, 9, 10 and 3 ways past it). Liam: "lets do 2 for
  now and we can come back to this later". Before bringing it back: see how often "Asked you" on
  such reads shows up in the tool log, try Claude Code's own sandbox (macOS blocks writes, no
  parsing; reads outside the folder are still allowed by default, so check that), and review the
  reader again if it's still the way. It needs `CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1`, so
  that each command's paths are checked from where it runs.
- **More of ⌘K as tools** (from the tools for your chats). Rename, tag and pin were left out of the
  first set. Add them if asking in words for them turns out to be wanted.
- **Codex's / commands** (from Claude Code's own / commands). Codex's aren't offered: its
  app-server has no list of them. Watch for one.
- **The question card's keys** (from the review). Its options are radio buttons and check boxes
  for a screen reader, but ↑ and ↓ don't move between them as they do in a radio group: each is
  its own Tab stop. Move with the arrows, one Tab stop per question.
- **Full access for Codex's own rules** (from the review). Claude Code still asks in Full access
  when one of your ask rules or its safety checks says so. Codex gets `approvalPolicy: never`, so
  its own rules that would ask (`prompt` in its exec policy) can't: check what it does with them
  and, if it runs them, say so in the mode's line.
- **Hide a secret a command prints** (from the secret card, 24 Dec). A command that prints the
  secret it read shows it to the model, and its row keeps it in the chat. Mask a secret given in
  the reply in each command's output pockagent saves (the harness's own copy can't be changed),
  and say so in the row.
- **Modes that can't change mid-reply** (from Full access while it works, 21 Dec). Ask, Edits and
  Full access now count from the next call, but Plan and Codex's sandbox are set when the reply
  starts, and Codex started in Full access never asks, so Ask counts from its next message there.
  Say so in the mode menu while it works, or restart Codex's turn on its next call.
- **Why a needs-harness note was missed** (from the note beside the folder line). The miss that
  moved the marker beside "name it for @" didn't come back in 36 live runs on Claude Code (Sonnet,
  no tools, with and without liamo.co's project and AGENTS.md; old and new prompt alike). Try it
  with web search on, the default (`web-only.md`, WebSearch and WebFetch, more than one turn), and
  as a later message in a chat, on Liam's plan (ask first). If it still never misses, drop this.
- **Favicons as folder icons** (Liam, 26 December 2026). A folder whose project has an icon
  (`favicon.svg` or `.ico`, `public/`, `app/icon.*`, `apple-touch-icon.png`) shows it in place of
  the coloured folder icon, in the chip, the sidebar, ⌘K and the @ menu, as T3 Code does. Cached
  per folder, shown only as an `<img>` (never inlined SVG), and small files only.
- **How `!` works and feels** (Liam, 26 December 2026). ↩ runs it and puts its output on a chip,
  and the next ↩ sends; in Claude Code the output goes into the conversation, so the model sees it
  without being asked. Try ten everyday commands next to Claude Code and T3 Code and fix what
  feels off, with the follow-ups already here (longer commands, asking from main, the worktree).
- **Send now** (Liam, 26 December 2026). During a reply, ↩ adds to its next step while tools run
  and queues while it only writes. There's no way to say "stop and take this instead": a Send now
  on the Queued chip, or ⌘↩, that stops the reply and sends. Compare how T3 Code lets you pick steer
  or queue per message.
- **Your terminal, and a tab rather than a window** (Liam, 29 December 2026). Open folder in…
  keeps every terminal (Terminal, iTerm, Ghostty, Warp). Add a default terminal in Settings →
  Editor, beside the editor, that "Open in terminal" and Continue on…'s "claude in …" and "codex
  in …" use. Today those only offer Ghostty (`HANDOFF_APPS`, `shared/handoff.ts`).
  - **A tab when the app is already open.** Ghostty opens as a new instance with its own Dock icon
    (`openInGhostty`), since a running one ignores a folder it's given. Ghostty 1.4 (on Liam's Mac)
    has AppleScript: `new tab` with a `surface configuration` that sets `initial working
    directory` and `command`, so a running Ghostty can get a tab, and a closed one opens as now.
    iTerm's AppleScript makes a tab (`create tab with default profile`, then `write text`). Warp's
    link already opens a tab. Terminal has no tab command (`do script` opens a window), so it
    keeps opening one.
  - **Ask first:** scripting another app shows macOS's "pockagent wants to control Ghostty"
    prompt once (Automation). Ghostty's own `macos-applescript` setting is on by default; someone
    who turned it off gets a new window, as now.

## Ongoing: performance

From the performance review (17 December 2026), measured in the built app on a scratch copy of 501
chats; the two rules that restyled the whole window are fixed (DECISIONS: A change in one corner
restyles only that corner). What's left only shows with hundreds of chats, so it waits for a
history that big.

- **A due purge off the launch path.** Launch still erases what's due before it makes the window.
  With nothing due that's 0.7 ms since the 10x win hunt's indexes; with something due it also
  merges the search index (`optimize`), about 0.95 s on a scratch copy of 3,000 chats, and the
  composer is ready after 1.82 s rather than 0.90. Run the DELETEs and the merge in a worker with
  its own connection, or split them so only the DELETEs wait. Simply running it 5 s after the
  window loaded was tried and dropped: it then blocked typing for a second, chats past their time
  showed in the list until then, and a chat open at launch outlived its time by up to a day.
- **A repeatable performance check.** This review's scripts (Mock chats exported, copied to 501
  chats and imported into a scratch folder, then timed through Chromium's own metrics and
  profiler) were one-off. Keep them under `scripts/`, beside the screenshot ones, so a change
  can be measured against the same numbers. Playwright keeps the page "visible" while the window
  is hidden, so anything about the hidden window needs plain CDP instead. The memory review's
  check is kept (`scripts/screenshots/memory.mjs`), and so is a launch check
  (`scripts/screenshots/launch.mjs`, the 10x win hunt); the other timings still aren't.

From the 10x win hunt's stream watchdog (December 2026; DECISIONS: Errors and retries).

- **Time the real gaps, then tighten the watchdog.** Only Anthropic's gaps once the model has begun
  writing get the short limit (120 s); everything else waits 290 s, just under undici's 300, because no
  gaps were timed: no paid keys were used. With Liam's OK, run a few long thinking replies per
  provider (Claude with thinking hidden, GPT on high with no summary, Gemini 3 Pro on high, Grok, a
  reasoning model through OpenRouter) and log the longest gap between bytes arriving, and how long
  each takes to send its headers. Where a keep-alive shows up reliably (OpenAI's `keepalive`,
  OpenRouter's comments), give that provider `keepsAlive` and the 120 s limit.
- **Uploads longer than five minutes.** undici's headers timeout (300 s) starts once a request's
  body is handed to the socket, not once it has gone, and fires if the socket still needs to drain
  at that moment: a 32 MB request at 100 KB/s failed with "Headers Timeout Error" in one of four
  runs, and every time at a 3 s timeout on a small copy. The watchdog now covers silent replies,
  so the dispatcher in `latency.ts` could give `headersTimeout` more room (or none) for requests
  the watchdog watches.
- **A watchdog for the harnesses.** Claude Code and Codex aren't watched, since their tools run
  inside the model call. They print as they work, so a long quiet spell with no tool running is a
  signal of their own; the CLIs also have timeouts of their own to check first.

From the memory review (22 December 2026; DECISIONS: Memory and disk). Nothing leaks and the
app uses about 190 MB; these are about what a heavy history costs on disk, and what an idle app
holds.

- **Each attachment stored once.** Editing a message copies its attachments' bytes to the new
  one (`copyAttachments`), and so does forking a chat, so a 20 MB PDF edited three times is 80 MB
  in chats.sqlite. Keep the bytes once, by their hash, in a table the attachment rows point at,
  removed with the last row that uses them; export, import and backups follow.
- **Filtered search reads every message of a matching chat** (from the 10x win hunt). `model:`
  and `has:` check each matching message's chat with an `EXISTS` over its messages, and
  `model_id` (like `deleted_at`) comes after a message's text, so `the model:gpt` took about
  1.1 s on a scratch copy of 3,000 chats and `the has:image` about 0.5 s. Finding the passing
  chats once per search was slower when few messages matched (2 → 550 ms for a rare word), so
  it's still per match. An index on `messages(chat_id, role, model_id, provider_id)` and one on
  `attachments(kind)` would make each check a lookup.
- **A chats file that shrinks.** The purge deletes chats 30 days after you do (with
  `secure_delete`, so their pages are zeros), but SQLite keeps the freed pages in the file for
  later writes. Once they're a good part of it (a quarter, and more than 50 MB, say), `VACUUM`
  it, off the main thread and while nothing replies, or switch to `auto_vacuum = INCREMENTAL`
  (which needs one VACUUM to turn on).
- **MCP servers that stop when idle.** Each one starts the first time a chat needs it and runs
  until you quit (`McpServers`), and one started with `npx` is a Node process of its own, 50 to
  100 MB. Stopping one after, say, 15 minutes unused would give that back, but a server can keep
  state between calls (a browser it drives, a login), so ask Liam first: all of them, a setting
  per server, or none.
- **OpenRouter's model list out of state.json.** It's 240 KB of the file's 400 KB, and
  state.json is written whole whenever something in it changes (a ⌘K pick, the window's place).
  Keep the lists in a file of their own, as models.json keeps the catalogue.

From the 10x win hunt (25 December 2026), measured on a generated history of 3,000 chats and
49,000 messages (389 MB). Its wins are their own PRs (launch and action indexes, search, the
sidebar, the stream watchdog); these were measured and left, as small or not about speed.

- **The drag watcher without polling.** The helper's drag watch is the one helper kept running,
  and it polls every 100 ms (30 while the mouse is down, `native/helper/drags.swift`): 9.6
  wake-ups a second, 0.05% CPU. Listen for mouse events instead, or watch only while the window
  is showing or was clicked away from.
- **A hidden window that counts as hidden.** The window is a panel, so after hiding it the page
  stays `visible` and `requestAnimationFrame` keeps running at 120 a second; checks of
  `document.hidden` (the mascot's blink, Move old chats to Done, the git poll) never see it
  hidden. The cost measured tiny (Chromium's GPU process wakes 74 times a second either way), so
  this is for correctness more than battery.
- **One read of the chat per reply.** A reply in a 400-message chat lists its messages six times
  and reads its message four more, about 120 ms of synchronous SQLite per reply. Read once and
  pass it along.
- **A bigger page cache, maybe.** SQLite's page cache is 16 MB, against a 389 MB file at this
  size. 256 MB made warm queries 8 to 40 times faster (search 200 → 28 ms) but costs about
  170 MB more, against the memory review; the indexes got most of the gain without it.
- **The generated history, kept.** The hunt made its big profile by reading the database key
  through `safeStorage` in a launched app, then writing chats with `SqliteChatStore` directly
  (about 45 s for 3,000 chats). Keep that generator beside the screenshot scripts, for
  the repeatable performance check above.
- **A faster copy of a big repo's changes.** start_chat's copy of a chat's files (and forking a
  chat with a worktree) diffs what isn't committed through an index of its own, which hashes every
  file again: 0.08 s for 1,028 files, not measured on a big repo. Start that index from the repo's
  own (copy `.git/index`), so only changed files are hashed. Measure on a big repo first.

## Ongoing: code health

Left from the architecture review of 4 December 2026 (HISTORY.md, The architecture review).

- **Tests for the UI's store:** `handleEvent`, `send` for a new chat, `canCompact`. Needs the `@/`
  alias in `vitest.config.ts`.
- **Split `store.ts`** (the mirror of main's data, UI state, drafts) if it keeps growing.
- **hdiutil to `diskutil image`** (found fixing the flaky dmg test, #405). On macOS 27, `hdiutil
  convert` and `attach -mountpoint` warn they're deprecated and point to `diskutil image`.
  compress-dmg.mjs, its test and release.mjs use hdiutil, and electron-builder makes the dmg with
  it. Move ours over once the macOS CI runners have `diskutil image`, before hdiutil goes.
- **One git runner** (Phase 15 Review 1, Liam agreed to wait). `core/folders/run-git.ts` runs git
  without optional locks, fsmonitor or prompts; `branches.ts`, `git-actions.ts`, `github.ts` and
  `worktrees.ts` still have their own `git()`. Move each over when it's next changed for something
  else. The branch chip's reads (`branches.ts`) gain most: they can't then take another tool's
  `index.lock` while its agent commits.
- **A flaky watchdog test** (seen building bare domain links, 30 December 2026).
  `stream-watchdog.test.ts` ("counts bytes no stream part shows, like SSE comments") failed once
  in a full run and passed alone and in the next full run; probably its timing over a real HTTP
  server under load. Make it wait for the bytes rather than for time.

## Ongoing: learning

The repo is also how we keep up with AI. See [concepts/](concepts/README.md) and
[CHANGELOG-AI.md](CHANGELOG-AI.md).

- Update the concept page whenever its code changes, and log outside changes in CHANGELOG-AI.md.
- Add what each task taught about how models work to [LEARNING-LOG.md](LEARNING-LOG.md).
- Add a concept page with each new idea we build. The tasks above say which.
- When upgrading the AI SDK or Agent SDK, read their changelogs and note what's new and worth trying.
  Run `pnpm harness:check` before upgrading Claude Code, Codex or the Agent SDK (12.6).
  Phase 12's 6 checks the harnesses' release notes every week.
- **Artifacts, as a concept page** (Liam, 26 December 2026). What Claude's artifacts are (a page,
  a document or a small app made by Claude that lives outside the chat, kept in versions, shared,
  published or installed as an app), how they compare with a reply's HTML preview (Phase 5) and
  the Canvas and "Keep a reply as a small app" ideas, and whether a Claude Code chat in pockagent
  can make or read one through the artifacts MCP server (it needs a claude.ai sign-in: try it, don't
  assume).
- **Start here, for someone new to AI at work** (Liam, 26 December 2026: a product manager just
  starting to use Claude). The concept pages explain our code, so they start too deep. A short
  track with no code: what a model is and why it makes things up; context and why it forgets;
  asking well; picking a model; what it costs; tools and agents in plain words; what's private;
  checking an answer; when not to use AI; and a PM's uses (research, specs, reviewing a PRD,
  numbers, with care). Each page links to its concept page for the next step.
- **Concept pages we're missing** (same). Hallucination and grounding; evals (how you know a
  prompt or model is good enough, `evals/`); sampling and temperature (with that idea, above);
  prompting, retrieval or fine-tuning, and when each fits.

## Ongoing: releases

Phase 13 made pockagent something anyone can download: its plan, Liam's answers and every task are
in [HISTORY.md](HISTORY.md), how the app works now in [DECISIONS.md](DECISIONS.md), and how a
version gets out in [RELEASING.md](RELEASING.md). Each release is `pnpm changelog release <version>`
in a pull request, then a tag (Liam's, or his go-ahead to push it) and his publish. Left from the
phase:

- **The log says how an update downloaded** (from releasing 0.9.2). electron-updater's own log is
  off in a release, so nothing records whether an update fetched only the blocks that changed or
  fell back to the whole zip, or how many MB it took. 0.9.1 to 0.9.2 was worked out from the
  blockmaps instead (6.9 of 120.6 MB). Put its download lines ("Download block maps", "Full: …, To
  download: …", "Cannot download differentially") in pockagent's log (14.5).
- **A release job with no Mac** (from releasing 0.9.2). GitHub's `xcode-27` Macs are scarce: a tag
  build waiting 15 minutes with none is cancelled ("not acquired by Runner of type hosted"), and
  0.9.1 and 0.9.2 both needed re-running (0.9.2 three times). Say so in RELEASING.md, or build on
  Liam's Mac as a self-hosted runner.
- **Logging out quits it** (from 13.12). `kill` from Terminal was tried, not a log out with
  pockagent open, which should quit it too rather than hold the log out up.
- **pockagent in Homebrew's own casks** (from the Homebrew tap, #443). `brew install --cask
  pockagent` with no tap or trust step, kept current by Homebrew's bot rather than our workflow.
  Homebrew turns down GitHub projects with fewer than about 75 stars (or 30 forks or watchers), so
  this waits until the repo has them. Then open a pull request to Homebrew/homebrew-cask with the
  cask, then point the tap's README and ours at it.
- **What 1.0 needs.** 0.9 is a beta in name only (Liam, Review 1 of Phase 13): 1.0 comes when early
  users stop finding what breaks. Decide with Liam what has to be true first; the candidates are
  in [What could come next](#what-could-come-next).

## Ongoing: images and knowledge

Phase 14 made 0.9 solid (spending limits that stop, a log file), then added making pictures and a
project's knowledge folder: its plan, reviews and tasks are in [HISTORY.md](HISTORY.md), how they
work in [DECISIONS.md](DECISIONS.md) and the concept pages (image generation, retrieval). Left from
the phase:

**Pictures**

- **Pictures a tool returns** (from the review of reopening chats, 27 December 2026). An MCP
  tool's image is replaced by a line saying pockagent doesn't pass it on (`mcp-tool.ts`), and a
  picture in a Claude Code tool's result (a screenshot it read, Playwright's) shows as "[image]"
  in its row (`resultText` in `claude-code/model.ts`). Neither is kept, so reopening the chat
  shows nothing more. Keep it as an attachment of the reply, show it in the tool's row, and send
  it back to our own models with the result.
- **Pictures of what a reply is about** (Liam, 28 December 2026, from the ChatGPT app showing each
  Astro Boy game with its cover). A reply shows a picture only if the model writes its address
  (`![…](https://…)`, `ReplyImage.tsx`), and through an API the model has none: the app's own
  search finds them. Asked anyway, it makes addresses up, so the cards fail, and a real one still
  waits for Load (5.7, so reading a reply doesn't tell a server you're there). Three parts:
  - **Real addresses.** An image search tool, or the picture a page names for itself (its
    `og:image`) for each page the model's web search or fetch found, given to the model with the
    page so it can put it in the reply.
  - **Load them without a click.** A setting, maybe only for pictures a tool found in this chat
    rather than any address a reply names, so a page the model read can't make it load a tracker.
  - **A layout for a list with pictures.** Each item with its picture beside it, as covers on the
    left, not a card in the middle of the sentence.
- **What a picture cost, on its reply.** The usage log and spending limits count a picture, but a
  reply's own cost (its row, the inspector's reply total) leaves it out, since it's logged apart
  from the chat model's call.
- **Pictures in the inspector.** The recorder sees chat model calls only, so a picture's request
  (its prompt, shape and options) and the provider's answer aren't recorded.
- **Made pictures in Codex chats.** Codex takes MCP servers only as programs it starts, as for
  the tools for your chats.
- **Pick an image model** (Later; Liam, 23 December: "add the suggestion of picking a model
  later"). Image models in the model menu, so a chat can be one: each message is a prompt and each
  reply a picture, with no chat model writing the prompt and no tool call. For when you want the
  image model's own reading of your words, or the same prompt drawn by two (side by side).
- **Pictures past 5 MB.** Edit this attaches the picture as you would, so one over the 5 MB
  attachment limit can't be sent; a made picture is rarely that big, but a 2K PNG can be.
- **An image input's own price.** OpenAI charges $8 per million tokens of picture going in, more
  than the $5 for text, but the usage log prices a change's input at the text rate, as the
  provider counts both together.
- **Pictures from the command line.** `pockagent ask "picture a fox"` makes the picture (and pays
  for it), but the terminal only gets "Here it is": print the picture's name and where Save would
  put it, or a `--save <folder>`.
- **Edit this in the quick answer view.** It isn't offered there, as the view has no composer to
  attach to; it could open the chat in the full window with the picture attached.

**Knowledge folders and embeddings**

- **A local app with only an embedding model** can't be connected: Connect says "Ollama has no
  chat models yet" (`connect` in `core/ai/models/registry.ts`), so pulling only nomic-embed-text
  isn't enough. Connect it when it has either kind.
- **Search long documents by meaning too.** 9.18's long documents still search by keyword only;
  with a model on the Mac, their passages could be embedded and searched the same way as a
  folder's (asking before a provider gets a document you attached).
- **Models without tools** don't search it: each message could bring its closest passages, as a
  long document's do (FEATURES, Knowledge for models without tools).
- **Scanned PDFs** go as their typed text; Vision reads them only when attached (FEATURES).
- **PDFs are read on main's thread** (`readPdf`), as attaching one is: a folder of big PDFs could
  hold the window up while it's read. The office worker could read them too.
- **Folders on a drive that comes back** aren't watched again until Index again or the next
  launch: the watch ends when the drive goes (`FolderWatcher`).
- **Changes while pockagent isn't running** are read at launch, which walks every folder; a
  folder of thousands of files takes a few seconds of disk then.
- **Knowledge in the log** (end-of-phase review). Indexing that fails or pauses isn't in the log
  (14.5): add its kind and the error's (not the file's name or words) as a failed reply's is.
- **Models on the Mac asked less often** (end-of-phase review). Each status, search and indexing
  step works out the embedding model again, which asks Ollama for every pulled model
  (`/api/tags`, then `/api/show` for each) or LM Studio for its list. Keep the answer a few seconds.

## Phase 15: Git that finishes the job

Liam, 28 December 2026: "super powering git with pockagent": worktrees for a project, "no loose
ends. Link a worktree to a thread, when thread is settled the worktree should go", asking Claude
Code or Codex to check out branches, "merge say when ci is green", and handling conflicts. It
builds the design agreed on 26 December (#518) and moves here the worktree and git items that were
under Ongoing: working in a folder. A separate agent tried to pick the plan apart first; its 11
findings are folded in below.

Liam's answers:

- **Worktrees:** a switch per project, "New chats get their own worktree", off by default. The
  mode menu's "Its own worktree" still turns it on or off for one chat.
- **Merge when green:** pockagent watches and merges itself, not GitHub's auto-merge (off on
  pockagent's own repo, and it handles stacks badly). It only runs while pockagent does, and picks
  up again after a restart.
- **Conflicts:** the agent fixes them and carries on (the checks run, the rebase continues, the
  push goes), then says what it did. It doesn't wait for you to approve.
- **Live tests:** a private sandbox repo on Liam's GitHub (`pockagent-git-sandbox`), used only for
  this phase's merge, checks and conflict tests, with a small required check of its own. Liam can
  delete it after.

Rules for the whole phase: nothing is merged or force-pushed without a card saying so, the default
branch is never pushed or rewritten, and nothing is removed that has work only it holds. Groups:
A, no loose ends (15.1 to 15.4, Review 1); B, pull requests that finish (15.5 to 15.7, Review 2);
C, conflicts and keeping up (15.8 to 15.10, Review 3); D, git in words (15.11, 15.12, the
end-of-phase review). A before B because cleanup has to work before the rest makes more branches;
D last because its tools use what A to C build.

Reviews: each group ends with one, as above, over the group's PRs together; every PR has its tests
and, for what you can see, a look in the built app first. **15.6, 15.8 and 15.9 also get a code
review of their own before Liam merges each** (Liam, 28 December 2026): they act on GitHub
without asking each time (merging, force-pushing, pushing the agent's conflict fixes), so a bug
there reaches the repo before the group's review would find it.

### A. No loose ends

- **Review 1** (#580). Liam agreed its eight calls on 29 December 2026. Two were fixed in it: the
  merged note no longer promises the worktree goes when something is only there, and the merged
  watch skips a chat it can't ask (its folder gone) rather than stopping for every chat. The rest:
  - **Branches… asks about a branch its list missed** (built: #582). The repo's pull request list
    has only the newest 300 (pockagent has 559), so an old merged branch shows as unmerged there
    while tidy and Worktrees… call it merged. When you pick a branch the list didn't cover, ask
    GitHub about that branch alone (`branchPullRequests`, about 1 s), as Worktrees… does. Not every
    branch: 158 calls would take minutes, and a cap of 1000 makes every open take 2.9 s, not 1.6.
  - **The merged watch follows the chat's branch** (built: #583). `pr-watch` skips a chat whose
    worktree has `removedAt`, so removing a not-done chat's worktree from Worktrees… means "#N
    merged. Mark done?" never comes. Keep watching by the chat's branch until the chat is done.
  - **Worktrees… judges a chat's own branch** (built: #584). It judges the branch checked out now;
    tidy judges the branch pockagent made for the chat. They differ only when an agent ran `git
    switch` in its worktree, and then the two would delete different branches. For pockagent's own
    worktrees, use the chat's branch, so both say the same.
  - **The default branch from GitHub** (later). `defaultRef` takes `origin/HEAD`, else `main` or
    `master`, so a repo made locally (no `origin/HEAD`) whose default is `develop` gets the wrong
    one: merged checks look unmerged, the safe way, and GitHub refuses to delete its default
    branch. Ask `gh repo view --json defaultBranchRef` once per repo and keep it. Not `git remote
    set-head -a`, which writes to the repo.
  - Kept as they are: Clean up merged counts another tool's worktree busy if a file in it changed
    in the last hour (DECISIONS.md); and `branches.ts`, `git-actions.ts`, `github.ts` and
    `worktrees.ts` keep their own `git()` until something else changes them (Ongoing: code
    health).

### B. Pull requests that finish

Liam agreed these on 29 December 2026 ("agree with all recommendations"). PRs, each on the one
before: 15.5a the checks on the chip, 15.5b notices, 15.6a the merge watcher, 15.6b
`merge_when_green`, 15.6c one at a time and stacks, 15.6's own review, 15.7 Fix it, Review 2.

- **The merge card** is a live card above the composer, where "#N merged. Mark done?" goes; the
  transcript has the tool's row and a last line when it merges or gives up.
- **The pull request chip opens a menu**: Open on GitHub first, so ↩ does what a click did, then
  Merge when green, Cancel merge and Fix it; in a stack, each row of the list too.
- **One at a time follows the repo's rule.** Where branches needn't be up to date (pockagent's own
  repo), the next one merges in turn without an update, so no force-push or card for each; where
  they must, a branch left behind waits, "Behind main", until 15.8's Update branch.
- **GitHub's own stacks** merge through its async merge: merging one layer merges it and every one
  below, once all their required checks pass, and the card names them. A plain chain merges from
  the bottom; one whose next layer needs a restack after a squash waits for it (15.10a does it).
- **Notices**: a mark on the chat's row and a quiet line above the composer, for chats with a
  worktree of their own or a merge waiting; a macOS notification only when the window's hidden.
- **Fix it is a button**, as written; it sends the failing lines at once. Starting a fix without
  the click while a merge waits was offered and not chosen.
- Decided without asking: merging is GitHub's REST merge with the commit's `sha` (`gh pr merge`
  turns on GitHub's auto-merge when the checks aren't green); the method is the only one allowed,
  else asked once a repo with GitHub's last-used one first; asked every minute while a merge waits
  or checks run, five otherwise; a draft or one waiting on a review waits and says so; required
  names from the repo's rules, so a check that never started is seen; branches aren't deleted (the
  repo's own setting and 15.3's tidy do that).

- **15.5 Watching a chat's pull request.** The checks on the chip and in the stack's list, from
  GitHub's `bucket` (pass, fail, pending, skipping, cancel), with the required ones marked (`gh
  pr checks --required`, which reads rulesets as well as branch protection, without admin). A
  notice when they all pass or a required one fails. A cancelled or failed check that isn't
  required doesn't turn the chip red: today `checksOf` does, so pockagent's own pull requests,
  whose macOS job is often cancelled, would always look red. Uses 15.3's polling.
  - **The checks on the chip** (built: 15.5a, #587). Required ones counted, the chip a menu (Open on
    GitHub, the stack, its checks).
  - **Notices** (built: 15.5b, #588). A row mark until opened, a line until ×, a notification when
    hidden; asked every minute while checks run.
  - **The merge watcher** (built: 15.6a, #590). On the chip; card, method asked once a repo, the
    chat's own push moves it on, a transcript line when it ends. Stacks and one at a time: 15.6c.
  - **In words** (built: 15.6b, #591). `merge_when_green` for keys and Claude Code.
  - **One at a time and stacks** (built: 15.6c, #592). A line per branch merged into, GitHub's stacks in
    one async merge, plain chains from the bottom (a squashed one below waits for a restack), Merge
    when green on each row of the chip's stack.
  - **15.6's own review** (built: #593). Eleven fixes, the cancel and dead-branch ones the worst.
- **15.6 Merge when green.** "Merge it when CI is green", in words (a `merge_when_green` chat
  tool for keys and Claude Code; Codex in 15.12) or on the pull request chip. A card in the chat:
  "Merges #563 when Checks (Linux) and Changelog pass · Cancel", and a mark on the chip.
  - **When:** from `mergeStateStatus`: CLEAN or UNSTABLE merges, BLOCKED waits, BEHIND offers
    15.8's update, DIRTY goes to 15.9. A required check listed but never started gives up after
    an hour, saying so, rather than polling for ever. With no required checks, every check that
    started has to pass.
  - **What:** the commit that went green, with `--match-head-commit`. A push from anyone else
    cancels it and says so; only a push pockagent made itself (15.8, 15.9) moves it on, and the
    card says that too. A merge queue counts as queued, not merged.
  - **How:** the merge method the repo allows, when it allows one; else asked once per repo and
    remembered. Kept in `state.json` (no migration), so it survives a restart; a Mac asleep picks
    up on waking. With the merge, 15.3's line offers Mark done.
  - **Stacks:** a chain of pull requests merges from the bottom, each one after the one below has
    merged and GitHub has moved the next onto the base, restacked by 15.10 when it needs it.
    GitHub's own stacks (one merge for the lot) once the API or `gh` extension is checked.
  - **One at a time:** five chats asking to merge into one repo merge in turn, in the order
    asked. Each merge moves the base, so the next is updated onto it (15.8, and 15.9 when the
    two touched the same lines) and waits for its checks again before it merges. The cards say
    where each is in the line ("2nd to merge, after #571").
- **15.7 Red checks, fixed in the chat.** A failed required check puts "Fix it" on the card and
  chip: the failing lines (`gh run view --log-failed`, trimmed to the error and its context, with
  the job's name and link) go into the chat as the next message, in the chat's worktree. A merge
  waiting from 15.6 waits on the fix's push.
  - **Fix it** (built: 15.7, #594). On the merge card, the chip's menu and the failed-checks line; the
    failing jobs' lines from `--log-failed`, the errors and twelve lines before each, at most 60
    a job, sent as if typed (queued behind a running reply).
- **Review 2** (built: #595). Live on the sandbox repo: a pull request with a required check that
  passes, one that fails then is fixed, one with a check that never starts, and a chain of two.

### C. Conflicts and keeping up

- **15.8 Update branch.** When the branch is behind its base or its pull request can't merge, Update
  branch rebases it onto the base in the chat's worktree (only that branch: `--update-refs` moved
  other chats' branches in a try, so a stack is 15.10's restack). pockagent runs git, not the
  agent: Codex in its default sandbox can't write to the repo's `.git`, where a worktree's git
  folder lives, and Plan can't write at all. Pushed with
  `--force-with-lease=<branch>:<the tip it fetched>`, so a background fetch can't make the lease
  pass. Refused on the default branch, and on a branch whose remote has someone else's commits
  (it's shared: rebasing would rewrite their work). Undo puts the branch back, on the remote first,
  and says so. Built in two: 15.8a, the command (chip, ⌘K, Undo); 15.8b, a waiting merge that
  updates its branch itself (Liam: yes, the card saying so first), after group B's review fixes.
  (15.8a built: #597; 15.8b built: #598.)
- **15.9 Conflicts, fixed by the agent.** When the rebase stops, the chat whose own worktree it
  is gets a message from pockagent naming the conflicted files, with what each side meant (the
  pull request's description and the base's commits) as a page, and its reply only reads and edits
  files, whatever the chat's mode. pockagent then checks it changed only those files and left no
  markers, continues the rebase, one round per commit that conflicts, pushes as 15.8 does, and
  reports under the reply: what was fixed, or why it stopped, and the cost. Anything off puts the
  branch back. No check command (Liam: CI, the waiting merge and Fix it cover it). Built in two:
  15.9a, Update branch (chip, ⌘K); 15.9b, a merge waiting from 15.6 whose branch conflicts.
  (15.9a built: #600. 15.9b built: #601.) Later: a quit in the middle of the fix's push (after
  15 s) leaves the branch rebased here but not on GitHub, and the waiting merge says it "isn't at
  the commit it merges" till you push; the next launch could finish or undo it.
- **15.10 Stacks and switching** (moved from More git, after the branch chip). Restack after the
  pull request below merged (`git rebase --onto`, then 15.8's push), show a stack that forks into
  two as two; Stash, switch, and bring them back when a switch would lose changes; and offer
  rebase when Pull can't fast-forward, with what it would replay and Abort. 15.10a, restack: by
  itself for a chain's top whose merge was asked from the chat's own worktree; otherwise Update
  branch restacks, the chip saying Restack onto main. (15.10a built: #605.) 15.10b, stash: Switch
  branch… offers Stash and switch, and switching back offers the changes back (15.10b built: #606).
  15.10c, Pull: when both sides moved on, the toast lists what a rebase would replay, with Rebase
  and Abort; nothing pushed, Undo puts it back (15.10c built: #607). Later, from 15.10b's critic: a
  ⌘K page listing pockagent's stashes, to bring any back on the branch you're on or on a new one;
  Delete branch saying it has stashes; and a chat's worktree that moved between branches counting
  its stashes on each, not only the current one, before it's removed. From 15.10c's: Stash and
  rebase when changes are in the way, with 15.10b's stashes rather than git's autostash.
- **Review 3.** Live on the sandbox repo: a conflict the agent resolves, one where the checks fail
  after, and a restack. (Review 3 done: #610, with its fixes.) Later, from it: a branch made by
  pockagent's Switch branch… shows as made by pockagent rather than by you, and the Changed card
  still offers Commit and Undo after the agent committed its fix.

### D. Git in words

- **15.11 Branches and worktrees for the model.** The folder's context says the branch and whether
  it has changes not committed (moved from More git), so "what's on this branch?" needs no
  command (15.11a, #611: models on keys; Claude Code's own prompt has it). Chat tools for keys and
  Claude Code: `use_worktree` (this chat into a worktree of its
  own, from a branch or a pull request: "check out #512 and review it"), `checkout_branch` (in the
  chat's worktree; refused with changes, offering stash), and `branch` or `pr` on `start_chat`.
  Built as one tool, `use_worktree`, for Claude Code (15.11b, #612): Liam, after a critic found a
  worktree changes nothing for a model on keys, which gets `read_pull_request` instead (15.11c,
  #614, with `branch` and `pr` on `start_chat` for a Claude Code or Codex chat).
  A switch counts from the next reply and says so: a session carries on only in the folder it
  started in (`chat-runner.ts`), so the rest of this reply stays where it is. DECISIONS and
  `worktreeNote` change with it ("it can't leave itself" stops being true). Claude Code's own
  `EnterWorktree` stays off.
- **15.12 Our tools for Codex** (moved from Ongoing: working in a folder). `start_chat`,
  `mark_chat_done`, `find_chats`, `read_chat`, 15.6's and 15.11's tools, then `request_secret`.
  15.12a (built): a small MCP server inside pockagent, on 127.0.0.1 for one reply with its own
  token, passed in the `mcp_servers` entry of every thread start and resume
  (`harness/our-server.ts`). Not `dynamicTools`: that's experimental and only on `thread/start`,
  while pockagent resumes the thread each reply with tools that change. `pnpm harness:check`
  covers it. 15.12b (built): `request_secret`, through a Codex hook for the thread that posts each
  call to pockagent (`codex/secret-gate.ts`), trusted by its hash, never `bypass_hook_trust`. A
  post counts only for a call Codex said it hooked, once, for the command it then runs; anything
  that slips past while a secret is held stops the reply. 15.12 review (built): 12 findings, all
  fixed but one left as is (your own server named `pockagent`); it also fixed Codex's subagents
  ending the reply, from 9.13.
- **End-of-phase review.**

## Phase 16: Windows and Linux (after 1.0)

Liam, 20 December 2026: a phase of its own once 1.0 is out on the Mac, Windows first, then Linux.
Chats, providers, tools, MCP, harnesses and the database work on both already (Electron and
`core/`); what's Mac-only goes through `src/main/platform/`, whose fallback says "only works on
macOS so far". To plan when it starts:

- **The tests pass on Windows, and CI runs them there again** (from 13.3; Liam chose to leave
  Windows out of CI until then). The first run, 20 December 2026, failed 38 of 1,797 in 21 files,
  none of them Mac-only code:
  - **Commands go through `/bin/zsh` and `/bin/sh`:** `core/shell/shell-command.ts` (7 tests),
    MCP servers' login-shell environment (`core/ai/mcp/servers.ts`, 7), Claude Code's
    environment, and the tests' fake helper, MCP servers and Codex, which are shell scripts.
    Windows needs `cmd.exe` or PowerShell, and fakes written in Node.
  - **Paths shown with `\`:** what Claude Code's and Codex's tools say they touched, skills' and
    plugins' file lists, snapshots, `@` mentions, linked code and the folder browser. Paths
    shown to people and models should use `/` everywhere.
  - **Unix permissions:** files written readable only by you (0600: voice recordings, backups,
    the database key's write-ahead log) and tests that make a folder unwritable with `chmod`
    (the vault, backups).
  - **The command line's socket** (10.8) is a Unix socket; Windows wants a named pipe.
  - Also `src/main/packaging.test.ts`'s locale check and Mac documents' export test, which
    should skip off a Mac.
- **Something to test on.** Liam has no Windows or Linux machine yet; paste back and the global
  shortcuts need real hardware or a VM (Windows 11 ARM and Ubuntu in UTM or Parallels).
- **The quick loop first:** paste back, selected text and the app you came from (Windows:
  `SendInput` and UI Automation; Linux: X11 tools, and Wayland mostly refuses), then
  screenshots, the browser tab and the file manager's selection.
- **The window:** a tray app with no taskbar button on Windows; on Linux the tray depends on the
  desktop (GNOME hides it), so a normal window may be the fallback. Ctrl+Alt in place of ⌃⌥, and
  no vibrancy.
- **What the Swift helper does** needs another way or goes: an on-device model (Windows AI APIs on
  Copilot+ PCs; local models through Ollama, 6.13, on Linux), text in scans, audio shrinking
  (ffmpeg), calendar and reminders.
- **Shipping:** a Windows installer signed with a certificate or Azure Trusted Signing (about $10
  a month; unsigned, SmartScreen warns people off), a Linux AppImage, and auto-update for both.

## Later

- **From the pre-release security review** (21 December 2026; DECISIONS.md, 7.17 and 13.1):
  - **Run-as-node off** (Electron's fuse): the command-line tool (10.8) becomes a helper
    subcommand that talks to the socket, and `check-package` runs the self-check another way. Today
    a program can start the app's Node as pockagent, though not reach the Keychain, and an MCP
    server added to settings.json gives it the same.
  - **The UI from an `app://` scheme rather than file://**, so the file:// privileges fuse can go
    off: a script slipped into the UI could read files. None was found.
  - **Refuse a database from a newer pockagent** (its `user_version` past `MIGRATIONS.length`)
    with a clear message, rather than running on a schema it doesn't know. Only a dev build ahead
    of the release, on the same data folder, can meet one.
  - **An encryption of a pre-7.4 file cut off with its copy cut short** shows an error box at every
    launch. Only Liam's own old data could have one.

- **Apple's embeddings** (from 14.8). macOS's `NLContextualEmbedding`, through the helper, would
  search by meaning with nothing installed. Tried on this Mac in December 2026, it put the right
  passage first for 3 of 5 questions, by 0.004: a raw encoder, not a search model (LEARNING-LOG).
  Worth it if Apple ships one trained for retrieval, or to fine-tune one; its 256-token limit would
  need smaller passages.

- Accounts and sync across Macs, through the `ChatStore` interface.
- An iPhone companion that shares chats.
- **Your own themes from a file** (from the themes PR, #368). Every colour of a theme, light and
  dark, as a file you import, based on a theme with your changes on top. Left for later: a full
  set of colours makes unreadable mixes easy, every new colour would need a fallback, and the lock
  screen would need it before settings open. The accent colour covers most of what people want.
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
- **Back up API keys too** (from 11.7). A backup leaves keys out: the Keychain locks them to this
  Mac. A password set for backups could encrypt them into each one, so a restore on a new Mac
  brings them back. One more thing to remember, which is why 11.7 left it out.
- **Import ChatGPT and Claude exports** (from 11.4, Liam: not important for now). Read
  `conversations.json` from each one's data export: ordinary chats with their titles and dates,
  tagged #chatgpt or #claude, replies under the model the export names, ChatGPT's edit branches
  as versions, skipping chats already imported by their own IDs. Try it on Liam's real exports,
  read from a scratch copy into a scratch data folder.
- **Plugins for pockagent itself** (Liam). 9.9 installs Claude Code's plugins: commands, skills and
  MCP servers, which run as their own processes. Plugins that change the app (⌘K commands, a
  renderer for a file type, a provider, a panel) would run their code inside an app holding your
  keys and decrypted chats, so they'd need a sandboxed process, a narrow API and a way to decide
  which to trust. Wait until MCP, skills, saved prompts and the URL scheme show what's still
  missing.
- **A reply whose own steps outgrow the model** (from the compaction review, #348). Between steps, compaction summarises what's
  older than your message, and failing that leaves it out. A reply whose own tool results fill
  the window (a dozen long pages fetched in one go) has nothing older left to give, so its next
  step is refused. Claude Code clears old tool results inside a task; here a long result from an
  early step could shrink to its first lines and a note that it was cut, once later steps have
  read it.

## What could come next

The candidates for the phases after Phase 13 (22 December 2026), for Liam to choose from and
order. Phase 14 took the safety work, Make images and Knowledge folders from here. Most are about
one pull request; deep research, browser use and agents on another machine are a few each.
FEATURES.md tags the features Later until one is planned into a phase.

**Toward 1.0.** What would make 0.9 hold up for more people, gathered from the sections above,
beyond what Phase 14's group A does:

- The worst of what Phase 12 left below 9: the segmented control's picked chip at 1.1:1, tables
  and code outside the expanded window's reading column, Settings' hard sentences (Ongoing: UX
  and UI polish).
- VoiceOver tried by a person (Ongoing: accessibility).
- A long history kept quick: only the sidebar rows on screen drawn, and the repeatable
  performance check (Ongoing: performance).
- Logging out quits it (Ongoing: releases).

**What pockagent is missing** (Liam asked, 19 December 2026, after a look through this file,
FEATURES.md and DECISIONS.md). Computer use (the model clicking around the Mac) was left out: it
sits badly with how carefully everything else asks first, so it waits for a reason.

- **Deep research.** A mode, run as a background task (9.14), that plans the questions, searches
  and reads many sources at once (the provider's search and `fetch_page`, a few workers on a
  cheaper model, each in its own context) and writes a report that cites each source, with a
  notification when it's done. Concept page: agent loop.
- **Sampling controls and token probabilities.** Nothing sets temperature, top-p or a seed. Add
  them to the inspector's replay, so Compare shows one request at 0 and at 1. Where the provider
  returns log probabilities (OpenAI, many OpenRouter models, Ollama), colour each word by how sure
  the model was and show the words it nearly picked on hover. Reasoning models ignore
  temperature: say so where it's greyed out. Concept page: how a model works.
- **A token view.** Every count is an estimate (about four characters a token). Show in the
  inspector how a message splits into tokens where the tokenizer is public (OpenAI's, open
  models'), and the provider's own count where only a counting endpoint is (Anthropic, Gemini),
  so you can see why code, other languages and emoji cost more. Concept page: tokens and cost.
- **Batch pricing for what can wait.** Anthropic's, OpenAI's and Gemini's batch APIs answer within
  a day for about half the price. Offer No rush on a background task and a scheduled prompt: sent
  as a batch, checked now and then, and the notification comes when it's back. A reply with
  tools needs a request per step, so either each step goes as its own batch or No rush is for
  replies without tools. Concept page: tokens and cost.
- **Ask from the Services and Share menus.** "Ask pockagent" in any app's Services menu
  (right-click on selected text), which needs no Accessibility access, unlike ⌃⌥A; and Share →
  pockagent from Finder, Safari or Photos, attaching what's shared. Services are declared in the
  app's Info.plist (`NSServices`) with a small native handler; the Share extension needs release
  signing, as the App Intents do.
- **Photos and scans from your iPhone.** Take photo and Scan documents in the attach menu, through
  Continuity Camera, landing in the composer as a picture or as a PDF that 8.9 reads. Electron's
  menus can't offer it, so it needs native code.
- **Search your Mac as a tool.** A `search_files` tool through Spotlight (`mdfind`) that returns
  names, paths and dates, and reads a file only on your yes, as `fetch_page` asks per site.
  Read-only Notes and Mail tools follow, off until you turn them on in Settings → Tools, like
  Calendar and Reminders (9.10). Concept page: tools.
- **Record a meeting.** The Mac's own sound (ScreenCaptureKit, in the helper) with your mic,
  transcribed as it goes, then a chat about it; "Who said what" and Name speakers (8.14) label it.
  It needs the Screen Recording permission, so ask Liam first. Concept page: transcription.
- **A chat in its own window.** Pop a chat out, so two sit side by side. There's one window today,
  and the store, the hotkey and clicking away all assume it: decide first which window the hotkey
  and ⌘K act on.
- **pockagent as an MCP server.** pockagent uses MCP servers but isn't one. Serve search over your
  chats, memory and vault, read-only and off until you turn it on (through the command-line tool's
  socket, 10.8, which already reaches the running app), so Claude Code can ask "what did I decide
  about X last week?". Concept page: MCP, from the server's side.
- **Canvas.** A pane beside the chat holding one document or file, which the model changes with
  small edits (find and replace) rather than writing it all out again each reply, every version
  kept with a diff between them. An edit whose old text isn't there exactly once is refused with
  the reason, as Claude Code's Edit tool does. Concept page: tools (edit formats).
- **Tests for saved prompts and personas.** A few example inputs kept with a saved prompt or
  persona, run on the models you pick, each answer graded by a model against what you said a good
  one has, so a change to the prompt or a new model can be checked before you rely on it. Cases
  from replies that went wrong are the best, with about a third kept out of tuning. Concept page:
  prompts (evals).

**More ideas** (22 December 2026, from a look at what ChatGPT's, Claude's, BoltAI's, Raycast's and
Msty's Mac apps added this year, and at what pockagent teaches):

- **Browser use, in a window you can see.** ChatGPT's Mac app (Skydive, December 2026) and BoltAI
  3 let the model click and type in your apps. The half of that which fits pockagent is a
  browser: a pockagent window the model reads, scrolls, clicks and fills in, with you watching,
  asking per site as `fetch_page` does, and stopping to ask before it submits a form or buys
  anything. The hidden window that reads pages (9.20, `main/rendered-page.ts`) is the start.
  Concept page: tools (a model acting on a page through its accessibility tree or screenshots).
- **Auto: the model picked for each message.** One model choice, Auto, that sends a short
  question to a fast cheap model and a hard one (code, maths, long files) to a strong one with
  thinking on, saying which it picked and why on the reply, with the saving in the usage log.
  Concept page: models (routing, and why the biggest model isn't always the answer).
- **Local models without Ollama.** Download an open model inside pockagent and run it with Apple's
  MLX, saying what fits in this Mac's memory and how fast it will be, so a model on your Mac
  doesn't need another app first. Concept page: models (weights, quantisation, why memory
  bandwidth sets the speed).
- **Triggers.** A saved prompt that runs when something happens, as well as at a time (9.15): a
  file lands in a folder (Downloads, a scans folder), a calendar event is about to start, a
  reminder comes due. Each run is a background task with its notification; the same asking
  rules apply. Concept page: agent loop (agents started by events, not by you).
- **Keep a reply as a small app.** A reply's HTML preview (Phase 5) lives inside its chat, so a
  calculator or a converter the model made is lost in the history. Keep one as a small tool of
  its own, opened from ⌘K in a window, as Claude now installs an artifact as an app. It stays
  sandboxed, with no `window.pockagent`.
- **The inspector as a lesson.** The inspector shows the exact request; it doesn't say what each
  part is for. An Explain view that labels it: the system prompt and where each line came from,
  the tools and what their definitions cost, the cache breakpoints and what they saved, the
  history and what compaction did, then each step of the agent loop in order, linking to the
  concept page for each. It turns any chat into a worked example of docs/concepts/.

**The full app** (Liam, 26 December 2026). pockagent as a real Mac app when you want one, and
the menu bar window when you don't. Liam's pick for the next phase is still open; this is the
proposed order. A few pull requests each.

- **First, how it works as an agent orchestrator.** A report-first review, as the CLI and
  compaction reviews were, against T3 Code, Claude Code and Codex. What's there: background tasks,
  scheduled prompts, the tools for your chats (`start_chat`, `find_chats`, `read_chat`,
  `mark_chat_done`), Claude Code's subagents, a worktree per chat, Active in the menu bar. Gaps
  seen so far: a chat can start another but can't wait for it or get its answer back; nothing
  shows everything running at once; a Claude chat can't hand work to Codex; nothing waits past the
  end of a reply. Its answers decide what the right panel shows.
- **Full app mode.** A Dock icon, ⌘Tab, a normal window you can resize and make full screen, and a
  way back to the menu bar window, switched while it runs (`app.setActivationPolicy`). What has to
  be decided: which window the hotkey shows, what clicking away does (nothing, in a full app),
  where it opens, and its title bar and vibrancy. Today it's one window that grows (⌘⇧E, at most
  1240×860) and has no Dock icon (DECISIONS).
- **A right panel.** Beside the chat, shown past a width in every kind of window and hidden below
  it, with a key to toggle it. What it holds: the branch's changes (below), the pull request and
  its stack, what's running (from the review), the inspector, and later the Canvas.
- **Diffs in the app.** Review already shows a reply's diff. The panel adds the branch against its
  base (`git diff base...HEAD`, "Diff against the base" under working in a folder) and changes no
  reply made, with the same line comments.
- **Carry on when done.** pockagent closes Claude Code's session at a reply's end, so `Monitor` and
  `ScheduleWakeup` are off and background commands stop: waiting on CI or a merge either holds a
  reply open in one long command or doesn't happen. A tool pockagent serves (as it serves
  `start_chat`) waits instead: it checks a command or a pull request's checks now and then, the
  reply ends, the chat shows "Waiting on #123's checks" with Cancel, and when it settles a new turn
  starts with the result and a notification. On a reply sitting in a wait, a "Carry on when done"
  button does the same. Builds on scheduled prompts (9.15) and the PR chip's polling; Triggers
  (above) are the same idea for files and calendars. Concept page: agent loop.

**Liam's list, 29 December 2026.** Five ideas Liam gave as a line each; what's written here is
our reading of them with his answers to four questions. Snoozing is one pull request; the others
are a few each. The default terminal went under Ongoing: working in a folder.

- **Subagents for every chat.** Claude Code chats already run their own (Task, folded under the
  call in Ongoing: UX and UI polish), and `start_chat` starts a chat but can't wait for it. Liam's
  pick: any chat, on any model, can hand a piece of work to a worker with a context of its own and
  get the answer back in the same reply.
  - **A tool pockagent serves,** as it serves `start_chat`: a brief, and optionally a model (a
    cheaper one by default, set in Settings) or a harness (Claude Code or Codex, for work in the
    chat's folder). It returns the worker's last message, or a result in a shape the brief asks
    for. Several in one step run at once, up to a limit.
  - **Shown folded under the call:** the worker's own steps, its model, time and cost. The cost
    counts toward the chat's usage and spending limit.
  - **Asking first is unchanged.** A worker runs under the parent chat's mode, and its cards show
    in the parent. A harness worker that edits gets a worktree of its own, so two don't edit the
    same files.
  - **To decide:** whether a worker is a real chat you can open (hidden from the list, as T3 Code
    does with a workflow's steps) or lives only in the reply. Deep research (above) is built on
    this.
  - Concept page: agent loop (a fresh context for a sub-task keeps the parent's small, but the
    worker knows only its brief, so the brief is the whole handover).
- **Bots: agents that keep working on their own** (Liam: "AI bots. See things like grok bots").
  SpaceXSI's Grok Bot (beta 11 August 2026, 1.0 on 11 November) is a named agent given a job
  rather than a chat. It has a cloud computer of its own and works around the clock, starts work
  without a prompt and suggests work, and can save a finished job as a routine that runs on a
  schedule or when an email arrives. It asks before sending, buying or deleting, with "always
  allow" per action. Team Bots are shared, with their files and apps, in Slack, Teams and
  meetings. (grok.com's news page has the dates; the rest is from reviews, not xAI's own docs.)
  - **A bot in pockagent:** a name, a job description, a model, tools, folders and memory of its
    own, and a place in the sidebar whose thread is its log. Its standing orders are scheduled
    prompts (9.15), Triggers (above), and a check-in every few hours where it reads its job and
    decides whether there's anything to do, staying quiet if not.
  - **It runs as background tasks (9.14)** while the Mac is awake. Working while it sleeps needs a
    machine that stays on (Agents on another machine, below, and its relay).
  - **Asking first** (agreed with Liam, 30 December 2026): a bot starts in Ask, since no one is
    watching and a trigger such as an arriving email brings in outside text that can try to steer
    it. Its cards show as Needs you with a notification. A card offers "Always allow for this
    bot", for that tool (not a pattern of shell commands); the bot's settings list what's allowed,
    with Remove. Sending or posting anything, deleting, merging or pushing to a shared branch, and
    spending money can't be always allowed in the first version. Each bot has a spending cap of
    its own, since a check-in costs tokens even when it finds nothing to do.
  - **To decide:** how far a bot reaches you (notifications first, then a channel such as
    Telegram, iMessage or Slack, so you can talk to it from your phone).
  - It pulls together scheduled prompts, Triggers, background tasks, memory and personas.
    Concept page: agent loop (an agent with a standing goal rather than a prompt; every check-in
    costs tokens, even one that finds nothing to do).
- **Workflows.** Liam asked how other apps do them first. A look on 29 December 2026:
  - **T3 Code** (Labs): TypeScript files in `~/.t3/workflows/`, written by an agent from a skill or
    by hand. They chain agent steps (each a hidden thread you can open), code steps and `ask` (a
    question with choices that waits for you). Schedules, webhooks and new issues or pull requests
    start them. Each finished step is saved, so a restart picks up where it stopped. A Workflows
    page lists runs, with Needs you for the questions waiting. A single prompt on a timer is a
    scheduled task instead.
  - **Claude Code:** a dynamic workflow is a JavaScript script Claude writes from your task. It
    runs many subagents at once, with a model per stage. You approve it when it starts, it doesn't
    ask anything on the way, and you get one report. Saved ones become `/name` commands
    (`.claude/workflows/`).
  - **OpenAI's Agent Builder** (AgentKit): agents as boxes on a canvas, with a user-approval box.
    OpenAI shut it on 30 November 2026, for the Agents SDK and workspace agents in ChatGPT.
  - **Raycast Agents** (17 December 2026): no workflows; you give it a task.
  - **T3 Chat:** its site turned the fetch away (429). Reviews mention saved personas and links
    that start a chat with a model and settings, nothing called workflows.
  - **What that suggests:** the canvas didn't last; the ones that did are code a model writes.
    Not everyone using pockagent writes code, so a workflow could be a list of steps in plain
    words that the model drafts from what you describe and you edit as a list. Each step is a
    prompt with a model or harness, what it takes from earlier steps, and an optional "ask me
    first". It runs from ⌘K, a schedule or a trigger, each step as a subagent (above), and shows
    as a chat whose steps fold like tool calls, stopping on a Needs you card where you asked.
    Steps one after another first; ones at once, retries and saving each step later.
  - **Agreed with Liam** (30 December 2026):
    - **A list in words, not a script.** Most workflows are a few steps in a row with a pause for
      your yes; a list is read at a glance and edited without code, and the model still drafts
      it. A script needs a sandbox and a way to resume after a restart before the first one
      runs. A step that needs real logic is a Claude Code or Codex step; scripts can come later
      if lists run out. Each step's prompt, model and input stay visible, so a run shows how
      agents chain.
    - **A saved prompt is a one-step workflow,** still called Saved prompts. Add a step to one and
      it becomes a workflow, so there's one runner and one place in ⌘K, and scheduled prompts
      run workflows for free. One with no extra steps runs as now, so nothing is migrated.
- **Snooze a chat**, as with an email. ⌘K → Snooze… and the row's ⋯ menu: Later today, This
  evening, Tomorrow morning, Next week, or a time you type. The chat leaves the list for a Snoozed
  section kept at the bottom like Done, and comes back at that time at the top, unread, with a
  notification. Unsnooze from its row. Checked by the same timer as Move old chats to Done. To
  decide: whether a snoozed chat that needs you (a card, a failed reply) comes back early.
- **A Waiting state, apart from Running** (Liam: "like waiting for CI to turn green. This should
  maybe be different from 'running'"). A chat is replying (the spinner) or not. A chat waiting on
  something outside it (CI, a review, a merge, a long build) gets a status of its own:
  - **Its own mark,** neither the spinner nor Needs you's amber, and "Waiting on #606's checks"
    with how long on the row's second line and in the menu bar's Active list, with Cancel.
  - **It isn't busy:** it costs nothing while it waits, and Quit doesn't treat it as a reply
    running. When the wait ends, the chat starts a new turn with the result and a notification.
  - **Set by** the model through Carry on when done's wait (under The full app, above; this is the
    state it shows), and by Merge when green (15.6), which already waits on checks.
  - A new kind in `ChatStatus` (`shared/chat-status.ts`).

**Agents on another machine** (Liam, 24 December 2026). A Claude Code or Codex chat working in a
folder on another computer you reach over SSH: a dev box, a VPS, a Mac mini at home, a cloud VM.
pockagent stays on this Mac with the chats, the keys, the window and the asking before each step;
only the harness and the files are over there. This isn't pockagent itself in the cloud, which
would come with accounts and sync. Models are different again: Ollama or LM Studio on another
machine on your network already works. A few pull requests.

- **Why.** A faster machine for builds and tests. A repo that only lives there: Linux only, a GPU,
  behind a company network. Work that carries on with the laptop shut.
- **Why it's small at the heart.** Both harnesses are already a process pockagent talks to over
  stdin and stdout. Codex is `codex app-server`, started with `spawn` (`openCodex`,
  `core/ai/harness/codex/app-server.ts`). Claude Code goes through the Agent SDK, which takes
  `spawnClaudeCodeProcess`, there "to run Claude Code in VMs, containers, or remote
  environments". Starting either through `ssh <host>` gives the same stream of messages.
  Approvals (`canUseTool`), hooks and the tools pockagent serves Claude Code in-process
  (`start_chat` and the rest) travel over that same pipe, so they keep working. One thing changes:
  the SDK's spare process waits in a folder of its own, and for a remote harness that folder has
  to exist on the remote machine (`options.cwd`).
- **Adding a machine.** Settings → Tools → Machines, Add, by a host from `~/.ssh/config`, so the
  user, key, port and jump host all come from there. pockagent never holds the key: ssh-agent or
  1Password's agent does. Check connects with `ssh -o BatchMode=yes` and says whether it answers,
  what system it runs, whether `claude` and `codex` are installed (on its login shell's PATH, as
  MCP servers need here) at which versions, and whether each is signed in. An unknown host key
  stops with what to run in Terminal; pockagent doesn't accept one for you. Chats on one machine
  share one connection (`ControlMaster`, `ControlPersist`) rather than each opening its own.
- **Signing in.** Each harness signs in on that machine: Claude Code's login, or `codex login
  --device-auth`, which gives a code to type on this Mac. Sending your API key from here is
  harder than it looks: environment variables only cross SSH if the server allows them
  (`AcceptEnv`), and a key in the command line shows in the box's process list. So either sign in
  there, or pass the key on stdin to a small wrapper that sets it. Liam to choose.
- **Linking a folder there.** Link folder… gets a machine picker (This Mac first). The folder
  browser lists folders over SSH as it does here. The folder chip names the machine
  (`devbox · api`), and recent folders and Earlier remember which machine each was on.
- **What reads the folder on this Mac today**, and needs doing over SSH instead:
  - @ mentions and Find file ⌘P (`core/folders/mention-search.ts`): `git ls-files` or `rg --files`
    on the box.
  - The branch and PR chips, Switch branch, Pull, Commit, Push and Open a pull request
    (`branches.ts`, `git-actions.ts`, `github.ts`): `git` on the box; `gh` there, or here
    against the repo's remote.
  - Its own worktree (`worktrees.ts`): made on the box.
  - Undo of a reply's changes (`core/ai/harness/snapshot.ts`), which copies files before each
    turn: done on the box, or with git.
  - Trusting a folder (`trust.ts`), which reads the folder's `.claude/settings.json` and Claude
    Code's list of trusted folders: the box's copies. Claude Code's user settings, plugins and MCP
    servers are the box's too, and so are Codex's, since it only runs servers it starts.
  - CLAUDE.md or AGENTS.md, sent by pockagent for a folder you haven't trusted: read over SSH.
  - The secret card (`request_secret`), which writes a file only an allowed command can read.
  - Open in: VS Code and Cursor open `--remote ssh-remote+<host> <path>`, Zed `ssh://<host>/<path>`,
    Terminal runs `ssh -t <host>` into the folder; Finder has nothing to open.
  - Attachments and dropped files: copied to a temporary folder there, or sent as content as they
    are for other models.
- **A first version** could be the harness with its own tools, mentions, the branch chip and Open
  in, with Undo, worktrees and the secret card greyed out for remote folders, saying why, until
  they follow.
- **When the connection drops** (the Mac sleeps, Wi-Fi changes). Through a plain `ssh`, the harness
  dies with the connection. Its transcript is on the box, so pockagent can pick the session up
  again when the connection comes back (Claude Code's `resume`, Codex's thread resume), losing
  only the step in flight. Working on with the lid shut needs something on the box to hold the
  process: `tmux` or `systemd-run`, or a small pockagent relay there that keeps the harness
  running and holds its messages until this Mac reconnects. That's the main choice: resume after
  a drop first, and the relay if working while the Mac sleeps matters. Background tasks (9.14) and
  scheduled prompts on a remote folder only run while this Mac is awake until then.
- **Asking first is unchanged.** Commands run as your user on that machine, under the chat's mode
  (Ask, Edits, Plan, Full access), and pockagent asks before each one as it does here. Local only
  treats a remote harness as the internet, as it does any harness.
- **Testing.** A Linux container with `sshd` (in OrbStack or Docker) for the tests, with the fake
  `claude` and `codex` scripts the tests already use, and one real run on a box Liam picks. A Linux
  box doesn't wait for Phase 16: the app stays on the Mac, and both harnesses run on Linux.
- **Questions for Liam.** Which machine first, which decides Linux or a Mac and how it's reached
  (Tailscale, a public address, a jump host). Whether work has to carry on while this Mac sleeps,
  which decides the relay. Sign in on the box, or send keys from here.
- Concept page: harnesses (a harness is a process speaking a protocol over a pipe; where that
  process runs doesn't change the agent loop, only who holds the files and runs the commands).
