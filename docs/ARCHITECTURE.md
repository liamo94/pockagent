# Architecture

How the code is laid out, and where new things go. For what the AI pieces mean, read
[concepts/](concepts/README.md). For what we decided and why, read [DECISIONS.md](DECISIONS.md).

## Layers

```
src/
  shared/    Types and small pure helpers that both sides use, plus the API the UI calls.
  core/      The app's logic in plain TypeScript. No Electron, so tests run all of it directly.
  cli/       `pockagent`, the command-line tool (10.8): asks the running app over its socket
             (main/cli-server.ts), run by the app's own Node. chat.ts is `pockagent chat`,
             approvals.ts answers a tool that asks, completion.ts prints zsh's completion.
  main/      Electron: the window, menu bar icon, app menu, Keychain, global shortcuts, OS features.
             Builds the core pieces and connects them to the UI.
  preload/   Builds window.pockagent from the API method list.
  renderer/  The React UI.
integrations/  Raycast and Alfred (10.7), which ask through the command-line tool.
native/
  helper/    pockagent's Swift helper, for the macOS frameworks JavaScript can't reach (Apple
             Intelligence, transcription, reading scanned pages, shrinking pictures, your calendar
             and reminders). scripts/build-helper.mjs builds it into out/helper, with its
             Info.plist inside, for macOS 15 and later; core runs it. In a release,
             scripts/after-pack.mjs signs it with entitlements.plist.
scripts/     Building and releasing (docs/RELEASING.md): release.mjs is `pnpm release` (build, sign,
             notarize, check), with after-pack.mjs, compress-dmg.mjs (the LZMA dmg) and
             check-package.mjs (the built app's self-check); changelog.mjs is `pnpm changelog`;
             protect-repo.mjs is `pnpm repo:protect`. Also the icons, the dmg's background and the
             README's screenshots.
.github/     ci.yml checks pull requests on Linux and macOS and main on Linux, changelog.yml the
             notes; release.yml turns a `v*` tag into a draft release. ISSUE_TEMPLATE/ and
             pull_request_template.md are what GitHub shows someone opening one.
```

ESLint enforces three rules (see `eslint.config.js`):

- `core/` can't import Electron, `main/` or the UI.
- `shared/` can't import Node, Electron, `core/` or the UI.
- The UI can't import `core/` or `main/`. It calls `window.pockagent` and listens for events.

The first rule matters most. Anything in `core/` can be read and tested without starting the app.

## core/

