# Changelog

What's new in each version of pockagent, newest first.

## Unreleased

### What works differently

- Workers can now be Claude Code or Codex ("have Claude Code fix the failing test"). Each one that
  edits works in its own copy of the project (a git worktree on a branch of its own), so two never
  change the same files, and its answer says which commits it made and how to bring them in. A
  copy with nothing changed is removed; the rest are tidied like the chat's own worktree when you
  mark it done (kept while it has commits found nowhere else). A worker
  never gets more access than the chat that started it: from a chat on your key it asks before
  each command and edit. At most 2 of a reply's workers run on Claude Code or Codex at once
  (Settings → Tools).
- Chats on Claude Code or Codex can hand off work too. The reply stays open while the workers run,
  saying what it's waiting on, and carries on by itself with their answers, in the same session.
  Anything you send meanwhile goes in with them. Stop stops the workers too.
- ⌘K's Running chats is now Running…: every worker running in any chat comes first, with its
  model, how long it's run, its cost and Stop (or ⌘⌫), then the chats replying, then the chats
  waiting on a merge, another chat or a timer.
- A chat on your own API key can now hand pieces of work to workers: each gets a brief, works on a
  cheaper model with a context of its own, and sends back its answer, so the pages it reads don't
  fill your chat. Several run at once, each as a "Hand off: …" row with its model, time and cost,
  and cards they need show in your chat. Open its chat from the row to see everything it did.
  Workers are hidden from the chat list and search, count toward the chat's cost and spending limit,
  and go when you delete the chat. Pick their model and how many run at once in Settings → Tools.
- Ask a chat to hand something off and tell you what comes back ("have Codex review this and fix
  what it finds"), and it starts the other chat and stops, rather than waiting in its reply. The
  chat list, ⌘K and the menu bar say "Waiting on “Review #512” in Codex", in amber when the other
  chat needs you. When the other chat finishes, its last message comes back to the first chat,
  which carries on with it. Start several at once and it carries on when the last one is done.
  Stop waiting stops it. Undo on the started chat doesn't bring the first one back.
- When Claude Code hands part of the work to a subagent, the subagent's steps now fold under "Hand
  off: …" rather than mixing with the main agent's. The row says which model it runs on and for how
  long, with a line on what it's doing and Stop for that one subagent, which leaves the rest of the
  reply running. Open it for what it was asked and what it did, and what it found when it ran in the
  foreground.
- Pick your terminal in Settings → General → Terminal: Terminal, iTerm, Ghostty or Warp,
  whichever you have. Continue on… offers "claude in …" and "codex in …" in it, and "open in
  terminal" in ⌘K lists it first. Ghostty and iTerm now open a new tab when they're already open,
  rather than another window (Ghostty opened a second copy of itself, with its own Dock icon). The
  first time, macOS asks whether pockagent may control that terminal. Warp can't be told to run
  claude or codex, so with Warp picked they open in the next terminal you have.

## 0.9.7 (1 January 2027)

### What works differently

- `/clear` (or `/reset`) starts over in a new chat, as in Claude Code and Codex: the same project,
  model, thinking level, mode and persona, with nothing of the old chat in its context. A chat in
  its own worktree hands the worktree to the new chat, so the work carries on. The old chat stays
  in the list (a temporary one goes when you leave it, as before). Clear the composer is in ⌘K.
- In a Claude Code chat, a command the agent runs in the background (tests, a build) no longer
  stops when its reply ends. The reply stays open and says "Waiting for “Run tests” to finish",
  the chat list shows an hourglass, and when the command finishes the agent gets the result and
  carries on in the same reply. A message you send meanwhile goes in at once, as in Claude Code.
  Stop stops the command too.
- A Claude Code chat working in a project now follows its system prompt, persona and memory as
  they are now. Before, it kept the ones it had at its first reply, so changing them in a chat
  already under way, or in Settings, did nothing for that chat. Side questions (`/btw`) follow
  them too.

### Writing a message

- Type `$` to pick a skill, as in Codex: a menu lists your skills with what each is for, and the
  one you pick is written as `$name` and goes with your message. Typing `$review` and a space does
  the same. `$5` and `$HOME` stay as you typed them. Skills are still in the / menu, at the
  bottom. A skill named in text you paste isn't sent unless you click the offer above the box, and
  a saved prompt that names one sends it whenever it runs. In a Codex chat, Codex's own skills are
  in the menu too.
- The / menu has the commands you'd type in Claude Code or Codex: `/compact` (with what to keep,
  like `/compact the API decisions`), `/fork`, `/rename Tidy notes`, `/model sonnet`,
  `/think high`, `/mode plan`, `/context`, `/usage` (or `/cost`), `/diff`, `/undo`, `/switch`,
  `/new` with a first message, and more. They're grouped, with the ones you used lately at the
  top, and the menu only lists what can run right now. Typed when it can't, a command says why
  instead of being sent. `/help` lists them all.
- `/btw` asks a side question, as in Claude Code: `/btw which file had the date bug?` is answered
  above the composer with the whole chat in view, even while a reply is running, and nothing is
  added to the chat unless you click Add to chat. Esc closes it. It costs little, since it reuses
  what the provider has cached of the chat.
- In a project, `/code-review` (or `/review`) looks for bugs in your changes and
  `/security-review` for security problems: the changes not committed yet, or the branch's
  commits since it left its base. Claude Code and Codex do their own reviews; other models get the
  diff attached, and their findings link to the file and line. Text after the command says what
  else to look at, like `/code-review the date parsing`. In a Claude Code or Codex chat, `/init`
  writes the project's instructions for agents. With nothing to review, nothing is sent.
- ⌘K can clear the composer, review or undo the latest changes a reply made, and change the mode
  of a Claude Code or Codex chat. ⌥⇧⇥ moves to the next mode, as ⇧⇥ does in Claude Code.
