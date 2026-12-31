# Context

Models remember nothing between requests: their weights are fixed, and the only thing a request
gives them is its own text (see [how a model works](how-a-model-works.md)). Each call starts from
zero, so to continue a chat you
send the whole thing again: the system prompt, every earlier message, and the new one. That bundle
is the **context**.

This has consequences:

- Long chats get slower and more expensive with every turn, because each turn resends everything.
- Editing an earlier message is easy. You change what you send next time, and the model never
  knows it was different.
- Anything the model should know has to be in the context. "Memory" features in chat apps are just
  text that gets added to the context for you.

## How pockagent builds it

`core/ai/context/build-context.ts` turns saved messages into the request:

- Your custom instructions, or the chat's own system prompt, become the **system prompt**
  (`instructions` in the AI SDK). While a chat has no tools, which is every chat for now, the
  system prompt starts with a note saying so (`no-tools.md`, see [prompts](prompts.md)).
- Your messages become `user` messages. Text attachments are pasted in, wrapped in
  `<file name="...">` tags, a folder as its file tree in `<folder name="...">` tags (below), and
  audio as its transcript (see [transcription](transcription.md)), and a page from a link as its
  article in `<page url="..." title="...">` tags (below).
  Images go as image files, which vision models can read, or as a line naming them for a model
  that can't (below). PDFs go as files or as their text (below).
- Replies become `assistant` messages. A reply that used tools becomes several messages, because
  models expect tool use as a back-and-forth (see [Tools](tools.md)).
- Thinking from earlier turns is left out. Providers don't need it once the turn is over, and it
  would cost tokens on every request.
- Failed replies are left out, even if some text arrived before the error, so the model never
  sees half an answer as something it said. Empty replies are left out too. Replies you stopped
  stay in: you saw them and carried on.
- Your **memory**, facts kept across chats, goes in the system prompt after your instructions,
  unless the chat leaves it out (see [memory](memory.md)).
- The chat's **project**, when its folder is in one (8.6), goes in the system prompt after your
  instructions: a line saying what it is (`project.md`), then one `<project name="...">` block
  with its instructions, its notes as `<pinned>` tags, and its folder's CLAUDE.md and AGENTS.md
  when it sends them (below).