```
core/
  ai/
    models/       Providers and models. definition.ts is the shape every provider has;
                  providers/ has one file each; registry.ts connects them to your keys.
    harness/      Running outside programs as models. claude-code/ wraps the Claude Code CLI;
                  codex/ talks to `codex app-server` (9.13). work.ts is a harness working in a
                  chat's folder with its own tools (9.12); snapshot.ts its before and after
                  snapshots, for Undo (9.16); trust.ts whether the harness trusts the folder.
                  our-server.ts is our tools for Codex (15.12a): a small MCP server on 127.0.0.1
                  for one reply, refusing any request without the reply's token.
                  codex/secret-gate.ts keeps request_secret for Codex (15.12b), answering its
                  hooks before and after each call.
                  check/ is `pnpm harness:check`: the installed CLIs against fake model
                  servers, before an upgrade (12.6, docs/harness-check.md), and `gh` and git,
                  read-only.
                  helper/ runs pockagent's Swift helper (Apple Intelligence, transcription,
                  recognize-text.ts, which reads scanned PDF pages with Vision,
                  shrink-pictures.ts, which shrinks Office files' pictures to send, and
                  event-kit.ts, your calendar and reminders, 9.10).
    context/      buildContext: saved messages in, what the model sees out. estimateTokens
                  says roughly how many tokens that is, and chatSize starts it from the
                  provider's count of the last reply. Summariser sums up a run of messages;
                  compaction.ts decides what a summary replaces. pdf.ts reads a PDF's text,
                  for models that can't read PDFs (shared/pdf.ts decides which), and scans.ts reads its
                  scanned pages with Vision, once a PDF (8.9). office.ts,
                  run in a worker thread by document-reader.ts,
                  turns Word, Excel and PowerPoint files into text, over the zip and XML
                  helpers in office-files.ts; office-charts.ts turns their charts into tables,
                  and office-pictures.ts notes where their pictures sat and, with PictureReader,
                  gets them ready to send (8.10). odf.ts reads OpenDocument files, and
                  mac-documents.ts the rest through macOS: textutil, Spotlight's importers, and
                  Pages, Numbers or Keynote exporting a copy (8.11). folder.ts lists a folder
                  as the file tree the model gets, following .gitignore. web-page.ts fetches a
                  link and keeps its article as Markdown, loading a nearly empty page again
                  with its JavaScript run through main/rendered-page.ts (9.20). retrieval.ts cuts
                  a long document into passages and searches them (BM25) for its outline and
                  the passages that match a message (9.18). describe-image.ts has a model that
                  sees write down an image, for models that can't.
    loop/         runAgent: model, then tools, then model again, until it stops asking for tools.
                  structured.ts asks for a reply shape in words where the provider can't hold
                  the model to it, and checks the finished reply against it.
    tools/        The Tool interface, ToolRegistry, and Approvals, which holds a call that asks
                  first until you answer its card (9.1). fetch-page.ts reads a link, asking per
                  site (9.4); shortcuts.ts, open-on-mac.ts and mac-calendar.ts are the Mac's
                  (9.10); remember.ts saves to memory (9.21); run-code.ts runs JavaScript in
                  QuickJS (in code-worker.ts's thread) or Python under sandbox-exec (9.11);
                  documents.ts searches and reads a long document (9.18); make-image.ts has an
                  image model draw a picture, or change one, and keeps it with the reply (14.6, 14.7);
                  hand-off.ts hands work to workers, fresh loops that chats/chat-runner.ts runs
                  as hidden chats, several at once up to caps (HandOffGate); mock-tool.ts is
                  Mock's, for trying tools in development. A provider's own web search isn't
                  here: it's `webSearch` on its definition, and the provider runs it.
    plugins/      Plugins in Claude Code's format (9.9): library.ts reads yours and Claude Code's,
                  adds one from a folder or git (git.ts) after showing what it adds, and hands its
                  skills to skills/ and its MCP servers to mcp/; its commands go to the / menu.
    skills/       Skills (9.8): library.ts finds yours, Claude Code's and a linked folder's, each a
                  folder with a SKILL.md (front matter read by shared/skills.ts); skill-tool.ts is
                  the tool the model loads one with, and the system prompt's list of them.
    mcp/          MCP servers on this Mac (9.6). client.ts is McpClient, the protocol's JSON-RPC
                  over a Transport; stdio.ts starts a server through your login shell; servers.ts
                  is McpServers, which starts each when first needed and again after a crash;
                  mcp-tool.ts makes a server's tool one of ours; config.ts saves a server, its
                  secrets to the Keychain. http.ts reaches a server on the web (9.7), Streamable
                  HTTP or the older HTTP+SSE; oauth.ts signs in to it in your browser, coming back
                  to loopback.ts on 127.0.0.1. claude-code.ts reads Claude Code's servers (9.24),
                  never writing them; setup.ts (McpSetup) says which servers each chat uses.
                  fixtures/ has a server of each kind for tests.
    prompts/      Every prompt we write, as .md files. selection.ts puts an action's
                  instruction and the selected text together.
    errors.ts     Sorts provider errors by kind, with one readable sentence and a fix.
    retry.ts      Which failed model calls to try again, and how long to wait first.
    stream-watchdog.ts  Gives up on a model call that goes quiet (no part, keep-alive or byte) for
                  too long, as a dropped connection. The agent loop runs each call inside one.
    usage.ts      Token counts: converts the AI SDK's, adds them up across steps, saves the
                  price with them, and estimates a call that broke off.
    recorder.ts   Records each model request and its reply in memory, when that's on.
                  ProviderRegistry wraps every model it hands out with it.
    latency.ts    Keeps connections to providers open a minute, opens one before you ask, and
                  times a recorded request's connection for the inspector.
    prompt-caching.ts  Marks Anthropic's cache breakpoints on a reply's request. Wraps the
                  recorded model, so the inspector shows them.
    cache-diagnosis.ts  While recording, a fetch for Anthropic that asks why each reply missed
                  the cache, for the inspector.
    count-tokens.ts  Counts a request exactly with the provider's free counting endpoint.
    usage-meter.ts  Logs every model call's tokens and cost, for the usage dashboard. Middleware
                  on every model ProviderRegistry hands out, always on.
    transcription.ts  Turns audio you attach into text with a transcription model, shrinking a
                  big file first, and logs what it cost. diarization.ts reads who said what
                  out of Google's reply, for "Who said what" (8.14).
    image-generation.ts  Makes a picture with an image model (generateImage) and logs what it
                  cost, by the picture or by its tokens (14.6).
    embeddings.ts Turns text into vectors with an embedding model (embedMany), a batch at a time,
                  keeping each by a hash of its text so nothing is embedded twice, and compares
                  them (cosine, nearest). Logs what each batch cost (14.8).
    knowledge/    A project's knowledge folder (14.9). knowledge-index.ts (KnowledgeIndex) reads
                  the folder's files into passages, asks before a provider embeds them, embeds
                  them a batch at a time within your spending limit, and searches them;
                  hybrid-search.ts merges the meaning and keyword rankings (reciprocal rank
                  fusion); project-knowledge.ts follows which projects have one, watches each
                  (folder-watch.ts, 14.10) so what changes is read again, and gives their chats
                  tools/knowledge.ts (search_knowledge, read_knowledge).
    spending-limit.ts  Adds up each day's or month's spend after every logged call, and warns
                  once near your limit and once past it. It never blocks a call.
  chats/          What you do in a chat. ChatService takes your action, ChatRunner runs the
                  reply, StatusTracker keeps each chat's status, Titler names the chat,
                  Compactor saves summaries of long chats, export.ts writes one as Markdown.
                  QuickChats starts the chats the compact answer view shows: a quick answer,
                  or an action on selected text. snoozes.ts brings snoozed chats back on time.
  commands/       Runs commands in main: main's handler for each 'main' command, and hands
                  'window' ones to the UI. The list itself is shared/commands.ts.
  settings/       SettingsStore (your preferences) and AppState (things the app remembers).
  problems/       Crash reports (13.9): crashes.ts tells a crash from a clean quit at launch
                  and holds a window crash; report.ts makes Report a problem's GitHub link;
                  log.ts is the log file (14.5), events only, whose last lines the link carries.
  updates/        Auto-update (13.4): Updates decides when to check, follows the download, and
                  holds Restart to update until no reply, task or recording is running. The
                  feed it asks is main/updates.ts. installed-download.ts removes the copy of an
                  update left in electron-updater's cache once it's installed.
  licences/       Other people's licences (13.5b): collect.ts finds the packages the build
                  bundled and the ones the app carries raw, reads their licences and notices,
                  and fails the build on one an MIT app can't carry. electron.vite.config.ts
                  writes the list; Settings → About → Licences shows it.
  storage/        ChatStore, the interface, and SqliteChatStore, the version we use. The store
                  reports every write, so ChatService can tell the UI the chat list changed.
                  WithTemporaryChats puts a second, in-memory SqliteChatStore for temporary
                  chats beside the saved one, behind the same interface. encryption.ts opens
                  the database with its key, and encrypts a plain one once (finishing a run
                  that was cut off first). database-key.ts keeps that key in database.key, with
                  the Keychain passed in, says why when it can't unlock the chats, and swaps in
                  a new one when you make a new recovery code;
                  recovery-code.ts writes the key out as the code you keep, and reads it back.
                  prompt-files.ts reads a saved prompt's files to attach. export-file.ts writes
                  Export everything's zip and reads one back (11.4); the store plans and adds
                  the rows. backups.ts makes a day's backup (11.7) with `VACUUM INTO`, in
                  backup-worker.ts's thread, and puts one back at launch when you restore it. The tool log (9.3)
                  is `tool_runs`, kept with each chat. embedding-store.ts is embeddings.sqlite (14.8):
                  vectors by model and text hash, encrypted with the chats' key, and knowledge
                  folders' files and passages (14.9); a vector no passage uses goes with it (14.10).
  vault/          vault.ts: the vault (11.11), a folder of Markdown notes saved from Export…, with
                  front matter saying where each came from, and the search ⌘K's Saved… runs.
  folders/        working-folder.ts: a chat's linked folder (8.1). Resolves a path typed the way
                  `cd` takes one, and lists recent folders from your chats and from Claude Code's
                  and Codex's session files. mention-search.ts is the composer's `@` menu (8.2):
                  fuzzy over the folder's files, or folder by folder for a path.
                  linked-code.ts reads a text file's lines for Link code (8.3). projects.ts reads
                  a project's CLAUDE.md and AGENTS.md, and makes a folder Claude Code or Codex
                  works in a project when you link it (8.6). Phase 15's git: worktrees.ts (a chat's
                  own worktree), settled.ts (what's safe to remove), worktree-tidy.ts, pr-watch.ts
                  (merged, and its checks), merge-watch.ts (merge when green, 15.6, with
                  merge-github.ts its GitHub through `gh`), check-logs.ts (Fix it's failing
                  lines, 15.7), update-branch.ts (Update branch's rebase, push and Undo, 15.8,
                  with folder-holds.ts keeping replies from starting meanwhile),
                  fix-conflicts.ts and conflict-fixer.ts (the chat's agent fixing its conflicts,
                  15.9, with rebase-conflicts.ts reading git's state), worktree-list.ts and
                  branch-list.ts, worktree-setup.ts (a new worktree's copied files, setup command
                  and port, 15.1b), restack.ts (which commits a restack leaves out, from GitHub,
                  15.10a), stash-switch.ts (Stash and switch, and your changes offered back,
                  15.10b), pull.ts (Pull's fast-forward, or the rebase it offers, 15.10c),
                  chat-switch.ts (`use_worktree`, a chat moving to another branch or pull request
                  in its own worktree, 15.11), pull-request-read.ts (`read_pull_request`, for a
                  model on keys) and run-git.ts (git that never takes the index lock or waits on a
                  password, speaks English, and runs no hooks in a fork's code). Their shared
                  parts: shared/settled.ts (what's safe to remove, and what `gh` said),
                  shared/worktrees.ts (whether a chat works in its own worktree), shared/merges.ts
                  (a merge asked for), with main/api/merges.ts answering the pull request chip
                  and the merge card.
  cli/            The command-line tool's side in core (10.8): cli-requests.ts answers each
                  request (ask, open, models, search, show); reply-lines.ts turns the app's events
                  into what the terminal prints; files.ts makes `-f` files attachments; args.ts
                  reads `pockagent ask`'s arguments and cuts what's piped in; listing.ts lays out
                  what search finds; completion.ts writes zsh's completion; socket.ts says where
                  its socket is; path.ts finds its folder on PATH and the profile line that adds it.
  shell/          shell-command.ts runs a `!` command (8.5) in your login shell, in a folder,
                  with a timeout, and returns what it printed and how it ended.
  selection/      Copying another app's selection with ⌘C and putting the clipboard back, for
                  act on selected text. main/platform/mac.ts hands it the real clipboard.
  lib/            Small helpers, like atomic JSON file writes, safe names for attachment copies
                  (file-name.ts), and oneAtATime for shortcuts that mustn't overlap. web-fetch.ts
                  fetches as a signed-out visitor, for pages from links and for fetch-image.ts,
                  which fetches an image in a reply once you click to load it; for fetch_page it
                  follows redirects only within the site you allowed (`sameSite`). audio-files.ts
                  writes audio to the temp folder for the moment a macOS tool reads it.
  came-from.ts    What the app you opened pockagent from offers (10.1): a browser's tab, Finder's
                  selection or its name, reading only once macOS lets pockagent (the helper's
                  `automation` command asks without a prompt); main/platform/mac.ts reads the app
                  (lsappinfo) and asks it (JXA).
  diagnostics.ts  What "Copy diagnostics" copies, with nothing private in it.
```

