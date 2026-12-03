# Features

Everything pockagent is missing, grouped by area, so ideas don't get lost. This file says what
each feature is and why it matters. [ROADMAP.md](ROADMAP.md) is the plan: the order we build them
in, split into small tasks. [DECISIONS.md](DECISIONS.md) describes what has shipped.

Each item has a tag:

- **Phase N:** planned in that phase of the roadmap, where the tasks live.
- **Ongoing:** in one of the roadmap's ongoing sections (accessibility, or UX and UI polish).
- **New:** not planned yet.

When an item ships, delete it here and describe it in DECISIONS.md. Add new ideas here as New,
then give them a task in ROADMAP.md and change the tag. Where an item rests on an AI idea, the
_Idea_ line says what it is.

## Context and cost

- **Handle the context window** (Phase 1). A long chat eventually fails with "prompt too long", and
  the only way out is a new chat. Before a request would overflow, drop the oldest turns or
  summarise them, and warn when a chat is getting close. models.dev lists each model's limit, but
  the catalogue doesn't store it yet.
  _Idea: compaction replaces old turns with a short summary, so the chat fits in the context window
  and the model keeps the gist._
- **Prompt caching** (Phase 3). We set no Anthropic cache breakpoints, so every turn pays full price
  to resend the whole history. Mark the end of the system prompt and the latest message as
  cacheable. `TokenUsage.cachedInputTokens` is already saved, so the saving can be measured before
  and after.
  _Idea: the provider keeps the processed start of a request for a few minutes, and reading it again
  costs about a tenth of the normal price._
- **Token and cost counts, and a usage dashboard** (Phase 3).
- **Pinned context** (Phase 6). Pin a file, note or snippet to a chat so it's always sent, survives
  compaction, and can be updated in place. Today an attachment is part of one old message.
- **Memory across chats** (Phase 6). Facts you ask it to keep ("I use pnpm", "British spelling") are
  added to every chat, with a page in Settings to see, edit and delete them. Saves repeating
  yourself in every chat.
  _Idea: models remember nothing between requests; memory is text the app saves and adds to the
  context for you._
- **Per-chat system prompts and personas** (Phase 6).
- **Per-app context** (Phase 10): where you came from, and a default persona per app.
- **Projects** (Phase 8). A group of chats that share instructions, files and a folder, like
  Claude's Projects. It builds on Link folder, and should be designed alongside folders and tags
  (Phase 11).

## Models

- **Reasoning controls** (Phase 6).
- **More providers and local models** (Phase 6): Gemini, OpenRouter, Ollama, LM Studio.
- **Side by side** (Phase 6): one prompt, two models.
- **Codex** on your ChatGPT plan (Phase 9).
- **Structured output** (Phase 6). Ask for a reply that fits a JSON Schema. Useful for saved prompts
  that extract something ("turn this email into a calendar event") and for anything that acts on
  the reply afterwards.
  _Idea: the provider constrains the model so its output always matches the schema, rather than
  hoping it does._
- **Capability checks before sending** (Phase 6). Warn before sending an image to a model that can't
  read images, or a long chat to a model with a small window. models.dev already gives us
  `capabilities` and input types.
- **Rerun on another model** (Phase 6). One click to regenerate a reply with a different model,
  without changing the chat's model. The quickest way to see whether a bigger model would do better.

## Replies and errors

- **Continue a cut-off reply** (Phase 1). A Continue button when a reply hit its length limit, so
  you don't have to type "go on".
