# Features

What pockagent does and what it's still missing, grouped by area, so ideas don't get lost. This
file says what each feature is and why it matters. [ROADMAP.md](ROADMAP.md) is the plan: the order
we build the missing ones in, split into small tasks. [DECISIONS.md](DECISIONS.md) is the full
record of what has shipped and how it works.

Each item has a tag:

- **shipped:** built, with the task or PR it came in where there is one, and described in
  DECISIONS.md. Some of the earliest features (before Phase 8) aren't listed here; DECISIONS.md
  has them all.
- **Phase N:** planned in that phase of the roadmap, where the tasks live.
- **Ongoing:** in one of the roadmap's ongoing sections (accessibility, UX and UI polish,
  providers and models, working in a folder, performance, code health, learning).
- **Later:** in the roadmap's Later list, wanted but not planned into a phase.
- **New:** not on the roadmap yet.

When an item ships, tag it shipped with its task, describe it in DECISIONS.md, and say in the item
what's still left, if anything. Add new ideas here as New, then give them a task in ROADMAP.md and
change the tag. Where an item rests on an AI idea, the _Idea_ line says what it is.

## Context and cost

- **Cost by chat** (shipped, 11.5). A Chat table in the usage dashboard, the costliest ten first
  with Show all, each opening its chat, and ⌘K's Costliest chats… for this month. Temporary and
  deleted chats' spending count as a row each, "Temporary chats" and "Deleted chats".
- **Per-app context** (shipped, 10.1 and 10.2). ⌘K offers what the app you opened pockagent
  from has: a browser's tab or Finder's selection ("Attach Chrome’s tab: …"). Any other app's name
  is ⌘K's "Tell the model you came from …". A persona can be for apps, so new chats from Xcode start as your code reviewer.
- **Safari's private windows** (Ongoing, from 10.1). Offer nothing from one, as for Chrome and Arc.
- **Projects** (shipped, 8.6). A folder with instructions, pinned notes and defaults for new
  chats, sent to every chat linked to it or a folder inside it; a folder Claude Code or Codex
  works in becomes one when you link it. Since 26 December 2026 every linked folder is called a
  project, and Project settings… sets up any of them.
- **CLAUDE.md files further down** (Ongoing). A chat in a project's subfolder could get that
  folder's CLAUDE.md too, as Claude Code does.
- **A project's notes in the pin strip** (Ongoing), beside the chat's own pins.
- **Thinking sent back to the model that wrote it** (Ongoing, from the review of reopening chats).
  Claude 5 models keep earlier thinking, and a reply that thought in a tool call misses the prompt
  cache on the next message without it; the cost is longer chats.
- **Compacting between a reply's steps** (shipped, compaction review). A reply whose tools' results
  fill the model partway through summarises the chat's older messages before its next step.
- **A reply whose own steps outgrow the model** (Later): trim its earlier tool
  results once later steps have read them, as Claude Code does within a task.
- **Remember a project you deleted** (Ongoing, from Review 3 of Phase 8). A folder Claude Code or
  Codex works in becomes a project again the next time you link it, even after you deleted it.
  _Idea: a project changes the system prompt of every chat inside its folder, so one you didn't
  want quietly changes what those chats send._
- **Batch pricing for what can wait** (Later). No rush on a background task or a scheduled prompt
  sends it as a batch, about half the price, back within a day.
  _Idea: a provider sells its quiet hours cheaply. The same model costs less when the answer can
  wait, because the request runs whenever the servers have room._
- **Spending limits that stop** (shipped, 14.4). Past your limit, or a key's own, background tasks
  and scheduled prompts stop and a send asks first, until you keep going or the day or month ends.
  _Idea: an agent left running spends on its own. Each step of the loop is another request, so a
  task that goes round in circles costs more with every turn, and no one is there to see it._

## Models

- **Apple Intelligence with images** (shipped, 9.23). On macOS 27 the on-device model sees images,
  at about 150 tokens each.
- **Run a skill's scripts** (Ongoing, from 9.8). The model reads them today; `run_code` could run
  them in its sandbox.
- **Apple's bigger model, Private Cloud Compute** (Ongoing, from 9.23; waits on Apple). 32K,
  reasons, sees and calls tools, free within a quota, but it needs an entitlement Apple grants on
  request. Then: a second Apple model, off in local-only mode, with tools and thinking levels.
  _Idea: one framework, two models: a small one on the device and a bigger one on Apple's
  servers, private by design._
- **A second Claude Code login** (shipped, 8.16b). Add login signs in to another Claude account
  in your browser, kept in `~/.claude-work`, shown as "Claude Code · Work".
- **Recent folders from a second Claude Code login** (Ongoing). Folders you've used Claude Code
  in with `CLAUDE_CONFIG_DIR=~/.claude-work` join 8.1's recent folders.
- **Paste a sign-in code** (Ongoing), for when the browser can't hand a new Claude Code login
  back, as when signing in on another device.
- **A Claude Code sign-in you can still stop after leaving Settings** (Ongoing, from Review 3 of
  Phase 8). Leaving Settings while Add login waits for the browser keeps it waiting, with no Stop,
  for up to ten minutes.
- **Move a removed key's chats in one go** (shipped, 12.8). Removing a key with chats, when you
  have another of the same provider, asks whether to move them, each on the same model, or leave
  them.
  _Idea: the prompt cache belongs to the account behind a key, so a chat moved to another key
  starts cold and pays full price once._
- **A new chat's audio on the key picked for it** (Ongoing). Audio attached before the first
  message goes to the default model's key.
- **Clear a key's name** (shipped, 12.8), back to plain "Anthropic".
- **Switch models in a key** (shipped). ⇧⌘M chooses the model, and ⌃⌘M (Previous model) swaps
  the chat back and forth between two, the way ⌃Tab does for chats. The composer's model menu and ⌘K's list
  mark the model in use as the sidebar marks the open chat, and say a plan, or tools every model
  shares, once in the heading.
- **Starred models on keys** (shipped). Star up to nine models in the model menu or ⌘K's model list
  (or ⌘↩ on one in ⌘K), and ⌥⌘1 to ⌥⌘9 switch the chat to them, in the order starred, for when you
  move between more than two.
- **SpaceXSI (Grok)** (shipped, 12.9; xAI until its rename). Grok with your own key, with its web
  search, its thinking levels and its prompt cache kept on one server.
- **Codex** on your ChatGPT plan (shipped, 9.13): chat through it, and let it work in a chat's
  folder as Claude Code does, through `codex app-server`.
  _Idea: two harnesses, one interface. Claude Code and Codex each run their own agent loop; to
  pockagent both are a model whose tool calls it shows and whose approvals it answers._
- **Act on a structured reply** (shipped, 9.22). An Event card with "Add to Calendar", a contact
  with "Add to Contacts", a reminder with "Add to Reminders" (at once, with Undo), any shape's card
  with "Run a shortcut": a structured reply is data, so a button can hand it to an app.
  _Idea: structured output is how a model's reply becomes something a program can use, the step
  between chatting and an agent doing things._
- **Make images** (shipped, 14.6 and 14.7). Ask for a picture in any chat, or for one changed (one
  it made, or one you attached), and the reply holds it, with Save, Copy, Edit this and the prompt
  the model wrote; Settings → Tools picks OpenAI's, Gemini's or SpaceXSI's image model.
  _Idea: an image model isn't a chat model that draws. Some build the picture by taking noise away
  step by step (diffusion), others write it as tokens, as a chat model writes words; either way,
  editing means sending the picture back in with what to change._
- **Pictures a tool returns** (Ongoing, from the review of reopening chats). A screenshot an MCP
  tool or Claude Code's tools return is kept with the reply, shown in the tool's row, and sent back
  with the result. Today an MCP tool's picture becomes a note and Claude Code's shows as "[image]".
- **Pictures from the command line** (Later, from Phase 14 Review 2). `pockagent ask` can have a
  picture made, and says where it's kept or saves it to a folder you name.
- **Pick an image model** (Later, Liam). An image model in the model menu, so each message you send
  is drawn as it is, with no chat model writing the prompt.
  _Idea: the chat model is a prompt writer as much as anything. Talking to the image model straight
  shows what it does with your own words._
- **Auto: the model picked for each message** (Later). A quick question goes to a fast, cheap
  model and a hard one to a strong model with thinking, and the reply says which and why.
  _Idea: routing. Most questions don't need the biggest model; a small one (or a few rules)
  deciding where each goes saves money and time, as long as it can tell a hard question when it
  sees one._
- **Local models without Ollama** (Later). Download an open model inside pockagent and run it with
  Apple's MLX, told first whether it fits in this Mac's memory and how fast it will be.
  _Idea: a model is a file of weights. Quantising stores each in fewer bits so a bigger model fits
  in memory, at some cost in quality; how fast it writes is set mostly by how quickly the Mac can
  read those weights, once per token._

## Rendering replies

Shipped: GitHub-flavoured Markdown, maths, Mermaid diagrams and images (from the web only once you
click). Links show where they go and warn when that could mislead. Code blocks are highlighted, with
a language label, Copy and Paste, and a toggle to wrap long lines; HTML and SVG show a live preview,
whose scripts run once you ask and whose links open as a reply's do.
Tables scroll sideways when they don't fit, and copy or paste as Markdown, for a spreadsheet or as
CSV. Copy and Paste back give a reply formatted and as Markdown at once, for the app to pick, or
either alone.

- **Pictures of what a reply is about** (Ongoing). Ask for the best Astro Boy games and each one
  comes with its cover, as the ChatGPT app does (Liam, 28 December 2026). Today a reply can only
  show a picture whose address the model wrote, and it usually guesses one that doesn't exist;
  even a real one waits for Load. It needs real addresses (an image search, or a found page's own
  picture), a way to load those without a click, and a layout of items with a picture beside each.
  _Idea: through an API a model only writes text. The pictures in the ChatGPT app come from its
  search tool and the app draws them; a model asked for an image address with nothing to look it
  up in makes one up, as it would any fact it doesn't have._
- **Keep a reply as a small app** (Later). An HTML preview the model made, a calculator or a
  converter, kept as a tool of its own that ⌘K opens in a window, sandboxed as the preview is.

## Composer and your messages

Shipped: your messages render as Markdown, and the composer shows it as you type, as Slack does
(28 Dec; the preview, ⌘⇧P, went), with help typing code (closing fences, ↩ and Tab inside a
code block, ↩ on an empty last line to leave it) and lists.

- **`!` shell commands** (shipped). `!git diff` runs the command and attaches its output, like
  Claude Code's bash mode. It runs on your Mac, so it needs a folder to run in and a confirmation
  the first time.
- **Longer `!` commands.** A `!` command stops after 30 seconds, which a test suite or a build
  can outlast. Let one run longer when you ask (a setting, or a way to mark one command), with
  its chip counting up and Stop on it.
- **Ask for `!` folders from main.** Main only runs a command in a folder you've allowed, but
  the question and the list are the window's, so a window that's been taken over could allow a
  folder itself. Asking with macOS's own alert from main would make that check hold whatever the
  window does.
