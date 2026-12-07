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

- **Keep the cache across a pause** (Phase 6). Anthropic's prompt cache lasts 5 minutes, so a reply
  after a longer pause pays to write the whole chat again. Keep it warm with a cheap re-send, or
  use the 1-hour cache, whichever costs less.
  _Idea: each cache read resets the 5-minute clock, and a request that writes no reply
  (`max_tokens: 0`) costs only that read._
- **A spending limit** (Phase 6). Set a daily or monthly amount, and get a warning as you near it
  and when you pass it. The usage log already counts every call, so this only adds up what's
  there.
- **Cost by chat** (Phase 11). A table in the usage dashboard of the chats that cost the most, each
  opening its chat. Every log entry already has its chat, so it's one more grouping. Chats deleted
  for good still count, under "Deleted chats".
- **Pinned context** (Phase 6). Pin a file, note or snippet to a chat so it's always sent, survives
  compaction, and can be updated in place. Today an attachment is part of one old message.
- **Memory across chats** (Phase 6). Facts you ask it to keep ("I use pnpm", "British spelling") are
  added to every chat, with a page in Settings to see, edit and delete them. Saves repeating
  yourself in every chat.
  _Idea: models remember nothing between requests; memory is text the app saves and adds to the
  context for you._
- **Personas** (Phase 6). A system prompt, model and reasoning level saved together. Chats can
  already have their own system prompt (⌘K → System prompt…).
- **Per-app context** (Phase 10): where you came from, and a default persona per app.
- **Projects** (Phase 8). A group of chats that share instructions, files and a folder, like
  Claude's Projects. It builds on Link folder, and should be designed alongside folders and tags
  (Phase 11). The open question is whether a project is a folder, the way Claude Code works on a
  path, or a group that may have one.
- **Find where tokens go to waste** (Phase 6). Check every kind of call against the usage log and
  the inspector: what it sends, what it reads from the cache, and whether anything is sent when
  you only open or switch chats. Cheaper replies come from fixing what this finds.
- **Coming back to a long chat** (Phase 6). Reopening a chat is free, but the first message after a
  pause writes the whole chat to the cache again. For a big chat with a cold cache, say what the
  next message will cost, recap where you left off, and offer Compact or Move to a new chat.
  _Idea: the cache only lasts minutes, so a chat you left yesterday costs more to continue than one
  you left a minute ago, even though nothing in it changed._

## Models

- **Reasoning controls** (Phase 6).
- **More providers and local models** (Phase 6): Gemini, OpenRouter, Ollama, LM Studio.
- **Apple Intelligence** (Phase 6). Apple's on-device model, free and offline, as an option and as
  the model when you haven't added one. Its context window is small, so it suits quick questions
  better than long chats. Windows has an equivalent on Copilot+ PCs; Linux has local models (Later).
  _Idea: a small model running on your Mac's own chip, so nothing leaves the machine and nothing
  is billed, at the price of being much weaker than the big hosted ones._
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
- **A model for quick answers** (Phase 4). Quick questions (⌃⌥Q) rarely need the biggest model.
  A setting for the one they use, shown in the answer box, would make them faster and cheaper.
- **Rerun on another model** (Phase 6). One click to regenerate a reply with a different model,
  without changing the chat's model. The quickest way to see whether a bigger model would do better.

## Replies and errors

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
- **Copy and paste as formatted text** (Phase 5). Copy gives Markdown, which shows up as asterisks
  in Mail or Notes. Paste back can already strip it (Paste as plain text); offer rich text in both
  as well, so headings and bold survive.
- **Preview HTML and SVG** (Phase 5). Render HTML or SVG code blocks in a sandboxed frame, next to
  the code.

## Composer and your messages