## main/

Electron's side. It builds core's pieces, connects them to the windows and macOS, and answers the
UI. Logic that can live without Electron goes in `core/` instead.

```
main/
  index.ts          Starts the app: builds each piece, connects them, and hands the result to the
                    UI. Only wiring; the logic is in core/ and api/.
  app-context.ts    Everything the app is made of, built once in index.ts and handed to api/.
  ipc.ts            Answers the UI's calls ("group.method" and its arguments), only from the chat
                    window, or the unlock window before it.
  api/              Everything the UI can ask for (shared/api.ts), one file per group: chats.ts,
                    messages.ts, providers.ts, settings.ts, mcp.ts and the rest. Handlers stay
                    thin: they check what the UI sent and call into core/.
  platform/         The OS-specific bits behind one interface (index.ts): mac.ts for macOS, and
                    not-yet.ts, the fallback for other platforms until Phase 16.

  window.ts         ChatWindow, the chat window: its sizes and place, showing and hiding it (and
                    clicking away), the quick answer's size, expanding, pinning, moving it from
                    the keyboard, and the Open and Save panels.
  morph.ts          ⌘⇧E's morph: a see-through window draws a panel growing or shrinking between
                    the two sizes while the chat window, under it, changes size in one step.
  unlock-window.ts  What opens instead when the chats can't be unlocked at launch (7.17): your
                    recovery code, starting fresh, or quitting.
  tray.ts           The menu bar icon (its face shows what's running or unread) and its menu.
  menu.ts           The app menu. It never shows (no Dock icon), but its shortcuts work, and its
                    Edit menu is what makes ⌘C, ⌘V, ⌘Z and ⌘A work in text fields.
  hotkeys.ts        Registers global shortcuts and says which another app already owns.
  quick-actions.ts  The quick answer (⌃⌥Q), act on selected text and ask about a screenshot, from
                    a global shortcut or the menu bar menu.
  exclusive.ts      Lets only one of those that use the clipboard and the screen run at a time.
  screenshot.ts     A region or window picked with macOS's own picker, with the window hidden.
  clipboard.ts      Offers what's on the clipboard as an attachment when the window opens.
  clipboard-history.ts  Clipboard history (10.3), watched through the helper, kept encrypted.
  notifications.ts  "Your reply is ready" for a reply that finishes while the window is hidden.
  updates.ts        GitHub's releases as auto-update's feed (13.4), through electron-updater.

  keys.ts           API keys, encrypted with safeStorage (the Keychain). Only main reads them; the
                    UI sees the last four characters.
  database-key.ts   Encrypts database.key the same way; core/storage/database-key.ts does the rest.
  local-only.ts     Local-only mode's catch-all (7.6): refuses any request to an address that isn't
                    on this Mac or your network.
  backups.ts        Runs the daily backup (11.7) when it's due, and lists and makes backups.

  attachments.ts    Serves attachment images to the UI as pockagent-attachment://<id>.
  attachment-copies.ts  Attachments copied to disk for Quick Look and other apps, emptied at
                    launch and quit.
  previews.ts       Serves HTML and SVG code blocks' previews as pockagent-preview://, each its own
                    page with a Content-Security-Policy.
  rendered-page.ts  Pages that need JavaScript (9.20), loaded in a hidden window as a signed-out
                    visitor.
  fonts.ts          Apple's fonts for messages (12.18), served as pockagent-font://.
  editor.ts         Opens a file in the editor picked in Settings.
  cli-server.ts     The command-line tool (10.8): its socket, and the `pockagent` command in
                    ~/.local/bin; core/cli/cli-requests.ts answers what comes in.
  self-check.ts     Checks the packaged app's code runs (13.14), for `pnpm check:package`.
```