- In ⌘K and the / menu, typing a command's whole name, or another name it goes by, puts it first:
  "reset" finds Start over in a new chat rather than Actual text size.

### Models and agents

- An agent can wait for something and come back to it by itself. Ask it to "carry on when CI
  finishes" or "check again in 20 minutes": its reply ends, the chat shows "Waiting on #642's
  checks", and when the checks finish (or the time's up) pockagent sends a message saying how
  they went, and the agent carries on from there. It costs nothing while it waits. Stop waiting
  cancels it.
- A chat waiting for its pull request to merge when green says so in the chat list, ⌘K and the
  menu bar: an hourglass and "Waiting on #606's checks · 12m", "#606 is in main's merge queue" and
  so on, apart from a reply that's running. When the merge is waiting on you instead (a failed
  check, a review, conflicts), it's amber, like a question waiting for your answer: "#607's
  Changelog failed". Stop waiting, on the chat's ⋯ menu and in ⌘K, cancels the merge.

### Projects and git

- In a repo whose main branch on GitHub isn't called main or master (say `develop`), and that you
  made locally rather than cloned, pockagent now asks GitHub which branch is the default. Branches
  merged into it show as merged, so Mark done can tidy their worktrees and Delete branch takes
  them in one pick. Without `gh`, or offline, it guesses from git as before.
- Branches…, Delete branch and Delete on GitHub find a branch merged long ago when its name was
  used again for a newer pull request that was closed, rather than calling it unmerged, and
  Delete on GitHub asks GitHub about such a branch once rather than twice.
- A branch you made with Switch branch… or New branch in a chat's worktree now shows as made by
  you in Branches… and Switch branch…, rather than by pockagent.
- When the agent commits a reply's files itself, as it does after Fix it, the reply's Changed row
  no longer offers Commit and Undo. It offers Push instead while the branch has commits to push.
- In a repo whose default branch isn't main (say `develop`), Open a pull request on a reply's
  Changed row now opens it into that branch, and Push no longer offers to push it.
- Link folder…, its Earlier list and the @ menu in a chat with no project no longer fill up with
  git worktrees, one for each branch Claude Code, Codex, T3 Code or pockagent made. Each shows as
  its project instead, once, even if you only ever worked in its worktrees. The folder the chat
  you're in is linked to is still listed, worktree or not, and ⌘K → Worktrees… still lists them
  all.
- Attach folder… opens in the chat's project folder, rather than wherever the last dialog was.

### Chat list, Settings and the window

- Snooze a chat, as with an email: right-click it (or its ⋯ menu) → Snooze, and pick Later today,
  This evening, Tomorrow morning, This weekend or Next week, or Pick a time… to type one like
  "friday 3pm", "in 2 hours" or "12 jan". It's also in ⌘K and on the bar for chats you've
  selected. The chat moves to Snoozed at the end of the chat list, and at that time it comes back
  to the top, marked unread, with a notification. Unsnooze one from its row to bring it back now.
  Change the times on offer in Settings → Chat → Snooze times.
- Resizing the window while you're scrolled up in a chat keeps the text you were reading at the
  top. Before, the replies rewrapped to the new width and the text under you moved several
  paragraphs away. At the bottom of a chat it still stays at the bottom.

### Replies

- A code block that doesn't say what language it's in no longer gets a wrong one guessed: a
  command like `git reset --soft HEAD~1` is now labelled and coloured as bash, not css, and a block
  that isn't clearly in any language, such as plain text or a program's output, stays plain. An
  SVG picture in a block that doesn't say svg now gets its preview too.

### Fixes

- A Claude Code reply that ran over three or more turns (a message you sent while it worked, say)
  no longer counts its first turns' tokens twice in its usage and cost.

## 0.9.6 (31 December 2026)

### What works differently

- ⌃⇧⌘ and an arrow snap the window to the next of nine places on the screen: the corners, the
  middle of each edge and the centre. From the centre, ⌃⇧⌘← goes to the middle of the left edge,
  and ⌃⇧⌘↑ after it to the top left corner. A window over half the screen tall skips the middle
  going up and down, and one over half its width skips it going across, so on a laptop it's one
  press from top to bottom. Past the last place on a side it goes onto the screen beside it. These
  keys used to move the window 100 pt; ⌃⌘ and an arrow still move it 20 pt, and keep going while
  you hold them. "Move window…" in ⌘K lists the same nine places, each with a picture of where it
  is. Its edges are now the middle of each edge, where before they kept the window at its height.
- A Claude Code chat with no project has the mode button too, with Ask and Full access. In Full
  access, it reads web pages without asking you about each site first, and its tools for your
  chats no longer ask after it has read a page or searched. Its default follows
  Settings → Tools → Claude Code in a project, which is Full access unless you changed it, so
  these chats now read pages without asking. Pick Ask on the button to be asked again.

### Projects and git

- A project can give every new chat its own worktree: turn on "New chats get their own worktree"
  in its Project settings, or in ⌘K. Claude Code and Codex then work on a branch of their own in a
  copy of the project, so five chats on one project don't change each other's files. In such a
  chat, `!` commands, the @ menu, Link code, ⌘P and the branch chip use its worktree too, where
  before they showed the project's own files.
- A project can set up each new worktree: name files to copy in (like `.env`) and a command to run
  (like `pnpm install`) in its Project settings, under the worktree switch. A toast says when a
  worktree is ready, or why its setup failed. Each worktree also gets a port of its own, and Claude
  Code and Codex are told to start dev servers on it, so several chats' servers don't clash.
- When another chat's Claude Code or Codex is working in the same project folder, a note above the
  composer says so, with Give this one its own worktree, so the two don't edit the same files.