- **Error messages that suggest a fix** (Phase 1). 403s already show the provider's reason. Still
  missing: a button that goes to the fix (open Settings for a bad key, the provider's billing page
  when you're out of credit), and recognising out-of-credit errors at all.
- **Translate raw provider errors** (Phase 1). Errors `describeError` doesn't know, like a 400
  "prompt too long", are shown as the provider wrote them. Map the common ones to a plain sentence
  and an action ("This chat is too long for this model. Start a new chat or pick a model with a
  bigger context window").
- **Retry with backoff** (Phase 1). We don't set `maxRetries`, so the AI SDK's short default applies
  and you see nothing while it waits. After that, a 429, 529 or dropped connection needs a manual
  Retry. Retry a few more times with growing waits, honour `retry-after`, and show "Retrying in
  4s".
- **Alternate reply branches** (Phase 6).
- **Edit any message** (Phase 6). Only your last message can be edited today. Editing an earlier one
  should start a branch from there. Messages already store `parentId`, so storage is ready.

## Rendering replies

Shipped: GitHub-flavoured Markdown (lists, tables, links) and highlighted code blocks with a
language label and a copy button.

- **Code block wrap toggle** (Phase 5). Long lines scroll sideways, which is awkward in the small
  window.
- **Tables that fit** (Phase 5). Tables render but have little styling. They need borders, sideways
  scrolling in the small window, and copy as Markdown or CSV.
- **Maths** (Phase 5). Render LaTeX with KaTeX. Models write maths in LaTeX whether we render it or
  not.
- **Mermaid diagrams** (Phase 5). Draw ` ```mermaid ` blocks as diagrams, with a toggle to see the
  source. Models reach for them for flows and architecture.
- **Images in replies** (Phase 5). Show Markdown images and, later, generated ones. Click to
  enlarge, save or copy.
- **Links** (Phase 5). Show the full address on hover, and warn when the link text looks like a
  different address from where it goes.
- **Copy as formatted text** (Phase 5). Copy gives Markdown, which shows up as asterisks in Mail or
  Notes. Offer rich text as well.
- **Preview HTML and SVG** (Phase 5). Render HTML or SVG code blocks in a sandboxed frame, next to
  the code.

## Composer and your messages

- **Per-chat drafts** (Phase 1). The composer's text and attachments follow you from chat to chat,
  because the `Composer` keeps one state for all chats. Keep a draft per chat, and keep it when the
  window hides.
- **Format your own messages** (Phase 4). Your messages show as plain text. Render them as Markdown
  too, add a preview toggle in the composer, and make code easier to type (closing ` ``` `, Tab to
  indent inside a code block).
- **Slash commands** (Phase 4). Saved prompts plus built-ins like `/model`, `/new`, `/system` and
  `/clear`, in an autocomplete menu. Faster than ⌘K for things you do mid-sentence.
- **`!` shell commands** (Phase 8). `!git diff` runs the command and attaches its output, like
  Claude Code's bash mode. It runs on your Mac, so it needs a folder to run in and a confirmation
  the first time.
- **`@` mentions** (Phase 8). `@src/core/chats` attaches a file or folder, with path autocomplete
  from a project folder or your home folder. Later the same menu can mention chats and MCP
  resources. Exact context beats the model guessing.
- **Link code** (Phase 8). Point at a few lines of a file, not the whole thing. Type
  `@path/to/file:30` for one line or `@path/to/file:30-40` for a range, or paste a path in that form
  and it's recognised. (A dash, not `30:40`, because editors and compilers read `file:30:40` as line
  30, column 40.) A "Link code" command in the composer and ⌘K does the same without the syntax:
  paste a path, optionally add a start and end line, and see the lines before attaching them. The
  lines are copied when you send, with the file name and line numbers, so the chat still makes sense
  after the file changes. Sending 10 lines rather than a 2,000-line file keeps the context small
  and tells the model exactly where to look.
- **Message history** (Phase 4). ↑ in an empty composer recalls your earlier messages, like a shell.
- **Queue a message** (Phase 4). Typing while a reply streams is allowed, but you can't send. Let it
  queue and send when the reply finishes.
- **Voice input** (Phase 10).

## Attachments

- **PDFs, folders and audio** (Phase 4).
  _Idea: Anthropic and OpenAI read PDFs directly, as both text and page images, so charts and
  scanned pages survive._
- **Screenshots** (Phase 4).
- **Office files** (Phase 4). Word, Excel, Pages and CSV, turned into text locally. These are most
  of what people want to ask about at work.
- **A page from a link** (Phase 4). Paste a URL and attach the page as text. The fetch tool (Phase 9)
  lets the model do this itself, but attaching it yourself works with any model and costs no tool
  round.
- **Open an attachment** (Phase 4). Click a sent attachment to see it full size or in Quick Look.
  Today you can only see a thumbnail or a name.

## Chats