## renderer/

The React UI. It knows main only through `window.pockagent` (`lib/api.ts`), and the events main
sends.

```
renderer/src/
  main.tsx          Starts the UI: listens for commands, runs the store's init once (outside
                    React, so StrictMode can't subscribe twice), then renders App, or the unlock
                    window's page for #unlock.
  App.tsx           What the window shows: the chat (MessageList and Composer), Settings, the
                    inspector, usage, the tool log, the quick answer or the welcome, with the
                    sidebar and header in the expanded window.
  lib/store.ts      The UI's state (Zustand): a mirror of main's data, kept up by its events,
                    plus the UI's own state and drafts.
  lib/              The UI's other logic, a file per job: commands.ts (what each command does in
                    the UI), attach.ts (every way to attach something), attachment-actions.ts,
                    voice.ts and speech.ts, motion.ts, format.ts and the rest.
  components/       One file per piece: Composer, MessageList and MessageParts, Markdown,
                    Sidebar, Header, SettingsView, InspectorView, UsageView, ToolLogView,
                    QuickView, Welcome, UnlockView, and the smaller parts they're made of.
    palette/        ⌘K: pages.tsx lists its pages, top-level.tsx what it shows before you type,
                    and a file for each page (chats, models, settings, export, bookmarks…).
    ui/             shadcn/ui components on Radix (button, dialog, menus, tooltip, input),
                    styled with the theme's variables.
  hooks/            useShortcuts (the in-window shortcuts), useSearch, useInlineEdit,
                    useSpending.
  themes/           A CSS file of variables per theme: pockagent, eqipd, ChannelLoop, drawzilla.
  styles.css        Tailwind, the theme, and the app's own styles.
```