- **Format your own messages** (Phase 4). Your messages show as plain text. Render them as Markdown
  too, add a preview toggle in the composer, and make code easier to type (closing ` ``` `, Tab to
  indent inside a code block).
- **The answer view's fade keeps your focus** (Phase 4). A faded answer hands focus back to the
  app before pockagent even when you'd moved on to another one (pinned window). Only hand it back
  when the window had it.
- **Ask about a screenshot in the answer view** (Phase 4). ⌃⌥S puts the shot in a new chat in the
  full window. For a quick "what's this error?", the compact answer view that ⌃⌥Q uses would do,
  with the shot and a one-line box.
- **Placeholders in saved prompts** (Phase 4). `{{selection}}`, `{{clipboard}}` and `{{date}}`,
  filled in when the prompt runs. "Translate {{selection}} into French" says where the text goes
  instead of always putting it after the prompt.
- **Know when ⌘C copied nothing** (Phase 4). Acting on selected text presses ⌘C in apps the
  Accessibility API can't read, then waits half a second for text. Two cases fool it: VS Code and
  other editors copy the whole line when nothing is selected, so you act on that line; and an app
  that copies after the wait puts the selection on your clipboard after we put yours back.
  Comparing the clipboard's change count (`NSPasteboard.changeCount`) before and after would show
  whether anything was copied, and when.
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
- **Voice input** (Phase 10).

## Attachments

- **Transcribe on your Mac** (Phase 7). Audio is transcribed by OpenAI today, so it needs an
  OpenAI key and sends the audio out. Apple's SpeechAnalyzer does it on the device, for free.
  _Idea: a speech model small enough to run on your Mac's own chip. It's a little less accurate
  than a big hosted one, but nothing leaves the machine and nothing is billed._
- **Video files** (Phase 4). Transcribe a video's soundtrack.
- **Who said what** (Phase 4). Speaker labels in a transcript, for meetings and interviews.
  _Idea: diarization: a separate step that tells voices apart and labels each stretch "Speaker 1",
  "Speaker 2". A plain transcript is just the words, so the chat model can't tell who said them._
- **Transcriptions in the inspector** (Phase 4). The inspector only records chat model calls.
- **Audio in saved prompts** (Phase 4). Refused today, since it would be transcribed on every run.
- **Ticked files as they are when you send** (Phase 4). A folder's ticked files are read when you
  tick them, so a draft left for an hour sends the old version of a file you've since changed.
- **Scans to models that only read text** (Phase 4). A scanned PDF has no text to send a model
  that can't read PDFs. Turn its pages into images, or recognise the text on them.
- **Switch a sent PDF to text** (Phase 6). "Send as text" is only in the composer. Switching a PDF
  already in a long chat would make every message after it cheaper.
- **Chat info's biggest messages, as sent** (Phase 6). It sizes each message alone, so an older PDF
  that goes as text counts as the file there.
- **Search long documents** (Phase 9). A PDF past the model's page limit goes as all its text. Searching it and
  sending only the passages that match each question would keep the context small.
  _Idea: retrieval (RAG): split a document into chunks, find the ones closest to the question,
  and send only those._
- **Pictures in Office files** (Phase 4). Word and PowerPoint files go as their text; their
  pictures could go to models that read images.
- **More document formats** (Phase 4). Older Office files, OpenDocument, RTF, and Pages, Numbers
  and Keynote, which today get a tip to export first. Older Office files get no tip yet, only
  "can't be attached".
- **Pages that need JavaScript** (Phase 4). A page from a link is fetched without running its
  scripts, so an app or a site like X comes back nearly empty. Loading it in a hidden window first
  would get what you see in a browser.
- **Open a message's attachment from the keyboard** (Phase 4). ⌥↑ picks a message, and C, E and R
  act on it; O could open its first attachment, or a list of them.
- **The length of audio the window can't read** (Phase 4). A recording whose length nobody can
  tell goes into Usage unpriced. macOS's `afinfo` could say.
- **Links in a page's tables** (Phase 4). A page's tables keep each cell's text, so a link in a cell
  is lost.
- **The attach button offers every way** (Phase 4). The paperclip only picks files. A menu on it
  could offer a screenshot, a page and a folder too, as ⌘K does.
- **Notice when Quick Look closes** (Phase 4). Close Quick Look by clicking another app and the
  window stays on screen until you come back to it.

## Chats

- **Quick switching** (shipped). ⌃Tab cycles chats in the order you used them, and ⌘1 to ⌘9 jump
  to the newest chats. Once pins exist (Phase 11), ⌘1 to ⌘9 jump to pinned chats instead.
- **Next and previous chat** (Phase 11). Hold a key and press ↑ or ↓ to move down and up the
  sidebar, for when you want the chat below rather than the one you used last.
- **Chats by folder** (Phase 8). Filter the sidebar and "Open chat…" to one folder or project, and
  search folders by path.
- **Find in this chat** (shipped). ⌘F opens a find bar over the chat.
- **Pin, star, folders and tags** (Phase 11).
- **Search filters** (Phase 11): by model, date and attachments.
- **Export** (shipped for one chat as Markdown; Phase 11 for the rest). Export everything as JSON
  for backups, and import ChatGPT and Claude exports so your history can live in one place.

## Command palette (⌘K)

⌘K can already search chats, switch provider and model, open Settings, expand or pin the window,
paste the last reply and stop a reply. It lists the commands in `shared/commands.ts`, so a new
command shows up there by being added to that list. Lists like "Open chat…" and "Model: …" are
pages, and Backspace goes back.

- **Open chat…** (shipped). A page that lists your chats, newest first, and searches them as you
  type.
- **Export chat** (shipped as Markdown; JSON later).
- **Open chat in an editor** (shipped). Write the chat to a Markdown file and open it in the editor
  you pick in Settings (VS Code, Cursor, Zed and so on). Good for long replies you want to edit,
  search or keep.
- **Move to a new chat** (Phase 6). Start a fresh chat that carries this one over as a summary, or as
  the last few turns. Handy when a chat drifts onto a new topic or gets long. Forking from a chosen
  message is the same idea, and lands with it.
- **Link other chats** (Phase 8). Pick chats to bring into this one, as a summary or the full text.
  The `@` menu should offer chats too.
- **Link folder** (Phase 8). Point the chat at a folder, so `@` paths, Link code and `!` commands
  start there, and agents work there later. Recent folders, including the ones Claude Code has
  worked in, with fuzzy search on the path.
- **Continue on…** (Phase 8). Hand the chat, as a summary or in full, to Claude Code, Codex,
  Cursor, T3 Code, Claude.ai or ChatGPT, with its folder where the app takes one. For when a chat
  turns into a coding task, or you want a different app's tools.
- **Usage** (shipped). Spend and tokens by day, model and kind of call, from a log of every model
  call.
- **Settings** (shipped).
- **Delete chat and Rename chat** (shipped). The small window has no sidebar, so this is how it
  deletes a chat. Rename is a page that starts from the current name.
- **Refresh models** (shipped). For when a provider releases a model and you don't want to wait for
  the automatic refresh.
- **Regenerate, Edit last message and Continue** (shipped).
- **Rerun with model…** (Phase 6). Opens the model list and regenerates the last reply on the model
  you pick, without changing the chat's model. The ⌘K side of "Rerun on another model" (Models).
- **Copy last reply, last code block, or the whole chat as Markdown** (shipped). The last code
  block is often the thing you came to paste.
- **Paste last reply as plain text, and Paste last code block** (shipped). Next to Paste last reply
  into previous app.
- **Find in chat** (shipped). The ⌘K entry for ⌘F (Chats).
- **Pin or star chat** (Phase 11).
- **Thinking: …** (Phase 6). A page that sets this chat's reasoning level.
- **Persona: …** (Phase 6). Switch persona.
- **New temporary chat** (Phase 7). See Privacy and security.
- **Attach…** (shipped). Attach clipboard, Attach file…, Attach screenshot, Attach page… and Attach
  folder…, side by side so "att" lists them all. Link code joins them in Phase 8.
- **Next unread chat and Running chats** (shipped). With replies running in the background, this
  is how you find the one that just finished.
- **Reopen deleted chat** (shipped). The undo toast goes after a few seconds. This brings back
  the last deleted chat afterwards.
- **Appearance: …** (shipped) and **Theme: …** (with a second theme). Light, dark or system, and
  the theme, without opening Settings.
- **Add API key and Connect Claude Code** (shipped).
- **Keyboard shortcuts…** (shipped). Opens the ⌘/ cheat sheet (Keyboard).
- **Developer.** Open the data folder, Copy diagnostics, Copy last request and Open inspector
  (shipped).

How the palette itself works:

- **Fuzzy matching.** "nwc" and "chat new" both find "New chat" (`shared/fuzzy.ts`).
- **Recently used first.** The commands you last picked in ⌘K sit at the top before you type.
- **Search models and chats from the top level.** Typing "sonnet" lists Sonnet models directly,
  without opening "Model: …" first.
- **Only show what applies.** Each command's `when` decides, so Stop is hidden when nothing is
  running, Compact in a short chat and Continue unless the reply was cut off. Keep doing that as the
  list grows.

## Keyboard

Every command can have an in-window shortcut, changed in Settings, and ⌘K shows it.

- **A shortcut cheat sheet** (shipped), on ⌘/, as a page in ⌘K.
- **More shortcuts** (shipped): copy the last reply (⌘⇧C), regenerate (⌘R), show or hide the
  sidebar (⌘\\) and delete the chat (⌘⌫). Copy last code block and Edit last message have none
  by default; Settings can give them one.
- **No default shortcut for Delete chat** (Ongoing). ⌘⌫ is too easy to hit by accident in an empty
  composer. Delete stays in ⌘K and the sidebar menu, and Settings can still give it keys.
- **Move between messages** (shipped). ⌥↑ and ⌥↓ select a message, then C copies, E edits and R
  regenerates.
- **Keyboard access for everything** (shipped). Message actions, hidden until you hover, also show
  when you tab to them or select the message with ⌥↑, and so does a sidebar row's ⋯ button.

## Agents, tools and extensions

- **First tools: web search and fetch** (Phase 9).
  _Idea: with a fetch tool the model decides mid-reply to read a page; the app fetches it and hands
  the text back as a tool result, and the model carries on. Attaching a page (shipped) sends the
  same text, but you choose it up front, with any model and no extra round._
- **Show what changed** (Phase 9). When a harness edits files: which files each turn changed, a
  diff for each edit, and Undo for a turn, from a snapshot taken before it ran.
- **Notice when a chat needs a harness** (Phase 9). Ask a chat model to change code and it can only
  describe the change. Say so, and offer to continue in Claude Code or another app.
  _Idea: the model is the same either way. The harness gives it the tools to read and edit files,
  so the choice of harness, not model, decides whether it can change your code._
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
- **Quarantine copies opened in their app** (Phase 4). A copy written for Open in its app gets
  `.txt` after an extension macOS would run, but a list can miss one. The quarantine flag a browser
  sets on downloads would have Gatekeeper ask first.
- **Pages and files as data, not instructions** (Phase 9). A page can carry instructions meant for
  the model. Before tools can act, tell the model what it reads in an attachment isn't an order.
  _Idea: prompt injection: a model can't tell your instructions from text that only looks like
  them, so anything it reads (a page, a file, a tool's result) can try to steer it. The defence is
  layers: say what's data, and ask before any tool acts._

## Accessibility

- **VoiceOver labels** (Ongoing). Also announce a finished reply through a polite live region, so
  VoiceOver users know when it's done without hearing every word stream in.
- **Reduce Motion and Increase Contrast** (Ongoing). Respect the macOS settings for the typing dots,
  fades and borders.
- **Font size** (Ongoing). Also follow the system text size.
- **Keyboard reach** (Ongoing). Everything you can do with the mouse works from the keyboard,
  including buttons that only appear on hover, like removing an attachment.

## Performance

- **Long chats** (Phase 5). `MessageList` renders every message, and the store keeps every chat
  you've opened in memory until you quit. Render only what's on screen, load older messages as you
  scroll, and drop chats you haven't looked at in a while.
- **Streaming render cost** (Phase 5). Each delta re-parses the whole reply's Markdown, so a long
  reply gets slower as it grows. Parse finished blocks once and only re-parse the last one, and
  batch deltas to one render per frame. Language detection already waits until the end.
- **Faster first words** (Ongoing): warm up connections when the window opens.
- **Read PDFs and Office files off the main thread** (Phase 5). Main reads them in its own
  thread: about half a second for 200 pages of PDF text, longer for big, image-heavy files or
  spreadsheets, and the window waits meanwhile. Move it to a worker if that shows.

## Polish

- **Onboarding** (Ongoing).
- **Settings, themes, fonts and window options** (Ongoing).
- **Empty states** (Ongoing), and suggestions of what to ask based on the clipboard or the app you
  came from (Phase 10).
- **Release work** (Before a public release): signing, auto-update, crash reports.

## Developer and learning

- **Why a request missed the cache** (Phase 6). Anthropic's cache diagnostics say where a request
  stopped matching the one before. In the inspector, it turns a "None" under Prompt cache into a
  reason: the system prompt changed, an earlier message was edited, a different model.
  _Idea: the cache is a prefix match, so one changed token early on means everything after it is
  read at full price._
- **Automatic caching, to compare** (Phase 6). Let Anthropic place the cache breakpoint and move it
  as the chat grows, and compare it with the two pockagent places.
- **A Mock that bills per token** (Ongoing). Mock acts like a plan, so costs, the prompt cache, the
  chat's size starting from the provider's count, and Count exactly never show with it. A Mock
  model with a price, cache reads and writes in its usage, and a counting endpoint would let every
  Phase 3 screen be checked for free.
- **Paste back without pasting, for tests** (Ongoing). A dev-only switch that records what paste
  back would paste instead of pressing ⌘V, so a Playwright run can't paste into another app by
  mistake.
- **Model names in the usage log** (Ongoing). The log saves a model's id, and the dashboard looks up
  its name among connected providers, so a disconnected provider's models show as ids like
  "sonnet". Save the name with each entry.
- **Copy diagnostics** (shipped without the log). A debug log and a button that copies versions,
  settings (without keys) and recent errors, for bug reports. The button copies versions,
  providers and settings today; the log and recent errors are still to do.

## Loose ends

Follow-ups from code reviews. They're small, and would get lost otherwise.

- **Keep tool parts of failed replies in the context** (Phase 9, from PR #2's review). Failed replies
  are left out entirely. Once tools exist, a failed reply may already have run a tool, and the
  model needs to know it did, or it may run it again.