- The chat's **folder**, when it's linked to one, goes in the system prompt after the project: a
  line saying what it is (`folder.md`), then one `<folder name="..." path="...">` block with its
  files near the top as a tree (below). When the chat's model can't change the files there, the
  line goes on to ask it to mark a reply that needed to (`needs-harness.md`, see
  [harnesses](harnesses.md#noticing-a-chat-needs-one-917)); then a folder that can't be read
  still goes, without its files, so the request isn't lost. A chat with **no** folder gets one
  line there instead, until it's been offered once: to mark a reply where you clearly want to
  work on a folder, so the app can offer to link it (`link-project.md`, see
  [harnesses](harnesses.md#noticing-a-chat-wants-a-project)).
- What's **pinned** to the chat goes in the system prompt, after your instructions: a line saying
  what these are (`pinned.md`), then each pin in `<pinned name="...">` tags (below).
- Once a chat has been compacted, the latest summary stands in for every message before it, and
  goes in the system prompt (see [compaction](compaction.md)).
- Only the branch on screen is sent: an edit or a regenerated reply starts a branch, and the
  others stay saved but unseen (see [messages and parts](messages-and-parts.md#storage)).

So the system prompt is, in order: the no-tools note, your instructions, the project, the
folder, memory, pins, then the summary. What changes least goes first, for the [prompt cache](prompt-caching.md). A quick answer
adds its note at the very end, for that one reply.

`build-context.test.ts` shows the exact shapes. `estimateTokens` measures roughly how big the
result is; see [tokens and cost](tokens-and-cost.md#estimating).

## Pinned context

A long chat loses its start: compaction replaces old messages with a summary, and a summary keeps
the gist, not the exact spec you pasted or the plan the model wrote. Pinning keeps a piece of text
in front of the model on every turn. You pin a note, or a copy of a message's text, and it shows as
a chip above the composer.

Where it goes is the interesting part. The conversation is the part compaction rewrites, so pins
go in the system prompt instead, which compaction never touches. They sit after your instructions
and before the summary: pins change less often than the summary does, and the
[prompt cache](prompt-caching.md) only reads a request's start up to the first thing that
changed. Editing a pin changes the system prompt, so the next request writes the chat to the cache
again, the same as changing the system prompt does.

A pin is a copy. Editing it leaves the message it came from alone, so the history stays as it was
sent. It also costs its tokens on every request, which is why the chips only show when something
is pinned, and each one's hover says roughly how many tokens it adds (`shared/pins.ts`).

## What a model can't take

Models differ in what they accept, and a provider refuses the whole request for one thing its
model can't take. An image sent to a text-only model is a 400 error, not a reply that ignores the
image. So pockagent checks before sending (`shared/capabilities.ts`), using what models.dev, or the
provider's own model list, says each model takes (`ModelInfo.capabilities`, see
[models and providers](models-and-providers.md)).

- **Images.** For a model that can't see, buildContext sends `[photo.png: an image this model
can't see]` in each image's place. Not just the new one: every request resends the whole chat,
  so one image early in a chat would otherwise break every message after switching to a
  text-only model. Missing capabilities mean unknown, and unknown is treated as "can see": a
  wrong guess there fails loudly, while treating it as blind would quietly hide images from
  models that read them.

  A line naming the image tells the model almost nothing. When you ask, a model that can see
  describes it once (`core/ai/context/describe-image.ts`): what it shows, any text in it word for
  word, and the numbers in a chart. The description is saved with the image, the way audio
  keeps its transcript, and goes as `<image name="photo.png">…</image>` in the image's place, to
  models that can't see only. It's the same move as transcription: turn an input the model can't
  take into text it can. It costs one call, to a small model that sees (the cheapest that does,
  when the models you use can't), so in a chat it's never automatic. A saved prompt's image is
  the exception: it's described when you add it, once, since it goes with every run and any
  model might run it.
  What it loses is what a description leaves out: the model can't look again for something it
  didn't mention.

- **Size.** A smaller window isn't refused up front, since compaction can summarise the chat to
  fit. The model lists just say so before you switch.
- **Pins.** They're the exception to "compaction makes it fit": they live in the system prompt,
  which compaction never touches. If the system prompt alone is bigger than the window, nothing
  can fit, so the composer refuses to send.

## PDFs

A PDF can reach a model in two ways, and they cost very different amounts.

**As the file.** Claude and most GPT models read a PDF themselves. The provider turns each page
into its text _and_ an image of the page, so the model sees charts, tables laid out as tables,
handwriting and scans. Anthropic puts that at 1,500 to 3,000 tokens a page. There's a limit of
100 pages in one request (600 on Anthropic's 1M-context models, which we don't count on).

**As its text.** Main reads the text out of the PDF itself (`core/ai/context/pdf.ts`, with
`unpdf`, a build of Mozilla's PDF.js) and sends it inlined like a text file, each page marked
`[Page 3]` so the model can say where something is. That's a few hundred tokens a page, but
pictures are gone, and a scan has no text at all: it's only pictures of pages.

**Scans are read on your Mac** (8.9, `core/ai/context/scans.ts`). A page with almost no text of
its own (under 20 letters, so a page number doesn't count) is drawn as a picture and given to
macOS's **text recognition** (Vision), a small model of its own that turns pixels of letters into
text, on the device, free, and in local-only mode too. It's a different kind of model from the
ones you chat with: it only finds and reads the letters, without understanding them, so it can
misread a smudge, and charts and photos give nothing. Its text goes in with the typed pages',
marked `[Page 3, read from a scan]` so the model knows it may have mistakes. Up to 100 scanned
pages are read, starting when you attach the PDF, and saved with the message; a scan sent before
8.9 is read the first time a reply sends its text. When nothing is found, the model is told so
(`[report.pdf has no text to read; it may be a scan]`), rather than getting an empty file it
might guess about.

pockagent sends the file when it can, the way Claude.ai does (`shared/pdf.ts`):

- To a model that reads PDFs: models.dev lists PDF input for it, or its provider takes PDFs and
  the model reads images (models.dev leaves PDF input off some GPT models that take it).
  `ProviderRegistry` works that out into one `capabilities.pdf` flag.
- Up to 100 pages a request, newest PDFs first, and no more than fit in half the model's room
  (`pdfPageLimit`). Older ones, and any PDF past the limit, go as text. A 200K Claude model has
  about 136K of room once its longest reply is set aside, so it gets 27 pages as files.
- Not one you switched to "Send as text" on its chip in the composer, or later on its chip in the
  chat or in Chat info. Every request in a chat sends its PDFs again, so for a long chat about a
  long PDF, the text can save a lot.

Why half the room: at 2,500 tokens a page, 100 pages is 250K tokens, more than a 200K model can
take. Even 50 pages fill 90% of its room, where [compaction](compaction.md) starts, so every
message would summarise the chat, and the PDF with it once it's older than your latest message.
Sent as text, the same PDF is a tenth of the size and stays. The other half is for the chat.

Switching a PDF already in the chat changes an earlier message, so the next request differs from
the last one from that message on. The [prompt cache](prompt-caching.md) matches a request from its
start, so that reply reads the cache up to the PDF and writes the rest again; replies after it read
it as before. The limit is shared too: with a newer PDF as text, an older one that went as text
can fit as the file in its place, which saves nothing. `textSwitch` (`shared/pdf.ts`) works out the
saving across the chat, so pockagent can say so.

The text is read once, when you send the message, and saved with the PDF, so switching the chat to
a model that can't read PDFs, or a PDF to its text, doesn't read it again. The estimate counts a PDF sent as a file at
2,500 tokens a page: `buildContext` notes its pages on the file part (under a `pockagent` key in
`providerOptions`, which providers ignore), since the file itself doesn't say.

A document too long for that, past a quarter of the model's room as text, isn't sent whole at
all (9.18): it goes as its outline, and the model searches it with tools, or each message brings the
passages that match it. ChatGPT does the same past about 110K tokens. See
[retrieval](retrieval.md).

## Office files

Word, Excel and PowerPoint files are zips of XML, and no model reads them directly. pockagent turns
them into text on your Mac when you attach them (`core/ai/context/office.ts`), in a shape models
read well: Word as Markdown (headings, lists, tables), each Excel sheet as CSV, each slide's text
and notes. CSV costs fewer tokens than a Markdown table for the same cells, since there's no
padding or `|` between them.

**Charts go as their numbers** (8.10, `office-charts.ts`). A chart in Word or PowerPoint isn't a
picture: it's XML with each series' values saved in it, and the app draws it. So pockagent sends
what the chart is made of, a line naming it and a table, a row per category and a column per
series:

```
[Chart, slide 2: Revenue by quarter, a column chart]
|  | 2023 | 2024 |
| --- | --- | --- |
| Q1 | 10.5 | 11 |
```

Every model can read that, it's a few dozen tokens, and it says exactly what a picture of the
chart only shows. Excel's charts are left as they are: they only redraw cells its CSV sends anyway.

**Pictures go to models that see, where they sat** (8.10, `office-pictures.ts`). Reading the file
notes where each picture was in the text (after the paragraph it's in, or among a slide's
shapes), with its alt text, leaving out bullets and icons (under 64 pixels each way), repeats (a
logo on every slide) and the slide's background. Sending it, `buildContext` cuts the file's text
at each picture and puts the picture there, so the model reads slide 3's title, then a line
naming the picture, then the picture, then slide 4:

```
<file name="deck.pptx">
## Slide 3
Q3 review

[Picture 2, slide 3: The new office]
  (the picture)
## Slide 4 …
</file>
```

A request can mix text and images in any order, and the model reads it in order, so a picture
next to the words about it is understood with them, the way it would be on the page. The line
gives it a name to refer to ("Picture 2 shows…"), and says why when the picture isn't there: a
model that can't see, a file you sent without its pictures, past the caps (20 a file, 50 from
files a request, newest files first), or a format no model takes, like EMF. Each picture costs
about 1,600 tokens, again with every message, which is why the caps exist.

The pictures aren't saved separately. They come out of the original file, kept with the message,
when a reply first sends them (in the worker), and pockagent's helper shrinks the big ones to
1,568 pixels on their longest side, as attached images are, and turns TIFF and BMP into PNG or
JPEG. They're kept in memory by attachment, so later replies send the same bytes: the
[prompt cache](prompt-caching.md) only matches a request that's identical from its start, and a
picture shrunk slightly differently would miss it. A file sent before 8.10 is read again the first
time a reply sends it, so it gets its pictures and charts too.

Two things in the XML catch out a simple reader. Newer content, like a text box, is saved twice:
as it is, and again under `mc:Fallback` for older apps, so the fallback is skipped. And a zip
says how big each file is when unpacked, but nothing makes it tell the truth: a "zip bomb" claims
a few bytes and unpacks to gigabytes. So the reader unpacks a slice at a time and counts what
actually comes out, stopping at 64 MB.

Reading a big spreadsheet takes most of a second of solid work, so it happens in a worker thread
(`core/ai/context/document-reader.ts`): in main, where the app's own work happens, it would hold up
everything else meanwhile, a reply streaming in included. A worker thread is a second JavaScript
engine with its own memory, about 30 MB doing nothing and more after a big file, so it stops after
five minutes without a file to read and starts again for the next one.

**Other documents** (8.11). OpenDocument files, from LibreOffice or a Google Docs download, are
zipped XML too, and `odf.ts` reads them the same way. For the rest, pockagent borrows macOS's own
readers: `textutil` turns `.doc` and RTF into HTML, kept as Markdown; and Spotlight's importers,
the plug-ins that let you search inside files, give the text of old Excel and PowerPoint files and
Pages, Numbers and Keynote, which have no open format. Spotlight keeps what's worth searching for,
so its text has no tables or slide breaks, and an old Excel file's has its words but none of its
numbers. A model given that budget can't know the numbers were ever there: it would describe it
confidently from the column names. So the chip says "no numbers" or "text only", and "Read with
Numbers" has the app itself export a copy as `.xlsx`, which reads in full.

## Folders

A whole folder is usually far too big to send, and most of it doesn't matter to the question. So
a folder goes the way Repomix and Gemini's code import pack a repo: its **file tree** plus the
files you pick (`core/ai/context/folder.ts`, `shared/folders.ts`).

The tree is cheap, a few tokens a line, and it shows the model how the project is laid out: where
the tests are, what the entry point is called, which config files exist. With it the model can
say which file it needs to see next, the way you'd ask a colleague to "send me `src/server.ts`".
It's a list of names, nothing more:

```
<folder name="app">
node_modules/ (ignored)
src/
  core/
    agent.ts
  index.ts
package.json
README.md
</folder>
```

Typing `@~/dev/app` in a message attaches the folder too (a path that doesn't start at `~` or
`/` starts at the chat's linked folder, below), and the text becomes `@app` once it has: the model can match that to `<folder name="app">`, and the full path, with your username in
it, stays on your Mac.

Each file you tick follows as its own attachment, named by its path in the folder
(`<file name="app/src/index.ts">`), so it reads the same as a file attached on its own, and a
ticked PDF or image goes the way it always does. Nothing is ticked at first, so a folder costs
only its tree unless you choose more.

What gets left out matters as much as what goes in. The walk follows `.gitignore` files at every
level and `.git/info/exclude`, the same rules git uses to decide what's part of the project, plus
a built-in list of dependency, build and cache folders (`node_modules`, `dist`, `.venv` and so
on). An ignored folder still gets one line, so the model knows the dependencies are there without
seeing them. The tree stops at 1,000 lines: past that, the deepest folders shrink to one line with
how many files they hold. Files that often hold secrets (`.env`, keys) are listed but never ticked
along with their folder, and lockfiles aren't either: they're long, generated, and rarely what
you're asking about.

The files you tick can take up to half the model's room together, as for PDFs, so a folder alone
never makes the chat compact. They're read when you tick them, and read again when you send if
they've changed meanwhile (8.12), so the model gets them as they are now; then they're saved
with the message, so the chat still makes sense after the files change.

### A chat's working folder

Attaching a folder sends its whole tree and the files you tick. Linking one (8.1,
`core/folders/working-folder.ts`) makes it the chat's **working directory**, the place relative
paths start, like a terminal's current folder after `cd`. It decides where `@` paths, Link code
and `!` commands look, and those send what they find as ordinary context.

Since Liam's list the model is also told about it, in a small way: its name, its path from your
home folder, and an **outline**, the tree of files near its top cut to 100 lines
(`folderOutline`, then `folderText` in `build-context.ts`). It's the same trick as attaching a
folder, made cheaper: names cost a few tokens a line, and seeing `src/`, `docs/` and
`package.json` tells a model what kind of project it's in, so it can talk about the right files
and ask for one by name ("add `src/app.ts` with @"). It can't open them itself; a model with file
tools, like Claude Code working in the folder, doesn't need the outline at all.

The outline sits in the system prompt and changes only when files near the top do, so a
provider's [prompt cache](prompt-caching.md) holds it from one request to the next: you pay its
full price once, then a fraction. pockagent lists the folder at most once a minute for the same
reason, and because the composer's size bar rebuilds the context as you type.

In a git repo the folder's tag also says its **branch** and how many files have **changes not
committed** (15.11: `<folder name="app" path="~/dev/app" branch="fix-login" uncommitted="2
files">`), read with `git status` (`branchStatus`) at most every 5 seconds. A model that can't run
commands then answers "what branch am I on?" from its context rather than asking you to look. The
count costs the cache more than the outline does: when it changes, the system prompt changes
from the folder on, so everything after it is sent at full price once. It changes when you edit
files, which a model on your keys can't do itself, so in practice rarely. Claude Code and Codex
working in the folder aren't sent it: they run git themselves, and Claude Code's own system
prompt starts each session with the branch and `git status`.

Agent harnesses lean on the same idea much harder. Claude Code and Codex start in a folder, and
that folder scopes the agent: its file tools resolve paths from there, it reads the folder's
`CLAUDE.md` or `AGENTS.md` as instructions, and it loads the folder's own settings, hooks and
all. Picking the working directory picks what the agent can see and change. That's why
pockagent's Claude Code ran in an empty folder until Phase 9 added approvals (9.12), and still
does in a chat with no project. The working directory is where its permissions and relative paths
start, not a wall: it can still reach other folders by path, asking first unless you chose Full
access.

It's also where the composer's `@` menu searches (8.2): typing `@chatserv` lists
`src/core/chats/chat-service.ts` from the linked folder, the way Claude Code's `@` does. Picking
one attaches it as above; the menu only saves you typing the path.

A few lines can go instead of a whole file (Link code, 8.3): `@src/app.ts:30-40` attaches
lines 30 to 40, each after its number, as `<file name="src/app.ts:30-40">`. Ten lines instead of
a 2,000-line file keeps the context small and says exactly where to look, and the numbers let
the model point back at "line 34" in terms you can find in your editor.

A command's output can go too (8.5): `!git diff` runs in the chat's folder and attaches what it
printed as `$ git diff`, with how it ended. That's the same thing a coding agent's shell tool
returns, except that you chose the command rather than the model ([tools](tools.md)).

The folder can change as the chat goes, and each message keeps the one it was written in, so a
later message's `@src/app.ts` and an earlier one's can mean different files without either
being wrong.

### Projects

A project (8.6, `shared/projects.ts`) is what makes a folder send something: instructions and
notes you wrote for every chat in it, and optionally the folder's `CLAUDE.md` and `AGENTS.md`.
The app calls every linked folder a project; only one whose Project settings you've filled in
sends this block.
It's a folder rather than a group, so a chat is in a project because of where it's linked, the
way Claude Code's instructions come from the folder it starts in. A chat linked to
`~/dev/mangle/src` is in the `~/dev/mangle` project.

The project goes in the system prompt, right after your own instructions and before memory and
pins. Every chat in the project shares that block, so it changes less often than anything after
it. `CLAUDE.md` is written for an agent with a shell ("run pnpm test before committing"), so the
line above the block says to take what it says about the project and leave the steps for tools
the model doesn't have. That's also why sending it is a switch: in a chat with no tools, half of
it is instructions the model can't follow.

A project reaches every chat linked anywhere inside its folder, so how high up the folder is sets
how many chats it changes. That's why linking your home folder never makes it a project by itself
(`agentProject` in `core/folders/projects.ts`), even though Claude Code has often run there: it
would put one block in the system prompt of every chat with a folder.

## Other chats

Another chat can go in too (8.4): Link a chat…, or `@` and its title, attaches it to your message
as `<chat title="Lisbon plans" form="summary">`. By default it's a summary, written once by the
small summary model, because a whole chat is usually long and most of it is beside the point;
the chip can send the full text instead. Either way it's part of your message, so like any
attachment it stays in the history the model is sent with every later message, until compaction
summarises it away. A full-text link to a long chat costs that much on every turn, not once.

## Pages from links

A web page's HTML is mostly not the page: menus, scripts, ads, cookie banners and footers. Sent
as it is, a news article can be 200K tokens of markup round 2K tokens of story. So a link you
attach is read the way a browser's reader view reads it (`core/ai/context/web-page.ts`):
Readability, the engine behind Firefox's reader view, finds the article, and Turndown writes it
as Markdown. Models read Markdown well, and it keeps what carries meaning (headings, lists,
links, tables, code) at a few characters each.

The page goes to the model with where it came from, so it can cite it:

```
<page url="https://example.com/post" title="How we ship">
# How we ship
...
</page>
```

You attach one by typing `@https://…`, pasting a link on its own and taking the chip's offer, or
⌘K → Attach page…, which asks for the link.

Attaching a page yourself is the low-tech version of a **fetch tool**, where the model decides to
read a page and the app fetches it in the middle of the reply (`fetch_page`, 9.4). That needs a model that
uses tools and costs an extra round trip; attaching works with any model, and you choose what
goes in. Both use the same reader.

Reader view keeps what a person reads, which isn't quite what a model needs. Reading real pages
showed where the tokens went: GitHub's headings carry empty anchor links (`[](#install)`), every
Wikipedia link has a tooltip title, and an image's URL can be a hundred tokens while telling a
model, which gets no picture from it, nothing. So links with no text go, link titles go, and an
image becomes its description (`[Image: Build status]`), or nothing without one. Old sites lay
pages out with tables inside tables (Hacker News), which make no sense as Markdown tables, so a
table with another inside it goes as its contents. A link inside a table cell stays a link: a
list of stories is useless to a model that can't tell where each one goes. Each fix is small; together they're the
difference between paying for the page and paying for its markup. A big article is still big: a
long Wikipedia page read as 175,000 characters, about 44K tokens, just under the 200,000 cap.

Text arrives as bytes, and the page has to say how to decode them. Most say so in the
`Content-Type` header; older and non-English sites often only say it in a `<meta charset>` tag,
so the reader looks there too, or "café" comes out as "cafÃ©".

What a plain fetch can't get: pages behind a sign-in (it sends no cookies), and pages that build
themselves with JavaScript. Plenty of sites (Mastodon, Bluesky, most web apps) send an empty shell,
`<div id="root"></div>` and a script, and the browser builds the page by running it. Fetched
plainly, Mastodon's profile page has 0 words. So a page under 50 words is loaded again in a hidden
browser window that runs its scripts (9.20, `main/rendered-page.ts`), read once its text stops
changing: the same profile comes back with 114 words, Bluesky's with 1,179. Running a stranger's
scripts on your Mac is what a browser does every day, but this window does less than a browser:
it's signed out (a fresh session, cleared after each page), and sandboxed like an iframe by a header
pockagent adds, so it can't print, open windows, download, show dialogs or ask for permissions; when
the model fetched it, it can't leave the site you allowed.
It only runs for thin pages, so most links stay a fast plain fetch.

What a model reads from the web depends on what the app can run, not on the model: the same model
"can't read" a page through one app and reads it fine through another. When even the window gets
hardly any text, the page probably needs signing in, and the chip says so. `fetch_page` tells the
model too, after the page's tag, so it doesn't take an empty page for the page's answer.

## Where you came from

What you typed is only part of what you mean. "Why won't this build?" means something different
from Xcode than from a recipe site, and "summarise this" means the page you're on. A person
sitting next to you would see your screen; a model sees only its context. So when you open
pockagent, ⌘K offers what the app you came from has (10.1, `core/came-from.ts`): a browser's
tab as its page, Finder's selected files, or, for any other app, one line saying which app it is.
(It was a chip over the composer at first; one every time you opened the window was too much.)

Nothing goes without you picking it. That's deliberate: the app you were in could be anything, a
private window, a password manager, a chat with someone else, and context the model gets without
you choosing it is context you can't see. The line for an app is pockagent's own words
(`[The user opened pockagent from Xcode.]`), not text from the app, so unlike a page it isn't
fenced as outside content. Phase 10 builds on it: a persona per app (10.2), and suggestions in an
empty chat (10.6), which are written by pockagent from what's on offer rather than by a model: a
model would need to be sent what you copied before you'd asked anything.

## Summarising

A chat can't grow forever: every model has a limit on how much context it reads. One way to make
room is to replace older turns with a **summary**: a few hundred words that keep the gist (what
you're trying to do, what was decided, the exact names and numbers) and drop the wording.

`core/ai/context/summariser.ts` writes them. `Summariser` takes messages as `buildContext` makes
them and writes them out as a plain **transcript** ("User: …", "Assistant: …"), with stand-ins
like `[an image]` for things a text model can't read. That goes to a model as one document, under
the `summary.md` prompt, rather than as a conversation. Sent as a conversation, a model tends to
carry on chatting instead of stepping back to describe it.

- **Which model.** Summarising is easy, so it uses the same small, cheap model as titles
  (`pickSmallModel`), always. Not the chat's own model, even for a chat too long for the small
  one: the chat's model is often the provider's biggest, and a surprise bill is worse than a
  thinner summary.
- **A chat too long for it** is read in chunks (`chunkMessages`): the first chunk is summarised,
  then the next chunk with that summary folded in, and so on, so the last summary covers the
  whole chat. Each chunk leaves room for the summary so far. A single message too long even for a
  chunk keeps its end, and the transcript says something was left out.
- **An earlier summary** can be passed in with the turns that came after it. The prompt asks the
  model to fold it in, which is what makes chunks work, and lets summaries build on each other as
  a chat keeps growing.

Summaries lose detail by design, so we only use them where that's the point: Copy summary, Move to
a new chat (a new chat that starts from one, while the old chat is archived), and
[compaction](compaction.md), which swaps old turns for a summary before a request would overflow.

## Starting over

`/clear` (or `/reset`) is the other way to make room: a new chat in the same place, so the next
request carries nothing of the old one, where a summary still carries a few hundred words of it.
Nothing is lost: the old chat stays in the list (unless it was temporary). What carries over is the
setup, not the context:
the project, model, thinking level, mode and persona, and the chat's worktree with its branch, so
the files are where the work left them. Claude Code and Codex start a new session too, since the
session is their context.

## Claude Code is different

Claude Code takes one new message per run, not a conversation. So for Claude Code the whole chat
goes inside that message as a transcript, each turn wrapped in `<user>` or `<assistant>`
(`core/ai/harness/claude-code/model.ts`, `toClaudeInput`). Same idea, different packaging. The
transcript only ever grows at the end, so the CLI can read it back from its cache (see
[prompt caching](prompt-caching.md#claude-code)).

A transcript is text, so tool use has to be written out in it. A reply where a model on a key used
our tools comes as one `<assistant>` turn with each call and its result as a line:
`[Used fetch_page: {"url":…}]`, then `[fetch_page’s result: …]`, cut at 30,000 characters. Without
them, switching a chat to Claude Code or Codex lost what the earlier model had fetched or read, and
the harness saw only what that model said about it. A result's own `<user>` or `<assistant>` tags
are escaped, so a page can't pass for one of your turns. Codex reads the same transcript.

## Side questions

`/btw <question>` asks the chat's model something on the side, even while a reply runs
(`core/ai/side-question.ts`). The model reads the whole context, and nothing it says is written
back: the answer shows in a card above the composer, and the chat's next request is the same as
it would have been. Add to chat makes the question and answer two messages, if you want them kept.

The request is the one the chat's next reply would send, made and kept unsent (`callFor`), with the
question as one more user message at the end. So whatever changed since the last reply is in it:
that reply, a branch you switched to, a summary. Mid-reply, it's the request in flight instead:
each reply's requests pass through `RequestsInFlight`, which holds the one in flight per chat and
model, in memory only, until the reply ends. It's cut back to before any tool call still waiting on
its result, since a request can't end on a call with no result.

Everything else in it stays as the chat's replies send it: the system prompt, the tools, the tool
choice and the thinking settings. That matters for two reasons:

- **Anthropic refuses a request with tool calls in its messages and no tools,** so a chat that
  used tools can't drop them. The question says to answer without tools instead, and a tool call
  ends the answer there.
- **The cache.** A prompt cache matches a request from its start, and the tools come first, then
  the system prompt, then the messages ([prompt caching](prompt-caching.md)). Changing the tools,
  the thinking settings or one line of the system prompt would miss it. (The first build left out
  the line offering to link a project, which a chat with no project has; a test comparing the two
  requests caught it.) The same, the chat is read from the cache up to the last reply, and a side
  question costs about a tenth of the chat's tokens on Anthropic's models, plus the last reply,
  the question and the answer.

**Claude Code and Codex** carry on a session of their own when they work in a folder, so the chat's
history is theirs, not ours. A side question goes to a fork of the session instead, thrown away
after: Claude Code resumes it with `forkSession` and saves nothing (`persistSession: false`);
Codex starts `thread/fork` with `ephemeral: true`, a read-only sandbox and no approvals. The
session the chat carries on never hears of it. Not while a reply runs: a session mid-turn may end on
a call with no result yet, so the chat's request goes instead, as for any model. And Add to chat
isn't offered there, since the session didn't see the two messages and its next reply would start
over without it.

## Switching models in a chat

Every send rebuilds the request from the saved chat (above), so any model can take a chat over.
What each model can't take is handled for it: images become a line for a model that can't see, PDFs
go as text, the thinking level is the new model's own, and earlier thinking never goes, which also
keeps one provider's signed thinking away from another. A harness working in the folder carries on
its session only when the reply follows the one it last wrote, on the same provider and in the
same folder (`followsSession` in `core/chats/chat-runner.ts`); otherwise it starts a new session
from the chat as a transcript (above).

Two more things go with the chat, so the model taking over knows what happened before it:

- **What a harness did in the folder.** Claude Code's and Codex's own calls aren't sent back: they
  keep them in their session, and no other model has their tools. So each reply that changed files
  or ran commands ends with one line: `[pockagent’s note: in the folder, this reply changed a.ts,
  b.ts (added) and ran `pnpm test`.]` (`harnessWork` in `build-context.ts`). The files come from
  the reply's changes, less any you undid (9.16). Our own tools that Claude Code called through
  pockagent's MCP server (read_chat, say) go back as ours do.
- **Which model wrote a reply.** Every earlier reply is an `assistant` turn, and a model takes those
  for its own. So when another model wrote one, it starts with `[pockagent’s note: GPT-5.5 wrote
  this reply.]`, and the system prompt names the model replying now and says the note is
  pockagent's (`other-models.md`). Without the name, Haiku read GPT's note as one it had written
  itself, in a live test. Models with the same name count as one, so Opus on a key and Opus through
  Claude Code are the same. A chat one model wrote has no "wrote this" notes, so they don't change
  it and its cache holds; the line in the system prompt goes late, after the pins, for the same
  reason.

Both change what a chat sends, so the cache misses once when they first apply. A chat where Claude
Code or Codex worked gains the harness lines, and our tools Claude Code called now go back as ours,
so the first request after the update writes the cache again from the first such reply. Undoing a
reply's files (9.16) changes its line, and the cache from that reply on.