## What happens when you send a message

1. The composer looks for keys and passwords in your message and its text attachments
   (`shared/secrets.ts`), and stops once to offer masking them. Then it calls
   `api.messages.send`. The preload script turns that into one IPC call.
2. `main/api/messages.ts` checks the attachments and calls `ChatService.send`.
3. `ChatService` saves your message and starts `ChatRunner` for the reply. The chat's status
   (`shared/chat-status.ts`) becomes `replying`; the UI, the chat list and the menu bar icon all
   read whether a chat is busy from it.
4. `ChatRunner` loads the chat, and `buildContext` turns it into a system prompt plus model messages.
   If that's nearly too long for the model, `Compactor` summarises the older messages first, with
   the status `compacting` meanwhile.
5. `runAgent` sends that to the model through the AI SDK, with the chat's thinking level when its
   model can think (`levelToSend` in `shared/reasoning.ts`). Text, thinking and tool calls stream
   back as events, and so does the level the request was actually sent, which the reply saves. A call waiting to retry puts a `retry` note in the status. With Record requests on,
   the model is wrapped by `RequestRecorder`, which keeps the request for the inspector. For
   Anthropic, `withCacheBreakpoints` wraps that, marking where the prompt cache ends.
6. `ChatRunner` adds each event to a `PartsBuilder`, which returns a `PartUpdate`. Main sends the
   update to the UI as a `message-delta` event, numbered so the UI can keep them in order.