- **Quick switching** (Phase 2). ⌘K finds any chat, but nothing flips between recent ones. ⌃Tab
  cycles chats in the order you used them, and ⌘1 to ⌘9 jump to recent chats, then to pinned ones
  once pins exist. It has to work in the small window, without the sidebar.
- **Find in this chat** (Phase 2). ⌘F does nothing today. Electron's `findInPage` does most of the
  work.
- **Archive** (Phase 2). An Archive button on each chat (sidebar row, header and ⌘K) moves it out
  of the list without deleting it. Today the only way to tidy the list is Delete, which loses the
  chat after 30 days. Archived chats stay in search and sit under an "Archived" section at the
  bottom of the sidebar, with Unarchive. Nothing is purged, and a reply that's still running keeps
  going.
- **A running status you can see** (Phase 2). Running chats get a small pulsing grey dot in the
  sidebar and ⌘K, which is easy to miss next to the unread dot. Show a spinner and "Replying…" in
  place of the time instead. The small window has no sidebar, so its header shows "2 running",
  which opens Running chats in ⌘K.
- **Pin, star, folders and tags** (Phase 11).
- **Search filters** (Phase 11): by model, date and attachments.
- **Export** (Phase 2 for one chat as Markdown, Phase 11 for the rest). Export everything as JSON
  for backups, and import ChatGPT and Claude exports so your history can live in one place.

## Command palette (⌘K)

⌘K can already search chats, switch provider and model, open Settings, expand or pin the window,
paste the last reply and stop a reply. It builds its own list in `CommandPalette.tsx`. Moving these
commands into the command registry (`core/commands/`) would give each one a shortcut and a place
in Settings. Lists like "Open chat…" can be pages, the way "Model: …" is now, and Backspace goes back.

- **Open chat…** (Phase 2). A page that lists your chats, newest first, and filters as you type.
  Today chats are mixed in with the commands.
- **Export chat** (Phase 2). As Markdown, or later JSON.
- **Open chat in an editor** (Phase 2). Write the chat to a Markdown file and open it in the editor
  you pick in Settings (VS Code, Cursor, Zed and so on). Good for long replies you want to edit,
  search or keep.
- **Copy summary** (Phase 1). A cheap model summarises the chat, the way `Titler` names it, and the
  summary goes on the clipboard. For handing a decision or an answer to someone else.
- **Move to a new chat** (Phase 6). Start a fresh chat that carries this one over as a summary, or as
  the last few turns. Handy when a chat drifts onto a new topic or gets long. Forking from a chosen
  message is the same idea, and lands with it.
- **Link other chats** (Phase 8). Pick chats to bring into this one, as a summary or the full text.
  The `@` menu should offer chats too.
- **Compact** (Phase 1). Summarise the older turns now, rather than waiting for the chat to hit the
  limit. Needs compaction (see Context and cost).
  _Idea: compaction trades the exact wording of old turns for room in the context window._
- **Link folder** (Phase 8). Point the chat at a folder, so `@` paths, Link code and `!` commands
  start there, and agents work there later.
- **Chat info** (Phase 3). The chat's model, created date, message count, and where its tokens go:
  system prompt, your messages, replies, attachments and thinking, plus cache hits and cost.
  It's the inspector's summary for one chat, and the place to see why a chat is getting
  expensive.
- **Usage** (Phase 3). Spend and tokens by day and model.
- **Settings** (shipped).
- **Delete chat and Rename chat** (Phase 2). Delete is only in the sidebar's menu, and the sidebar
  only shows when the window is expanded, so the small window can't delete a chat at all. Rename
  there is a double-click on the title, which is easy to miss.
- **Refresh models** (Phase 2). `api.providers.refreshModels` exists, but nothing in the UI calls
  it. When a provider releases a model, you wait for the automatic refresh.
- **Regenerate, Edit last message and Continue** (Phase 2). Buttons today, with no keyboard path.
- **Rerun with model…** (Phase 6). Opens the model list and regenerates the last reply on the model
  you pick, without changing the chat's model. The ⌘K side of "Rerun on another model" (Models).
- **Copy last reply, last code block, or the whole chat** (Phase 2). The last code block is often
  the thing you came to paste.