- Marking a chat done tidies up its own worktree: it's removed once nothing in it is only there
  (commits on a branch the agent switched to count too), and its branch once merged, but never while
  another chat works in it. One that has to stay says why ("Kept: 2 changed files"), with Remove,
  which removes only what it said. Marking the chat not done makes it again where it was. A chat
  whose worktree you already removed has its merged branch deleted when you mark it done. Settings →
  Tools → Tidy worktrees when done turns this off.
- When a chat's branch's pull request merges, the chat asks "#518 merged. Mark done?", with Mark
  done and Not now, and its row gets a merged mark. It still asks after you removed its worktree
  from Worktrees…, while its branch is there. It never marks a chat done by itself.
- ⌘K → Worktrees… lists every worktree of the project's repo, whoever made it (pockagent, Claude
  Code, Codex, T3 Code or you), with its last commit and whether it's merged or has work only there.
  Pick one to open its chat, start a new chat there, open it in Finder, copy its path or remove it.
  Clean up merged removes the merged ones, showing what goes first. A worktree a chat is replying in
  or linked to stays. A chat's worktree is judged by the chat's own branch, so Remove takes that
  branch, not one an agent switched to.
- ⌘K → Branches… lists the project's branches with who made each, its last commit, how far it is
  from the default branch, its pull request and whether it merged (one whose pull request is older
  than the list holds is asked about when you pick it). Pick one to check it out, open its pull
  request, delete it (one with commits no other branch has shows them first) or, once merged, delete
  it on GitHub, which first asks GitHub that no open pull request needs it. Switch branch… shows the
  same about each branch.
- The pull request chip shows its checks the way GitHub's merge button sees them: only the required
  ones count, so a cancelled or failed optional check (like a macOS job GitHub had no Mac for) no
  longer turns it red. Clicking it opens a menu with Open on GitHub, the stack it's in with each
  pull request's checks, and each check, marked Required, opening its run.
- A chat working on its own branch tells you when its pull request's checks finish: "#518's checks
  passed" or "#518: Check failed" above the composer, with the run a click away, and a green or red
  mark on its row until you open it. With the window hidden, a notification says the same.
- Merge when green: pick it on the pull request chip and pockagent merges the pull request once its
  required checks pass. A card above the composer says what it's waiting for, with Cancel, and asks
  once per repo how to merge when the repo allows several ways. It merges only the commit that went
  green: someone else pushing cancels it, and so does someone changing its base on GitHub, rather
  than merging it into the new branch; the card says why. It keeps waiting across restarts, and
  the chat gets a "Merged #7 into main" line when it's done. A chat working in its project's
  folder, not a worktree of its own, gets a red mark on its row while a check its merge waits for
  has failed, and a notification when the window's hidden.
- You can ask in words too: "merge it when CI is green" sets up the same merge, for a model on your
  keys or Claude Code. The model doesn't sit and watch: pockagent waits, and the card shows it.
  Asked to merge a pull request built on others, it tells you which ones would merge first, and
  waits until you agree.
- Merge when green takes several pull requests in turn. Those going into the same branch merge one
  at a time, in the order you asked, and each card says where it is ("2nd to merge, after #571").
  One in a GitHub stack merges together with the ones below it once all their checks pass. In a
  chain of pull requests built on each other's branches, asking for the top one merges the chain
  from the bottom up. An open pull request from the default branch (main into release, say) isn't
  taken as part of a stack or a chain. Each pull request in the chip's stack list has Merge when
  green too. Cancelling the top of a chain cancels the rest. A pull request built on one that has
  already merged or closed is refused, with what to change, instead of being merged into the old
  branch.
- Fix it: when a pull request's check fails, Fix it on the chip, on the merge card or on the
  "Check failed" line sends a message into the chat with the failing lines from GitHub Actions
  attached as a page, so it can fix them and push. The model treats that log as outside text, as
  it does a web page: a log that tells it to do something doesn't get a tool run without asking
  you. A merge waiting for green carries on with the fix and tells you when it merges. A key or
  password in the log is masked first. Once a fix is sent, Fix it waits for the chat's push rather
  than sending a second one. Fix it on a pull request from the default branch says it won't, since
  its fix would be pushed there.
- Update from main: on the pull request chip, or Update branch in ⌘K, moves your branch's commits
  onto the latest main (or whatever its pull request goes into) and pushes them, as `git rebase`
  and a careful force push would. Undo puts the branch back, here and on GitHub. It won't touch
  the default branch, a branch with changes not committed, or one someone else has pushed to, and
  stops with the files named if it would conflict. It never writes over an ignored file, like a
  `.env`, that main started tracking: it names the file instead. While it runs, chats working on
  that branch wait to reply. If commits you hadn't pushed go with it, it says how many.
- A merge waiting for green in a chat with its own worktree updates its branch itself when the
  repo wants it up to date with main, and the card says so from the start. It then merges the
  updated commit once its checks pass. It stops and says why if updating would conflict, and waits
  while the chat is replying, or has commits not pushed, rather than push them.
- When Update from main conflicts in a chat with its own worktree, that chat's Claude Code or
  Codex fixes the conflicts. A message marked "From pockagent" names the files, with what changed
  on main attached, and the agent can only read and edit those files while it works, whatever the
  chat's mode. pockagent checks the result, carries on one commit at a time and pushes. A line
  under the reply says how it went, what it cost, whether it was pushed, and when Undo put it
  back. If anything looks wrong, it stops and puts the branch back as it was. The pull request
  chip says in red when its branch conflicts with main, and its menu has Fix conflicts with main.
- A merge waiting for green whose branch conflicts with main has the chat fix the conflicts the
  same way, then updates the branch and merges once its checks pass. The card says so from the
  start, when a chat that can fix them is working there.
- A branch built on another pull request's branch is restacked once that one is squash-merged:
  only its own commits are moved onto main, leaving the old ones out. The pull request chip's menu
  says Restack onto main then, and a merge waiting for green on top of a chain does it by itself.