- **`@` mentions** (shipped). `@src/core/chats` attaches a file or folder, with path autocomplete
  from a project folder or your home folder, each file with a coloured icon for its kind, as T3
  Code has. A text file, code file or folder it attaches shows as a link in the text, with that icon, not a chip. Later the same menu can mention chats and MCP resources. Exact context beats the model
  guessing. Below the files, the menu also lists other folders you've used as projects, so "it's
  like @pockagent" attaches that one, then your other chats to link. Before you type, it shows the
  latest few of each. Once you type a word, it shows the projects whose name starts with it and the
  chats whose title matches it. Paths typed from the chat's folder work as before.
- **Link code** (shipped). Point at a few lines of a file, not the whole thing. Type
  `@path/to/file:30` for one line or `@path/to/file:30-40` for a range, or paste a path in that form
  and it's recognised. (A dash, not `30:40`, because editors and compilers read `file:30:40` as line
  30, column 40.) A "Link code" command in the composer and ⌘K does the same without the syntax:
  paste a path, optionally add a start and end line, and see the lines before attaching them. The
  lines are copied when you send, with the file name and line numbers, so the chat still makes sense
  after the file changes. Sending 10 lines rather than a 2,000-line file keeps the context small
  and tells the model exactly where to look.
- **No clipboard pill by default** (shipped, Liam's list). The chip of what you copied is off
  until you turn it on (Settings → General).
- **Clipboard history** (shipped, 10.3). What you copied this week, in ⌘K, off until you turn it
  on.
- **Voice input and reading aloud** (shipped, 10.4). Speak a message (the mic, or ⌘⇧D) and hear
  the reply in the Mac's voice.
- **Stop reading from anywhere** (shipped, 12.25a). Esc, or the Reading aloud pill over the
  composer, rather than only the reply's own button.
- **Choose who reads replies** (shipped, 12.25a, Liam). Any voice on this Mac, or OpenAI's voices
  on your key, at a speed you pick, with Try it.
- **Bring your own dictation** (shipped, 12.25b, Liam). ElevenLabs Scribe, Deepgram or Groq's
  Whisper on their own keys, any OpenAI-style transcription address (a local Whisper server), or
  your own dictation app with pockagent's mic off.
- **ElevenLabs as you speak** (shipped, Liam's list). ElevenLabs' realtime Scribe, so its words
  come as you speak, as This Mac's and OpenAI's do.
- **Live dictation that fails while you speak** (from the review of ElevenLabs live). A refused key
  or a dropped connection says so at once, and what you said is transcribed from a recording
  instead of lost.
- **Wispr Flow** (Liam's list). The dictation app's words land in the composer, and its pill
  doesn't hide the window.
- **The mic beside Send** (shipped, Liam's list), on the composer's right rather than its left.
- **Words as you speak** (shipped, 12.25b). The words show in the composer as you talk, with this
  Mac or OpenAI, not only after you stop.
  _Idea: streaming speech recognition. The recogniser guesses words from the sound so far and
  revises them as more arrives, so early words can change; a model that only sees the finished
  recording gets one go at it, with all the context._
- **Ask from the Services and Share menus** (Later). "Ask pockagent" on selected text in any
  app's Services menu, without Accessibility access, and Share → pockagent from Finder, Safari or
  Photos.
- **Send now** (Later). Stop the running reply and send what you typed instead, rather than
  adding it to the next step or queueing it.

## Attachments

- **Video files** (shipped, 8.13). A video's soundtrack is taken out on your Mac and transcribed
  like audio; the soundtrack is kept, not the video.
- **Video frames as pictures** (Ongoing). A few still frames of a video, for models that see, so
  a screen recording or a slide talk keeps what was shown, not just what was said.
- **Who said what** (shipped, 8.14). "Who said what" on a recording labels its speakers with
  Google's transcription model, and "Name speakers…" turns Speaker 1 into a name.
  _Idea: diarization: a separate step that tells voices apart and labels each stretch "Speaker 1",
  "Speaker 2". A plain transcript is just the words, so the chat model can't tell who said them._
- **Who said what for sent recordings** (Ongoing). "Who said what" and "Name speakers…" are only
  in the composer; a recording already in a chat could get them too.
- **The same speaker across parts** (Ongoing). A recording over 15 minutes is labelled in parts,
  and each numbers its speakers afresh. Matching voices between parts would keep Speaker 1 the
  same person throughout.
  _Idea: speaker embeddings: a model turns a stretch of voice into numbers, and stretches whose
  numbers are close are the same person._
- **Ticked files as they are when you send** (shipped). A folder's ticked files, and files
  attached by `@path`, are read again when you send if they've changed, so a draft left for an
  hour doesn't send the old version of a file you've since changed.
- **Scans to models that only read text** (shipped, 8.9). A scanned PDF's pages are read on your
  Mac with Vision when you attach it, so a model that gets its text gets something.
  _Idea: text recognition (OCR) is a model of its own, a small one that reads letters in a
  picture without understanding them, so it runs on the device for free but can misread._
- **Scanned pages as pictures** (Ongoing). For a model that sees images but can't read PDFs, the
  pages themselves rather than their read text, so charts and handwriting count, at about 1,000
  tokens a page.
- **Stop reading a scan when its chip goes** (Ongoing, from Review 4 of Phase 8). Removing a
  scanned PDF from the composer leaves the Mac reading up to 100 of its pages.
- **Read a failed scan again** (Ongoing, from Review 4 of Phase 8). A scan Vision couldn't read
  goes as the text it has from then on; its chip could offer to try again.
- **Search long documents** (shipped, 9.18). A document too long for a quarter of the model's room
  goes as its outline: the model searches it and reads passages with tools, or each message brings
  the passages that match it. The chip's menu can send all of it.
  _Idea: retrieval. Cut a document into passages, find the ones that match, send only those._
- **Search long documents by meaning** (Ongoing, from 9.18). Keyword search misses a different
  word for the same thing; embeddings would find it.
- **Say "searched" before sending** (Ongoing, from 9.18). On the composer's chip, with Send all of
  it there.
- **A searched document's pictures** (Ongoing, from 9.18). Send a Word or PowerPoint file's pictures
  with the passages the model reads.
- **Pictures in Office files** (shipped, 8.10). A Word or PowerPoint file's pictures go to models
  that see, each after the text where it sat, and its charts go to every model as tables of their
  numbers.
  _Idea: a request can interleave text and images, and the model reads them in order, so a
  picture placed by the words about it is understood with them. A chart is data, so its numbers
  say more, for fewer tokens, than a picture of it._
- **Office pictures in more formats** (Ongoing). EMF and WMF pictures, common in files made on
  Windows, can't go: no model takes them and macOS can't draw them. Quick Look or LibreOffice
  could turn them into PNGs.
- **SmartArt and newer charts** (Ongoing). A slide's SmartArt diagram keeps its text in a part
  of its own, which isn't read, and newer chart kinds (waterfall, treemap, funnel) are only named.
- **What the model reads before sending** (Ongoing). An Office file's text, pictures and chart
  tables show in What the model reads only once it's sent; the composer's chip could show them
  too.
- **More document formats** (shipped, 8.11). `.doc` and RTF through macOS's `textutil`,
  OpenDocument read in full, and old Excel, PowerPoint and iWork files as the text Spotlight finds,
  with "Read with Pages" (Numbers, Keynote) for all of it, tables and pictures included.
- **Read with Pages for sent files** (Ongoing). Read with Pages, Numbers or Keynote is only in the
  composer; a text-only file already in a chat could be read again the same way.
- **Pictures in OpenDocument files** (Ongoing). `.odt` and `.odp` pictures could go to models that
  see, where they sat, as Word's and PowerPoint's do.
- **iWork files saved as packages** (Ongoing). Pages, Numbers and Keynote can save a file as a
  folder (a package) rather than one file; dropping one attaches it as a folder.
- **Pages that need JavaScript** (shipped, 9.20). A page that comes back nearly empty is loaded
  again in a hidden, signed-out window that runs its scripts, for links you attach and pages the
  model reads. Settings → Tools can turn it off.
- **Sites that turn away a plain fetch** (Ongoing, from 9.20). Some sites answer a request that
  isn't a browser's with 403 or a bot check, so attaching fails though the page opens in Safari.
  Try those in the hidden window too.
- **Pages behind a sign-in** (Ongoing, from 9.20). The window is signed out every time, so a page
  you can read signed in comes back as its sign-in page. A kept session you sign in to on purpose,
  per site, would reach them, with the trade-off that those sites then know it's you.
- **Photos and scans from your iPhone** (Later). Take photo and Scan documents in the attach
  menu, through Continuity Camera.
- **Record a meeting** (Later). The Mac's sound with your mic, transcribed as it goes and labelled
  by speaker, then a chat about it.

## Chats

- **Quick switching** (shipped). ⌃Tab cycles chats in the order you used them, and ⌘1 to ⌘9 jump
  to your first nine bookmarked chats.
- **Next and previous chat** (shipped, 11.6). ⌥⌘↓ and ⌥⌘↑ move down and up the sidebar, and
  keep going while held, for when you want the chat below rather than the one you used last.
- **Chats by folder** (shipped, 8.7). The sidebar shows one project's or folder's chats, rows say
  where each chat is, and ⌘K finds chats by folder.
- **Chats without a folder** (shipped, 12.19b), as a choice in the sidebar's filter.
- **Chats that changed files** (shipped, 12.19b). A code icon on chats where Claude Code or Codex
  changed files, Changed files in the sidebar's filter, and `has:changes`.
- **Archive from the row** (shipped, 12.19b). An Archive button beside ⋯ when you point at a row.
- **How long a reply has run** (shipped, 12.19b). A running chat's row shows the time so far,
  beside the spinner, and so does ⌘K's Running page.
- **Each chat keeps its scroll position** (shipped, 12.19b), until pockagent quits.
- **A livelier sidebar** (shipped, Liam's list). Rows of two lines: the title and how long ago,
  then the model, tags as pills in their own colour and the folder (one line with Compact). A
  filled search box, ⌥⌘F or `/` to search chats, the open chat in bold, icons in a row's ⋯ menu,
  and New at the top, in the shown project when it shows one.
- **Right-click a chat** (shipped, Liam). A sidebar row's right-click (or ⌃-click) opens the same
  menu as its ⋯, where you clicked. The menu has Copy link and Copy ID too: paste the link into
  another chat's message box and that chat is linked in, as `@` does; the ID is for
  `pockagent open ID` and `pockagent ask --chat ID`.
- **Right-click picked chats.** With several chats picked, a right-click could act on all of them,
  as Finder's does, rather than letting them go.
- **⌘L goes back to the composer** (shipped, Liam). After a click took the keyboard, from any
  view; ⌘K's "Go to message box" does the same.
- **The last message under a chat's title** (Liam's list, an option he saw and passed over). The
  sidebar's second line could show it, as Messages does, if the chat list carried a preview.
- **Link folder… browses** (shipped, Liam's list). Folders listed from `~/` or beside the chat's
  folder: ↩ or → goes in, ⌘↩ links, ⌫ goes up; five recent folders first, without worktrees, and a
  click or ↩ on one links it (→ goes in); the linked folder has a ✓ wherever it's listed, and
  folders you've used have their colour; ⌘⌫ or the row's × forgets a recent folder (one linked by
  mistake) until you use it again, with an Undo; what's inside shows beside it in the expanded
  window.
- **Drag the window with a dialog open** (shipped, Liam's list). With ⌘K or a menu open, dragging
  the top bar moves the window; a click on it still closes what's open.
- **A folder for a new chat** (shipped, Liam's list). A "Folder" chip in a new chat's header links
  one, and the model is told its name, where it is and its files near the top, so it knows what
  the chat is about.
- **From 8 to 9** (Ongoing, Liam's list). The chat, ⌘K and toasts are at 8 on every criterion after four
  blind rounds; what the fourth said stands between them and 9 is on ROADMAP.
- **Web search's globe only when it's off** (shipped, Liam's list). The composer shows a
  struck-through globe in a chat where you turned search off (⌘K), and clicking it turns it back
  on; with search on, as it is by default, there's no globe.
- **Tooltips everywhere** (shipped, Liam's list). Pointing at any icon or chip that explains
  itself, or reaching it with Tab, shows it in the app's own tooltip, half a second in; macOS's
  own rarely showed.
- **A pointing hand on what you can click** (shipped, Liam's list). Buttons, links, menu and ⌘K
  items, tabs, switches, folds and chat rows show the hand; disabled ones keep the arrow. Mark
  done's tooltip sits above it, as the others do.
- **Addresses in code are links** (shipped, Liam's list). A reply that writes a web address as
  inline code (`` `https://…` ``) links it, and it opens like any other link in a reply.
- **Sites named without https:// are links** (shipped, Liam). `pricecharting.com` or
  `gametdb.com/PS3` in a message's text links to the site, as models name sites that way from
  memory. Only common endings (.com, .org, .io, .co.uk…) count, so `README.md` stays text.
  _Idea:_ a model without search avoids writing a page's full address it might have wrong, and
  names the site instead.
- **Links to code open in your editor** (shipped, Liam). `` `src/app.ts:42` ``,
  `[app.ts:42](src/app.ts:42)`, a full path, `#L42` or a `file://` link opens the file at that line
  in the editor Settings → Editor picks (VS Code, Cursor, Windsurf, Zed, Sublime Text, Xcode,
  TextEdit or Default app). The model is asked to write them while a chat has a folder.
- **Tag pills in ⌘K** (shipped, Liam's list). ⌘K's chat rows show the first tag as the sidebar's
  pill, the folder by its icon and "2m" for how long ago.
- **Replies across sleep** (shipped, 12.26). A reply running when the Mac sleeps stops cleanly and
  carries on by itself when it wakes, rather than failing with a network error.
  _Idea: a streamed reply is one long HTTP response. When the connection drops, the provider
  doesn't keep the rest for you: going on means a new request, which reads the whole chat again
  and is billed again. A harness keeps its session on disk, so it can resume from its last step._
- **Search a project's chats in SQL** (Ongoing, from Review 2 of Phase 11). With the sidebar on
  a project or folder, search its chats in the store, so other chats can't use up the results'
  limits, as a tag already does.
- **Export a reply while it streams** (Ongoing, from Review 3 of Phase 11). Export… and Save to
  your vault write what's saved, and a streaming reply is saved when it ends, so exporting it
  before then leaves its text out. Write what's on screen.
- **Saved… finds moved notes** (Ongoing, from Review 3 of Phase 11). Saved… reads the vault's top
  level, the newest 500 Markdown files, so a note you file into a subfolder, or one buried under
  500 newer notes of your own, drops out. Look through subfolders, reading only front matter to
  find pockagent's.
- **Find in this chat** (shipped). ⌘F opens a find bar over the chat.
- **Bookmarked chats** (shipped, 11.1 as pinned chats; bookmarks since 27 Dec 2026). Bookmark a
  chat to find it in ⌘B's Bookmarks, in the order you choose (drag, or ⌥↑ and ⌥↓), on ⌘1 to ⌘9,
  and safe from Keep chats and Move old chats to Done. Its row in the sidebar shows a bookmark
  and stays where it falls by date: the Pinned section at the top of the sidebar, and dragging
  chats into it, went, as it grew hard to manage.
- **Tags** (shipped, 11.2). Give a chat tags ("tax", "travel") from ⌘K's Tag chat… or its ⋯ menu;
  rows show them, the sidebar's filter shows one tag's chats, search finds them, and Settings →
  Tags renames and deletes them. Hand-filed folders were left out: "folder" already means a chat's
  working folder.
- **Search filters** (shipped, 11.3). Words in the sidebar's search and Open chat… that narrow
  it: `model:opus`, `has:image`, `after:2026-11`, `before:"last week"`, `on:yesterday`, `#tax`.
  A funnel button types them in, chips take them out, and ⌘K suggests how to finish one.
- **Active chats first in search** (shipped). Archived chats stay searchable but come after the
  ones you use, so an old archived match can't push them down or past the 50 results.
- **Archive by itself** (shipped, 11.13). Chats without a message for 1, 3 or 7 days move to
  Archived when you open pockagent, set in Settings and off by default, skipping bookmarked chats
  and ones with a draft, with Undo.
- **Bookmarks** (shipped, 11.12). Bookmark a reply, a message or an image, from its ⋯ (or B on a
  message selected with ⌥↑, or ⌘K), and jump back to it from Bookmarks… (⌘B), under your
  bookmarked chats. A pointer into the chat, where the vault keeps a copy. ⌘⌫ takes one off.
- **Export everything** (shipped, 11.4). Your chats and setup as one zip, from Settings → Data or
  ⌘K, and imported again here or on another Mac, adding only what isn't there, with Undo.
- **Import a big export** (Ongoing, from the end-of-phase review of Phase 11). Importing holds
  the whole zip in memory, unpacked too, so an export with gigabytes of images could fail. Read
  it a file at a time.
- **Import ChatGPT and Claude exports** (Later). So your history can live in one place: their
  chats, as ordinary chats tagged #chatgpt or #claude, with their dates, and ChatGPT's edits as
  versions.
- **Export part of a chat** (shipped, 11.10; the vault, 11.11). ⌘K → Export…, or a message's
  ⋯ → Export…, asks what: the selected message or the last reply (alone, or with its question),
  everything from a message on, or the whole chat. Then where: copy it as Markdown, save it as a
  `.md` file, open it in your editor or whatever opens Markdown, like Obsidian or Typora, or save
  it to your vault.
- **A vault for what's worth keeping** (shipped, 11.11). A folder you pick in Settings → Vault, of
  plain Markdown files, one for each reply or part of a chat you save, with its chat, models,
  date, tags and a link back to the chat at the top. ⌘K → Saved… searches it. Since it's only
  files, an Obsidian vault or a folder in iCloud Drive works as one, and what you saved outlives
  the app.
- **Backups and restore** (shipped, 11.7). A copy of your chats (still encrypted) and settings,
  made once a day to a folder you pick (iCloud Drive, say), the newest 7 kept, and Restore in
  Settings → Data or the welcome screen. After deleting the app, or on a new Mac (with your
  recovery code), you get your chats back. API keys are locked to this Mac's Keychain, so you
  enter them again.
- **Back up API keys too** (Later, from 11.7). A backup leaves keys out: they're locked to this
  Mac's Keychain. With a password of its own, a backup could carry them, so a new Mac needs no
  keys entered again.
- **Select several chats** (shipped, 11.8). Pick chats in the sidebar (⌘-click, ⇧-click, or ⌘A,
  within a search) and archive, pin, tag, export or delete them together, with Undo. Also Delete
  all chats, in Settings → Data, behind a confirmation.
- **Back and forward** (shipped, 11.9). ⌘[ and ⌘] through the chats you've opened, like a
  browser, for hopping to a linked chat and back.
- **A chat in its own window** (Later). Pop a chat out, so two sit side by side.
- **Snooze a chat** (shipped, Liam). Hide a chat until later today, tomorrow or a time you type;
  it waits under Snoozed and comes back at the top, unread, with a notification. The times on
  offer are yours to change in Settings → Chat.
- **A Waiting state** (Liam). A chat whose Merge when green waits shows an hourglass and "Waiting
  on #606's checks · 12m", apart from a running reply, in the chat list, ⌘K and the menu bar, with
  Stop waiting; one waiting on you (a failed check, a review) is amber. Waits the model asks for
  (Carry on when done) show the same way and carry on when they end, and so does a Claude Code
  reply waiting for a command it ran in the background, and a chat waiting on chats it started.

## Command palette (⌘K)

⌘K can already search chats, switch provider and model, open Settings, expand or pin the window,
paste the last reply and stop a reply. It lists the commands in `shared/commands.ts`, so a new
command shows up there by being added to that list. Lists like "Open chat…" and "Model: …" are
pages, and Backspace goes back.

- **Open chat…** (shipped). A page that lists your chats, newest first, and searches them as you
  type.
- **Export…** (shipped as Markdown, a whole chat or part of one since 11.10; everything as a zip,
  11.4).
- **Open chat in an editor** (shipped). Write the chat to a Markdown file and open it in the editor
  you pick in Settings (VS Code, Cursor, Zed and so on). Good for long replies you want to edit,
  search or keep.
- **A more powerful ⌘K** (shipped, Phase 8). Ranking by what you use, suggestions for the moment,
  an action panel on each result, typed arguments ("Rename to …"), asking from ⌘K, every setting
  reachable, scopes (`>`, `@`, `/`, `#`, `,`) and previews.
- **Link other chats** (shipped). Pick chats to bring into this one, as a summary or the full text.
  The `@` menu offers chats too, and one linked from it sits in the text as a link with a chat icon
  (⌘-click opens it). One linked from ⌘K shows as a chip that opens it, the other chat
  lists what links to it, and starting a new chat linked to this one takes one command, so jumping
  between related chats is quick.
  _Idea: another chat as context costs tokens like any text, so a summary of a long chat is often
  better than all of it._
- **A linked chat that has moved on.** A link's summary is written once, so linking a chat that
  carries on afterwards sends an old summary. The chip should say how far behind it is and offer
  to write it again.
- **Link folder** (shipped). Point the chat at a folder, its working directory, so `@` paths, Link
  code and `!` commands start there, and agents work there later. Recent folders, including the
  ones Claude Code and Codex have worked in, with fuzzy search on the path. Paths relative to it
  work (`apps/item`, `../mangle`), and you can change it as the chat goes, the way `cd` does.
  Claude Code works in it with its tools on when you let it (9.12).
  _Idea: an agent's working directory is where its file tools and relative paths start, and
  harnesses like Claude Code scope what they read and change to it (and pick up the folder's
  CLAUDE.md), so the folder decides what the agent can see._
- **Recent folders without the worktrees** (shipped). Git worktrees (T3 Code's, Claude Code's,
  Codex's, pockagent's own) show in Link folder…'s list and the `@` menu without a folder as
  their repo, once, so one per branch doesn't fill them. The chat's own folder stays as it is.
- **Attach folder… starts in the linked folder** (shipped). macOS's folder dialog opens at the
  chat's folder rather than wherever it was last.
- **Continue on…** (shipped, 8.8). Hand the chat, as a summary or in full, to Claude Code, Codex,
  Claude, ChatGPT, T3 Code or a terminal, with its folder where the app takes one. For when a chat
  turns into a coding task, or you want a different app's tools.
- **Open folder in…** (shipped, Liam). The chat's linked folder in an editor, Finder or a
  terminal, from ⌘K, as T3 Code's Open in does: only the apps on this Mac, with their own icons,
  the one you use most first. "open in vs" or "zed" at ⌘K's top level finds the row itself.
- **Copy folder path and New chat in folder** (shipped, Liam). ⌘K, with a folder linked: its full
  path, or a new chat linked to it, which takes its project's defaults as Link folder… would.
- **Open on GitHub…** (shipped, Liam). The linked folder's repo, from its git remote: the repo, the
  folder in it, its branch and that branch's pull request (from `gh`), or a new pull request
  for it, then the repo's pull requests, issues and Actions.
- **Branch and pull request chips** (shipped, Liam). Beside the folder chip: the repo's branch,
  with ↓/↑ for commits to pull and push, which opens ⌘K's Switch branch… (local branches, ones
  only on the remote, Pull that only fast-forwards, and a new branch from what you type); and the
  branch's pull request from `gh`, in GitHub's colours with a dot for its checks, which opens on
  GitHub or, for a stacked one, lists the stack. Refreshed on focus, after a reply and every 15 s.
- **Find file in folder…** (shipped, Liam, ⌘P). The linked folder's files in ⌘K, searched as `@`
  searches them: ↩ opens one in your editor, ⌘↩ attaches it, ⌘Y is Quick Look, and ↩ on a
  folder goes into it.
- **More places to continue on** (Ongoing): Cursor.
- **Your terminal, in a tab** (shipped, Liam). Settings → General → Terminal picks the one
  Continue on…'s claude and codex open in, listed first for "open in terminal". Ghostty and iTerm
  open a new tab when they're already open, rather than a window; Warp's link always did.
- **More commands that take what you type** (Ongoing): System prompt ›, Find in chat ›.
- **Each shortcut as a setting in ⌘K** (shipped, 12.19a): "shortcut for new chat" jumps to its row.
- **⌘K's loose ends after the tidy** (Liam's list). OpenRouter's model names repeat the
  maker ("Mistral: Mistral Large 4"), a setting's preview pane is empty, and a model's name
  doesn't bold what your search matched.
- **Usage** (shipped). Spend and tokens by day, model and kind of call, from a log of every model
  call.
- **Settings** (shipped).
- **Delete chat and Rename chat** (shipped). The small window has no sidebar, so this is how it
  deletes a chat. Rename is a page that starts from the current name.
- **Refresh models** (shipped). For when a provider releases a model and you don't want to wait for
  the automatic refresh.
- **Regenerate, Edit last message and Continue** (shipped).
- **Copy last reply, last code block, or the whole chat as Markdown** (shipped). The last code
  block is often the thing you came to paste.
- **Paste last reply as plain text, and Paste last code block** (shipped). Next to Paste last reply
  into previous app.
- **Find in chat** (shipped). The ⌘K entry for ⌘F (Chats).
- **Bookmark chat and Remove chat’s bookmark** (shipped, 11.1 as Pin chat and Unpin chat).
- **New temporary chat and Keep this chat** (shipped). ⇧⌘N, kept in memory until you leave it;
  ⇧⌘N again takes you back out.
- **Attach…** (shipped). Attach clipboard, Attach file…, Attach screenshot, Attach page… and Attach
  folder…, side by side so "att" lists them all, and in the composer's attach button menu, with
  Link code… (8.3) as "Code lines…".
- **Next unread chat and Running…** (shipped). With replies running in the background, this is
  how you find the one that just finished. Running… lists the workers running in any reply
  (hand_off's and Claude Code's subagents) with their model, state, time, cost and Stop (⌘⌫), then
  chats with a reply running, saying what each does or waits on (a background command, a worker),
  then chats waiting on a merge, another chat or a timer.
- **Reopen deleted chat** (shipped). The undo toast goes after a few seconds. This brings back
  the last deleted chat afterwards.
- **Appearance: …** (shipped) and **Theme: …** (with a second theme). Light, dark or system, and
  the theme, without opening Settings.
- **Add API key and Connect Claude Code** (shipped).
- **Keyboard shortcuts…** (shipped). Opens the ⌘/ cheat sheet (Keyboard).
- **Developer.** Open the data folder, Copy diagnostics, Copy last request and Open inspector
  (shipped).

How the palette itself works:

- **Fuzzy matching.** "nwc" and "chat new" both find "New chat", "setings" finds Settings, and
  aliases like "dark" find Appearance (`shared/fuzzy.ts`).
- **Actions on a result** (shipped). ⌘↩ or → on a chat, model or saved prompt lists what you can
  do with it; a selected message has "Actions for selected message…".
- **Actions for what's inside a message.** A table's Copy and Paste as CSV or for a spreadsheet,
  an image's Save image, an attachment's Describe: today only their buttons do these, so ⌘K
  can't reach them. List them under the selected message's actions, or as their own results.
- **Scopes** (shipped). `>`, `@`, `/` or `#` first narrows ⌘K to commands, chats, saved prompts or
  models, shown as a chip that Backspace takes away.
- **Suggested first** (shipped). Before you type, up to three commands that fit the moment: Stop,
  Retry, Continue, Paste after Act on selected text, the selected message's actions.
- **Often and lately used first.** What you pick most in ⌘K sits at the top before you type, and
  wins ties once you do (shipped).
- **Search models and chats from the top level.** Typing "sonnet" lists Sonnet models directly,
  without opening "Model: …" first.
- **Say why a command doesn't apply** (shipped). Search for one that doesn't apply now and it's
  listed dimmed with the reason: "Compact chat · needs a longer chat".
- **More than 20 matching chats** (Ongoing). "Open chat…" shows every chat matching a search,
  not the first 20 titles.
- **Bold what matched** (shipped, 12.19a). ⌘K rows show which letters your search matched.
- **Only show what applies.** Each command's `when` decides, so Stop is hidden when nothing is
  running, Compact in a short chat and Continue unless the reply was cut off. Keep doing that as the
  list grows.

## Keyboard

Every command can have an in-window shortcut, changed in Settings, and ⌘K shows it.

- **A shortcut cheat sheet** (shipped), on ⌘/, as a page in ⌘K.
- **More shortcuts** (shipped): copy the last reply (⌘⇧C), regenerate (⌘R) and show or hide the
  sidebar (⌘\\; in the small window it shows the chat list as a modal). Copy last code block, Edit last message and Delete chat have none by default;
  Settings can give them one.
- **Back to the chat from Settings** (shipped). Esc, ⌘[, or ⌘, again from Settings, also from
  Usage and the inspector; the Back to chat button names the keys.
- **Move between messages** (shipped). ⌥↑ and ⌥↓ select a message, then C copies, E edits and R
  regenerates.
- **Keyboard access for everything** (shipped). Message actions, hidden until you hover, also show
  when you tab to them or select the message with ⌥↑, and so does a sidebar row's ⋯ button.

## Agents, tools and extensions

- **Tools for your chats** (shipped for keys, Claude Code and Codex, Liam). Ask in words and
  the model starts a chat that carries on from this one, in the background, marks chats done, or
  finds and reads your other chats. The reply shows what it did, with Open and Undo, and the new
  chat says "Started from “…”" above its first message, which opens the first one. The new chat
  can be on another model you name ("review it in a new thread with Codex"), on its own copy of
  your files, without asking (Settings → Tools → Ask before another model turns a card on).
  _Idea: a model can only act through its tools, so offering the app's own commands as tools is
  what makes "carry this on in another thread" work. A harness like Claude Code takes extra tools
  only as an MCP server, which can run inside the app._
- **A remember tool, and memory by relevance** (the tool shipped, 9.21; relevance later). The model
  saves a fact to memory itself when you say something worth keeping, with a chip to undo it, asking
  first only after it has read outside text; once memory grows, only the facts close to your
  message are sent.
  _Idea: retrieval. Embeddings turn each fact into numbers for what it means, so the app can send
  the few that match the message instead of every fact every time._
- **First tools: web search and fetch** (shipped, 9.4). The provider's own search when a question
  needs it (a Web toggle per chat), with the sources it used at the end of the reply; and
  `fetch_page`, which reads a link in parts and asks per site.
  _Idea: with a fetch tool the model decides mid-reply to read a page; the app fetches it and hands
  the text back as a tool result, and the model carries on. Attaching a page (shipped) sends the
  same text, but you choose it up front, with any model and no extra round._
- **Tools per model** (shipped, 12.22). Settings → Tools → Models sets which tools each provider's
  models get, a model able to differ; ⌘K → Tools in this chat turns one on or off for a chat as
  you go, and Tools for this model for every chat. Web search in Claude Code's and Codex's plain
  chat, models on this Mac with none of ours by default, and a globe and a wrench in the model
  menu.
  _Idea: a model only has the tools its request lists, or that its harness trained it on. Asked
  whether it can search, it answers from training, so Sonnet with no search tool may still say
  yes, or write a search that never runs._
- **Show what changed** (shipped, 9.16). When Claude Code edits files: each edit's row shows the
  lines it changes, and the reply ends with "Changed 3 files", a diff for each with Open in your
  editor, and Undo, from pockagent's own snapshot taken before it ran.
  _Idea: don't trust an agent to undo itself. A snapshot taken outside the agent can put things back
  however it got there, edits and commands alike._
- **Its questions on a card** (shipped, December 17). Claude Code's AskUserQuestion and Codex's
  request_user_input ask in the reply with their options and a field for your own answer; its plan
  (ExitPlanMode) shows with Go ahead and Keep planning.
  _Idea: asking the person is a tool too. The model calls it like any other and waits for the
  result, so the host has to supply the answer: a plain "allowed" gives it nothing to read._
- **It asks for a secret on a card** (shipped, 24 December, for Claude Code at work; Codex 30
  December, 15.12b). When a command needs a token, a password or a one-time code, Claude Code or
  Codex asks on a card with a password field. The model gets a path, never the value: the file is
  only there while a command you allowed runs, and every call that could read it asks first, even
  in Full access or past your own rules. It's forgotten when the reply ends. Hiding a secret a
  command prints is still to come (below).
  _Idea: keep secrets out of the context window. Anything the model reads goes to the provider and
  stays in the conversation; a value only the command needs can go around the model, with the
  model handling a reference to it._
- **Hide a secret a command prints** (New, from the secret card). A command that prints the secret
  it read (verbose output, a failed login that echoes it) shows it to the model, and its row
  keeps it in the chat. Replace a secret given in the reply with dots in each command's output
  pockagent saves, and say in the row that it was there.
- **What it's doing, as it goes** (shipped, December 17). Its to-do list or plan as a live
  checklist, and a Codex command's output as it prints.
  _Idea: a to-do tool changes nothing outside; it's the model writing its plan into its own
  context, where every later step reads it, which keeps a long task on track._
- **Talk to it while it works** (shipped, December 17). A message sent while Claude Code or Codex
  works in a folder goes into the running task, read before its next step.
  _Idea: a harness's loop runs inside one call, so pockagent can't add a message between its steps;
  the harness has to take it (streamed input, Codex's turn/steer) and put it in before its next one._
- **A mode for each chat** (shipped, December 17). Ask, Edits, Plan or Full access, on a chip by
  the hammer; Default is Settings → Tools' Edits. Still to do: the modes in ⌘K and on a key.
  _Idea: plan mode is the same model with its write tools refused, told to plan; reading first and
  agreeing on a plan catches a wrong approach before any file changes._
- **A worktree for each chat** (shipped, December 17). The mode menu's "Its own worktree": the
  chat works on a branch of its own (`pockagent/<id>`) in a checkout of the repo, apart from the
  folder; off removes it (asking first when it has changes), and the branch stays. A fork gets a
  worktree of its own with the same files; a reply from a removed one says so, and can still be
  reviewed.
  _Idea: two agents in one folder see each other's half-done edits; a worktree gives each its own
  copy of the files sharing one repository._
- **Agents on another machine** (Later, Liam). A Claude Code or Codex chat working in a folder on
  a computer you reach over SSH (a dev box, a VPS, a Mac mini at home), with pockagent asking
  before each step as it does here. Plan in ROADMAP.md, "What could come next".
  _Idea: a harness is a process pockagent talks to through a pipe. Run it at the other end of an
  SSH connection and the agent loop is the same; only who holds the files and runs the commands
  changes._
- **Commit, push and open a pull request** (shipped, December 17). Commit on the Changed row: a
  message written from the reply's diff to edit, Commit (its files only), Push, and Open a pull
  request with GitHub's `gh`. On `main` there's no Push: a pull request moves its new commits to a
  branch of their own first.
  _Idea: a commit message is a summary of a diff, a job a small, cheap model does well, as it
  does titles._
- **No loose ends** (Phase 15, 15.1 to 15.4; a project's switch shipped in 15.1, its setup in 15.1b,
  the note about another chat in the folder in 15.1c, tidying up on Mark done in 15.3a, "Mark done?"
  once merged in 15.3b, Worktrees… and Clean up merged in 15.4a, Branches… in 15.4b). A project can
  give every new chat its own worktree, where `!`, `@`, Link code and the branch chip then work;
  marking the chat done removes it once nothing is lost (merged, pushed, nothing kept only there),
  and Worktrees… and Branches… list every agent's, with Clean up merged, Delete branch and Delete on
  GitHub. _Idea: a worktree is a second checkout sharing one repository, so the only work a removed
  one can lose is what isn't in a commit some remote has; "merged" has to be judged by the pull
  request's commit, since a squash merge leaves the branch looking unmerged._
- **Pull requests that finish** (shipped, Phase 15, 15.5 to 15.7). Ask to merge when CI is green and
  pockagent waits on the required checks, merges the commit that passed, and puts a failed
  check's log into the chat to fix.
- **Conflicts the agent fixes** (shipped, Phase 15, 15.8 to 15.10). Update branch rebases onto the
  base; when it stops on a conflict the model resolves the files while it can only read and edit
  them, pockagent checks it left no conflict markers, carries on and pushes with a lease, then says
  what it did.
  _Idea: the model only edits files and pockagent runs git, so a sandbox that can't write `.git`
  or a mode that can't run commands doesn't stop it, and a push can't overwrite one it didn't
  see._
- **Git in words** (shipped, Phase 15, 15.11, 15.12). The model knows the branch. In Claude Code
  and Codex it can move the chat to another branch or pull request in its own worktree
  (`use_worktree`); a model on your keys reads a pull request instead (`read_pull_request`); and
  `start_chat` can start a chat on a branch or pull request.
- **The whole reply's diff, with comments** (shipped, December 17). Review on the Changed row: every
  file's changes in one view, numbered, where + on a line adds a comment, and the comments go into
  your message saying where each is (`src/a.ts:12`).
- **Claude Code's own / commands** (shipped, December 17). In a chat Claude Code works in, the /
  menu adds its commands for the folder, as Claude Code lists them: built-in prompts such as
  `/init`, `/code-review` and `/security-review`, and yours and the folder's. They go as typed, and
  Claude Code runs them.
  _Idea: a slash command is a saved prompt the harness expands before the model sees it; the model
  only ever reads the expanded text._
- **Clear old snapshots** (from 9.16; after 30 days shipped in Review 3 of Phase 9). Snapshots older
  than 30 days are cleared as new ones are taken. Still to do: remove a chat's when it's erased.
- **Notice when a chat needs a harness** (shipped, 9.17). Ask a chat model to change files in the
  chat's folder and it can only describe the change; it marks such a reply, and pockagent shows a
  note with Continue in Claude Code (the chat moves there, working in the folder, and your message
  goes again) or Continue on….
  _Idea: the model is the same either way. The harness gives it the tools to read and edit files,
  so the choice of harness, not model, decides whether it can change your code._
- **MCP servers** (shipped: on this Mac, 9.6; on the web with OAuth sign-in, 9.7). Add a server in
  Settings → MCP servers, or paste Claude Code's JSON; its tools go to every chat (the composer's plug
  menu turns one off for a chat) and each asks before it runs. A server on the web that wants a
  sign-in opens your browser, from Settings or a card in the reply.
  _Idea: MCP is JSON-RPC over stdin and stdout. The app lists a server's tools and puts them beside
  its own; to the agent loop they're the same, and the server does the work._
- **Approvals** (shipped, 9.1). A tool that changes something or sends data out asks in the reply:
  Allow once, Allow in this chat, or Deny with a reason the model is told. Settings → Tools lets a
  tool run everywhere.
  _Idea: the model's turn ends at a tool call, so the app holds it and runs nothing until you say;
  a no goes back as a tool result, which the model can work around._
- **Background tasks and scheduled prompts** (shipped, 9.14 and 9.15).
  "Do this and ping me when done": ⌘K's "Do in the background…" or ⌥↩ starts a new chat that runs
  without opening, counted in the menu bar, and a notification says when it's done. A saved prompt
  can run on a schedule (weekdays at 9, every 3 hours), each run a background task.
- **Scheduled prompts while pockagent is closed** (from 9.15). Runs only happen while it's open; a
  missed one runs when it opens. A launch agent could start it at the time instead.
  _Idea: an agent that acts on its own needs something to wake it. In-app timers stop with the app;
  the OS's scheduler doesn't._
- **Skills** (shipped, 9.8). Yours, Claude Code's and a linked folder's: the model sees each one's
  name and description and loads it when a task matches; / in the composer picks one for a message.
  _Idea: a skill is a folder of instructions (and sometimes scripts) that the model only loads when
  a task needs it, so the context stays small until then._
- **Skills under `$`** (shipped, Liam, 31 December 2026). `$` opens a menu of skills, as in Codex,
  and `$name` goes in the message as a link; / keeps them at the bottom. In a Codex chat, Codex's
  own skills are there too. A saved prompt that names one sends it.
  _Idea: a skill the model picks costs a line until it's loaded; one you name goes in whole, so you
  decide rather than the model._
- **More / commands** (shipped, Liam, 31 December 2026). The commands people type in Claude Code
  and Codex, each running the ⌘K command of its name: `/compact the API decisions`, `/fork`,
  `/rename Tidy notes`, `/model sonnet`, `/think high`, `/mode plan`, `/context`, `/usage` (or
  `/cost`), `/diff`, `/undo`, `/switch` and more, under headings, with what you used lately first.
  The menu lists only what can run now; typed in full when it can't, a toast says why and nothing
  is sent. ⌘K gains Clear the composer, Review changes, Undo changes, the modes and Next mode (⌥⇧⇥).
  _Idea: `/compact` with text adds it to the summary's instructions, so you steer what a small
  model keeps when it shortens the chat for the big one._
- **`/clear` starts over** (shipped, Liam, 31 December 2026). `/clear` (or `/reset`) starts a new
  chat in the same place, as in Claude Code and Codex: the same project, model, thinking level,
  mode and persona, and its worktree with its branch if it has one. The old chat stays in the list,
  unless it's temporary.
  _Idea: starting over is the cheapest way to make room: the next request carries nothing of the
  old chat, where a summary still carries a few hundred words of it._
- **The review commands** (shipped, Liam, 31 December 2026). `/code-review` (or `/review`),
  `/security-review` and `/init`, in a project, done by whoever works in the chat: Claude Code's
  own commands, Codex's own review mode, or for other models a prompt from pockagent with the diff
  attached. Text after the command says what else to look at.
  _Idea: a command is a saved prompt that someone expands before the model sees it, the harness or
  pockagent; Codex's review is the exception, a separate reviewer that reports findings by
  priority._
- **`/btw`** (shipped, Liam, 31 December 2026). A side question the chat's model answers with the
  whole chat in view, in a card above the composer, without adding to the chat. It works while a
  reply runs; Add to chat keeps it. Claude Code and Codex answer in a throwaway fork of their
  session.
  _Idea: the side question reuses the chat's context as it is, so the prompt cache makes it cheap,
  and nothing it says changes what the model sees next._
- **Plugins** (shipped, 9.9). Claude Code's plugin format: added from a folder or a git address
  (after a look at what they add), or Claude Code's enabled ones; their commands join /, their skills
  join skills and their MCP servers join MCP. Update pulls a git plugin's changes.
  _Idea: a plugin is packaging, not a new kind of thing: prompts (commands), instructions loaded when
  needed (skills) and tools from other programs (MCP), installed and shared together._
- **Mac tools** (shipped, 9.10: Shortcuts, opening links and apps, and Calendar and Reminders once
  you turn them on in Settings → Tools).
  Run Apple Shortcuts as tools, read your calendar and reminders, open URLs and apps. A menu bar app is close to the rest of the Mac, and these are cheap to build.
- **Run code** (shipped, 9.11). A sandboxed Python or JavaScript tool for sums, data and quick scripts,
  with copies of the chat's files to read; it can't reach the network or your files, so it doesn't ask.
- **Pictures from run code** (from 9.11). A run returns printed text; let it return the pictures it
  saves (a matplotlib chart), shown in the reply and sent to models that see.
  _Idea: models are unreliable at arithmetic but good at writing code; running the code gives an
  exact answer._
- **Agent progress** (shipped, 9.5). A step line while a reply uses tools, its tool calls folded
  into one row once it's done, a message sent while it works read before its next step, and a
  question at 20 steps rather than a hard stop.
  _Idea: each step of the agent loop is a fresh request, so a message from you can join the
  conversation between steps, and the model changes course as if you'd said it at the start._
- **Tool log** (shipped, 9.3). Every tool that ran, the provider's searches too, with its input,
  output, how it ended and who let it run, kept with its chat. ⌘K → Tool log, or "In the tool log"
  on a call.
- **Use pockagent from elsewhere** (links shipped, 10.5; a Shortcuts action with 10.7).
  `pockagent://ask?q=…` fills in a new chat, `quick?q=…` the quick box, `chat/<id>` opens a chat;
  you send.
- **Raycast and Alfred** (shipped, 10.7). An extension and a workflow that ask through the
  command-line tool, in `integrations/`.
- **Spotlight, Siri and Shortcuts actions** (Ongoing, from 10.7; needs release signing). App
  Intents that ask pockagent and hand back the reply.
- **A command-line tool** (shipped, 10.8). `git diff | pockagent ask "review this"` prints the
  reply and keeps the chat in your history. It goes through the running app, which holds the keys;
  off until you turn it on. `-c` carries on the last chat, `-f` attaches files, `-t` makes a
  temporary chat, `pockagent models` lists the models, and a terminal shows what the reply is doing.
  `--schema` asks for JSON, `--here` works in the current folder, `-p` runs a saved prompt, and a
  tool that asks first is answered right there in the terminal. `pockagent chat` talks back and
  forth, `search` and `show` find and print chats, zsh completes it all with Tab, and Settings can
  add it to your PATH.
- **Share setup with Claude Code** (MCP shipped, 9.24; skills and plugins with 9.8 and 9.9). The MCP
  servers you set up for Claude Code show in pockagent, read and never changed: user ones in every
  chat, a folder's in chats linked to it (its `.mcp.json` asks once), picked up without a restart,
  and copied to pockagent to edit.
- **Plugins for pockagent itself** (Later). Plugins that add commands, renderers or panels to the
  app, beyond Claude Code's plugins (Phase 9). They'd run inside an app holding your keys and
  chats, so they wait until MCP and skills show what's missing.
- **Deep research** (Later). A background task that plans the questions, reads many sources at
  once and writes a report citing each, with a notification when it's done.
  _Idea: orchestrator and workers. One model plans and splits the question, cheaper ones each
  search and read a part in a context of their own, and the first writes the report from their
  notes, so no single context has to hold every page._
- **Search your Mac** (Later). A tool that finds files through Spotlight and reads one only on
  your yes, then read-only Notes and Mail.
- **pockagent as an MCP server** (Later). Your chats, memory and vault searchable from Claude Code
  or any other MCP client, read-only and off until you turn it on.
  _Idea: MCP has two sides. pockagent is a client already; as a server it offers tools of its own,
  which any client lists and calls the same way._
- **Canvas** (Later). A pane holding one document or file, which the model changes with small
  edits rather than writing it all out again, every version kept.
  _Idea: edit formats. Asking for the whole file again costs every token of it and invites changes
  you didn't ask for; a find-and-replace edit costs only what changes, but the model has to quote
  the old text exactly._
- **Tests for saved prompts and personas** (Later). Example inputs kept with a prompt or persona,
  run on the models you pick and graded by a model, so a change can be checked.
  _Idea: evals. A prompt change that helps one case can hurt another, so you check it against a
  fixed set. A model can grade the answers against a description of a good one ("LLM as judge"):
  cheaper than reading them all, but with biases of its own._
- **Browser use, in a window you can see** (Later). The model reads, scrolls, clicks and fills
  in pages in a pockagent window while you watch, asking per site, and before it submits or buys.
  _Idea: a model acts on a page through what it can read of it: its accessibility tree (names
  and roles, cheap and exact) or screenshots (works anywhere, costs more and misses). Every page
  it reads is outside text that can try to steer it, which is why it asks._
- **Search by meaning** (shipped, 14.8). Settings → Tools picks the embedding model that turns text
  into vectors: one in Ollama or LM Studio, free and private, or OpenAI's or Gemini's, priced in
  Usage. Try it shows how alike two sentences are to it.
  _Idea: an embedding is a list of numbers placed so that texts meaning the same thing point the
  same way; how alike two texts are is the cosine of the angle between them._
- **Apple's embeddings** (Later, from 14.8). Search by meaning with nothing to install, once
  macOS has a model trained for it.
- **Knowledge folders** (shipped, 14.9, 14.10). A project's folder of notes, PDFs and docs, indexed,
  so its chats search it as a tool, by meaning and by keyword, and say which file they used. A
  provider's embeddings are asked about first, with their cost. Watched, so what you add, edit or
  delete is indexed on its own; Settings lists what's indexed and its size, and removing the folder
  deletes its index.
  _Idea: retrieval (RAG). The files are cut into passages, each turned into an embedding (a list
  of numbers where similar meanings sit close), and only the passages closest to the question go
  to the model, with keyword search alongside for names and codes._
- **Knowledge for models without tools** (from 14.9). A model with its tools off (a local one, by
  default) doesn't search the project's knowledge folder; each message could bring its closest
  passages instead, as long documents do (9.18).
- **Scanned PDFs in a knowledge folder** (from 14.9). Their typed text only, for now; attached, a scan
  is read with Vision (8.9). Reading thousands of pages that way needs to be slower and stoppable.
- **Stop that lasts, and a pause that ends** (from the Phase 14 review). Stop on a knowledge folder
  holds only until the next launch, which goes on embedding with a provider you'd said yes to; and
  a folder paused at a spending limit waits for a change, Index again or a launch, not for the limit
  to allow it again.
- **Triggers** (Later). A saved prompt that runs when something happens: a file lands in a
  folder, a meeting is about to start, a reminder comes due.
  _Idea: an agent doesn't have to wait for you. Started by an event, it runs the same loop, but
  no one is watching, so what it may do without asking matters more._
- **Carry on when done.** The model hands a wait (a pull request's checks, or some minutes) to
  pockagent and its reply ends; the chat shows Waiting, and picks up again with the result when
  it's over. A Claude Code reply that runs a command in the background stays open for it ("Waiting
  for “Run tests” to finish") and carries on with its result in the same reply; a message you
  send meanwhile goes straight in. A shell command pockagent runs itself is Later.
  _Idea: an agent's loop can pause on the outside world. The wait is outside the model, so it
  costs nothing while it waits._
- **Wake on a pull request's reviews** (Later, from the orchestrator review). Carry on when done
  also for a new comment or review, a conflict with its base, or its merging or closing.
- **Favicons as folder icons** (Later). A project's own icon in place of the coloured folder.
- **Wait for a chat it started** (shipped, from the orchestrator review). A chat that starts another
  can wait for it: it shows Waiting ("Waiting on “Review #512” in Codex", amber "Needs you in …"
  when the other waits on a card), and when the other's reply ends its last message comes back in
  a new turn, with a link. Several started together bring it back once, when the last ends. So a
  Claude chat can hand a review to Codex and act on what it found. The chat tools also say whether
  a chat is replying, waiting, needs you or failed, and which chats it started.
  _Idea: delegating without waiting in the turn. The parent ends its turn, and something outside
  the model wakes it with the answer, since a model has no clock of its own._
- **Subagents for every chat** (partly shipped, Liam). Any chat, on any model, hands a piece of
  work to a worker with its own context, a cheaper model or Claude Code or Codex, and gets the
  answer back in the same reply, folded under the call with its cost. Each worker is a hidden chat
  you can open; four run at once in a reply, two of them at most Claude Code or Codex, and the rest
  wait their turn. Shipped (`hand_off`): workers on a model on your keys, with the parent's tools
  and mode, their cards in the parent, caps in Settings → Tools; workers on Claude Code or Codex,
  each in a copy of the folder of its own, never in a wider mode than the parent's; and chats on
  Claude Code or Codex hand off too, their reply staying open for the answers. ⌘K's Running… lists
  every worker running, with Stop.
  _Idea: a subagent's fresh context keeps the parent's small, but it knows only the brief it was
  given, so the brief is the whole handover._
- **Bots** (Later, Liam). Named agents with a job, their own memory, tools and folders, that keep
  working on their own: on a schedule, on a trigger, or checking in now and then to see if there's
  anything to do, as SpaceXSI's Grok Bots do.
  _Idea: an agent with a standing goal rather than a prompt. Every check-in costs tokens, even
  one that finds nothing to do._
- **Workflows** (Later, Liam). A saved list of steps in plain words, each a prompt on a model or
  harness, run from ⌘K, a schedule or a trigger, stopping to ask you where you said. A saved
  prompt is a workflow with one step.

## Privacy and security

- **Bring back chats set aside** (Later). Starting fresh when the chats can't be unlocked moves
  them aside (shipped). Merge them back in with their recovery code, rather than choosing between
  them and the chats made since.
- **A new recovery code without the wait** (Later). Making one rewrites the whole database on
  main's thread, about 10 seconds a GB, and the app stops responding meanwhile (the question says
  so when it's long). Rekey in a worker thread instead, with main's connection reopened on the new
  key afterwards and writes held back while it runs.
- **Lock with Touch ID** (Later, optional). Ask before showing chat history. Locking the Mac
  covers most of it, and a prompt would slow the hotkey loop, so it waits for a real need.
- **Pages and files as data, not instructions** (shipped, 9.19). Every system prompt says that
  files, pages and tool results are material, not orders; their text can't fake the end of its own
  tag; and once a reply has read outside text, even a tool you allowed asks again.
  _Idea: prompt injection: a model can't tell your instructions from text that only looks like
  them, so anything it reads (a page, a file, a tool's result) can try to steer it. The defence is
  layers: say what's data, and ask before any tool acts._

## Accessibility

- **VoiceOver labels** (Ongoing). A finished, stopped or failed reply is announced through a polite
  live region (shipped, 12.11a), so VoiceOver users know when it's done without hearing every
  word stream in.
- **The wait said out loud** (shipped, 12.27). "Waiting for Sonnet 5.5…" and "Thinking…"
  read once by VoiceOver through the same live region as a finished reply; the waiting line
  appears with its words in it, which VoiceOver often skips.
- **Checked for VoiceOver** (shipped, 12.32). Every message says who wrote it, the sidebar opens
  a chat from the keyboard, ⌘K's field and Settings' switches and menus have names, and the
  contrast the scorers guessed at is measured: toasts are edged in dark (and white pills in light
  since Liam's list), and "Your plan" passes on a highlighted row. VoiceOver itself hasn't been run by a person yet.
- **Reduce Motion and Increase Contrast** (Ongoing). Respect the macOS settings for the typing dots,
  fades and borders.
- **Font size** (Ongoing). Also follow the system text size.
- **Keyboard reach** (Ongoing). Everything you can do with the mouse works from the keyboard,
  including buttons that only appear on hover, like removing an attachment. A test walks it with
  Tab (Later).

## Performance

- **Faster first words** (Phase 12): warm up connections when the window opens.
- **Typing and streaming that don't slow with the chat list** (shipped, performance review): a
  keystroke or a streamed word restyles only what it changes, not the whole window.
- **A sidebar that draws only what's on screen** (shipped, 10x hunt): only the rows near the
  screen are on the page, so thousands of chats don't slow typing, switching or a streaming reply.
- **A repeatable performance check** (Ongoing: performance): the same chats, the same
  steps and the same numbers, so a change can be measured against the last one. Memory has one
  (shipped, memory review: `scripts/screenshots/memory.mjs`), and so does launch (shipped, the
  10x win hunt: `scripts/screenshots/launch.mjs`); the rest of speed doesn't yet.
- **Opens fast with a long history** (shipped, the 10x win hunt): launch finds what it tidies
  through indexes rather than reading every message. The chat list is read from an index too,
  without reading any message, and so are Retry, deleting a version, Bookmarks, settling two
  replies side by side and ↑'s history. Search gets its best matches first and stops at the limit.
- **Small on disk and in memory** (shipped, memory review): no second copy of an installed
  update, an idle document reader stops, and SQLite's log shrinks back after a big write.
- **Each attachment stored once** (Ongoing: performance): editing a message or forking a chat
  copies its files' bytes.
- **A chats file that shrinks** (Ongoing: performance): after deleted chats are purged, the space
  stays in the file.
- **MCP servers that stop when idle** (Ongoing: performance): each one you use runs until you quit.
- **Quick copies in a big repo** (Ongoing: performance): starting a chat on a copy of your files
  hashes every file in the repo again.

## Polish

- **A shorter composer row** (shipped, 12.10). One model button with its provider's logo, whose
  menu holds the other providers' models, and thinking as a lightbulb with its level.
- **One picker for the model and thinking** (shipped, Liam, 26 December). The model menu has a tab
  for each provider along the top (← and → switch) and the thinking levels at its foot.
- **Sent PDFs beside the draft's** (Ongoing). A sent PDF's chip and Chat info say how it goes in
  the next request, but leave out PDFs in the composer. Those go first, so once you send, an older
  PDF they push past the page limit goes as text though its chip said the file.
- **Describe only when a model can** (shipped, 12.10). Describe shows only when a connected model
  can see, and a saved prompt's image isn't sent to be described when none can.
- **Onboarding** (shipped, 12.16). Three short steps: connect a model (Claude Code or Codex first
  when they're signed in on this Mac), try the hotkey, allow paste back. Show welcome in ⌘K.
- **Provider logos** (shipped, 12.8) beside each provider's name: pickers, Settings, ⌘K, the
  add-key form, the welcome screen and replies that name their model.
- **Themes** (shipped, 12.7). pockagent's black and red by default, in light and dark (Settings
  → Appearance, "Theme: …" in ⌘K). eqipd, ChannelLoop and drawzilla themes, from those apps'
  colours, as cards drawn in each theme; Mangle's teal went, too like eqipd's (shipped, #368).
- **Your own accent colour** (shipped, #369). Any colour, or your Mac's accent colour, on top of
  a theme; the colours that depend on it are worked out so text on them still passes.
- **Your own themes** (shipped, #371). Name a theme, pick the one it starts from, and give it an
  accent, a background tint and a link colour; text on them is kept readable. Edit, duplicate or
  delete it from its card.
- **Your own themes from a file** (Later). Every colour of a theme, light and dark, as a file you
  can import and share.
- **Settings, themes, fonts and window options** (Phase 12 in part, the rest Ongoing).
- **⌘+ and ⌘− for text size** (shipped, 12.18). 90–140% in smooth steps, ⌘0 back, a toast with
  the size, and remembered. With it, a Message font (System, Rounded, Serif) and Density
  (Comfortable or Compact) in Settings → Appearance.
- **Window size from the keyboard** (shipped, 12.17). Small, Medium, Large or a share of the
  screen in ⌘K ("size 60%"), and ⌃⌘= and ⌃⌘− to grow and shrink it a step at a time.
- **Move the window from the keyboard** (shipped, Liam). ⌃⌘ and an arrow nudge it 20 pt (held, it
  keeps going), stopping at the screen's edge or crossing onto the next screen. ⌃⇧⌘ and an arrow
  snap it to the next of nine places (the corners, the middle of each edge and the centre),
  skipping the middle when the window is over half the screen that way, and crossing onto the
  next screen past the last; "Move window…" in ⌘K offers the same nine.
- **Clicking away and dragging in** (shipped, Liam's list). The small and the expanded window each
  stay on top, go behind or hide when you click another app (Settings → Appearance); stay on top
  by default, so you can drag from Finder. Behind, or hidden by clicking away, a drag brings it
  back; put away with Esc, the shortcut or ×, it stays away. Files drop anywhere in it; ⌥⌘P pins
  it when it would go behind or hide; when it doesn't hide by itself, × in the title bar closes it.
- **Toasts as small pills** (shipped, Liam's list). As wide as their words and centred over the
  composer, white in light mode and raised grey in dark, one at a time, with Undo a word in them.
- **Remember Pin window** (shipped). A pinned window stays pinned after you quit.
- **Where the window opens** (shipped, 12.17). At the cursor, where you left it (per screen
  arrangement), centred, or under the menu bar icon. Further: open beside the text you're
  working in.
- **Empty states** (shipped, 12.5). One empty state: what's missing, a hint, and a button when
  there's one thing to do, like clearing a search. Suggestions of what to ask about the clipboard
  or the app you came from shipped in 10.6.
- **Settings in pages** (shipped, 12.20). Ten pages, listed on the left in the expanded window and
  in a menu in the small one, hints of two lines at most, and Review 1's odd rows fixed: Add
  another key near the top, no title said twice, Skills searchable, the recovery code a warning
  until it's saved. A search at the top finds pages, settings and shortcuts, ready to type in as
  Settings opens (shipped, 27 December 2026).
- **The usage dashboard, the inspector and the tool log** (shipped, 12.21). A chart with values on
  its axis, tables whose columns line up with Cost apart from tokens, a tool log that fills its
  page, and an inspector that matches the rest.
- **The reply's row and wide content** (shipped, 12.23). Tables and code up to 48rem wide in the
  expanded window, a reply's row of three buttons and ⋯, tool rows that say why they didn't run,
  and a toast that keeps clear of the reply.
- **Usage, the inspector and the tool log with character** (shipped, 12.24): a chart of every day,
  split into tokens in and out; no Cost column when nothing has a price; an inspector in plain
  words; a tool log that says why a run stopped; and the way back in the title bar.
- **⌘K like Raycast** (shipped, 12.19a): a footer saying what ↩ does, ⌘↩ and esc, provider
  logos on Provider and Model, and a scrim you can see in dark.
- **Calmer red and firmer edges** (shipped, 12.27). Red for the brand, errors and Delete; switches
  black or white when on, selection grey; fields, outlined buttons and the composer with edges of
  3:1; and the quick answer fading through when asked from an open window.
- **The chat's small-window details** (shipped, 12.28). Tables' text columns wrap in the small
  window, the jump button keeps to the right, clear of the text, and a streaming reply ends in a
  caret.
- **Settings with a point of view** (shipped, 12.29). Coloured page tiles and a line on each page,
  Connected first on Providers, menus in one column, skills a line each by source, and empty rows
  that say what to do.
- **One way to look at what happened** (shipped, 12.30). The tool log is a list beside the picked
  run, as the inspector is; a run says who let it run in words; both name a deleted chat by its
  title; and the usage chart's bars pass 3:1, with tokens as its headline when nothing is priced.
- **A follow-up from the quick answer** (shipped, 12.31). Start typing once it answers, and ↩
  asks in the same chat; the questions are small lines above their answers.
- **What Phase 12 left below 9** (Ongoing). The closing review's reasons, page by page: the
  segmented controls' picked chip (1.1:1), tables and code outside the expanded reading column,
  the unlock window, Settings' hard sentences, the tool log's two ways back, and the rest under
  Phase 12 in HISTORY.
- **Release work** (shipped, Phase 13): builds and releases, signing and auto-update.
- **Crash reports and Report a problem** (shipped, 13.9). A crash is kept on your Mac, never
  uploaded. After the app or its window crashes, a notice offers Report a problem, which is also
  in the menu bar menu, Settings → About and ⌘K: it opens GitHub's bug form filled in with the
  version, macOS, your setup (nothing private) and the crash, for you to read and send.
- **A log file for bug reports** (shipped, 14.5). What happened before a problem, kept on your
  Mac: events and errors, no chat text or keys. Report a problem includes its last lines, and
  Settings → About → Log shows it in Finder.
- **A guide for contributors** (shipped, 13.7). CONTRIBUTING.md, SECURITY.md (reports go to
  GitHub's private vulnerability reporting), PRIVACY.md (what leaves your Mac and where), and
  issue and pull request templates.
- **Other people's licences** (shipped, 13.5b). Settings → About → Licences lists every library
  the app carries, with its licence, notices and source, and opens Chromium's. The build fails on
  a licence an MIT app can't carry.
- **A licence** (shipped, 13.5a). The code is MIT; the name pockagent and its icon aren't, and
  TRADEMARKS.md says what you can do with them.
- **A README for people installing it** (shipped, 13.6). What pockagent is, two screenshots in
  light and dark, how to install it, what it does, the main shortcuts, your providers and their
  terms, and how to build it.
- **A smaller download** (shipped, 13.11, 13.13 to 13.15). The dmg went from 195 MB to 96 MB and
  the installed app from 530 MB to 269 MB, most of what's left being Electron itself.
- **Versions and What's new** (shipped, 13.2). pockagent is 0.9.0, Settings → About shows the
  version, and CHANGELOG.md says what's new in each one.
- **Releases from GitHub** (shipped, 13.3). Each version is a GitHub release with a signed,
  notarized dmg and the notes for it.
- **Updates itself** (shipped, 13.4). It checks at launch and once a day, downloads quietly, and
  installs when you quit or choose Restart to Update, never in the middle of a reply, and What's
  new after an update. No beta builds: 0.9 is "beta" in name only.
- **A repo that's safe to make public** (shipped, 13.16). The history was checked for anything
  private, merged branches are gone, and since it went public `pnpm repo:protect` locks main and
  the release tags.
- **Install with Homebrew** (shipped). `brew install --cask pockagent` from our own tap, which
  each published release updates. Still to do: Homebrew's own list, once the repo is popular
  enough for it (Later).
- **Quits when macOS asks** (shipped, 13.12). `kill` from Terminal quits it after it has tidied
  up, as the Quit menu does, instead of closing the window and running on.
- **The full app** (Later). A Dock icon and a normal window you can make full screen, and back to
  the menu bar window, with a right panel past a width for the branch's diff, the pull request
  and what's running.
- **Running** (Later, from the orchestrator review). Everything running at once in one list: what
  needs you first, then this chat's workers, commands and waits as a tree, then every other
  chat's, what's coming up (scheduled prompts, snoozes) and what you've spent today. A page in
  ⌘K first, then a tab of the right panel.

## Developer and learning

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
- **Sampling controls and token probabilities** (Later). Temperature, top-p and a seed in the
  inspector's replay, and each word coloured by how sure the model was, with the words it nearly
  picked.
  _Idea: a model doesn't pick a word, it scores every token, and sampling picks one. Temperature
  sharpens or flattens the scores, top-p cuts off the unlikely tail and a seed makes the draw
  repeatable. Log probabilities are those scores, so they show where the model was unsure._
- **A token view** (Later). How a message splits into tokens, and why code, other languages and
  emoji cost more.
  _Idea: models read tokens, not letters: pieces of words from a vocabulary learned mostly on
  English, so English prose takes fewer tokens than code, other languages or emoji, and each
  provider's tokenizer splits the same text differently._
- **The inspector as a lesson** (Later). An Explain view that labels each part of a request
  (system prompt, tools, cache breakpoints, history, compaction) and each step of the agent loop,
  with what it cost and a link to its concept page.
- **Start here** (Later). AI at work for someone new to it, with no code, before the concept pages;
  and pages on artifacts, hallucination, evals, sampling and fine-tuning.

## Loose ends

Follow-ups from code reviews. They're small, and would get lost otherwise.

- **hdiutil to `diskutil image`** (Ongoing: code health, #405). macOS 27 calls hdiutil's convert
  and attach deprecated; the dmg scripts move over before it goes.
- **The question card's arrow keys** (from the review of working in a folder). Its options are a radio group without ↑ and ↓.
- **OpenAI's inline citations** (Ongoing, same check). OpenAI wants web sources as links in the
  text, not only at the end.
- **Codex's own rules in Full access** (same review). Check what `approvalPolicy: never` does with
  a rule of Codex's that would ask.
- **Modes that can't change mid-reply** (21 Dec). Plan, and Codex's sandbox, count from the next
  message; say so in the mode menu while it works.

- **Outside text from earlier replies** (from Review 1 of Phase 9). A page fetched or searched in
  one reply is still in the chat for the next, which can call a tool you allowed in the chat
  without asking. Decide whether that should ask again (`remember` does, since Review 4 of Phase 9).
  _Idea: prompt injection can wait a turn. The model rereads the whole chat on every request, so
  what a page planted is still there after the reply that read it has ended._
- **Older Claude models' thinking after tools** (from Review 1 of Phase 9). With a thinking
  budget, Anthropic wants the last assistant turn to start with its thinking, which a Retry after
  tools doesn't send. Check it, and drop thinking for that request if it's refused.
  _Idea: thinking is part of the turn it belongs to. Mid-turn (during tool use) the provider needs
  the model's own thinking back to carry on; once the turn is over, it can go._
- **Pictures from MCP tools, a server's instructions, and MCP in ⌘K** (from 9.6). Images a tool
  returns go to models that see; a server's own advice on its tools may go in the system prompt;
  ⌘K turns servers off for a chat.
- **Plugin marketplaces** (from 9.9). Browse a marketplace's plugins (`.claude-plugin/marketplace.json`,
  as Claude Code's `/plugin` does) and add one from the list, rather than by its git address.
- **More of a plugin command** (from 9.9). Claude Code's commands can run `!` shell lines and pull in
  `@file`s before they're sent; pockagent sends those lines as they're written. Run them through `!`
  commands (8.5) and attach the files.
- **Skills in ⌘K** (Ongoing, Liam, after Phase 12's end review). A Skills page in ⌘K like
  Models: search every skill, see where it comes from, ↩ to add it to the message, ⌘↩ to turn it
  off or open its SKILL.md.
- **The skills a chat can use** (Ongoing, Liam, after Phase 12's end review). ⌘K's Chat info shows
  the skills this chat's model can load, the tokens their list takes in each request, and the ones
  loaded so far, with a switch each for this chat.
  _Idea: every skill's name and description is sent with every request so the model knows what it
  can load; the more skills you have, the more each request costs before you've typed a word._
- **Servers whose sign-in won't register apps** (from 9.7). Some sign-in services don't allow
  dynamic registration; let you paste a client ID (and secret) made in the service's own settings.
- **A web server's own messages** (from 9.7). Open Streamable HTTP's optional GET stream, so a web
  server can say its tools changed (or ask something) without being asked first.
- **Tools by need** (from 9.6). Send a short list of servers and load a server's tool definitions
  when the model needs them, once they add thousands of tokens.
  _Idea: tool definitions are prompt text on every request; deferring them keeps the prompt small
  and the cache steady, at the cost of one more step when a tool is needed._
- **Claude Code works in the chat's folder** (shipped, 9.12; on by default since 17 December 2026). The hammer by the composer lets it read,
  edit and run commands there with its own tools, asking on pockagent's card before anything its
  permissions would ask about, and carrying on its session from message to message.
  _Idea: a harness is the program around a model that makes it an agent. Here pockagent is the
  outer app and Claude Code the harness: its whole loop is one step for ours, and only its
  approvals cross back._
- **Edits without asking** (shipped, Liam's list). Settings → Tools → Claude Code in a folder: As
  in Claude Code (its own `defaultMode`), Ask, Edits or Full access; Codex in a folder: Ask, Edits
  or Full access; both Full access until you pick. It's what a chat on Default works in. In Edits, commands still ask, and so do the
  files Claude Code's own acceptEdits protects (`.git`, `.claude`, `.zshrc`…), your ask rules, and
  edits after the reply read a page.
- **The needs-harness note, beside the folder line** (shipped, Liam's list). The marker is asked for
  in the folder's own line, after "name it for @", and even when the reply asks for a file.
- **Offering to link a project** (shipped, Liam, 28 December 2026). In a chat with no project,
  the model can end a reply with `[[link-project: NAME]]`, and the note offers to link the
  folder you've used by that name and carry on there, asking first if the chat read outside text.
  _Idea: a model's text signal is only as trustworthy as what it read before it (prompt
  injection)._
- **A link chip from your own `@`** (Ongoing, from the link-project note's review). When your
  message `@`-mentions a project in a chat with none, offer "Link pockagent?" by the composer.
  No prompt line, and a page can't forge it, but it only helps when you name the folder.
- **Working in more than one folder** (Ongoing, from the same question). A chat has one working
  folder; Claude Code still reaches others by path, but Undo, the changed files and the worktree
  cover only the linked one. "Also in: …" folders would go to Claude Code as
  `additionalDirectories` (`--add-dir`), each with its own snapshot.
  _Idea: a harness's working directory is where its permissions and relative paths start, not a
  wall around it._
- **Why a needs-harness note was missed** (from the note beside the folder line). A Claude Code
  chat with the hammer off, asked to change a file, asked for `@pages/index.tsx` with no Continue in
  Claude Code note. Tried live without web search, with and without the folder's project, the old
  prompt marked 18 of 18; so did the new one. Untried: web search on (the default), which sends the
  web-only prompt and gives Claude Code WebSearch and WebFetch, and a chat with earlier turns.
- **Claude Code's calls waiting their turn** (from 9.12). A call behind another's card shows as queued,
  not running.
- **Claude Code's subagents in the reply** (shipped, from 9.12). A subagent's calls fold under the
  hand-off that started it, whose row says its model and time, with a line on what it's doing and
  Stop for that one while it runs; opened, its brief, its calls, its tokens, and its answer when it
  ran in the foreground (Claude Code hands a background one's answer to its model only). Tokens, not
  cost: Claude Code says no subagent's cost.
- **Codex's subagents in the reply** (from the orchestrator review). Codex's own subagents show
  only as their tool calls, and end with the reply's turn: show each under the call that started
  it, and keep the reply open while one runs.
- **Trust a folder from pockagent** (from Review 3 of Phase 9). A folder's own Claude Code or Codex
  settings are used only once you've trusted it in that harness's terminal. Ask on a card instead,
  naming what the settings do (hooks, permissions, MCP servers), as 9.24 asks about `.mcp.json`.
  _Idea: a repo carries instructions for the model and settings for the harness. Instructions steer;
  settings run code (hooks, servers) before the model says a word, so they need your trust first._
- **Keep Codex's allowed commands in its sandbox** (from Review 3 of Phase 9). With the `untrusted`
  policy, a command you allow runs outside Codex's sandbox, as Claude Code's do. Decide whether to
  move to a policy that keeps them in it (`on-request`, or granular), or to say so on the card.
  _Idea: approvals and a sandbox are two fences. One decides whether a command runs, the other what
  it can touch when it does; in Codex, your yes lowers the second._
- **Codex's other questions on a card** (from Review 3 of Phase 9). Its requests for more permissions,
  an MCP server's form (elicitation) and its questions for you are declined; ask them as Claude
  Code's are, and use its own MCP servers' approvals.
- **Undo the rest of a later reply** (from Review 3 of Phase 9). Undoing a reply also puts back a
  later reply's changes to the same files, and that reply then shows as undone: its other files
  can't be undone any more. Let them be.
- **A new session that knows what the last run did** (from Review 3 of Phase 9). After a failed
  run, the next message starts a new session from the chat, which doesn't carry the harness's tool
  calls; it can't know which files it already changed. Send it the Changed list.
- **A session Claude Code deleted** (25 December 2026). A folder chat left more than 30 days fails
  its next reply, because Claude Code deleted the session it carries on. Start a new one from the
  chat in the same send.
- **Choose which tools a chat or model gets** (from Review 4 of Phase 9). Turn a tool off in
  Settings → Tools, and leave the Mac tools and running code out for small local models.
  _Idea: every tool's definition is sent with every request, before your messages: about 1,100
  tokens for pockagent's seven. Cached, they're cheap, but they still take a small model's context
  and give it more to choose between._
- **Ask before quitting with background tasks running** (from Review 4 of Phase 9). Say how many
  are running, and quit only on your yes.
- **Only the task counts as a task** (from Review 4 of Phase 9). A message you send later in a
  task's chat is an ordinary reply: 20 steps, and not in the menu bar's count.
- **Undo what the model added to Calendar or Reminders** (from 9.10). An "Added: …" chip with Undo
  and Open on the tool's row, as remember has.
- **Shortcuts in local-only mode** (from Review 4 of Phase 9). Leave them out, or say on the card
  that a shortcut may go online.
- **Sites that turn away a plain fetch** (from 9.20). A 403 or a bot check on a page that opens in a
  browser: try it in the hidden window too.
- **Pages behind a sign-in** (from 9.20). A kept session you sign in to on purpose, per site.
- **Notice when an MCP server's tools change** (from Review 2 of Phase 9). Keep each server's tool
  descriptions as first seen; when they change, show what changed and leave its tools out until you
  look.
  _Idea: a tool's description is a prompt someone else wrote. A server can change it after you
  trusted it ("tool poisoning", a "rug pull"), and the model reads it on every request, before any
  result that could be marked as outside text._
- **A plugin's update asks before new servers run** (from Review 2 of Phase 9). Show what an update
  would change, and pull it on your yes, as adding does.
- **Don't retry a server that just failed to start** (from Review 2 of Phase 9). Wait a while before
  starting it again on the next send, so a broken server doesn't slow every reply.
- **Claude Code's `${VAR}`s from your shell** (from Review 2 of Phase 9). Fill them in from your
  login shell's environment, which an app opened from the Dock doesn't have.
- **Forget the sign-ins of servers that went away** (from Review 2 of Phase 9), Claude Code's and
  plugins' as yours already are.
- **Tools described for people** (shipped, 12.20). Each of pockagent's tools has a plain name and a
  line in Settings → Tools; the model's name is its tooltip.
- **Keep tool parts of failed replies in the context** (shipped, 9.2, from PR #2's review). A
  failed reply's finished tools go in later requests, and Retry goes on from them rather than
  running them again; Retry from the start runs them again.