7. The UI's store applies it with `applyDelta`, the same file main used. Updates wait for the
   next frame and are applied together (`shared/batcher.ts`), so React re-renders once a frame.
   `Markdown` renders a reply block by block (`shared/markdown-blocks.ts`), so only its last block
   is parsed again (a long code block, a run of lines at a time: `shared/streaming-code.ts`), and
   `MessageList` only puts the messages near the screen on the page. A finished Mermaid block is
   drawn by `renderer/src/lib/mermaid.ts`, which loads Mermaid the first time it's needed, and
   HTML or SVG is previewed in a sandboxed frame from a page `main/previews.ts` serves. What
   you open in a message (a thought, a tool call) is kept in the store (`shared/open-folds.ts`),
   so it's still open when a message scrolled away comes back.
8. When the run ends, `ChatRunner` saves the parts, status and token usage. `StatusTracker`
   settles the status (cleared, `unread` or `error`) as the run lets go of the chat, so the two
   never disagree. It decides whether you saw it, and you get a notification if you didn't. `Titler` names new chats.
9. Each save along the way reaches `ChatService` through `ChatStore.onChange`. Once the writes
   settle it sends `chats-changed`, and if the chat is open, its new `context-size`.

## Where data lives

All in `~/Library/Application Support/pockagent/`:

| File                | What                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `chats.sqlite`      | Chats, messages with their parts, attachments, saved prompts, a full-text search index. Encrypted; temporary chats stay in memory                                                                |
| `settings.json`     | Your preferences: only what you changed. `shared/settings.ts` fills in defaults                                                                                                                  |
| `state.json`        | Model lists, window sizes and pinning, how to reach Claude Code, what you pick in ⌘K, the last update check, merges waiting for green and each repo's merge method (15.6), rebases a chat's agent is fixing (15.9). Deleting it forgets waiting merges, and a rebase a quit left stopped isn't put back |
| `keys.json`         | API keys, encrypted with the macOS Keychain                                                                                                                                                      |
| `mcp-secrets.json`  | MCP servers' secret environment values (tokens, keys), encrypted with the macOS Keychain; the rest of a server is in settings.json                                                               |
| `database.key`      | The key chats.sqlite is encrypted with, itself encrypted with the Keychain. Settings → Privacy shows it as the recovery code                                                                     |
| `models.json`       | Prices, capabilities and limits from models.dev, refreshed daily                                                                                                                                 |
| `embeddings.sqlite` | Vectors from embedding models (14.8), by model and a hash of their text, and knowledge folders' files and passages (14.9). Encrypted with the chats' key; not backed up, as it can be made again |

Set `POCKAGENT_DATA_DIR` to run against a different folder, e.g. a copy of your real data. A copy
of `chats.sqlite` needs `database.key` beside it: the database is encrypted (7.4). On another Mac
the Keychain can't read that key, so the app asks for the recovery code (7.17). Starting fresh
there leaves `chats-locked-<date>.sqlite` (and `database-locked-<date>.key`) in the folder.
Restoring a backup (11.7) leaves `chats-before-restore-<date>.sqlite`, its key and the settings
from before, the same way. Until the restart, a restore waits in `restore.json`, with
`database.key.restore` when the backup came with its own key.

## Adding things