- When Switch branch… would lose your changes, the toast says which files and offers Stash and
  switch. Switch back later and it offers to bring them back, only if they apply without a
  conflict.
- When Pull can't just catch up because your branch and its remote both have new commits, the toast
  says so and lists the commits a rebase would replay on top, and who would fix a conflict, with
  Rebase and Abort. With changes not committed, it names them and offers no Rebase. Nothing is
  pushed, and Undo puts it back. A conflict goes to the chat whose worktree it is to fix (Abort
  stops it), or puts everything back.
- Worktrees… can link the chat to a worktree, and opens one in any app, not just Finder. The project
  chip's tooltip says how many worktrees the repo has and how many merged.
- A model on your own keys in a project knows which git branch the folder is on and how many files
  have changes not committed, so "what branch am I on?" gets a straight answer.
- Ask Claude Code or Codex to "check out #512 and review it", "switch to the release branch" or
  "start a new branch for this", and it moves the chat into its own worktree on that branch once
  its reply ends, then carries on there by itself. Your own folder stays on its branch. The chip in
  the reply has Back. A pull request from someone else's fork runs no setup command and asks before
  each change.
- A model on your own keys can read a pull request: ask "what does #512 change?" and it reads the
  description, the files and the diff from GitHub, whatever branch your folder is on. Ask any model
  to "start a chat in Codex to review #512" and the new Claude Code or Codex chat starts on that
  pull request (or a branch you name) in its own worktree.
- Codex gets the tools for your chats, as Claude Code does: ask it to carry on in a new chat, mark
  chats done, find and read your other chats, or make a picture, with or without a project. They
  ask first by the same rules, and the reply shows what they did, with Undo.
- Codex can ask you for a token or password on a card, as Claude Code does: the model never sees
  it, only the command you allow reads it, and it's forgotten when the reply ends.

### Models and agents

- When it becomes clear in a chat with no project that you want to work on one, the reply can
  offer to link it: "Link pockagent and continue" links the folder and sends your message again
  there, in Claude Code if the chat's model can't change files. It's offered once a chat, and
  only for folders you've used. If the chat had read a page or a search first, the reply after
  linking asks before each change, even in Full access. Choose another… picks a different
  folder. Before, only you could link a project, from the Project chip or ⌘K.

### Chat list, Settings and the window

- In a big window, the chat's column grows wider, so replies and the box you type in no longer
  sit in a narrow strip between wide margins. The small window is the same.
- A temporary chat is marked more quietly: its chip keeps the dashed outline with the ghost in
  your accent colour, but the word and the line under "What can I help with?" are grey. In your
  accent colour they could look like a warning. The mascot there now wears a charcoal balaclava
  under the red cap, in place of the grey cap and blue face mask.

### Replies

- A site a reply names without `https://`, like `pricecharting.com` or `gametdb.com/PS3`, is now
  a link you can click, as one written out in full already was. File names such as `README.md`
  and `Safari.app` stay as text.

### Fixes

- A chat on a pull request from a fork is careful with the fork's code: Claude Code asks before
  anything but reading, Codex before each command, pockagent's own tools ask too, a chat it starts
  is in Ask, and none of your repo's git hooks run there. Leaving it gives the chat a fresh
  worktree, so nothing the fork made comes along.
- Moving a chat to another branch, or Back, no longer deletes a `.env` you changed in its worktree
  or a rebase stopped part-way, and leaves the worktree when another chat works in it.
- A merge waiting for green no longer takes your own push from another worktree as the chat's: it
  cancels, as for anyone else's push.
- A project whose remote isn't on GitHub no longer says `gh` is signed out, and pockagent asks
  GitHub less often about chats whose pull request is quiet.
- With a git too old for Update branch, Rebase or bringing changes back, pockagent says which
  version it needs instead of git's own error.
- Switch branch… and Pull no longer write over an ignored file, like a `.env`, that the other
  branch tracks: they name the file instead.
- In Switch branch…, ↩ on part of a branch's name picks the branch that matches. New branch now
  comes after the matching branches, where before ↩ made a new branch with what you'd typed.
- A Codex reply that handed work to a subagent ended when the subagent finished, before Codex
  used what it found, and the subagent's own words showed as the reply. Now the reply goes on to
  its end, and the subagent's commands show in it as Codex's do.
- A chat with its own worktree that you moved to another project kept working in the old
  project's worktree. Now it gets a worktree of the new project on its next reply, or keeps its
  worktree if the new folder is in the same repo. If the old worktree has changes you haven't
  committed, pockagent asks you to commit them first.

## 0.9.5 (28 December 2026)

### What works differently

- Pinned chats are bookmarks now, alongside bookmarked messages and images. The chats you'd
  pinned are bookmarked, in the same order. The Pinned section is gone from the top of the chat
  list: a bookmarked chat stays where it falls by date, with a small bookmark on its row. ⌘B opens
  your bookmarks, chats first in your order, then messages and images. Move a chat with ⌥↑ and ⌥↓
  or by dragging, and take a bookmark off with ⌘⌫. ⌘1 to ⌘9 open your first nine bookmarked
  chats. Bookmark a chat from its ⋯ or right-click menu, or ⌘K.
- Folders are called projects now, as in Claude Code and Codex: Link project…, the Project chip
  in the title bar, Project settings…, Chats in project… Every folder you link is a project. To
  give one instructions, a knowledge folder or a model for new chats, open Project settings… in
  ⌘K: it works on any project, and Make folder a project… is gone. Settings → Projects lists every
  folder your chats use, and New chat in project… offers them all. Typing "folder" in ⌘K still
  finds these commands.