- **Find in chat** (Phase 2). The ⌘K entry for ⌘F (Chats).
- **Pin or star chat** (Phase 11).
- **Thinking: …** (Phase 6). A page that sets this chat's reasoning level.
- **Persona: …** (Phase 6) and **Prompt: …** (Phase 4). Switch persona, or run a saved prompt.
- **New temporary chat** (Phase 7). See Privacy and security.
- **Attach…** (Phase 4). The clipboard, a file, a screenshot, Link code, or a page from a link. One
  place for every way to add context.
- **Next unread chat and Running chats** (Phase 2). `StatusTracker` already knows which chats are
  unread, streaming or failed. With replies running in the background, this is how you find the one
  that just finished.
- **Reopen deleted chat** (Phase 2). The undo toast goes after a few seconds. This brings back
  the last deleted chat afterwards.
- **Appearance: …** and **Theme: …** (Phase 2). Light, dark or system, and the theme, without
  opening Settings.
- **Add API key and Connect Claude Code** (Phase 2). Today only in the provider picker and Settings.
- **Keyboard shortcuts** (Phase 2). Opens the ⌘/ cheat sheet (Keyboard).
- **Developer** (Phase 2, and Phase 3 for the inspector). Open the inspector, open the data folder,
  copy diagnostics.

How the palette itself works:

- **Fuzzy matching** (Phase 2). Commands are filtered with a plain substring check, so "nwc" doesn't
  find "New chat" and "chat new" finds nothing.
- **Recently used first** (Phase 2). The commands you run most sit at the top before you type.
- **Search models and chats from the top level** (Phase 2). Typing "sonnet" lists Sonnet models
  directly, without opening "Model: …" first.
- **Only show what applies** (Phase 2). It already hides Stop when nothing is running. Keep doing
  that as the list grows: no Continue unless the reply was cut off, no Compact in a short chat.

## Keyboard

The in-app shortcuts are hard-coded in `renderer/src/hooks/useShortcuts.ts`. Moving them into the
command registry makes them rebindable and lets ⌘K and a cheat sheet list them (Phase 2).

- **A shortcut cheat sheet** (Phase 2), on ⌘/.
- **More shortcuts** (Phase 2): copy the last reply (⌘⇧C), copy its last code block, regenerate
  (⌘R), edit your last message, toggle the sidebar (⌘\\), next and previous chat, delete the chat
  (⌘⌫).
- **Move between messages** (Phase 2). ⌥↑ and ⌥↓ select a message, then C copies, E edits and R
  regenerates. Reading a long chat without the mouse is slow today.
- **Keyboard access for everything** (Phase 2). Message actions only appear on hover, so they stay
  invisible when you tab to them. Show them on focus too.
- **Our own app menu** (Phase 0). pockagent sets no app menu, so Electron's default probably
  applies, and its ⌘R reloads the window. Check, and replace it before giving ⌘R to Regenerate.

## Agents, tools and extensions

- **First tools: web search and fetch** (Phase 9).
- **MCP servers** (Phase 9).
- **Approvals** (Phase 9).
- **Background tasks and scheduled prompts** (Phase 9).
- **Skills** (Phase 9).
  _Idea: a skill is a folder of instructions (and sometimes scripts) that the model only loads when
  a task needs it, so the context stays small until then._
- **Plugins** (Phase 9). A folder with a manifest that can add slash commands, skills, MCP servers
  and tools, in Claude Code's plugin format so existing plugins work.
- **Mac tools** (Phase 9). Run Apple Shortcuts as tools, read your calendar and reminders, open URLs
  and apps. A menu bar app is close to the rest of the Mac, and these are cheap to build.
- **Run code** (Phase 9). A sandboxed Python or JavaScript tool for sums, data and quick scripts.
  _Idea: models are unreliable at arithmetic but good at writing code; running the code gives an
  exact answer._
- **Agent progress** (Phase 9). For long runs, show the steps so far and what's next, and let you
  stop or redirect between steps. The agent loop already reports each step.
- **Tool log** (Phase 9). Every tool that ran, with its input, output and who approved it. You
  should be able to check what an agent did on your behalf.
- **Use pockagent from elsewhere** (Phase 10). A Shortcuts action and a URL scheme
  (`pockagent://ask?q=...`), so other apps and scripts can start a chat.