**A provider.** Add a file to `core/ai/models/providers/` that exports an `ApiKeyProvider`, a
`CliProvider` or a `LocalProvider`, and list it in `providers/index.ts`. Give it a `logo`: SVG path
data on a 24-unit square, filled (a brand mark, checked against its owner's logo rules) or drawn as
`lines` (a generic icon), which the UI draws in the text colour (12.8). Set `cacheBreakpoints` if
it only caches a prompt where the request marks it, as Anthropic does, and `holdsToSchema: false`
if it can't take a JSON Schema, so structured replies are asked for in words. Give it a
`shortList` if it has more models than a picker can show, as OpenRouter does: the pickers list
those until you choose in Settings. `keyNote` puts a line under its key field. Settings, the
model picker and the Connect button pick it up from there. There are three kinds of sign-in: an
API key, a program on this Mac (Claude Code, or pockagent's helper for Apple Intelligence), and an
app serving models at an address (`LocalProvider`: Ollama, LM Studio). A new kind needs a type in
`definition.ts` and cases in `registry.ts`. Give it `transcription` if it turns audio into text,
and `speakers` if it can also say who said what (Gemini's, 8.14). Each extra key you add is a
provider of its own, `anthropic~work` beside `anthropic` (`shared/accounts.ts`, 8.16a): the
registry makes them from the one definition, so a provider never needs to know about them, but
code that checks for a provider should check its kind (`providerKind`), not its ID.

**A tool.** Write it with `defineTool` and register it in the `ToolRegistry` that main passes to
`ChatService`. Set `needsApproval` to true for anything that changes something or sends data out.
It asks you in the reply first (`Approvals` in `tools/approval.ts`), unless you allowed it in the chat
or in Settings → Tools. `onlyFor` limits a tool to some providers' models, as Mock's is. Tools that
come and go while the app runs (an MCP server's, 9.6) are a source: `ToolRegistry.addSource`.

**A command.** Add it to `COMMANDS` in `shared/commands.ts`, with a `when` if it only applies
sometimes (and a `why` if saying why it doesn't would help someone searching for it) and a
default `shortcut` if it has one in the window. A `when` sees a `CommandContext`,
which `shared/command-context.ts` builds from the UI's state; add a field there if it needs to know
something new. Set `repeats` if holding its shortcut should keep running it. Settings lets you change it either way. A `runsIn: 'window'` command needs a
handler in `renderer/src/lib/commands.ts`, a `runsIn: 'main'` one a handler where `main/index.ts`
builds the `CommandRegistry`; typecheck fails until it has one. ⌘K lists it from there, with its
icon from `ICONS` in `components/palette/icons.tsx` (typecheck fails without one too). A button
that does the same thing calls `runCommand(id)` (`renderer/src/lib/commands.ts`) rather than the
API.

**A ⌘K page** (a list a command opens, like "Model: …"). Add its name to `PalettePage` in
`renderer/src/lib/store.ts` and an entry to `PAGES` in `components/palette/pages.tsx`: its
placeholder and a component that takes the search, `close`, and `setQuery`, to change the search
(as Open chat…'s filter suggestions do). A page of two steps, like Export… (what, then where),
calls `setStep` on the second, with its placeholder and what Backspace goes back to. The command
opens it with `openPalette(page)`, or `openPalette(page, query, messageId)` for a page about one
message. Pages live in `components/palette/`, grouped by what they pick (models, the
chat, chats); the top level, before you open a page, is `palette/top-level.tsx`. What ⌘↩ offers on
a result is in `palette/actions.tsx`; a new kind of result needs a row value `targetOf` reads
(`shared/palette-targets.ts`). What the expanded window shows beside a row is in
`palette/preview.tsx`, by its value. A command that takes what you type after its name (Rename
chat › …) is an entry in `ARGUMENT_COMMANDS` (`shared/command-args.ts`).

**A global shortcut.** Give the command a `globalShortcut` (its default, or `''` for none).
Settings lists it automatically. Shortcuts are written the way `toAccelerator`
(`shared/shortcuts.ts`) writes them, modifiers in the order Control, Alt, Shift, Command; a test
checks the defaults.

**A setting.** Add one line to `settingsSchema` in `shared/settings.ts`, with its default, and an
entry to `SETTING_ENTRIES` (`shared/setting-entries.ts`, 8.15f), labelled as its row in Settings
is, so ⌘K finds it.

**A prompt.** Add a `.md` file to `core/ai/prompts/` and export it from `prompts/index.ts`.

**An API method for the UI.** Add it to `PockagentApi` and `API_METHODS` in `shared/api.ts`, then
implement it in the matching `main/api/` file. Typecheck fails until both sides agree.

**Something OS-specific.** Add it to the `Platform` interface in `main/platform/index.ts`, with
a fallback, and implement it in `mac.ts`. Logic that doesn't need the OS, like
`core/selection/copy-selection.ts`, goes in `core/` with the OS bits passed in, so it can be
tested. `frontmostApp` is already there as a placeholder for a roadmap feature. The commands
that use these, Act on selected text and Ask about a screenshot, are in `main/quick-actions.ts`,
with Quick answer (⌃⌥Q). All three
open the compact answer view: `ChatWindow.showQuick` in main, `components/QuickView.tsx` in the UI.

**A way to attach something.** Add it to `renderer/src/lib/attach.ts`, which the composer and
⌘K's Attach commands share, taking the draft it adds to when it starts (`to`), never the chat on
screen when it finishes. Something that takes a while goes through `addWhile`, so its chip says
what it's waiting for.

**Something you can do with an attachment.** Add it to `attachmentActions` in
`renderer/src/lib/attachment-actions.ts`. The composer, sent messages and saved prompts all read
their click and ⋯ menu from there.

**A screen or a control.** Take sizes from the scales at the top of `styles.css` (`text-2xs`,
`rounded-lg`, `h-control-md`, `max-w-reading` for the chat's column…) and Button's sizes, never
one-off pixels (12.4). Hover is
`bg-muted`, pressing `bg-pressed`, and the accent tint only marks what's selected. Colours come by
job (`brand`, `success`, `destructive`…), never by hue, so a theme can change them (12.7). Use the shared
pieces rather than drawing your own: `MenuButton` for a value that opens a menu, `Segmented` for
a few options side by side, a `Switch` for on and off, Button's `destructive-outline` or
`ConfirmButton` for removing something, an `outline` Cancel in a dialog, `Row` for a setting,
`Spinner` and `Loading` (`ui/spinner.tsx`), `EmptyState`, and `ErrorBox` or `FieldError`
(DECISIONS, 12.4 and 12.5). Something that moves stays under 200 ms and only fades under Reduce
Motion (12.2). Keep style changes local: no `:has()` on `body` or a container high up with a
descendant after it, nor on something every row of a list repeats (set a data attribute from the
state you have), and no CSS variable that changes often on the page's root. Either makes
Chromium restyle every element in the window, which with a long chat list cost 30 ms a keystroke
(DECISIONS, the performance review). A list that grows with your history draws only what's near
the screen (`@tanstack/react-virtual`, as `MessageList` and `Sidebar` do), and a menu on each of
its rows is made when it's first opened (`useLazyMenu`), since a Radix menu listens to every key
from when it's made (DECISIONS, the 10x hunt).

**A query or a column.** A query that runs at launch or when you do something finds its rows
through an index: run it under `EXPLAIN QUERY PLAN`, and `SCAN messages` with no index after it
means it reads every message (`AUTOMATIC INDEX` too: SQLite reads the table to build it). In
`messages` the text comes before every column added since, so reading one of those reads the
whole text too. Add the index to `INDEXES` in `sqlite-chat-store.ts`, not as a migration (a
partial one, with the query's own WHERE, when only a few rows match; a new name when one
changes), and the query to the `query plans` tests in `sqlite-chat-store.test.ts` (DECISIONS, A
query on a user path uses an index).

**A theme.** Copy `renderer/src/themes/pockagent.css`, rename the selector, import it in
`styles.css`, and add its name to `theme` in `shared/settings.ts`, `THEME_NAMES`
(`shared/commands.ts`), `THEME_ICONS` (`palette/icons.tsx`), the setting entry and the picker in
Settings → Appearance. Every colour in it is needed (`--brand`, `--success`, `--switch-off`,
`--link` and `--pressed` among them), and each pair should pass WCAG AA in light and dark.

## Tests

`pnpm test` runs everything in `core/` and `shared/`. Tests use an in-memory SQLite database
and `MockLanguageModelV4` from `ai/test`, which plays back a scripted model reply, so nothing
needs a network or an API key. `core/ai/loop/agent-loop.test.ts` is a good one to read first: it
fakes a model that calls a tool, then answers.

## Keeping the docs current

This repo is also how we keep up with how AI apps work. When you change something in `core/ai/`,
update the matching page in `docs/concepts/`. When an SDK, provider or model changes something we
rely on, add an entry to [CHANGELOG-AI.md](CHANGELOG-AI.md). When a task teaches something about
how models work, add it to [LEARNING-LOG.md](LEARNING-LOG.md).

When you add, move or remove a file in `core/`, `main/` or `renderer/src/`, update its line in the
maps above. [docs/README.md](README.md) says which doc covers what.