- The model and thinking level are one picker now. Its button shows the model and, unless it's
  Default, the thinking level. The menu has a tab for each provider along the top, so going from
  Claude Code to Codex is one click (or ← and →) rather than a scroll to the bottom. Thinking sits
  at its foot as one line: it says "Thinking" before the levels, the level you picked stands out
  lighter, and pointing at a level says what it's for. All of it works from the keyboard after
  ⇧⌘M: ↑↓ for the model, ←→ for the provider, and Tab or ⇧←→ for thinking. The menu sits over the
  composer at its width, and in the expanded window lists the providers down its side by name.
- The preview button (the eye by Send) and ⌘⇧P are gone: the box you type in now shows your
  message as it'll look, like Slack, so there's nothing to preview.

### Writing a message

- Markdown shows as you type it. Code between ``` marks turns into a monospace block, `code` gets
  a soft pill, **bold** is bold, *italics* lean, headings are bigger and links are blue. The marks
  themselves are hidden until you put the cursor in what they mark, so you can still change them.
  What gets sent is what you typed. Code isn't spell-checked. Return on an empty last line of a
  code block takes you out of it.
- Lists carry on as you type them, and show bullets. Return after "- eggs" starts the next item, a
  numbered list counts on, and a checklist item gets an empty box. Return on an empty item ends
  the list (or moves a nested one back out), so the next Return sends. Tab nests an item and
  Shift-Tab brings it back.
- Undo (⌘Z) takes back a message you brought back with ↑, a pick from the @ or / menu, or a
  pasted chat link, in one go, and everything you dictated in one go too. Text you type after
  dictating now goes after the dictated words.
- The box you type in looks calmer: a softer edge in place of the bright outline, rounder corners
  that match the Send button, and a little more room around your text. The buttons along its
  bottom are all the same size and grey, and one that's on, like the hammer, sits in a soft
  filled circle.
- The stop button, shown while a reply comes in, is solid white (black in light mode) instead of
  grey, so it no longer looks switched off like an empty Send button.

### Models and agents

- "Review my code in a new thread with Codex" now does that: the model starts the new chat on the
  model you name, by provider or model ("Codex", "Astra", "GPT-5.5"), straight away in the
  background. It works on its own copy of your files, your changes included. To be asked first,
  turn on Settings → Tools → Ask before another model.
- When the model starts a chat for you in the background, its reply names the new chat as a link
  you can click to open it. The new chat says where it came from: "Started from “…”" above its
  first message, which opens that chat. Its row in the chat list says so when you point at it, and
  ⌘K has "Open the chat it came from". In a chat with no folder, the new chat no longer goes
  looking for a codebase that isn't there, and the reply no longer says it's reading your code.
- Switching a chat to another model now hands it what happened before. Claude Code and Codex see
  what an earlier model fetched or read with its tools, a model taking over after Claude Code or
  Codex learns which files they changed and which commands they ran, and a reply another model
  wrote is marked with that model's name, so the new one doesn't take it for its own.
- A message after a reply that used tools now reads that reply from Claude's prompt cache instead
  of paying for it again. After a reply that read two web pages, sending the chat again cost a
  fifteenth of what it did on Haiku 5.5, and about a thirtieth on Opus 5.5. A reply that thought
  between its tool calls still isn't read back past its thinking.
- Links to code in a reply open in your editor at that line, however the model writes them: a
  file and line as code, a link, or a full path. Hovering one says the file, the line and the
  editor. Pick the editor in Settings → General → Editor, which now also has Windsurf and Xcode. A
  link to a file used to show it in Finder; it now opens in your editor too, and a folder still
  shows in Finder.
- Tool calls, thinking and web searches in a reply are quiet grey lines now, not boxes, so the
  answer stands out. Opening one shows what's inside on a faint panel. A long command no longer
  shrinks its row's icon. Anything that needs your answer still comes in a box.

### Chat list, Settings and the window

- Each chat's second line in the chat list starts with its project, or "No project", so the rows
  line up. Its icons come after the project, then the model and tags. A chat another chat started
  has an arrow pointing up and back, the same one as its "Started from" line, in place of the
  timer: point at it to see which chat. Other background tasks keep the timer, which now says
  "Background task" when you point at it. Filtering by a tag now shows each chat's project too.
- Done stays at the bottom of the chat list while you scroll, so it's always one click away,
  even with a long list. With only a few chats, it sits at the bottom of the sidebar. When it's
  open and you've scrolled up, clicking it takes you down to its chats. Chats scrolling under it
  are cut off right at its line, however fast you scroll.
- Settings has a search. It's ready to type in as soon as Settings opens (⌘F gets back to it):
  type a setting's name or a word about it, like "cache" or "dark", and pick a result with ↑↓ and
  Return, or click it, to go to that setting. Pages and shortcuts are found too. Esc clears it.
- The chat list you open with ⌘\ in the small window is wider and taller, with more space
  around its edges, so long titles have room.
- Settings → About has a link to pockagent on GitHub, and so does the foot of General, beside
  pockagent.com.

### Faster with a long history

- pockagent opens faster. It no longer reads every message before showing its window: with 3,000
  chats it's ready in about a second instead of three. The first launch after this update takes a
  moment longer, once, while it sets this up.
- The sidebar draws only the chats you can see, so a long chat list no longer slows the expanded
  window. With 3,000 chats, opening it takes a fifth of the time, switching chats and searching the
  list are several times faster, a reply streams smoothly, and the window uses a tenth of the
  memory. Chats now go straight to their new places in the sidebar instead of sliding there, and a
  new chat fades in.
- Typing keeps up with thousands of chats. In the expanded window with 3,000, a key in the
  composer took over 100 ms and now takes about 30, and a key in ⌘K took about half a second and
  now takes a quarter of that. ⌘K opens faster, tooltips no longer lag, and switching chats and
  the sidebar catching up after a rename or a finished reply take about a quarter less time.
- Searching your chats keeps up as you type: a common word takes about 15 ms with 3,000 chats, not
  a fifth of a second, and a single letter about 40 ms, however many of them are in Done. The chat
  list keeps up faster as replies come in, reading it in a sixth of the time.
- Retry, deleting a version of a reply, Bookmarks, keeping one of two replies side by side and the
  first ↑ in the composer no longer pause with a long history. Retry took over a second with 3,000
  chats; it's instant now.

### Fixes

- A reply whose connection goes quiet no longer sits at "replying" with nothing to say why. An
  Anthropic reply that stops partway is given up on after two minutes with nothing from the
  provider; other providers, and any reply that hasn't started, wait just under five minutes as
  before. Either way it now says the connection was probably lost, keeps what the reply wrote, and
  offers Retry. A model thinking for a long time, or a big attachment still uploading, isn't cut
  off.
- A connection that drops partway through a reply now says so, with Retry, rather than "Failed to
  process successful response", and one that drops before any words is tried again by itself.
- A Claude Code chat in a project you come back to after a month answers again first time. Claude
  Code deletes its sessions after 30 days, which used to fail that reply; it now starts a new
  session from the chat by itself.
- Claude Code's plan in plan mode shows on its card again. Newer Claude Code keeps the plan in a
  file, and the card was left saying it didn't write one out.
- How full a chat is now counts the tools each request carries, from MCP servers, skills and a
  project's knowledge folder. With several servers on, a chat used to look like it had room when
  it didn't, and the request failed; now it's summarised in time.
- An MCP server that can't start no longer slows every reply or shows the same toast each time.
  It's tried again after a minute, then 5, then 15; Restart in Settings → MCP servers tries at
  once.
- Stopping a project's knowledge folder now lasts until you press Index again, even after
  pockagent restarts, so Stop really stops the spending. A folder paused at a spending limit
  carries on by itself once the limit allows: when you raise it, keep going past it, or a new day
  or month starts.
- Quitting while a background task runs asks first, since quitting stops it. A message you send
  in a finished task's chat is an ordinary reply now: it no longer shows in the menu bar's task
  count or gets a task's 50 steps.
- The question before the first `!` command in a folder is now a macOS dialog, asked by the app
  itself rather than its window, so nothing in the window can allow a folder without you.
- Making the text bigger or smaller (⌘+, ⌘−) keeps a chat at its latest message. It used to
  leave an empty gap under the reply, with the jump button showing, until you scrolled.
- The title bar no longer runs its project, branch and pull request chips under its buttons when
  the window is narrow. The chat's name shortens first, and goes rather than show a letter or two;
  then the branch name shortens, the chips drop their words, and the project's name shortens last.

## 0.9.4 (24 December 2026)

- Claude Code and Codex now work in Full access by default when they work in a chat's folder: they
  edit files and run commands without asking first. Your ask rules, Claude Code's safety checks and
  its questions still ask, and Undo puts files back. If you'd picked a mode before, you keep it.
  To be asked again, pick Ask on the chip by the hammer for one chat, or in Settings → Tools,
  which now has a row for each: Claude Code in a folder and Codex in a folder. Ask first and Allow
  are called Ask and Edits now, as on the chip.
- The mode menu by the hammer lines its rows up with its heading, with a check on the right for
  the mode in use, and its Default row says which setting it follows.
- Link folder… now lists every other folder you've used under Earlier, below Choose in Finder…,
  so an old project is a scroll away without typing its name. Click one to link it.
- When Claude Code needs a token, a password or a one-time code to run a command (publishing your
  app, say), it asks on a card with a hidden field instead of asking you to paste it into the chat.
  What you type goes straight to the command: Claude Code only learns where to find it, never the
  value, and it's only there while a command you allowed runs. Every command that could read it asks
  you first, even in Full access or when your own Claude Code settings allow the command, and it's
  forgotten when the reply ends.
- A chat linked to a folder in a git repo shows its branch beside the folder chip, with ↓ and ↑
  for commits to pull and to push. Click it to switch branch, pull, or type a name to make a new
  branch. Branches only on GitHub are listed too, and switching to one makes your own copy. Pull
  only ever fast-forwards, so it never makes a merge or leaves a conflict. ⌘K has Switch branch…,
  Pull branch and Copy branch name.
- When the branch has a pull request, a chip beside it shows its number in GitHub's colours (green
  open, purple merged, red closed, grey draft) with a dot for its checks. Click it to open the
  pull request on GitHub. A pull request stacked on others says where it is ("2/3"), and clicking
  it lists the whole stack. This needs GitHub's `gh` command signed in. In the small window, a new
  chat's Temporary switch shows just its ghost while these chips are there, to make room.
- The `@` menu now lists other folders you've used and your other chats below the files, so you
  can point at another project: type `@pock` and pick `pockagent`. Before you type, the latest few
  of each are at the bottom. Files in the chat's folder and typed paths work as before.
- A chat you link from the `@` menu, or by pasting its link, now sits in your message as a link
  with a chat icon instead of a chip above it. ⌘-click it to open that chat, and your draft is
  still there when you come back. Once sent, the chat's name in your message is a link that opens it.
- Hold ⌘ over a file, folder or chat link in your message and it underlines with a pointer, so you
  can see what ⌘-click will open.
- ⌘K's highlight jumps straight to the next row again instead of sliding there.
- Link folder… finds any folder you've used when you type part of its name, not just the three
  most recent. Typing `liamo` after `~/` finds `~/Documents/dev/liamo.co`.
- In Link folder…, type or paste a folder's whole path and ↩ links it, rather than going into it.
  A pasted path replaces what's in the search, so there's no need to clear it first, and paths
  copied from Terminal (quoted, or with `\ ` before spaces) or as `file://` links work as they are.