## Privacy and security

- **Redact secrets before sending** (Phase 7). Scan outgoing messages and attachments for API keys,
  tokens and private keys, and offer to mask them. Pasting a `.env` or a log is the easiest way to
  leak a key. (The clipboard chip already skips password-manager items.)
- **Local-only mode** (Phase 7). One switch that allows only local models and blocks every other
  network call, including titles and models.dev. For work you can't send to a provider. Needs local
  models (Phase 6).
- **Encrypt the chat database** (Phase 7). `chats.sqlite` is plain on disk, so any app or backup
  with access to the folder can read every chat. SQLCipher with the key in the Keychain fixes that.
- **Temporary chats** (Phase 7). A chat that's never saved, for one-off sensitive questions.
- **Keep chats for a set time** (Phase 7). Delete chats older than 30, 90 or 365 days, if you want.
- **Lock with Touch ID** (Phase 7, optional). Ask before showing chat history.

## Accessibility

- **VoiceOver labels** (Ongoing). Also announce a finished reply through a polite live region, so
  VoiceOver users know when it's done without hearing every word stream in.
- **Reduce Motion and Increase Contrast** (Ongoing). Respect the macOS settings for the typing dots,
  fades and borders.
- **Font size** (Ongoing). Also follow the system text size.

## Performance

- **Long chats** (Phase 5). `MessageList` renders every message, and the store keeps every chat
  you've opened in memory until you quit. Render only what's on screen, load older messages as you
  scroll, and drop chats you haven't looked at in a while.
- **Streaming render cost** (Phase 5). Each delta re-parses the whole reply's Markdown, so a long
  reply gets slower as it grows. Parse finished blocks once and only re-parse the last one, and
  batch deltas to one render per frame. Language detection already waits until the end.
- **Faster first words** (Ongoing): warm up connections when the window opens.

## Polish

- **Onboarding** (Ongoing).
- **Settings, themes, fonts and window options** (Ongoing).
- **Empty states** (Ongoing), and suggestions of what to ask based on the clipboard or the app you
  came from (Phase 10).
- **Release work** (Before a public release): signing, auto-update, crash reports.

## Developer and learning

- **Inspector** (Phase 3): exactly what went to the model and what came back.
- **Token counter** (Phase 3). Count the chat and the draft as you type, against the model's limit,
  using the provider's token-counting endpoint where there is one. Makes the context window
  something you can see.
- **Prompt diff** (Phase 3). Show what changed between this request and the last: the new turns,
  what compaction removed, where the cache breakpoint fell. The clearest way to see that every
  request resends the conversation.
- **Raw stream view** (Phase 3). The stream events (`text-delta`, `reasoning-delta`, tool calls,
  `finish`) as they arrive, with timings. Shows what streaming really looks like under the UI.
- **Replay a request** (Phase 3). From the inspector, send the same request again with a different
  model, reasoning level or system prompt, and compare.
- **A mock provider in dev mode** (Phase 1). Replays scripted replies, like `MockLanguageModelV4`
  does in the tests, so UI work needs no key and costs nothing.
- **Copy diagnostics** (Phase 2). A debug log and a button that copies versions, settings (without
  keys) and recent errors, for bug reports.

## Loose ends

Follow-ups from code reviews. They're small, and would get lost otherwise.

- **Undo puts the chat back at the top** (Phase 0, from PR #2's review). `restoreChat` sets
  `updated_at` to now, so a restored chat jumps to the top of the sidebar rather than going back
  where it was.
- **The 30-day purge only runs at launch** (Phase 0, from PR #2's review). The app can stay open for
  weeks. Run it once a day as well.
- **Keep tool parts of failed replies in the context** (Phase 9, from PR #2's review). Failed replies
  are left out entirely. Once tools exist, a failed reply may already have run a tool, and the
  model needs to know it did, or it may run it again.
- **Test the run-registry guard** (Phase 0, from PR #2's review). `ChatRunner` only clears its own
  run when one finishes, and nothing tests that.
- **Switch to `safeStorage.decryptStringAsync`** (Phase 0, from CHANGELOG-AI.md). The sync version
  is deprecated in Electron 45. This makes `SecretStore` async.