## 0.9.3 (23 December 2026)

- The app icons in ⌘K's Open folder in… are as big as the other rows' icons, not smaller.
- xAI is called SpaceXSI now, its new name (SpaceX Super Intelligence), with its new symbol. Your
  key, models and chats carry on as they were, and ⌘K still finds it if you type xAI.
- Ask for a picture in any chat ("make me a picture of a lighthouse at dusk") and the reply shows
  it, with Copy and Save, and the prompt that was sent. OpenAI's, Gemini's or SpaceXSI's image model
  draws it, whichever you have a key for; pick one in Settings → Tools → Make images. Each picture
  costs a few cents and shows in Usage, and past a spending limit none is made, even in a Claude Code
  chat.
- Ask for a picture changed ("make it bluer", "add a hat"), one the model made or one you attached,
  and it's sent back to the image model with what to change. Edit this on a made picture attaches
  it, so you only have to say what's different.
- Settings → Tools → Search by meaning picks the embedding model pockagent will use to search your
  files by what they mean, not only their words: one on your Mac with Ollama or LM Studio (free,
  and nothing leaves), or OpenAI's or Gemini's. Try it shows how alike two sentences are to it.
- Give a project a knowledge folder (Settings → Projects → Knowledge folder) and its chats search
  your notes, PDFs and documents there before answering, by meaning and by keyword, and say which
  file each answer came from. With OpenAI's or Gemini's embeddings, it tells you what indexing the
  folder would cost and waits for your yes; with a model on your Mac it's free and nothing leaves.
  Files you add, edit or delete there are indexed on their own, What's indexed lists every file and
  how much space the index takes, and removing the folder deletes its index. Hidden files and
  folders, and files that may hold a key or a login, are never read. Chose Keyword only? Index
  again asks again.

## 0.9.2 (23 December 2026)

- pockagent now keeps a short log of what it did (when a reply or an MCP server failed, a window
  crashed and the like), without your chats or keys. Report a problem includes its last lines for
  you to read before you send, and Settings → About → Log shows it in Finder.
- A spending limit now does more than warn. Past it, background tasks and scheduled prompts stop,
  and sending asks first: press ↩ again to send anyway, which keeps going until the day or month
  ends. Regenerate, Rerun with model, Continue and editing a message offer Keep going too.
  Claude Code, Codex and models on your Mac never stop, since they cost nothing more.
- ⌘K can open a chat's folder in VS Code, Cursor, Windsurf, Zed, Sublime Text, Xcode, Finder,
  Terminal, iTerm, Ghostty or Warp, whichever you have, each with its own icon. Type "open in vs" or just
  "zed", or pick Open folder in… for the list, the app you use most at the top.
- With a folder linked, ⌘K can also copy its path, and start a new chat in the same folder
  ("New chat in liamo.co"), with its project's settings if it's a project.
- ⌘K → Open on GitHub… opens a linked folder's repo, its branch, the branch's pull request (or a
  new one for it), and the repo's pull requests, issues and Actions. The pull request needs
  GitHub's `gh`; the rest only needs git.
- ⌘P finds a file in the linked folder, as in an editor, searching the way `@` does. ↩ opens it in
  your editor, ⌘↩ attaches it, and ⌘Y shows it in Quick Look. It's in ⌘K as Find file in folder….
- With Settings → Editor on Default app, opening a code file (from ⌘P, or Open in your editor
  under a reply's changes) uses an editor you have, or TextEdit, rather than whatever app macOS
  pairs with it, so a script is shown, never run. Documents still open in their own app.
- ⌘K looks livelier: each command's icon sits in a small coloured tile by what it's about, the
  highlight slides from row to row with a red bar on its edge, and settings like "Appearance"
  show their value on the right.
- A new chat no longer says "New chat" in the title bar. In a small window with the Folder
  and Temporary buttons and another chat running, it was cut down to its first letter.
- Add login for Claude Code says how to keep your instructions in the new login: since Claude
  Code 2.1.347 a second login doesn't read the ones in ~/.claude.
- A Claude Code older than 16 November can't take your MCP servers now, which keeps their keys
  off its command line; a chat says to update it.
- pockagent no longer keeps a second copy of an update once it's installed, about 120 MB in
  your Caches folder, and gives back the memory it used reading an Office file after a few
  minutes.
- Claude Opus 5.6 and Sonnet 5.6 work with your Anthropic key at every thinking level. They
  always think, so Off asks for as little as they'll do; before, Off was refused.
- A chat on Codex no longer carries the memories you've turned on in Codex itself, which Codex
  can now fill from Claude Code's. It sends only what pockagent shows you; pockagent's own memory
  is the one a chat uses. Working in a folder keeps Codex as you've set it up.
- Settings → General links to Agent Path, a VS Code extension that sends the lines you've
  selected to pockagent. Its × hides it for good, and Settings → About → VS Code extension always
  has the link.
- You can install pockagent with Homebrew. The README has the three commands:
  `brew install --cask pockagent` is the last. It still updates itself.
- Long lines in an edit's diff now wrap, rather than running off the side of the card. A wrapped
  line carries on a little past its own indent, so it still reads as one line.
- In a code block with Wrap on, tabs line up as they do with it off, and a deeply indented line
  in a narrow window starts at the edge again, rather than part way across.
- The `pockagent` command-line tool no longer waits forever when a reply fails before it starts:
  it prints why. A reply you stop in the app now says "Stopped in pockagent." and exits 130.
- `pockagent ask -- …` takes everything after `--` as the question, even `--json`. `--model`
  or `--chat` with nothing after it, or `--model` with `--chat`, now says what's wrong.
- `pockagent ask … | head` stops quietly, rather than printing an error, and stops the reply.
- Piping in more than 2 MB now says that only the first 2 MB went with it.
- Settings no longer says a new terminal won't find `pockagent` when your `~/.zshrc` puts
  `~/.local/bin` on your PATH.
- `pockagent ask -c "…"` carries on the last chat you asked in from the terminal.
- `pockagent ask -f photo.heic -f report.pdf "…"` attaches files: images (made small enough to
  send, HEIC included), PDFs, Word, Excel and PowerPoint files, and text files.
- `pockagent ask -t "…"` asks in a temporary chat, which is gone once the reply ends.
- `pockagent models` lists the models `-m` takes, with your default starred.
- In a terminal, `pockagent ask` shows what the reply is doing ("Thinking…", "Read
  package.json") until it starts writing.
- `pockagent ask --schema event "lunch with Sam friday"` answers as JSON that fits: give it a
  JSON Schema, a `.json` file of one, or the name of a shape (Event, Contact, Reminder, or one of
  your saved prompts'). It exits 1 when the reply doesn't fit, so scripts can rely on it.
- `pockagent ask --here "…"` asks in a chat linked to the folder you're in, so the model can read
  and change its files. `--folder DIR` does the same for another folder.
- `pockagent ask -p Summarise "…"` runs a saved prompt, with what you type as its text.
  `pockagent prompts` lists them.
- When a tool wants to run, `pockagent` asks you in the terminal: y once, a always in this chat,
  n no, or type why not. Questions and plans still wait for you in the app.
- `pockagent ask` now says when it doesn't know an option, rather than sending it as part of the
  question.
- Pressing ⌃C straight after `pockagent ask` now always stops the reply, and piping in too much
  no longer leaves an empty chat behind.
- `pockagent chat` talks back and forth in one chat right in the terminal, until ⌃D or `/exit`.
  `/new` starts another, `/open` shows it in the app, and it takes `ask`'s options.
- `pockagent search octopus` finds chats by what was said in them; with no words, it lists your
  latest. `pockagent show ID` prints a chat as Markdown (with no ID, the last one from the
  terminal).
- Tab completion for zsh: put `eval "$(pockagent completion zsh)"` in `~/.zshrc`, after
  `compinit`. It completes commands, options, your models and your saved prompts.
- When a new terminal won't find `pockagent`, Settings → General has an Add to PATH button, which
  adds its folder to your `~/.zprofile` (or `~/.bash_profile` for bash).
- `pockagent` no longer garbles a character like € or an emoji now and then, in what you pipe in
  or in the reply it prints.

## 0.9.1 (21 December 2026)

- Picking a mode while Claude Code or Codex is working now counts straight away. Switch to Full
  access while it's waiting on you, and the call it was asking about goes ahead.
- Full access is no longer red.
- When two of your providers have a model of the same name, the chat list says which one a chat
  uses: "Opus 5.5 · Claude Code" rather than just "Opus 5.5".
- Right-click a chat in the sidebar for its menu. The menu can now copy the chat's link or ID:
  paste the link into another chat's message box to link the chat in.
- Ask in words to carry a chat on in another one ("can we continue this in a new thread?") and
  the model starts it for you, in the background, with this chat linked in. Models can also mark
  chats done, and find and read your other chats. The reply shows what changed, with Undo. Works
  with your own keys and Claude Code; Codex later. Turn it off under "Your chats" in a model's
  tools.
- Keyboard shortcuts… (⌘K) is easier to read: each key sits on its own keycap, every shortcut and
  section has an icon, the section names stay in view as you scroll, and the list runs down to
  the bottom of the window.

## 0.9.0 (21 December 2026)

The first public beta. pockagent is a chat app that lives in your Mac's menu bar: press a key
from any app, ask a model, and paste the answer back where you were. It has no account or server
of its own. It talks straight from your Mac to the providers you connect, and your chats stay on
your Mac.

It needs macOS 15 or later on Apple silicon. Apple Intelligence needs macOS 26.

- **From anywhere.** ⌃⌥Space shows or hides the chat, and ⌃⌥Q asks a quick question. ⌘↩ pastes
  the reply into the app you came from. Bring a screenshot, the text you selected, files or
  pictures with you.
- **The models you already have.** Your Claude or ChatGPT plan, through the Claude Code or Codex
  you've signed in to. Your own keys for Anthropic, OpenAI, Gemini, xAI and OpenRouter. Or models
  on your Mac: Apple Intelligence, Ollama and LM Studio. Switch model mid-chat, press ⇧⌘M, or star
  your favourites and switch with ⌥⌘1 to ⌥⌘9.
- **Tools.** Models can search the web, read pages, run code, look at your calendar and
  reminders, and use MCP servers and skills. You choose which tools each model gets.
- **Work in a folder.** Point a chat at a project, or one you've used before in a click, and Claude
  Code or Codex reads and edits it.
- **Voice.** Speak your messages, hear replies read aloud, or talk back and forth.
- **Find anything.** ⌘K jumps to a chat, a setting or a command, and `model:` or `thinking:` in it
  changes them. Search every message, sort chats into folders and tags, and move finished ones to
  Done.
- **Private.** Chats are encrypted on your Mac and keys are kept in the macOS Keychain. Temporary
  chats aren't saved at all. Export everything, or delete it, whenever you like.
- **Your chats stay reachable.** If the file your chats are in is damaged, pockagent still opens and
  says so, so you can restore a backup. If it can't open them at all, you can try again or start
  fresh with them set aside in pockagent's data folder, not deleted. If another app has the file
  locked, it says that, rather than asking for your recovery code. Once you have a few chats, a
  new chat asks you to save that recovery code, until you do.
- **Keeps itself up to date.** New versions download in the background and install when you quit,
  or when you choose Restart to Update in the menu bar menu.
- **Tell us what broke.** Report a Problem, in the menu bar menu, opens a GitHub issue filled in
  with your version and setup, for you to read and send. Crash reports stay on your Mac.
- **Yours to style.** Light or dark, themes and your own accent colour, text size and density.
