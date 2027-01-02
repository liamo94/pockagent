# History

Every roadmap task we've finished, moved or dropped, phase by phase, with the PR that did it.
[ROADMAP.md](ROADMAP.md) lists only what's left, and [DECISIONS.md](DECISIONS.md) says how the app
works now; this says what we built, in what order, and when. Git has the rest: `gh pr view <n>`
shows a PR's full description.

When a task ships, add it here under its phase, with its PR, in the same PR that ships it. A task
that moves or is dropped gets a line too, saying where it went and why.

Task numbers stay as the roadmap gave them. A few were reused after their first task shipped or
moved (Phase 2's while its list was still settling, 3.11, 4.25, 7.8 and 7.18); each line here is
the task as it was when it was done.

## Before the roadmap (November to 3 December 2026)

- **Architecture overhaul:** the `core/` layer, message parts, the agent loop, providers as data.
  #1
- **Fixes from the first code review:** bugs, smaller issues and layout. #2
- **The feature catalogue** (FEATURES.md), and the roadmap broken into numbered tasks. #3, #4

## Phase 0: Finish PR #2 (3 December 2026)

PR #2 merged before it was tried in the running app, so this phase checked it and cleared what its
review found.

- **0.1 Check PR #2 in the app.** Tried with the Mock provider on a copy of the data, which found
  three bugs (fixed in #9). The checks a script couldn't reach (real keypresses, the global
  hotkeys) were left for trying by hand, and the phase was marked done in #10.
- **0.2 Keep a restored chat's place:** the list sorts by each chat's newest message. #5
- **0.3 Run the 30-day purge once a day,** not only at launch. #5
- **0.4 Test `ChatRunner`'s run-registry guard.** #5
- **0.5 Switch to `safeStorage.decryptStringAsync`,** which made `SecretStore` async. #5
- **0.6 Set our own app menu,** replacing Electron's default (its ⌘R reloaded the window). #5

Also in this phase, added to the plan in #6 and #8: **Archive chats, and a running status you can
see** (briefly tasks 2.7 and 2.10). #7

## Phase 1: Reliable chat (3 to 4 December 2026)

Long chats keep working, and errors say what to do next. One PR a task, then a review.

- **1.1 Mock provider in dev mode:** scripted replies and errors on demand, pulled forward so
  Phase 0 could be tried for free. #9
- **1.2 Per-chat drafts.** #10
- **1.3 Map raw provider errors** and **1.4 Errors with an action:** errors sorted by kind, with a
  fix offered beside each. #11
- **1.5 Retry with backoff,** showing the wait. #12
- **1.6 Continue a cut-off reply** in place. #13
- **1.7 Store each model's context limit** from models.dev. #14
- **1.8 Estimate tokens** for a context. #15
- **1.9 Warn near the limit,** above the composer. #16
- **1.10 Summariser:** a cheap model sums up a run of messages. #17
- **1.11 Compaction:** long chats summarise their older messages. #18
- **1.12 Compact and Copy summary in ⌘K.** #19
- **1.13 Review** of the phase. #20

Then a refactor from an architecture review, in four PRs (see
[The architecture review](#the-architecture-review-4-december-2026) below): quick fixes #21, one status per chat #22, main pushes what it
knows #23, a UI tidy-up #24.

## The architecture review (4 December 2026)

This was docs/REFACTOR_LOG.md until 20 December 2026.

From an architecture review on 2026-12-04: maintainability, how easy the code is to follow, React
habits (effects, accidental state machines), library use, and how easy it is to change. Work
through it phase by phase; tick items off and note anything that changed on the way.

What's already good, so it stays that way: the layers and the ESLint rules that keep them apart,
`shared/message-parts.ts` used by both sides, the hand-written agent loop, the settings schema,
and the AI pieces named after their concepts.

### Phase 1: cheap fixes, no change in behaviour

- [x] **`API_METHODS` only checked a subset.** Adding a method to `PockagentApi` and forgetting the
      list compiled, then failed at runtime. It's now an object of `true`s checked with
      `satisfies`, so a missing or extra method fails typecheck. (`shared/api.ts`, `preload/index.ts`)
- [x] **Composer auto-grow used an effect.** Replaced with CSS `field-sizing: content`
      (`field-sizing-content` in Tailwind), which Electron's Chromium supports. (`Composer.tsx`)
- [x] **`init()` ran from an effect, guarded by a flag** so StrictMode's double effects didn't
      subscribe twice. It now runs once in `main.tsx`, before React renders. (`main.tsx`, `App.tsx`,
      `store.ts`)
- [x] **`sameModel` lived in the UI**, while core compared `providerId` and `modelId` by hand in
      five places. Moved to `shared/model-ref.ts` and used everywhere.
- [x] **Two functions called `addUsage` with different signatures** (agent loop and ChatRunner).
      Now `core/ai/usage.ts`: `fromSdkUsage` converts the AI SDK's shape, `sumUsage` adds two.
- [x] **Listing providers decrypted every API key** just to show "Key ending 4f2a", and
      `models()` lists providers on every reply, context check, title and summary. `KeyVault`
      now remembers the hint after the first decrypt. (`main/keys.ts`)

### Phase 2: one run state per chat

- [x] **"Is this chat busy?" had several answers**: `statuses[id] === 'streaming'`, the last
      message's status, `ChatRunner.isRunning`, plus `compacting` and `retries` maps in the UI.
      Now `ChatStatus` (`shared/chat-status.ts`) is one union per chat: `replying` (with an
      optional `retry` note), `compacting`, `unread`, `error`. The `compacting` and
      `message-retrying` events are gone, and `isBusy`, `useBusy` and `STATUS_LABELS` answer
      everything else. Unread and error stayed in the same union: a chat is never both busy and
      unread, so one state is simpler than two.
- [x] **`ChatRunner.run` was ~100 lines** with six `let`s and a `for (;;)`. Now `reply()` reads top
      to bottom: `attempt()` returns `{ ok } | { ok: false, kind }`, the too-long retry is one
      `if`, `ending()` decides what's saved, and `finish()` releases the chat and settles its
      status together. `begin()` refuses a second run while one holds the chat, which replaced
      the old "only clear your own run" guard. Compactor no longer plans or reports progress;
      the runner plans and sets the status around it.

### Phase 3: main pushes what it knows

- [x] **ContextWarning refetches from an effect** whose deps (`settled`, `messages.length`,
      `last?.id`, `model`) guess when the size changes. Main knows when it changes; push a
      `context-size` event instead.
      _Done: ChatService measures the open chat on `setViewing` and after it's saved, and pushes
      `context-size`. `messages.contextSize` left the UI API._
- [x] **Snapshot and delta race (not reproduced).** Loading messages mid-reply (opening the chat,
      `messages-changed`) takes main's snapshot when the request arrives. Deltas sent before the
      reply reaches the UI apply to the old list and are then overwritten, so text can skip until
      `message-updated` at the end. Add a sequence number per run, or an offset to `append`
      updates, so stale deltas are dropped or a gap is noticed.
      _Done: `message-delta` carries `seq`, a reply fetched mid-stream carries how many it
      includes, and `applyDelta` skips old ones or reports a gap, which refetches the chat._
- [x] **`chats-changed` is emitted by hand** in 10 places across `main/api/chats.ts` and core.
      Emit it from the store after writes so a new mutation can't forget.
      _Done: `ChatStore.onChange` reports each write; ChatService sends one `chats-changed` per
      burst of writes._

### Phase 4: UI tidy-up

- [x] **⌘K state is split** across `paletteOpen`, `palettePage` (store) and `query` (local), reset
      three slightly different ways (⌘K doesn't clear the query). Use
      `palette: { page } | null` and key the body on open.
      _Done: `palette` in the store; `PaletteBody` is keyed on the page, so its search starts
      empty on every open and every list._
- [x] **`focusRequest` is an event stored as a counter.** Register a focus callback instead.
      _Done: the composer's textarea registers through `composerRef`, and `autoFocus` covers
      mounting._
- [x] **Three copies of inline rename/edit** (Header title, Sidebar row, user message) that have
      already drifted. Extract `<InlineEdit>`, with `draft: string | null` instead of
      `editing` + `draft`.
      _Done: `useInlineEdit` holds the draft and the keys for all three; `<InlineEdit>` is the
      one-line box the two renames share._
- [x] **`AddKeyForm` and `ConnectCliProvider` hand-roll pending + error state.** Use React 19's
      `useActionState`.
- [x] **Components call `useStore.setState` directly** (view, clipboardOffer, dismissedWarnings)
      next to existing actions. Use actions. Move delete-with-undo into the store like archive.
- [x] **A repeated small-button class string** (4+ copies). Add a `Button` variant.
      _Done: `variant="quiet"` with sizes `action` and `icon-action`. The outline buttons hard-
      coded to `h-6` use the existing `xs` size, which also makes their text `text-xs`._
- [x] **CommandPalette is always mounted** and rebuilds its commands on every streamed token.
      Render the body only while open.
- [x] **`main/index.ts` relies on declaration order**: ChatWindow's callbacks use `chats` and
      `providers` declared later, and `window` reads like the DOM global. Have ChatWindow emit
      events and subscribe once everything is built.
      _Done: `chatWindow.onShown(…)` is subscribed after everything it uses is built, and
      `window` is `chatWindow` in main and `AppContext`._
- [x] **`canCompact` copied `planCompaction`'s rule.** Done on main in #20: both use
      `compactionRange` in `shared/compaction.ts`.

### Later

- [x] Markdown re-parses the whole reply on every token. Memoise per block (like `streamdown`)
      if long replies get slow.
      _Done in 5.1 (#84): finished blocks render once, and only the last one is parsed again._
- [ ] UI store tests and splitting `store.ts`: moved to ROADMAP, Ongoing: code health (20 December
      2026).

## Phase 2: Keyboard and ⌘K (4 to 5 December 2026)

Every command in one list, reachable from the keyboard. #30 fixed the task numbers so they no
longer shift as tasks ship.

- **2.1 Every command in the registry** and **2.2 ⌘K reads the registry.** #25
- **2.3 In-window shortcuts read the command list,** and Settings can change them. #26
- **2.4 Fuzzy matching and recently used first.** #27
- **2.5 Search models and chats from the top level,** and an "Open chat…" page. #28
- **2.6 Chat actions, 2.7 Copy and 2.9 Getting around in ⌘K.** #29
- **2.8 App actions in ⌘K.** #30
- **2.10 Export chat** and Open in editor. #31
- **2.11 Quick switching:** ⌃Tab and ⌘1 to ⌘9. #32
- **2.12 Shortcut cheat sheet** on ⌘/. #33
- **2.13 Default shortcuts for the new commands:** ⌘⇧C, ⌘R, ⌘\\, ⌘⌫. #34
- **2.14 Move between messages** with ⌥↑ and ⌥↓, then C, E, R. #35
- **2.15 Find in chat** on ⌘F, with the CSS Custom Highlight API. #36
- **2.16 Message actions show on focus,** not only on hover. #37
- **Review** of the phase. #38

## Phase 3: Tokens, cost and the inspector (5 to 6 December 2026)

See exactly what goes to the model and what it costs. The order agreed first: a Phase 2
carry-over (a toast when a global shortcut fails, #39), 3.11, the usage groundwork (#41), then
3.6, 3.1, 3.2 with 3.3, 3.9, 3.4, 3.7, 3.8, 3.5 and 3.10. Reviews after 3.1 to 3.3 and at the end.

- **3.11 Limits for Claude Code's models.** #40
- **Usage groundwork:** prices saved with usage, cache writes counted, broken-off replies
  estimated. #41
- **3.6 Tokens and cost on each message,** and the chat's total. #42
- **3.1 Record each request,** in memory. #43
- **3.2 Inspector panel** and **3.3 Raw stream view.** #44
- **Review** of 3.1 to 3.3. #45
- **3.9 Prompt caching:** Anthropic cache breakpoints. #46
- **3.4 Prompt diff** in the inspector. #47
- **3.7 Chat info in ⌘K.** #48
- **3.8 Token counter in the composer,** and exact counts in Chat info. #49
- **3.5 Replay a request** from the inspector. #50
- **3.15 Tell the model it has no tools.** #51
- **3.16 The biggest messages in Chat info.** #52
- **3.17 How far off the estimate runs:** our estimate beside the provider's count. #53
- **3.18 Compare a replay's reply with the original,** and stop one. #54
- **3.10 Usage:** every model call logged, and a dashboard. #55
- **Review** of the phase. #56
- **Moved:** 3.11 (reused: check Claude Code's too-long refusal), 3.12 why a request missed the
  cache, 3.13 keep the cache across a pause and 3.14 automatic caching went to Phase 6 as 6.14 to
  6.17, to try together with real keys.

Then Liam's new ideas went into the plan (#57).

## Phase 4: Faster quick loop (6 to 7 December 2026)

The order agreed first: 4.7 with 4.8, 4.1 (with a per-chat system prompt, pulled forward from
6.2), 4.2, 4.3, 4.4, a review, then 4.5, 4.6, 4.10 to 4.15 and 4.16 last. Reviews came after 4.4,
after 4.11, after 4.12 to 4.15, and twice at the end.

- **4.7 Message history** and **4.8 Queue a message:** ↑ recalls sent messages, and a message can
  wait behind a reply. #58
- **4.1 Saved prompts:** first a chat's own system prompt (#59), then saved prompts in Settings
  (#60).
- **4.2 Slash commands:** saved prompts from a / menu and ⌘K. #61
- **4.3 Act on selected text** in any app (⌃⌥A). #62
- **4.4 Screenshot to ask** (⌃⌥S). #63
- **Review** of 4.1 to 4.8. #64
- **4.5 Paste options:** plain text, only the code, any reply. #65
- **4.6 Quick answer mode** (⌃⌥Q), with ⌃⌥A in the same view. #66
- **4.10 PDFs:** the file to models that read them, the text to the rest. #67
- **4.11 Office files and CSV,** as text. #68
- **Review** of 4.5 to 4.11. #69
- **4.12 Folders,** as a file tree plus the files you tick. #70 (with 4.25, what an `@path` tells
  the model)
- **4.13 Audio,** transcribed when you attach it. #71
- **4.14 A page from a link,** attached as its article. #72
- **4.15 Open an attachment:** Quick Look, its text, its app. #73
- **Review** of 4.12 to 4.15. #74
- **4.16 Attach… in ⌘K.** #75
- **End-of-phase review** (#76), which also fixed 4.18 (know when ⌘C copied nothing), 4.24 (the
  answer view's fade hands focus back only if it has it), 4.32 (quarantine copies opened in their
  app), 4.33 (the length of audio the window can't read), 4.34 (notice when Quick Look closes),
  4.35 (links in a page's tables) and the tip part of 4.23 (save old Office files in a format we
  read).
- **4.31 Open a message's attachment from the keyboard** (O). #77
- **4.36 The attach button offers every way.** #78
- **4.17 Placeholders in saved prompts.** #79
- **4.20 Ask about a screenshot in the answer view.** #80
- **Second end-of-phase review,** of #77 to #80. #81
- **Dropped:** 4.37 switching apps from the keyboard: Liam checked that ⌘Tab hides the window,
  as a click does (#77).
- **Moved** at the end-of-phase review (#76): 4.9 format your own messages → 5.12; 4.19 a model for
  quick answers → 6.24; 4.28 transcriptions in the inspector → 6.25; 4.29 audio in saved prompts →
  6.26; 4.21 scans → 8.9; 4.22 pictures in Office files → 8.10; 4.23 more document formats → 8.11;
  4.25 ticked files as they are when you send → 8.12; 4.26 video files → 8.13; 4.27 who said what
  → 8.14; 4.30 pages that need JavaScript → 9.20.

Then Liam's ideas before Phase 5 (#82), and window polish from the Ongoing list: quieter numbers,
a margin round the window, drag by the title, and the Mangle theme (#83).

## Phase 5: Better replies (7 to 8 December 2026)

The order agreed first: 5.1, 5.2, 5.3, 5.4, 5.8, 5.5, a review, then 5.6, 5.10, 5.7, 5.9, 5.12,
5.13 with 5.14, 5.11, and a review at the end. The mid-phase review put its follow-ups 5.16, 5.15
and 5.17 before 5.6.

- **5.1 Cheaper streaming:** finished Markdown blocks render once, deltas apply once a frame. #84
- **5.2 Long chats:** only the messages on screen render. #85
- **5.3 Code block wrap toggle.** #86
- **5.4 Tables** that fit, with copy and paste as Markdown, TSV or CSV. #87
- **5.8 Links** that say where they go. #88
- **5.5 Maths** with KaTeX. #89
- **Review** of 5.1 to 5.5 and 5.8. #90
- **5.16 Keep what you opened in a message** while you scroll. #91
- **5.15 Long code blocks while they stream,** a run of lines at a time. #92
- **5.17 Display maths that hugs its `$$`.** #93
- **5.6 Mermaid diagrams,** drawn once their block is finished. #94
- **5.10 HTML and SVG preview** in a sandboxed frame. #95
- **5.7 Images in replies:** data: images at once, web images on click. #96
- **5.9 Copy and paste as formatted text** and Markdown at once. #97
- **5.12 Format your own messages:** Markdown, a preview, help typing code. #98
- **5.14 The shot in a screenshot's quick answer.** #99
- **5.13 Shrink images without waiting:** dropped, since shrinking measured about 50 ms; the slow
  case was from before 5.1. #99
- **5.11 Read PDFs and Office files off the main thread:** Office files in a worker thread, PDFs
  measured and left in main. #100
- **End-of-phase review.** #101
- **5.18 Links in a preview** and **5.19 WebRTC in a preview:** a preview's scripts run once you
  ask, and its links open. #102

Then exporting part of a chat, a vault and the release steps went into the plan (#103), and the
clipboard chip switch (then numbered 7.8: turn the clipboard chip off) shipped early, at Liam's
request (#104).

## Phase 6: Model and context controls (8 December 2026)

The order agreed first, one PR a task: group A (6.1, 6.2, 6.24, 6.3, 6.4) and group B (6.5, 6.6,
6.8, 6.7, 6.9), then Review 1; group C (6.10, 6.12, 6.13, 6.11, 6.21, then 6.28), reviewed on its
own; group D (6.23 with 6.22, 6.25 with 6.26, 6.18, then 6.29 and 6.34), then Review 2; group E,
the experiments with real keys (6.27, 6.19, 6.15, 6.16 with 6.17, 6.20, then 6.37), then the
end-of-phase review; and 6.38 to 6.40 to finish.

- **6.1 Reasoning controls:** each chat has a thinking level, and replies say what was sent. #105
- **6.2 Personas:** a system prompt with the model and thinking level it suits. (The per-chat
  system prompt half went to 4.1.) #106
- **6.24 A model for quick answers,** with its own thinking level. #107
- **6.3 Pinned context:** a note or a message's text, sent with every request. #108
- **6.4 Memory across chats.** #109
- **6.5 Edit any message,** which starts a branch beside it. #110
- **6.6 Alternate reply branches:** regenerate any reply as another version, and keep a replay as a
  reply. #111
- **6.8 Rerun with model,** as another version. #112
- **6.7 Fork from a message, and Move to a new chat,** with summaries in chunks. #113
- **6.9 Side by side:** a second model answers each message too. #114
- **Review 1** of groups A and B. #115
- **6.10 Capability checks** before sending. #116
- **6.12 Gemini and OpenRouter,** built against mocked responses. #117
- **6.13 Local models:** Ollama and LM Studio, built against mocked responses. #118
- **6.11 Structured output:** saved prompts with a reply shape. #119
- **6.21 Apple Intelligence,** through Shortcuts (later replaced by 7.13's Swift helper). #120
- **6.28 Delete a branch.** #121
- **Review** of group C. #122
- **6.22 Switch a sent PDF to text** and **6.23 Chat info's biggest messages, as they're sent.**
  #123
- **6.25 Transcriptions in the inspector** and **6.26 Audio in saved prompts.** #124
- **6.18 A spending limit.** #125
- **6.29 Describe images for models that can't see.** #126
- **6.34 A reply shape for any message.** #127
- **Review 2** of group D. #128
- **6.27 The effort Claude Code really used,** with 6.14's findings (Claude Code's too-long
  refusal already reads as too long). #129
- **6.19 Find where tokens go to waste:** Claude Code reads the chat from its cache, and its side
  call is gone. #130
- **6.15 Why a request missed the cache,** in the inspector. #131
- **6.16 Keep the cache across a pause:** the prompt cache kept for an hour, with 6.17's findings
  (automatic caching alone lost the system prompt's cache after an edit, so our breakpoints stay
  and there's no switch). #132
- **6.20 Coming back to a long chat:** what the next message will cost. #133
- **6.37 Describe a saved prompt's images** when you add them. #134
- **End-of-phase review.** #135
- **6.38 Titles from the cheapest small model.** #136
- **6.39 Off for Claude Code.** #137
- **6.40 A transcript note for every Claude Code call.** #138
- **Moved** at the group C review (#122): the tries against the real thing and what waited on them
  went to Phase 7: 6.30 try Gemini and OpenRouter with real keys → 7.8; 6.31 prompt caching for
  Claude through OpenRouter → 7.9; 6.32 try Ollama and LM Studio for real → 7.10; 6.33 LM Studio's
  window → 7.11; 6.35 try Apple Intelligence for real → 7.12; 6.36 a Swift helper for Apple
  Intelligence → 7.13.

## Phase 7: Privacy (8 to 9 December 2026)

The order agreed first: the privacy tasks 7.1 to 7.4, Review 1; one sitting with keys and the
Claude Code plan (7.15, 7.14, 7.8, 7.9); the local ones (7.10 to 7.13 and 7.7, then 7.6); and an
end-of-phase review. 7.8 and 7.9 waited for Gemini and OpenRouter keys, so 7.17 and the local
tasks came first. 7.8 to 7.13 came from Phase 6, which built those providers without trying them
for real. Liam added Gemini and OpenRouter keys at Review 2: 7.8 used only free models, and 7.9 had
up to $1 on OpenRouter for its paid Claude calls (it spent $0.0016). Reviews ended up after 7.1 to 7.4, after 7.6 to 7.17, after 7.8, 7.9 and 7.18,
and at the end.

- **7.1 Redact secrets before sending:** find them, and offer to mask them. #139
- **7.2 Temporary chats,** kept in memory until you leave them. #140
- **7.3 Keep chats for a set time,** then erase them for good. #141
- **7.4 Encrypt the chat database,** with the key in the Keychain. #142
- **Review 1** of 7.1 to 7.4. #143
- **7.15 A recap in the right voice.** #144
- **7.14 Claude Code's thinking in the reply.** #145
- **7.17 Moving or recovering the database key:** a recovery code. #146
- **7.10 Try Ollama and LM Studio for real.** #147
- **7.11 LM Studio's window:** pockagent loads and unloads its own model. #148
- **7.13 A Swift helper for Apple Intelligence.** #149
- **7.7 Transcribe on your Mac.** #150
- **7.6 Local-only mode.** #151
- **7.16 Check the rest of what's sent for secrets:** pins, memory, system prompts, personas. #152
- **Review 2** of 7.6 to 7.17. #153
- **7.8 Try Gemini and OpenRouter with real keys.** #154
- **7.9 Prompt caching for Claude through OpenRouter.** #155
- **How a model works,** a concept page, and the learning log. #156
- **7.18 Show thinking wherever the provider offers a summary** (first: thinking at Default on an
  Anthropic key). #157
- **Checkpoint review** of 7.8, 7.9 and 7.18. #158
- **7.20 A new recovery code.** #159
- **7.22 Stop a transcription.** #160
- **7.23 Prices for long prompts.** #161
- **7.24 A chat's model when the pickers hide it.** #162
- **Final review** of 7.20 to 7.24. #163
- **Moved or dropped:** 7.5 lock with Touch ID → Later (at the start of Review 1); 7.12 try Apple
  Intelligence through Shortcuts, dropped when the Swift helper (7.13) replaced Shortcuts; 7.19
  bring back chats set aside → Later and 7.21 what Apple's framework added in macOS 27 → 9.23 (both
  at Review 2).

Then ⌘K, several keys per provider and back from Settings went into the plan (#164), and Liam's
ideas before Phase 8 (#165).

## Phase 8: Files and folders (12 to 13 December 2026)

Planned with Liam before any code, in ROADMAP.md until the phase ended: four groups, a review after
each of the first three and one at the end. A, ⌘K first, since most of the phase's features are
⌘K pages, with the Fix-first items that touch its keys and search; B, folders; C, accounts,
projects and handing off, with the rest of 8.15; D, documents and audio. Decided while planning: a
project is a folder, not a group; linking a folder sends the model nothing by itself; Claude Code
keeps running in an empty folder until Phase 9 decides whether it runs in the linked one, since
loading a repo's own settings would load its hooks; and each extra key is its own provider. Group
D got a review of its own too, so reviews ended up after each group and at the end. 8.13 and 8.14
were to be one paid OpenAI sitting, but OpenAI's speaker model is going with no replacement, so
8.14 went to Google.

- **Back to the chat from Settings, by keyboard** (Fix first): ⌘, toggles Settings, ⌘[ goes back.
  #166
- **No default shortcut for Delete chat** (Fix first). #167
- **Active chats first in search** (Fix first). #168
- **Remember Pin window** (Fix first). #170
- **Switch models in a key** (Fix first): ⌘M, and Previous model on ⌃⌘M. #171
- **8.15a ⌘K audit:** one file per page, a reason for a command that doesn't apply, commands for
  the chat's buttons. #172
- **8.15b ⌘K ranking:** what you pick often and lately, aliases, typos (`nearmatch`), a fast
  "Open chat…". #173
- **8.15c ⌘K scopes and suggestions.** #174
- **8.15d ⌘K actions on a result,** and on the selected message. #175
- **Review** of group A. #176
- **8.1 Link folder:** a chat's working folder, from recent folders (yours, Claude Code's and
  Codex's) or a path typed as `cd` takes one. #177
- **8.2 `@` mentions:** a menu as you type `@`, fuzzy over the chat's folder or folder by folder
  for a path; ↩ attaches, Tab completes. #178
- **8.3 Link code:** `@path:30-40`, a pasted path with lines offered in a bar, and a "Link code…"
  dialog with a clickable preview; the lines go with their numbers. #179
- **8.12 Ticked files as they are when you send:** changed ticked and `@path` files are read again,
  trees listed again, and one that's gone stops ↩ once. #180
- **8.5 `!` commands:** a typed `!git diff` runs in the chat's folder and attaches what it prints;
  asked once per folder, listed in Settings → Privacy. #181
- **8.4 Link other chats:** a chip on your message with another chat's summary (or full text), from
  ⌘K, the `@` menu or "New chat linked to this one"; Chat info lists what links here. #182
- **Review** of group B: `!` commands that left something running in the background, or were
  stopped before they started, or were still running at quit; a recalled `!` message running; `@`
  on a command's line; stale `@` menu picks; and more. #183
- **8.16a Several API keys per provider:** each extra key is a provider of its own ("Anthropic ·
  Work") with its own models, usage and limit; removing one leaves its chats asking to switch. #184
- **8.16b A second Claude Code login:** Add login signs in to another Claude account in the
  browser, in its own config folder (`~/.claude-work`), shown as "Claude Code · Work". #185
- **8.6 Projects:** a folder with instructions, notes and defaults for every chat linked inside
  it; folders Claude Code or Codex work in become projects when linked. #186
- **8.7 Chats by folder:** the sidebar shows one project's or folder's chats until cleared, rows
  name their project or folder, and ⌘K finds chats by folder ("Chats in folder…"). #187
- **8.8 Continue on…:** hands the chat, as a summary or in full, to Claude Code, Codex, Claude,
  ChatGPT, T3 Code or claude/codex in Ghostty, in its folder, ready to send. #188
- **8.15e Typed arguments and Ask from ⌘K:** Tab makes Rename, Remember, Pin note, Attach page,
  Link folder or a model a chip to type into ("rename Tax notes" works too), and the last row asks
  what you typed. #189
- **8.15f Every setting in ⌘K:** typing a setting's name finds it (`,` lists them all); switches
  flip with Undo, choices list in ⌘K, and the rest open Settings at their row. #190
- **8.15g Previews in ⌘K:** in the expanded window, a pane beside the list shows the highlighted
  chat's last messages, a model's price and limits, or a prompt's or persona's text. #191
- **Review** of group C: ⌘K opening on the row highlighted last time; ⌘K's Remember and Pin note,
  and project notes, saving secrets unmasked; your home folder becoming a project by itself;
  temporary chats in the sidebar's filter; and more. Two follow-ups. #192
- **8.9 Scans to models that only read text:** a PDF's scanned pages are read on your Mac with
  Vision when you attach it, and their text goes with the typed pages', marked as read from a
  scan; old scans are read the next time they're sent as text. #193
- **8.10 Pictures in Office files:** Word's and PowerPoint's pictures go to models that see, each
  after the text where it sat, and their charts go to every model as tables of their numbers;
  files sent before are read again on their next send. #194
- **8.11 More document formats:** `.doc` and RTF through macOS's `textutil`, OpenDocument read in
  full, and old Excel, PowerPoint and iWork files as Spotlight's text, with "Read with Pages"
  (Numbers, Keynote) exporting a copy that reads in full. #195
- **8.13 Video files:** a `.mp4`, `.mov` or `.m4v` video's soundtrack is taken out on your Mac
  from its path and transcribed like audio; the soundtrack is kept, not the video. #196
- **8.14 Who said what:** "Who said what" on a recording labels its speakers with Google's
  `gemini-transcribe-1` (OpenAI's speaker model is going with no replacement), and "Name
  speakers…" puts names in their place. #197
- **Review** of group D: What the model reads showing an Office file's pictures as sent when they
  weren't; "Who said what" counting its labels as words and not logging parts paid for before
  one failed; a pasted video read whole before its size was checked; old files that couldn't be
  read being read again on every send; and more. Two follow-ups. #198
- **End-of-phase review** of all of Phase 8: a ticked or `@path` file that changed before sending
  lost "Send without pictures", and one read with Pages failed to read again; the composer's count
  left out Office files' pictures; the roadmap's Phase 8 section moved here. #199

## Phase 9: Tools, MCP and agents (13 to 14 December 2026)

Planned with Liam before any code, in ROADMAP.md until the phase ended: five groups, a review after
each of the first four and one at the end. A, the tools foundations (approvals, failed replies'
tool parts, pages as data, web search and fetch, the tool log, agent progress); B, extensions (MCP,
sharing Claude Code's setup, skills, plugins); C, harnesses that edit code; D, Mac tools and running
on its own; E, the rest. Decided while planning: web search uses each provider's own search tool,
so it needs no new key and local models get none; fetching asks per site, per chat, since a page
could steer the model into a URL that leaks the chat; and code edits go through harnesses (Claude
Code, Codex) rather than edit tools of pockagent's own, with pockagent showing what changed and
undoing it. Calendar and Reminders waited until Liam was at the Mac for macOS's prompts, so they
came after Review 4. Private Cloud Compute (9.23) turned out to need an entitlement Apple grants on
request, so it's waiting on Apple, in Ongoing.

- **9.1 Approvals:** a tool that asks first shows a card in the reply (Allow once, Allow in this
  chat, Deny with a reason the model is told); Settings → Tools lets a tool run everywhere; a chat
  waiting for you says "Needs you" in its status, the menu bar and a notification. #200
- **9.2 Failed replies' tools:** later requests send a failed reply's finished tool calls and
  results, and Retry goes on from them so nothing runs twice; Retry from the start runs them
  again. #201
- **9.19 Pages and files as data:** every system prompt says outside content is material, not
  orders; its text can't fake the end of its tag; and after a reply reads outside text, even an
  allowed tool asks again. #202
- **9.4 Web search and fetch:** the provider's own web search, on by default with a Web toggle per
  chat, shown as rows with its sources at the end and each search's fee in the cost; and
  `fetch_page`, which reads a link in parts and asks per site. #203
- **9.3 Tool log:** every tool call, the provider's searches too, with its input, output, how it
  ended and who let it run, kept with its chat, in a view like Usage. #204
- **9.5 Agent progress:** a step line while a reply uses tools, its calls folded into one row once
  it's done, a message sent while tools run read before the next step, and a question at the step
  limit. #205
- **Review** of group A: fetch's "Allow in this chat" on a link with no site allowing every site,
  and its redirects carrying an allowed site on to another; the provider's search not counting as
  outside text; Stop failing a step's other calls and waiting out a fetch; Gemini's search fees;
  steps with no text between them counted as one; and more. Three follow-ups. #206
- **9.6 MCP over stdio:** MCP servers on your Mac, added in Settings (or from Claude Code's JSON),
  started when a chat first needs them and again after a crash, on in every chat with a plug menu
  to turn one off; every tool asks first. #207
- **9.7 MCP over HTTP:** MCP servers on the web, by Streamable HTTP or the older HTTP+SSE, with a
  key in their headers or an OAuth sign-in in your browser, from Settings or a card in the reply.
  #208
- **9.24 Share MCP setup with Claude Code:** Claude Code's MCP servers show in pockagent, read and
  never written: user ones in every chat, a folder's in chats linked to it (its `.mcp.json` asks
  once), picked up without a restart. Skills and plugins follow with 9.8 and 9.9. #210
- **9.8 Skills:** yours, Claude Code's and a linked folder's; the model sees their names and
  descriptions and loads one with the `skill` tool when a task matches, and / in the composer picks
  one for a message. #211
- **9.9 Plugins:** Claude Code's plugin format, added from a folder or git after a look at what they
  add, and Claude Code's enabled ones; their commands join /, their skills join skills and their MCP
  servers join MCP. #212
- **Review 2** of group B: web servers' redirects and older-transport addresses kept on the server,
  streams that end early, a sign-in kept through a network blip and tied to its address, stray
  visits to the sign-in's address, process groups on a crash, quitting during a start, local-only
  gaps, Stop on the reply's cards, folder skills by any spelling, Claude Code's name precedence,
  duplicate tool names, secret `${VAR}`s in Settings, and plugin updates that change servers. #213
- **9.12 Claude Code with tools on:** in a chat linked to a folder, Claude Code works there with its
  own tools, set up as in your terminal, asking on pockagent's card before what its permissions would
  ask about, and carrying on its session from message to message. #214
- **9.16 Show what changed:** Claude Code's edits show as the lines they change, its reply ends with
  the files it changed (a diff each, Open in your editor) and Undo, from pockagent's own snapshots
  (git commits under `refs/pockagent/`, or copies outside git). #215
- **9.17 Notice when a chat needs a harness:** in a chat linked to a folder, a model that can't change
  files marks a reply that needed to, and a note offers Continue in Claude Code (working in the
  folder, your message again) or Continue on…. #216
- **Claude Code on a real codebase:** a live run on a scratch clone of pockagent (a change with tests,
  a rename, Undo of both). Edit cards now show the diff; a chained command is allowed only as
  written; a resumed session's cost note is the run's own. #217
- **9.13 Codex:** your ChatGPT plan through Codex, as Claude Code is your Claude plan: plain chat,
  and working in a chat's folder through `codex app-server`, with approvals on pockagent's card,
  its thread carried on, and diffs and Undo. #218
- **Review 3** of group C: a folder's own Claude Code or Codex settings (hooks, MCP servers) only once
  you've trusted it in that harness, Codex's plain chat without tools, its allowed commands outside
  its sandbox said, Deny reasons and whole-turn usage for Codex, sessions per harness and kept on
  Stop, subagent calls shown, quitting stops replies, snapshots with links, modes, odd names and
  submodules, cleared after 30 days, and 9.17's marker in structured and cut-off replies. #219
- **9.10 Mac tools, first part:** your Apple Shortcuts as tools (listing doesn't ask; each run asks,
  allowed per shortcut), and opening a link (asks per site) or an app (asks per app). Calendar and
  Reminders follow. #220
- **9.22 Act on a structured reply:** a shape's card can add its reply to Calendar or Contacts
  (through each app's own Add dialog) or run a shortcut with it; built-in Event and Contact shapes
  come with theirs. Add to Reminders follows with 9.10's Reminders. #221
- **9.21 A remember tool:** the model saves a lasting fact to your memory, shown as "Remembered: …"
  with Undo, asking first only after the reply has read outside text. Memory by relevance follows.
  #222
- **9.14 Background tasks:** ⌘K's "Do in the background…" or ⌥↩ starts a new chat that runs without
  opening, counted in the menu bar; it gets 50 steps before asking, cards wait and ping you, and a
  notification says when it's done. #223
- **9.15 Scheduled prompts:** a saved prompt can run by itself (days at a time, or every few hours),
  each run a background task in a new chat named after it and when it was due; a missed run runs
  once when pockagent is back. #224
- **9.11 Run code in a sandbox:** `run_code` runs JavaScript in QuickJS (WebAssembly) or Python under
  macOS's sandbox, with copies of the chat's files and no network or home folder, without asking,
  and returns what it prints. #225
- **Review 4** of group D: Python's sandbox no longer runs other programs, asks the Mac's services
  or reads disks and temporary folders; JavaScript runs in a worker thread; what code prints and
  Python's memory are capped; remember asks after a chat's earlier outside text; a shortcut named
  like an option runs; ⌥↩ keeps the reply shape and the secrets bar's choice; events with an end
  that doesn’t fit; a note on scheduled `{{clipboard}}`. #226
- **9.10 Calendar and Reminders, and 9.22's Add to Reminders:** switches in Settings → Tools (the
  only time macOS asks, in the helper's own name); `calendar_events` and `list_reminders` read
  without asking, `add_calendar_event` and `add_reminder` ask on the card; a Reminder card adds at
  once with Undo. #227
- **9.20 Pages that need JavaScript:** a page whose plain fetch is nearly empty is loaded again in a
  hidden, signed-out window that runs its scripts, for attached links and `fetch_page`; a switch in
  Settings → Tools. #228
- **9.18 Search long documents:** a document over a quarter of the model's room goes as its outline;
  `search_document` and `read_document` (BM25) for models with tools, the matching passages with
  each message for those without; Send all of it on the chip. #229
- **9.23 What Apple's framework added in macOS 27:** the on-device model sees images (about 150
  tokens each); Private Cloud Compute needs a managed entitlement from Apple, so it and its tools
  moved to Ongoing → Better UX. #230
- **End-of-phase review:** a page in the hidden window could open the Mac's print panel, so every
  page and frame there is sandboxed by header; a small model without tools gets fewer passages of a
  long document (Apple's got 40% of its room a message); Phase 9 leaves ROADMAP; running a skill's
  scripts, promised for 9.11 or 9.12, becomes a follow-up. #231

## Phase 10: Context from your Mac (14 December 2026)

Planned with Liam before any code, in ROADMAP.md until the phase ended: three groups, a review after
each (the third's the end-of-phase review). A, where you came from (the app, its tab or selection,
personas per app, suggestions); B, voice and the clipboard's history; C, reaching pockagent from
elsewhere (links, a command-line tool, launchers). Live checks that made macOS ask, or used Liam's
apps, microphone or clipboard, were asked about each time. Everything that reaches pockagent from
outside (links, the command-line tool, clipboard history) is off or fill-in-only until you choose.
Spotlight's App Intents turned out to need a release-signed app, like Private Cloud Compute in
Phase 9, so they wait for release signing.

- **10.1 Where you came from:** a chip offers the app you opened pockagent from: a browser's tab as
  its page, Finder's selected files, or the app's name as a line for the model; macOS asks once per
  app, only when you click. #232
- **10.2 A persona per app:** a persona can be for apps (picked in Settings → Personas or from the
  came-from chip), and new chats, quick answers and selection actions started from one start with
  it. #233
- **10.6 Suggestions in an empty chat:** up to four things to ask about the tab, Finder's files or
  what's copied, written by pockagent with no model call, plus saved prompts that fit; clicking one
  attaches it and fills in the composer. #234
- **Review 1** of group A: only a tab pockagent could fetch is offered (not a new tab, a `file://`
  page, or an internet page in local-only mode); Finder's selection attaches 20 at most; no "can't
  read" toast for a browser with no window. #235
- **10.4 Voice input and reading aloud:** the mic (in the composer and quick window, or ⌘⇧D) records
  and the chosen transcriber writes it into the composer; replies are read aloud in the Mac's voice,
  by a button and by themselves after you speak. #236
- **10.3 Clipboard history:** off until you turn it on; text and images you copy, the newest 100 for
  a week, encrypted with your chats, in ⌘K → Clipboard history; the helper watches for copies. #237
- **Review 2** of group B: clipboard history deletes what's past a week without waiting for a new
  copy; a spoken message queued behind a reply gets its own reply read aloud. #238
- **10.5 pockagent:// links:** `ask`, `quick` and `chat/<id>` fill in a new chat or the quick box, or
  open a chat, and never send by themselves; ⌘K → Copy link to chat. #239
- **10.8 A command-line tool:** off until you turn it on; `pockagent ask "…"` streams the reply from
  the running app over a socket only you can open, with piped input attached, `--model`, `--chat`
  and `--json`; a tool that asks waits for you in the app. #240
- **10.7 Raycast and Alfred:** an extension and a workflow that ask through the command-line tool or
  open a link; Spotlight's App Intents were built and indexed but only run in a release-signed app,
  so they wait for release signing. #241
- **End-of-phase review:** the command-line tool follows only a reply made after its request (an
  earlier one changing could print instead), and never installs over a `pockagent` of your own;
  Phase 10 leaves ROADMAP. #242

## Phase 11: Organizing chats (14 December 2026)

Planned with Liam before any code, in ROADMAP.md until the phase ended: four groups, a review after
each (the fourth's the end-of-phase review). A, moving around (pins, next and previous, back and
forward, archiving by itself); B, finding (tags, search filters, cost by chat); C, keeping things
(exporting part of a chat, a vault, bookmarks); D, data in and out (export everything and import
it, selecting several chats, backups). Pins dropped star, tags were chosen over hand-filed
folders, and importing ChatGPT and Claude exports moved to Later, so Liam's own exports were never
needed. Backups, exports and the vault were tried in scratch folders only.

- **11.1 Pinned chats:** a Pinned section at the top of the sidebar, in the order you pin them
  (drag or Move up/down), from the ⋯ menu and ⌘K with Undo; ⌘1 to ⌘9 go to pinned chats first;
  Keep chats never erases one. Star dropped: one mark is enough. Typing another command's name
  in ⌘K ("pin chat", "pin window") no longer reads as a note to pin. #243
- **11.6 Next and previous chat:** ⌥⌘↓ and ⌥⌘↑ go down and up what the sidebar shows (pinned first,
  within its filter), keep going while held, stop at the ends, and work while you type. #244
- **11.9 Back and forward:** ⌘[ and ⌘] through the chats you've opened (⌘[ closes Settings first);
  a run of ⌃Tab or ⌥⌘ arrows is one stop and a new chat becomes its chat; also in ⌘K, on a mouse's
  side buttons and as ‹ › in the header. #245
- **11.13 Archive by itself:** Settings → Chat → Archive chats (Never, 7, 30 or 90 days); the window
  archives old chats when it shows, at most once a day, leaving pinned, open, drafted, queued and
  running ones, with a toast and Undo. #246
- **Review 1** of group A: reordering pinned chats keeps the places of the ones it can't see
  (archived, deleted for Undo, outside the sidebar's filter), where they had shared numbers and
  came back out of order; a chat you unarchive, or bring back with Undo, isn't archived again the
  next day; a pinned row being renamed no longer drags, so the mouse selects its text. #247
- **11.2 Tags:** names you give a chat from ⌘K's Tag chat… or its ⋯ menu, shown on rows, one at a
  time in the sidebar's filter, found by search, renamed and deleted in Settings → Tags; chosen
  over hand-filed folders, as "folder" means a chat's working folder. Move to a new chat now keeps
  a pinned chat's place in Pinned, and Fork and Move keep tags. #248
- **11.3 Search filters:** `model:`, `has:`, `after:`, `before:`, `on:` and `#tag` in the sidebar's
  search and Open chat…, applied in the store's queries, shown as chips, typed in by a funnel menu
  and finished by ⌘K's suggestions. Also fixed 9.16's snapshots missing a same-size edit made in
  the second git last recorded the file (the copied index looked newer), which was the snapshot
  test that failed now and then. #249
- **11.5 Cost by chat:** a Chat table in the usage dashboard, the costliest ten first with Show all,
  each opening its chat, and ⌘K's Costliest chats… for this month; the usage log notes temporary
  chats' calls, so they show as "Temporary chats", and other chats that are gone as "Deleted
  chats". #250
- **Review 2** of group B: a tag of more than one word works as a search filter (`#"travel
plans"`, as the funnel menu now types it) where it was cut at the space; the store's tag filter
  matches whatever the case beyond ASCII ("#été" finds "Été"); a sidebar filtered to a tag
  searches only that tag's chats in the store, so other chats can't use up the 20 and 50 results;
  "Last 7 days" and `last month` span 7 and 30 days, not 8 and 31; a temporary chat you kept
  shows as itself in the Chat table, not under "Temporary chats"; Settings → Tags' buttons name
  their tag, the chips are a labelled group, and Show all moves the keyboard to the first row it
  showed. Also, 7.22's test of stopping a transcription waits for the helper to start rather
  than 10 ms, which failed once in a full run. #251
- **11.10 Export part of a chat:** ⌘K's Export chat… became Export…, also on a message's ⋯: the
  selected message or the last reply, alone or with its question, everything from a message on,
  or the whole chat; then copy it as Markdown, save it as a file or open it in your Markdown app.
  #252
- **11.11 The vault:** Settings → Vault (or the first save) picks a folder; Export… → Save to your
  vault writes a Markdown file per save with front matter Obsidian reads (title, models, date, a
  link back to the chat, tags); ⌘K's Saved… searches what pockagent saved there. #253
- **11.12 Bookmarks:** bookmark a message (its ⋯, B when selected, ⌘K) or an image in one, and
  find them on ⌘K's Bookmarks…, which opens the chat at that version; Keep this chat moved to a
  save-to-disk icon. #254
- **Review 3** of group C: exporting or saving a reply side by side with another works, where it
  said the message was deleted (the server looked only on the branch); what you sent while a
  reply worked (9.5) is in an export, as yours, where it was left out; Backspace on Export…'s
  where goes back to what, not to the commands; an older reply's bookmark shows without hovering;
  the vault writes tags Obsidian takes (`Q&A` is `Q-A`), reads values Obsidian wrote back, says
  when it can't write to the folder, won't open a link in it to a file outside, and Saved…
  offers to choose a folder when there's none; Settings → Vault's buttons say what they do, and a
  bookmarked image's button says so. #255
- **11.4 Export everything:** Settings → Data (and ⌘K) saves your chats and setup as a zip and
  imports one again, here or on another Mac, adding only what isn't there (a chat that went on
  gets its new messages) after a dialog saying what, with Undo. Importing ChatGPT and Claude
  exports moved to Later. #256
- **11.8 Several chats at once:** ⌘-click, ⇧-click and ⌘A pick chats in the sidebar, as in
  Finder, and a bar archives, pins, tags, exports (Markdown files or a pockagent export) or
  deletes them, each with one Undo; Settings → Data → Delete all chats asks once, then has Undo.
  #257
- **11.7 Backups and restore:** Settings → Data → Backups copies your chats, still encrypted, and
  settings to a folder you pick once a day, keeping 7; Restore (Settings, or the welcome screen)
  swaps them in at a restart, setting today's aside, and asks for the recovery code for another
  Mac's. Settings rows with several buttons put them under the hint, so the small window doesn't
  squeeze it. #258
- **End-of-phase review** (also group D's): importing your own export after Delete all chats
  brings the chats back, where it said everything in it was here already; an import's Undo also
  takes what you sent since under its messages, and leaves a chat of it on screen; an export that
  fails partway is removed. Backups go by each Mac's key, so two Macs sharing a folder keep their
  own day and their own 7; an old backup that won't go no longer costs the new one; a folder that
  can't be written to says so in a sentence, once; Restore's list doesn't open (download) each
  backup, and moves with the arrow keys; a backup that can't be read at launch leaves today's
  chats in place; in dev, Restore quits rather than restarting into a dev server that's gone.
  Chats picked in the sidebar are let go when it goes (Settings, the small window), and Delete
  all chats leaves Settings open. Phase 11 leaves ROADMAP. #259

## Phase 12: Polish (14 to 16 December 2026)

Planned with Liam before any code, in ROADMAP.md until the phase ended: a polish phase, plus xAI
and a weekly harness check, in five groups with a review after each. A, fix first and
foundations (scoring every page, motion, sizes, shared states); B, the look (black and red,
provider logos, xAI, the composer's row, every screen in light and dark); C, motion and speed; D,
first run, the window and settings, ending in the end-of-phase review; E, what that review left
(28 to 32, Liam's order 30, 29, 28, 31, 32), then a closing review listing every page still below
9 and why. Liam asked for an extra Review 4 halfway through group D. Tasks 20 to 32 came from the
rounds of scores and from Liam's list of ideas (15 December 2026).

Every page was to score 9 out of 10 on Professional, Easy, Accessible and Cool (DECISIONS, Polish
checkpoints), scored blind by a reviewer agent and by Claude, the lower counting, against Raycast,
Linear and Things 3. No page got there: the phase closed, as Liam planned, with the closing review.
The scores, P · E · A · C, at the baseline, Reviews 1 to 4, the end-of-phase review and the close,
with what kept each page below 9 at the close:

- Welcome and unlock: 6 · 5 · 6 · 6, then 6 · 5 · 6 · 6, then 6 · 5 · 6 · 5, then 6 · 5 · 6 · 5,
  then 7 · 7 · 7 · 7, then 7 · 7 · 7 · 8, then 7 · 7 · 7 · 8
  - Short at the close: Continue is outlined on one step and filled on the next; both connect cards
    say Recommended; the small window hides Other ways and Restore below the fold; the chat's title
    bar shows through setup, and three dots stand for four screens. Unlock looks like another app
    (its own grey and black, bigger buttons), its disabled Unlock is grey on grey, and Show in
    Finder doesn't look clickable.
- Chat in the small window: empty, streaming, a long chat, tool cards, errors: 6 · 7 · 6 · 7,
  then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7,
  then 7 · 7 · 7 · 7, then 7 · 7 · 7 · 7
  - Short at the close: A table's link column breaks URLs mid-word; a stopped tool shows two
    statuses and two retries (Didn't run, Stopped, Try again, Regenerate); the 429 box is red
    throughout; every reply carries a heavy row of actions, with a token count on some and not
    others; the jump button sits on code; thinking and web search are icons alone.
- Chat in the expanded window, with the sidebar: filters, search, Pinned, the selection bar:
  6 · 7 · 7 · 6, then 7 · 7 · 7 · 6, then 6 · 7 · 6 · 7, then 6 · 7 · 6 · 6, then 7 · 7 · 6 · 7,
  then 7 · 8 · 7 · 7, then 6 · 8 · 7 · 7
  - Short at the close: Tables and code run past the reading column to the pane's edge, so one reply
    has two left edges; the sidebar's tags don't line up and titles are cut before them; the open
    chat's light fill barely shows; the sidebar's type is small.
- Quick answer: 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 6, then 7 · 7 · 6 · 7, then
  7 · 7 · 6 · 7, then 7 · 7 · 7 · 7, then 8 · 7 · 8 · 8
  - Short at the close: Scrolled to the end, nothing on screen shows what you asked (its line is
    above); "↩ Open as chat" stays when typing makes ↩ ask; the mic goes once it answers; no hint
    for Esc.
- ⌘K and its pages: 6 · 7 · 7 · 7, then 6 · 7 · 7 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7,
  then 7 · 8 · 7 · 7, then 8 · 8 · 7 · 8, then 8 · 8 · 7 · 8
  - Short at the close: The preview pane is mostly empty for commands; matches are bold in titles
    but pink in snippets; the list ends mid-row at the footer; a model row packs unlabelled globe
    and wrench icons, a green Your plan, a red check and ⌘↩; the footer's text is small.
- Settings → Providers: 6 · 7 · 7 · 5, then 7 · 7 · 7 · 5, then 7 · 7 · 7 · 6, then
  7 · 7 · 7 · 6, then 7 · 7 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 8 · 8 · 7
  - Short at the close: Add another key has no icon, so its text starts at another indent; Ollama's
    and LM Studio's address fields change the rows' shape; the key providers share one comma list
    while the rest get a row and a logo each; scrolled, nothing says which page this is.
- Settings → Chat: memory, personas, projects, tags, the vault, saved prompts: 6 · 6 · 7 · 5,
  then 7 · 6 · 7 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5,
  then 7 · 7 · 7 · 6, then 7 · 7 · 8 · 7
  - Short at the close: Opening Memory, Personas or Saved prompts doesn't bring that section into
    view; New persona… and New persona both appear; Translate into is a field among menus; the hints
    for Prompt cache and thinking are jargon; Archive chats here and Keep chats in Privacy are two
    retention settings in two places.
- Settings → Audio, Usage, Shortcuts and Appearance: 6 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then
  7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 7 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 7 · 6 · 7
  - Short at the close: A segmented control's picked option is a chip 1.1:1 against its track in
    both themes, measured, with only its darker text to tell it apart (Appearance, Theme, Message
    font, Density, a day or a month); Appearance's first row repeats the page's title; Mangle has no
    swatch; Shortcuts is a long list, mostly Set…, with no search; Voice gives a System Settings
    path and no button.
- Settings → Tools, MCP servers, skills and plugins: 5 · 6 · 6 · 5, then 6 · 6 · 6 · 5, then
  6 · 5 · 6 · 5, then 6 · 5 · 6 · 5, then 6 · 5 · 6 · 5, then 7 · 6 · 7 · 6, then 7 · 6 · 7 · 7
  - Short at the close: Models' chips sit above the defaults they override and all look on; the tool
    log's Open sits among the switches; shortcuts' own names and the dev-only look_up show as they
    are; "Turning it on asks macOS" is unclear; skills are 15 alike rows of cut descriptions.
- Settings → Privacy, Data, General and Developer: 6 · 6 · 7 · 5, then 7 · 6 · 6 · 5, then
  7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 7 · 7 · 6, then 7 · 6 · 8 · 6
  - Short at the close: Hard sentences ("become a backup's", "iCloud Drive say", "Off, nothing
    listens"); Clipboard chip, App you came from and Folders that can run ! commands don't say what
    they are, and the last has no control; Data has no entry in the list; the Mangle line ends
    General; plain lists of switches.
- The usage dashboard: 6 · 7 · 7 · 5, then 6 · 7 · 7 · 5, then 6 · 6 · 7 · 5, then
  6 · 6 · 7 · 5, then 6 · 6 · 7 · 5, then 7 · 7 · 6 · 7, then 8 · 8 · 8 · 7
  - Short at the close: One day of use is one bar at the edge of an empty chart; in and out differ
    only by colour; the Account table repeats Mock; chat rows don't look clickable; the range's
    picked segment is faint.
- The inspector: 7 · 7 · 6 · 6, then 7 · 7 · 6 · 6, then 6 · 6 · 6 · 6, then 6 · 6 · 6 · 6, then
  6 · 6 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 7 · 7 · 7
  - Short at the close: "(deleted)" looks about 3:1; nothing says "slow" is the chat's title; Diff,
    Wire, Stream and "Raw stream parts" aren't explained; the system prompt is a wall of monospace
    before the messages; the Stopped note has no icon. In dark a hovered row looks picked too.
- The tool log: 6 · 6 · 6 · 4, then 6 · 6 · 6 · 4, then 6 · 5 · 6 · 4, then 6 · 5 · 6 · 4, then
  6 · 5 · 6 · 4, then 7 · 6 · 7 · 5, then 7 · 8 · 8 · 6
  - Short at the close: The small window stacks two ways back (Tool log, All runs); Inspect the
    request is only in the expanded window; look_up is plain here and monospace in the chat; Result,
    Allowed and Model sit in uneven columns; no icon or colour for how a run ended; most of the
    window is empty.
- Dialogs and toasts: 6 · 6 · 6 · 6, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 6, then 7 · 7 · 6 · 6,
  then 7 · 7 · 7 · 6, then 7 · 8 · 7 · 7, then 8 · 8 · 8 · 7
  - Short at the close: The toast sits close to the small window's composer and has no icon; the
    System prompt dialog starts with your custom instructions, not this chat's prompt; no focus ring
    shows on its text box; the dark toast's white Undo is the brightest thing on screen.

- **12.1 Score every page:** 168 screenshots of the 14 pages on ROADMAP's checklist, in light and
  dark, small and expanded, from `scripts/screenshots/` (seed, capture and the scorecard page);
  scored by a blind reviewer agent and by Claude, the lower counting, against Raycast, Linear and
  Things 3. Every page landed between 4 and 7. What no task covered went into tasks 4, 5, 7, 11
  and 16, and became 12.20 (Settings in sections) and 12.21 (the usage dashboard, the inspector
  and the tool log). #261
- **12.2 Menus that animate:** `tw-animate-css` turns on the shadcn animations: menus, pickers,
  dialogs, ⌘K, tooltips and the / and @ menus fade in with a slight scale and slide in 150 ms,
  toasts move in 180 ms, and with Reduce Motion they only fade. #262
- **12.3 Smooth expand and collapse:** ⌘⇧E fades the window's content out, changes size in one
  step rather than with macOS's frame animation, and fades it back in with the sidebar in place,
  about 180 ms; text no longer rewraps as the window grows, and the sidebar no longer pops in
  partway. The screenshot scripts wait for main's IPC handler, which a launch could beat. #263
- **12.4a One set of sizes:** a type scale, corner radii and four control heights as tokens in
  `styles.css`; the 51 one-off type sizes, the stray radii and every button and input height moved
  onto them, with Button's sizes lined up with the heights. Checked by capturing the same data
  before and after: 90 of 168 screenshots pixel-identical, the rest only the folded sizes and
  corners. The screenshot scripts keep the window pinned between runs (pinned lives in
  `state.json`), and the paste guard retries its first call, and probes the unlock window with
  its own API. #264
- **12.4b One set of states:** grey hover, a darker pressed and the teal tint only for what's
  selected, everywhere; one focus ring; menu values with a chevron (`MenuButton`), "App you came
  from" as a switch, removing as a bordered red button, and one `Segmented` control for
  Appearance, the spending limit and the add-key form. Settings rows are named groups, so
  VoiceOver says which setting a switch or menu is for, where switches had no name. #265
- **12.5 One spinner, one empty state, one error box:** macOS's spokes in place of 17 spinners,
  "Loading…" for lists that take a moment, Clear search when a search finds nothing, one error
  box (a failed reply's ⋯ and Inspect inside it) and an inline error for forms, "Starting Claude
  Code…" while it starts, and toasts above the composer instead of over the title bar. #266
- **12.6 Keep up with the harnesses:** a weekly Claude Code routine reads the release notes of
  Claude Code, the Agent SDK, Codex and the AI SDK against `docs/harness-check.md` and opens one
  issue when something touches us; `pnpm harness:check` runs the installed CLIs against fake model
  servers before an upgrade, sending nothing. #267
- **Phase 12 Review 1:** every page rescored by two blind scorers (`docs/scorecard/review-1.json`,
  the scorecard Artifact): seven pages up a point, none at 9 yet. Fixes: one look for a dialog's
  Cancel, `ConfirmButton` read out to VoiceOver, the System prompt dialog's copy with no custom
  instructions, and where the weekly harness check reads release notes from (its first run
  opened #268 but couldn't reach Codex's notes). What no task covered went into 7, 11, 16, 20 and 21. #269
- **12.7 Black and red:** a new default theme, pockagent: black and white with the mascot cap's
  red, light and graphite dark, black or white buttons with red for the brand and what's
  selected, 13px UI text, and every pair passing WCAG AA. Mangle stays as a second theme
  (Settings → Appearance, "Theme: …" in ⌘K). #270
- **12.8 Provider logos:** each provider's logo beside its name in the pickers, Settings, ⌘K, the
  add-key form, the welcome screen and replies that name their model, carried on its definition;
  a key's name can be cleared; and removing a key with chats offers to move them to another key
  of the same provider. #271
- **12.9 xAI:** Grok with your own xAI key (`@ai-sdk/xai`, pinned to 5.0.37): Grok chat models
  with models.dev prices, thinking levels per model, the chat's id as `prompt_cache_key`, xAI's
  web search on the Web toggle, and its fast models for titles. #272
- **12.10 The composer's row:** one model button with its provider's logo, the other providers'
  models inside its menu, thinking as a lightbulb and its level, and Describe only when a
  connected model can see. #273
- **12.11a The chat, swept:** a reading width of about 70 characters, "Paste" everywhere, notes
  and tables' buttons that don't spill or cover, wide diagrams at a readable size, the sidebar's
  tags lined up, the quick answer's actions as buttons, and replies announced to VoiceOver. #274
- **12.11b The rest, swept:** ⌘K full width, lifted off the page and previewing commands; the
  menu bar's states in red, amber and a warning sign; a tooltip on every icon button; snippets'
  "…" out of the highlight; a bigger dialog ×; and Increase Contrast. #275
- **12.21 Usage, the inspector and the tool log:** usage's tables line up with Cost apart from
  tokens and a chart with a scale; the tool log as a table grouped by day; and the inspector's
  list, header, tabs and empty pages matching the rest. #276
- **Phase 12 Review 2:** every page rescored blind (`docs/scorecard/review-2.json`); none at 8
  yet, the scorecard Artifact now has three rounds. Fixes: the chat could not leave the bottom with
  small scroll steps (Liam), cheap models no longer red, Settings' links and code colours passing
  AA, the inspector's tabs by keyboard, the tool log's rows named for VoiceOver, and the
  screenshots' Settings scrolling. New tasks 23 and 24 for what no task covered. #278
- **12.12 The window opens like Spotlight:** it fades in as its content grows from where it came
  (the cursor or the menu bar icon) and fades out as it shrinks, Reduce Motion fading only; the
  quick answer opens and leaves the same way, fades through to the chat on ↩, and keeps the bar's
  look with the model's logo after you ask. #281
- **12.13 Waiting for the first words:** one shimmering line says what a reply waits for and,
  after 5 seconds, for how long; a thought shimmers "Thinking…", counts and shows its newest line,
  then says "Thought for 12s", timed and saved with the reply; the quick answer waits the same
  way. #282
- **12.14 Sidebar and composer motion:** rows slide and fade as chats come, go and move, and
  attachment chips come and go like menus (`@formkit/auto-animate`, still while you search); the
  composer eases to its height; any row drags into Pinned where the line shows, or out to unpin.
  #283
- **12.15 Faster first words:** connections to providers stay open a minute, and opening the
  window opens one before you ask; first words came 52 to 201 ms sooner with real keys; the
  inspector splits the wait into connecting, the answer beginning and the first words. Concept
  page: latency. #284
- **Phase 12 Review 3:** every page rescored blind (`docs/scorecard/review-3.json`); none at 9,
  and the numbers barely moved, as group C's motion doesn't show in stills, so it was checked live
  frame by frame. First seen live: "Waiting for <model>…", the hidden thought's row, "Drop to
  unpin" and the inspector's Connecting rows. Fixes: the hidden thought's row lines up and tells
  VoiceOver why it's empty (new Mock scenario `think-hidden`), the composer ignores a dragged chat,
  and every provider keeps an idle connection past 150 s, so 12.15's minute is safe. New task 27
  for what no task covered. #285
- **12.16 The welcome walks you through:** three short steps on a first run (connect a model,
  Claude Code or Codex first when signed in on this Mac; try the hotkey; allow paste back), then
  "You're set", and Show welcome in ⌘K; the unlock screen shows the chats in Finder, with Quit and
  Start fresh… as buttons. #286
- **12.17 Where the window opens, and its size:** Window opens (At the cursor, Where you left it,
  Centred, Under the menu bar icon) for a shortcut; "Window size: …" and "size 60%" in ⌘K with
  presets and shares of the screen; ⌃⌘= and ⌃⌘− a step at a time. #287
- **12.18 Appearance settings:** text size 90–140% with ⌘+, ⌘− and ⌘0 (the type grows, controls
  and spacing stay), a message font (System, Rounded, Serif: Apple's own, read from the Mac), and
  Comfortable or Compact density. #288
- **12.19a ⌘K like Raycast:** a footer saying what ↩ does with ⌘↩ and esc, matched letters in
  bold, the provider's logo on Provider and Model, a scrim you can see in dark, and each shortcut
  as a setting ("shortcut for new chat"). #289
- **12.19b Sidebar loose ends:** each chat keeps its scroll position for the session, No folder and
  Changed files in the sidebar's filter, a code icon and `has:changes` for chats that changed
  files, Archive on hover, and a running reply's time beside its spinner. #290
- **Phase 12 Review 4** (halfway through group D, Liam's call): every page rescored blind
  (`docs/scorecard/review-4.json`); none at 9 yet, the welcome up to 7s and ⌘K to its first 8.
  Fixes: connecting after removing every key goes back to the chat, You're set lists only your
  shortcuts, ⌘K's logo rows line up, the welcome's mascot stays put, a toast's Undo matches our
  buttons, and the unlock window is near-black in dark. #291
- **12.20 Settings in pages:** ten pages, one at a time (a list on the left, a menu in the small
  window), every hint two lines at most, pockagent's tools named for people, the recovery code a
  warning card until it's saved, and Review 1's odd rows fixed. #292
- **12.27 Calmer red, firmer edges, the wait said out loud:** switches black or white when on,
  what's selected grey with a red bar on the open chat, edges of 3:1 on fields, outlined buttons
  and the composer, VoiceOver told what a reply waits for and when it thinks, and the quick answer
  fading through from an open window. #293
- **12.23 The reply's row and wide content:** tables and code up to 48rem in a wide pane, the
  row Copy, Regenerate, Paste and ⋯ (Read aloud, Rerun with model and Inspect named in it), tool
  calls that didn't run saying why with Try again, and room left for a toast. #294
- **12.24 Usage, the inspector and the tool log, again:** the way back in the title bar, one
  width, a chart of every day split into tokens in and out, no Cost column when nothing has a
  price, an inspector in plain words with stops in grey, and a tool log that says why a run
  stopped. #295
- **12.22 Tools per model:** Settings → Tools → Models by provider with a model able to differ,
  ⌘K's Tools in this chat and Tools for this model, models on this Mac with none of ours by
  default, Claude Code's and Codex's plain chat searching the web, and a globe and a wrench in
  the model menu. #296
- **12.25a Stop reading from anywhere, and choose who reads:** a Reading aloud pill over the
  composer and Esc to stop, and Settings → Audio reading with any voice on this Mac or OpenAI's
  on your key, at a speed, with Try it. #297
- **12.25b Words as you speak, and bring your own dictation:** this Mac and OpenAI write what you
  say as you say it; ElevenLabs, Deepgram, Groq or your own server on their own keys; or your own
  dictation app, ⌘⇧D starting macOS Dictation. #298
- **12.26 When the Mac sleeps:** a streaming reply stops cleanly as the Mac goes to sleep and
  carries on by itself once it's awake and online; a tool's card waits on, and queued messages
  wait for it. #299
- **Phase 12 end-of-phase review:** every page rescored blind (`docs/scorecard/final.json`); no
  box ticked, most pages at 7, ⌘K best at 8 · 8 · 7 · 8 and the tool log lowest. Group D's motion
  checked live (120–180 ms, loops off with Reduce Motion). Fixes: dictation stops when you leave
  the chat rather than writing into it and then into the next; a reply the Mac's sleep stopped
  says pockagent quit if it never woke in that run; Settings → Privacy no longer scrolls the whole
  window; `gpt-live-transcribe` logged at its real $0.017 a minute; transcription uploads named
  for their type; ElevenLabs on `scribe_v2`; a reply's "Stopped" at the row's end; clearer hints.
  New tasks 28–32. #300
- **12.30 One way to look at what happened:** the tool log is a list beside the picked run, as the
  inspector is (a run on its own page in the small window); a run says who let it run in words; the
  tool log and the inspector name a deleted chat by its title; the usage chart's bars pass 3:1, with
  tokens as its headline when nothing is priced. #301
- **12.29 Settings with a point of view:** a coloured tile and a line on each page, Connected first
  on Providers, menus and fields in one column, skills a line each by where they come from, New
  persona… and an MCP empty row where there was nothing, and 3:1 edges on the Set… boxes. #302
- **12.28 The chat's small-window details:** tables' text columns wrap in the small window rather
  than being cut, the jump button sits at the right clear of the text, a streaming reply ends in a
  red caret, and ‹ › are always in the header. #303
- **12.31 The quick answer goes on:** once it answers, start typing and ↩ asks a follow-up in the
  same chat, its answer under the last; questions are small lines above their answers; the model
  stays a menu, for the follow-up; the answer fades under the bar as it scrolls. #304
- **12.32 Accessible, checked for real:** through the accessibility tree rather than with VoiceOver
  on: each message says who wrote it, the sidebar opens a chat from the keyboard, ⌘K's field and
  Settings' switches and menus are named; contrast measured, with dark toasts in light mode, edged
  ones in dark, and a darker "Your plan" green. #305
- **Closing review:** every page rescored blind from 188 screenshots
  (`docs/scorecard/closing.json`) after group E; still no box ticked, ten pages up somewhere, none
  past 8, Accessible 8 on seven. A segmented control's picked chip measured 1.1:1 against its
  track. What keeps each page below 9 is listed at the top of this phase and in DECISIONS; the phase
  closes with it, as Liam planned, and leaves ROADMAP. #306

## Phase 13: Release (20 to 22 December 2026)

Planned with Liam on 20 December 2026, in ROADMAP.md until the phase ended: one task per PR, in
three groups with a review after each. A, builds that run on any Mac (signing and notarizing,
versions, CI, auto-update, a smaller download, quitting when macOS asks); B, open source (the
licence, other people's licences, the README, community files, each provider's terms, and making
the repo public, 13.16); C, out in the world (the pockagent.com link, crash reports, the website),
then a pre-release security review (Liam: "ensure we have no security issues") and the release.
Its tasks shipped alongside Liam's list, so they're logged there below, in the order they merged,
from 13.1 (#385) to the first update through GitHub (#437).

Liam's answers: builds and updates come from GitHub releases; Apple silicon only; 0.9.x while
early users find what breaks, then 1.0.0, with no beta builds ("beta" is only what 0.9 is called,
Review 1); crash reports go through no service; the 8 to 9 lists don't hold up the release; Mac
only until 1.0, with Windows and Linux in a phase of their own (Phase 14 then, Phase 15 since
Phase 14 was planned) and Windows out of CI until then.

v0.9.0 came out on 21 December 2026 and v0.9.1 on the 22nd, when Liam's installed 0.9.0 updated
itself to it. The phase closed on 22 December 2026 with four things left, moved to ROADMAP's
Ongoing: releases: how much a second update downloads (it waits for 0.9.2), quitting at log out,
the README linking to pockagent.com (13.10, now the site is up), and Homebrew's own casks (from
Later). The pre-release review's leftovers stay in Later, and the feature ideas from Later moved
to a new What could come next, with eight more and a Toward 1.0 list. Liam chose Phase 14 from
them the same day (ROADMAP.md).

## Liam's list (from 16 December 2026)

Liam's ideas after Phase 12, in ROADMAP until they're planned into a phase.

- **The mic beside Send:** the composer's mic moves from beside the paperclip to beside Send. #307
- **Clicking away and dragging in:** the small and the expanded window each stay on top (the
  default, so you can drag from Finder), go behind other windows or hide when you click another
  app (Settings → Appearance); behind or hidden, a drag starting anywhere brings the window back,
  through the helper's `drag-watch`; files drop anywhere in the window; ⌥⌘P pins it. The menu bar
  icon drop on Liam's list was dropped for it. #308
- **A close button:** when the window doesn't hide by itself (Stay on top, Go behind or pinned),
  × at the end of the title bar closes it, as Esc and ⌘W do. #309
- **Toasts as small pills:** as wide as their words, centred over the composer, white in light mode
  (dark since 12.32), one at a time, with Undo a word in the pill. #310
- **A drag only brings back a window you clicked away from:** after Esc, ⌘W, the shortcut or ×,
  dragging out of Finder no longer opens pockagent. #311
- **A livelier sidebar:** rows of two lines (title and how long ago, then model, tags as pills in
  their own colour and folder; one line with Compact), a filled search box with `/` and ⌥⌘F, the
  open chat in bold, icons in the ⋯ menu. #312
- **The shortcut hides a window in view:** pressing ⌃⌥Space again hides the window even when it
  stayed on top after a click away, not only when it has the keyboard. #313
- **New in the sidebar:** a New button at the end of the filter's row starts a chat, in the shown
  project when the sidebar shows one. #314
- **A ghost for temporary chats:** the Temporary chip and ⌘K's New temporary chat show a ghost in
  place of a dashed speech bubble. #315
- **Tooltips everywhere:** every `title` in the app shows as its own tooltip (`TitleTips`), as
  macOS's rarely showed in pockagent's window. #316
- **Web search's globe only when it's off:** the composer's globe shows only in a chat where search
  is turned off, and a click turns it back on; ⌘K turns it off. #317
- **A folder for a new chat:** a Folder chip in a new chat's header, and the model is told a
  linked folder's name, path and outline (its files near the top, at most 100 lines). #318
- **Link folder… browses:** a path in the search lists the folders in it (↩ in, ⌘↩ link, ⌫ up), five
  recent folders without worktrees, and a preview of what's inside. #319
- **The empty chat stays put:** closing the chip of the app you came from, or anything else that
  changes the composer's height, no longer moves the greeting. #320
- **A blind review of this list's UI changes:** both scorers, lower score counted: small chat 7 · 8 · 7 · 8,
  expanded chat with the sidebar 7 · 8 · 7 · 8, ⌘K 8 · 8 · 7 · 8, toasts 8 · 8 · 7 · 8; none at 9 yet. The
  reasons are in `docs/scorecard/liams-ui.json`. #321
- **The blind review's fixes:** Link folder… opens on ↩ everywhere and links on ⌘↩, three recents
  in the small window, tighter rows, announced moves; toasts follow Text size and Increase
  Contrast, a one-line spending warning, amber warnings, Try again on copy errors; the sidebar's
  24 px Archive and ⋯, the model only where it isn't your default, one New chat, the open chat in
  view; a slashed globe; tooltips on keyboard focus; no hard line above the composer in dark. #322
- **The second round of the blind review:** small chat 7 · 8 · 7 · 8, expanded 7 · 8 · 7 · 8, ⌘K
  8 · 8 · 7 · 8, toasts 8 · 8 · 7 · 8 (`docs/scorecard/liams-ui-2.json`). Fixed after it: tighter
  Link folder… rows and no packages, a visible sidebar hover, rows described to VoiceOver, kept
  descriptions under tooltips, focus after the globe, six-second toasts, room above the fade, Try
  again everywhere. Most of what still keeps them below 9 is from Phase 12. #322
- **Phase 12's leftovers:** tables and code back in the reading column (12.23 undone), links cut
  rather than broken in table cells, an error card red only in its icon, one status and one retry
  for a stopped tool, 32 px dialog buttons, a System prompt dialog that says what it's for,
  tooltips in the toasts' colours, and ⌘K's chat rows with the sidebar's tag pills and times. #323
- **The third round of the blind review:** small chat 8 · 8 · 7 · 8, expanded 7 · 8 · 7 · 8, ⌘K
  8 · 8 · 8 · 8, toasts and dialogs 8 · 8 · 8 · 8 (`docs/scorecard/liams-ui-3.json`): up from 7 on
  small chat's Professional and from 7 on ⌘K's and toasts' Accessible; none at 9 yet. #323
- **After the third round:** a solid 2px focus ring everywhere, a chat column that doesn't shift with
  its scrollbar, the open chat apart from a hovered row, grey checks, a preview for Link this
  folder, no jump button beside a toast, a grey diagram error, icon-only table buttons, and a
  System prompt Save that waits for a change. #324
- **The fourth round of the blind review:** every page 8 · 8 · 8 · 8 (`docs/scorecard/liams-ui-4.json`),
  up from 7 on both chats' Accessible and the expanded chat's Professional; the reviewer gave ⌘K's
  Cool a 9, Claude an 8. None at 9 on every criterion yet; what would take them there is in the
  round's file. #324
- **The header over the chat only:** with the sidebar showing, it runs the window's full height
  with All chats and New at its top, and the header beside it has ‹ ›, the chat's title, Folder
  and Temporary, so they read as the chat's. Also scrollbars only while scrolling, a welcome line
  in two balanced lines, clearer Folder and Temporary edges, and the came-from chip's persona and
  × inside its pill, grey on hover. #325
- **Menus close from the title bar, and Esc leaves no ring after a click:** a click on the bar
  (a macOS drag area, so the page never heard it) closes an open menu, and a menu opened with the
  mouse doesn't hand focus back to its button, so Esc leaves no red ring. Opened from the keys,
  focus goes back with its ring. #326
- **Claude Code works in a linked folder by default:** the hammer starts on in a new chat, so a
  Claude Code chat linked to a folder reads and edits it (asking first) instead of asking you to
  attach files. Forks and background tasks keep their chat’s switch. #327
- **Edits without asking, as Settings says:** Settings → Tools → Edits in a chat's folder is As in
  Claude Code (its own `defaultMode`: acceptEdits lets edits go), Ask first, or Allow, for Claude
  Code and Codex. Commands still ask, and so do edits to the files Claude Code's own acceptEdits
  protects (`.git`, `.claude`, `.zshrc`…, ignoring case), ones your ask rules match, and ones after
  the reply read a page. #328
- **A harness's questions on a card, and no tools that outlive the reply** (from the review of
  working in a folder): Claude Code's AskUserQuestion and Codex's request_user_input ask on a card
  of their own, with each option and a field for your own answer, and the answers reach the model.
  Before, Allow sent the question back unanswered ("The user did not answer the questions"). Its
  plan (ExitPlanMode) gets a card with Go ahead and Keep planning. Claude Code's tools that need its
  session to last past the reply (ScheduleWakeup, Cron*, Monitor, worktrees…) are off, and it's
  told background commands stop when the reply ends. #329
- **What it's doing, as it goes:** Codex's plan (`turn/plan/updated`) and Claude Code's to-do list
  (TodoWrite, which it gives only older models) show as one checklist in the reply, its latest
  state, and a Codex command's output shows as it prints, its last 4,000 characters. #330
- **Talk to it while it works:** a message sent while Claude Code or Codex works in a folder goes
  into the running task, as in their terminals (Claude Code's streamed input with `priority:
'next'`, Codex's `turn/steer`), and shows in the reply where it went in. Before, it waited for the
  reply to end. #331
- **A mode for each chat:** a chip by the hammer picks Ask, Edits, Plan or Full access while Claude
  Code or Codex works in the folder; Default follows Settings → Tools. Plan only reads and plans:
  Claude Code's plan mode with its plan on a card (Go ahead puts the chat back to Default), and
  Codex's read-only sandbox, with a Go ahead chip when its reply ends. Full access asks nothing
  but questions and plans, and runs Codex outside its sandbox. #332
- **A worktree for each chat:** "Its own worktree" in the mode menu makes, on the chat's next working
  reply, a git worktree of its folder's repo on a branch of its own (`pockagent/<id>`), in
  pockagent's data folder, and Claude Code or Codex works there, trusted as the folder is. Two
  chats in one repo no longer see each other's edits, or take them with Undo. Off removes it,
  refusing while it has changes unless you say Remove anyway; the branch stays. #333
- **Commit, push and open a pull request:** Commit on a reply's Changed row (in a git repo) shows its
  branch, a commit message a small model wrote from the reply's diff and what you asked, and
  Commit (only the reply's files), Push, and Open a pull request (`gh`, pushing first, into the
  remote's default branch). #334
- **Review the whole reply's diff:** Review on a reply's Changed row shows every file's changes in one
  view with line numbers; + on a line adds a comment, and "Add 2 comments to your message" puts them
  in the composer, each with where it is (`src/a.ts:12`, or a removed line) and the line itself.
  The Changed row's buttons fit on one line in the small window (Review, Commit, Undo). #335
- **Claude Code's own / commands:** in a chat Claude Code works in, the / menu lists its commands for
  the folder, from Claude Code itself (`supportedCommands`): its built-in prompts (`/init`,
  `/code-review`, `/security-review`…) and yours and the folder's, marked Claude Code. Its terminal's
  own (`/compact`, `/model`, `/config`…) are left out. They go as typed and Claude Code runs them.
  #336
- **Review of working in a folder:** a question or plan always asks, whatever an older "Allow in
  this chat" covered (it sent the question back unanswered, or went ahead with an unread plan);
  what you write in the composer while one waits answers it; a Codex secret answer is kept as dots;
  the agreed plan and the questions stay readable in their rows. Full access still asks about your
  ask rules and Claude Code's safety checks (a write to its own settings). Turning a chat's
  worktree off and on again gets its branch back, and one that can't be made fails the reply
  instead of quietly working in the folder. Commit takes files with a space in their name, and
  asks for a message only when there's something to commit. A `/command` runs in a new session
  too, with the chat so far beside it, and Claude Code's skills aren't listed twice in the / menu.
  Liam's answers: Full access keeps asking about ask rules and safety checks; on `main` there's
  no Push, and Open a pull request moves its new commits to a branch first; a fork of a chat in
  its own worktree gets one too, with the same files; a reply from a removed worktree says so,
  without Undo or Commit, and Review still reads it. Claude Code and Codex are told when they work
  in a chat's own worktree, on which branch, and that the switch is in the mode menu.
  **Working in a folder done**; what's left of it is on ROADMAP. #337
- **A masked mascot for temporary chats:** a new temporary chat greets you with the mascot in a
  grey cap and a blue mask, in the same spot as the usual one. #338
- **No clipboard pill when it opens:** Clipboard chip (Settings → General) is off until you turn it
  on. Liam's own install already had it off. #339
- **The app you came from in ⌘K, not a chip:** an app that offers only its name (not a browser's
  tab or Finder's files) has no chip; ⌘K's "Tell the model you came from …" adds the line. #340
- **⇧⌘N takes you back out of a temporary chat:** before you send it turns the chat ordinary,
  keeping what you typed; after, it leaves for a new chat. ⌘K calls it Leave temporary chat. #341
- **⌘⇧E grows rather than blinks:** after the content fades out, the empty panel grows or shrinks
  to its new size in 220 ms, drawn in a see-through window over the chat window while it changes
  size unseen, and the new layout fades in once it lands. Reduce Motion keeps the plain fade. #342
- **Opening a row keeps it where you clicked:** at the bottom of a chat, opening a reply's tool
  calls or thought grew the list upwards and pushed the row off the top. Now it stays put and
  opens downwards. #343
- **Long lines stay inside tool cards:** a long link or path in a tool's input or output, a
  thought or a permission card breaks where it has to, rather than running past the card's edge.
  #344
- **Performance review:** typing and a streaming reply no longer restyle the whole window. A
  title bar rule for open menus and the composer's place for toasts each made Chromium restyle
  every element, so with a long chat list a keystroke in the expanded window took 34 ms (now 2.5)
  and a fast reply kept it busy 76% of the time (now 45%). What's left is on ROADMAP. #345
- **The needs-harness marker beside the folder line:** a chat whose model can't change its folder's
  files is asked for `[[needs-harness]]` in the folder's own line, straight after "name it for @",
  and told asking for a file doesn't replace it. Tried live on Claude Code (Sonnet, 36 runs, with
  and without liamo.co's project): the old prompt never missed either, so why it once did is on
  ROADMAP. #346
- **ElevenLabs as you speak:** with ElevenLabs as the transcriber, the words come into the composer
  while you talk, through its realtime Scribe (`scribe_v2_realtime`), settling at each pause.
  Attached audio still goes to batch Scribe. #347
- **Compaction review:** a reply's tools can no longer overflow the model mid-reply (it compacts
  between steps), Retry after a failed reply's tools compacts first, leaving out old messages never
  drops the reply being continued or sends a tool result alone, and a Claude Code session that's
  too long starts afresh from the compacted chat. #348
- **⌘K tidied** (Liam: "a bit messy"): models and settings mixed in with chats match on words, not
  letters picked out in order ("liam" no longer lists Mistral Large 4); a model's row is one line
  with its provider's logo where the preview shows its description; rows no longer repeat the
  footer's ⌘↩ and ⇥ (the footer says "Ask ⇥" on a model); a row's small icons (folder, pin,
  Done) are their own size again, not 20px; the preview's facts are two columns, context and
  reply length a row each. #352
- **Pin only when it helps** (Liam): the pin button, ⌥⌘P and ⌘K's Pin window show only when
  clicking away would send the window behind or hide it, or while it's pinned. Under Stay on top,
  the default, pinning did nothing. #353
- **Quieter text size toast** (Liam): ⌘+, ⌘− and ⌘0 say the size in a small pill in the top-right
  corner, under the header, for 1.2 seconds, not the big pill over the composer for six. #354
- **⌘L goes back to the composer** (Liam: "a shortcut to jump back to the text field if I click
  off"), as in a browser's address bar, from any view; ⌘K's "Go to message box" too. #355
- **The menu bar menu reviewed** (Liam): Open pockagent first, New Temporary Chat, pinned chats
  first in Recent Chats with Search Chats… at its end, the three global-only commands (Quick
  Answer, Ask About a Screenshot, Act on Selected Text) with their keys, and About pockagent. #356
- **Two global shortcuts, not five** (Liam): ⌃⌥Space and ⌃⌥Q stay; New chat (⌃⌥N), Act on
  selected text (⌃⌥A) and Ask about a screenshot (⌃⌥S) have no keys unless you set them, and are
  in the menu bar menu. #357
- **The app you came from in ⌘K only** (Liam: closed, the chip came back each time the window
  opened): no chip over the composer. ⌘K's "Attach Chrome’s tab: …" or "Attach 3 items selected
  in Finder" attaches it, and "Let pockagent read Chrome’s tab" lets macOS ask first. #359
- **⌃⌥F focuses the window** (Liam): back to pockagent from another app with the keyboard,
  without hiding it as ⌃⌥Space does once it's in view after a click away. A third global
  shortcut by default, changeable in Settings → Shortcuts. #358
- **Provider terms checked** (Liam, from Before a public release): every provider's terms against
  how pockagent uses it, in PROVIDER-TERMS.md, with T3 Code and OpenCode as references. Settings
  now says OpenAI's reader is an AI voice and that Gemini in the UK, EEA and Switzerland needs a
  billed key; the rest went to the roadmap (Gemini's Search Suggestions, OpenAI's inline
  citations and voice shutdown, and asking Anthropic before a public release). #360
- **Gemini's Search Suggestions** (from the provider terms check): Google's chips under a reply
  that searched, its own HTML unchanged in a frame that runs no scripts, never saved, as Google's
  terms ask. #361
- **OpenAI's voice on the Realtime API** (from the provider terms check): `gpt-realtime-2.1-mini`
  in place of `gpt-4o-mini-tts`, which shuts down on 6 January 2027, through a Realtime session a
  passage told to read the text exactly. Tried live with Liam's key: five passages read word for
  word, a question and an "ignore your instructions" among them. #362
- **Move the window from the keyboard** (Liam: "nudge it to the side a bit without using
  mouse"): ⌃⌘ and an arrow move it 20 pt, ⇧ for 100 pt, held to keep going, stopping at the
  screen's edge or crossing onto the next; ⌘K lists the steps and "Move window…" for an edge, a
  corner or the centre. #363
- **The mascot comes alive** (Liam: "add a bit of something?"): in an empty chat it pops in,
  blinks now and then, and looks down at the composer while you type. Still with Reduce Motion. #364
- **File icons in the `@` menu** (Liam: "similar to t3code"): each file shows a coloured icon for
  its kind, Pierre's file icons as T3 Code uses, and coloured Lucide icons for documents, video
  and audio. A file or folder it attaches is then a link in the text with its icon, not a chip
  (Liam: "just make it a hyperlink"): blue, ⌘-click opens it, and it goes only while its name is
  in the text. Adding lines to a picked file (`@README.md:41-44`) attaches those lines. PDFs and
  Office files keep their chips. #365
- **A finished reply stands out** (Liam: "not be a red dot? Maybe green"): an unread chat's dot
  is green with a pulsing ring in the sidebar and ⌘K, and the menu bar's unread dot is green. A
  reply you watched finish shows it for 4 s, then it fades. A running chat's second line says what
  it's doing: thinking, writing, which tool, a retry's countdown or what needs you. Its spinner is
  a smooth ring and its time reads 5s, 1m, 2h. #366
- **Mangle's card and liamo.co** (Liam: "have a dismiss button so people don't have to see it
  again"): Settings → General ends with Mangle's icon and name in a card that opens it on the App
  Store, with an × that hides it for good, and only on a Mac; then a liamo.co link. #367
- **Themes from Liam's apps** (Liam: "can we make an eqipd, channelloop, drawzilla and other
  themes?"): eqipd, ChannelLoop and drawzilla themes, from those apps' own colours, in light and
  dark. Settings → Appearance shows each theme as a card drawn in its colours. Themes live in one
  list, and a test checks every theme's text and controls against WCAG AA. Mangle's theme went,
  too like eqipd's ("Mangle and eqipd seem too similar?"). #368
- **Your own accent colour** (Liam: "add to default/mangle"): Settings → Appearance → Accent
  colour is the theme's own, your Mac's (followed live), or any colour from the Mac's colour
  picker, on top of any theme. Buttons and text on it are worked out to stay readable. #369
- **Your own themes** (Liam: "Should we ship with an 'Add' button to create your own and name
  it?"): a New theme card in Settings → Appearance opens an editor for a name, the theme it starts
  from, an accent, a background tint and a link colour, all worked out to stay readable. Right-
  click a theme of yours to edit, duplicate or delete it; ⌘K lists them too. Also: the retired
  ⌃⌥N/⌃⌥A/⌃⌥S migration went, as nothing was released, and Mermaid's dark check, broken by the
  accent, was fixed. #371
- **The chat list in the small window** (Liam: "can we have a cmd + k or keyboard shortcut to show
  the left panel (chat list) on the compact view?", then "i want it shown as a modal"): ⌘\\ or
  ⌘K's Show sidebar opens the chat list as a modal over the small window, search first. Picking a
  chat, Esc, ⌘\\ or a click outside closes it. #375
- **↑, ↓ and Return in the small window's chat list** (Liam: "can arrows up/down move the chat
  up/down?", "then enter to open"): from ⌘\\'s modal, the arrows go through the chats from the
  open one (a search's first result while searching) and Return opens the one marked. #377
- **The mode button says what it does** (Liam: "I don't really understand this button or the
  tooltip"): a chat on Default shows the mode it works in (Ask or Edits, from Settings → Tools and,
  left as Claude Code has it, Claude Code's own settings for the folder), and the tooltip and menu
  say each mode in plain words. #378
- **The folder chip shows its whole name** (Liam: "i dont like how the folder on the top bar is
  cut off"): the chat's total tokens or cost moved from beside the title, where its hidden room
  squeezed the chip, to the title's tooltip. When space runs short the title gives way rather than
  the chip, which only ends in an ellipsis for a name longer than it can ever fit. Also: the title
  had been in the bar's drag area since it stopped being a button (12.32), so it got no hover and
  no double-click; it's out of it again, so the tooltip shows and double-click renames. Tooltips keep their line
  breaks now, and the chat's total is four short lines rather than a paragraph. #379
- **Tidier tooltips** (Liam: "can we fix the look and feel of the tooltips?"): each is as wide as
  its words, where balanced lines left a gap on the right; shortcuts show as keys, without their
  brackets; a little tighter, with rounder corners and a gap from what they describe. The Folder
  chip's tooltip says it's like a Claude Code project. #381
- **Shorter times for Move old chats to Done** (Liam: "lets do 1 day, 3 days, 7 days and
  never?"): Settings → Chat → Move old chats to Done is Never, 1, 3 or 7 days, where it was 7, 30
  or 90. It looks every 10 minutes while the window shows, as well as when it opens, and acts every
  eighth of the time set, where it was once a day. #382
- **13.1 Sign and notarize** (Phase 13): `pnpm release` makes a signed, notarized and stapled dmg
  that Gatekeeper accepts ("Notarized Developer ID"); the hardened runtime with only the
  entitlements we use; the Swift helper signed under its own name, built for macOS 15 with Apple
  Intelligence and on-device transcription behind macOS 26; macOS 15 and Apple silicon only; a
  styled installer window. Found a 192 MB dmg (13.11 makes it smaller) and that SIGTERM
  doesn't quit (13.12). #385
- **13.11 A smaller download** (Liam: "123Mb for a lib is insane"): renderer-only libraries moved
  to devDependencies (Mermaid's raw copy was 123 MB), with a test that keeps them there;
  better-sqlite3's sources and other platforms' binaries, and libraries' source maps and
  TypeScript files, left out. dmg 195 → 135 MB, installed 530 → 308 MB. #386
- **13.13 An LZMA dmg** (from the size review): `pnpm release` compresses the dmg with LZMA
  (ULMO) instead of electron-builder's zlib and signs it again, with a test that converts a small
  dmg and checks its format, signature and files. dmg 135 → 102 MB; the app inside is the same. #387
- **13.14 A smaller app.asar** (from the size review): main's libraries bundled and minified into
  out/main, the renderer minified, one QuickJS build where there were four, and libraries' docs
  and tests left out; four packages stay in app.asar, for reasons a test lists.
  `pnpm check:package` runs a self-check inside the built app (PDF, web page, Word, JavaScript, an
  encrypted copy, every provider's request, a picture download) and fails on any package the
  bundle loads by name that the app lacks, which caught the AI SDK requiring undici.
  app.asar 49 → 17 MB, installed 309 → 278 MB, dmg 102 → 97 MB. #389
- **13.15 Chromium in English only** (from the size review): its other translations left out,
  with dates, times, numbers and the read-aloud voices' order following your Mac's first language
  through `shared/locale.ts`, and a test that fails on a date or number written without it.
  Installed 278 → 269 MB, dmg 97 → 96 MB. #390
- **13.2 Versions and release notes**: version 0.9.0; CHANGELOG.md for people using the app, its
  first notes saying what pockagent is; `pnpm changelog` checks it, fails a pull request that
  changes the app without a line under Unreleased, releases a version and prints its notes;
  Settings → About with the version and What’s new. #391
- **13.3 CI**: pull requests run typecheck, lint, tests and the changelog check (Linux only while
  the repo is private; macOS and Windows daily, and on every pull request once it's public); a
  `v*` tag runs `pnpm release` on GitHub's Xcode 27 runner and makes a draft release with the dmg,
  the zip (new) and its blockmap; `docs/RELEASING.md`. #392
- **13.3 tried for real**: a throwaway `v0.9.1-beta.0` tag built, signed and notarized on GitHub
  in under 5 minutes and drafted a prerelease (the downloaded dmg and zip pass Gatekeeper as
  "Notarized Developer ID", so Apple takes the re-signed LZMA dmg), then was deleted. macOS and
  Linux tests pass; Windows failed 38, so it's out of CI until Phase 14 (Liam), whose first task
  now lists them by cause. #393
- **A thicker-lined app icon** (Liam: "can we use the thicker lined icon for any app icon?"): the
  Finder, Dock, notification and installer icon is the face with heavier outlines, traced up from
  its 275px artwork to a crisp 1024px. The menu bar icon and the in-app mascot are unchanged. #384
- **13.16 Before and after going public**: the history, docs/, pull requests, issues and Actions
  logs checked for anything private (only the commit author emails, which Liam decides on); the
  378 branches already in main deleted, and merged pull requests' branches now deleted by GitHub;
  `pnpm repo:protect` for the rulesets, outside pull request approval and secret scanning GitHub
  allows only once the repo is public. #394
- **Docs tidied before going public**: ROADMAP's dated review sections became Ongoing sections
  (working in a folder, performance, code health) or went to Later; FEATURES says it lists shipped
  features as well as missing ones, as it had come to; REFACTOR_LOG.md moved into HISTORY;
  DECISIONS says who Liam is and what pockagent is for and isn't (from the unmerged
  docs-positioning branch, brought up to date); `docs/README.md` maps the docs,
  `docs/scorecard/README.md` explains the scores, and `AGENTS.md` points Codex at CLAUDE.md. #395
- **DECISIONS and ARCHITECTURE easier to find your way in**: DECISIONS has a contents list, and
  its long sections (Providers and models, Chatting, Keyboard, Look and feel) are split under
  subheadings, every entry kept word for word; two entries that said tools and Codex were still to
  come now say they shipped. ARCHITECTURE maps `main/` and `renderer/` as it did `core/`. #397
- **13.6 A README for people installing it**: what pockagent is, install, what it does, shortcuts,
  providers and their terms, building it; two screenshots of real chats (Haiku 5.5, a scratch
  data folder) in light and dark, from `scripts/screenshots/readme.mjs` and `frame.py`. #398
- **13.5a Our licence**: `LICENSE` (MIT, the code only) and `TRADEMARKS.md` (the name pockagent and
  its icon and mascot can't be used without Liam's permission; a fork needs its own), with a
  Licence section in the README. The rest of 13.5, other people's licences in Settings → About,
  is 13.5b. #399
- **Link folder…, tidied** (Liam: "I expect the first click to open it"): one click or ↩ on a
  recent folder links it, → goes into one; ⌘⌫ or the row's × forgets a recent folder until it's
  used again, with Undo; folders you've used have their colour; a click keeps focus in the search
  (it went to the list, drawing red lines across ⌘K); a quick click no longer opens the wrong
  folder; the linked folder's ✓ shows when browsing. With ⌘K or a menu open, the top bar drags
  the window. #400
- **13.16 Going public**: the old commit author emails go public with the history (Liam);
  commits since use GitHub's noreply address. The repo went public the same day, and
  `pnpm repo:protect` ran straight after: three rulesets, approval for every outside pull
  request, secret scanning with push protection. #401
- **A test too slow for a CI Mac**: once the repo went public, every pull request ran the macOS
  tests, and the transcription test that shrinks a 25 MB file timed out there (over 5 s) because
  `toHaveBeenCalledWith` compared the 25 MB array byte by byte. It checks it by reference now. #402
- **13.4 Auto-update**: electron-updater over the GitHub releases, checking at launch and once a
  day and downloading quietly; Restart to Update in the menu bar menu and Settings → About, never
  in the middle of a reply, task or recording (it waits, and Don't restart calls it off); Check
  for updates automatically and Get betas in About; "Updated to …" with What's new on the first
  launch of a new version (with the notes of every version since). Releases now carry
  latest-mac.yml. Tried end to end with two signed builds against a local feed
  (`POCKAGENT_UPDATE_URL`): found, downloaded, installed by Squirrel, reopened. A review then had
  ready wait for Squirrel itself and a failed download retry within the hour. #403
- **13.12 Quit on SIGTERM.** Not the signal: a quit macOS starts reaches `before-quit` from native
  code, which runs promise callbacks as the event returns. With nothing to stop, the cleanup's
  promise settled there, and its `app.quit()` finished inside the first quit before Electron
  stored that the first was stopped. That stored "stopped" won, so the window closed and the app
  ran on. Quitting again on a later turn (`setImmediate`) fixes it. Tried with `kill` (TERM, INT,
  HUP): exits in under a second, code 0. #404
- **A flaky dmg test**: the LZMA dmg test failed on a CI Mac (#404's second run), with
  `hdiutil convert` giving no reason, since `-quiet` hid it. Shown, it was "Resource temporarily
  unavailable", and it lasted past four tries over 12 s: macOS's XProtect holding the dmg it had
  just seen made (actions/runner-images#7522). compress-dmg.mjs, which `pnpm release` runs too,
  now tries each hdiutil step again for about a minute and a half and shows hdiutil's own error;
  the test's own hdiutil calls do the same. #405
- **Review 1** of Phase 13's group A: no beta builds (Liam: "beta" is only what 0.9 is called),
  so Get betas is gone from Settings → About, `pnpm changelog` refuses `-beta.N` versions, the
  tag build no longer marks a prerelease, and the app never takes one. That also settled a bug:
  `pnpm release` looked for `beta-mac.yml` on a beta, where electron-builder writes
  `latest-mac.yml` for GitHub's releases whatever the version, so every beta would have failed.
  The macOS tests are now required for a merge, beside Checks (Linux) (Liam). Docs brought up to
  date with the code: CI now that the repo is public, a release taking about 5 minutes (not 20),
  the first update downloading the whole zip, Gatekeeper checking the app (the dmg is checked
  signed and stapled), 13.12 in DECISIONS, a leftover draft after a failed upload, and `scripts/`
  and `.github/` in ARCHITECTURE. New: an update through GitHub itself at the end-of-phase review,
  and CI's daily macOS run, which hasn't run yet. #407
- **Quicker CI on macOS** (Liam: "the CI for mac takes ages"). The macOS job takes about two
  minutes; the wait for a free macOS runner had taken 10. A pull request of only docs skips the
  macOS tests (Linux still runs them all); the changelog check is a workflow of its own, so
  adding or removing "no changelog" no longer queues the tests again; and CI runs on main after
  each merge, giving pull requests main's pnpm cache to start from, in place of the daily run,
  which never fired. Changelog is a required check now. #408
- **13.8 Provider terms, again** (before going public): every provider's pages read again on 21
  December 2026, in PROVIDER-TERMS.md. Unchanged for Claude Code, Codex, OpenAI and Gemini. xAI's
  terms read at last in a browser: xAI is now SpaceX Super Intelligence, and its API is for
  business use by adults (roadmap: its new name). The question for Anthropic is drafted for Liam
  to send. Every brand guideline forbids recolouring a mark, so each provider's logo is now drawn
  in its own colours, not the text colour (Liam). #409
- **13.5b Other people's licences**: Settings → About → Licences, our MIT licence and trademarks
  first, then every library the app carries (about 300) with its licence, notices and source,
  and Chromium's licences. The build collects them from the packages it bundled and fails on a
  licence an MIT app can't carry; `pnpm check:package` checks the app lists all it carries.
  Everything was MIT, ISC, BSD, Apache or similar, bar elkjs (EPL-2.0 or GPL-3.0, through
  mermaid; fine unmodified) and the Claude Agent SDK (Anthropic's own terms). #410
- **13.7 Community files** (Liam: outside pull requests welcome, GitHub-only contact, no code of
  conduct): CONTRIBUTING.md, SECURITY.md (private vulnerability reporting, turned on by
  `pnpm repo:protect`), PRIVACY.md (what leaves your Mac and where it goes), bug and idea issue forms
  and a pull request template. The README's Building it now points to CONTRIBUTING.md. #411
- **Review 2** of Phase 13's group B (13.5a, 13.5b, 13.6, 13.7, 13.8): checked on the live repo
  and the built app. GitHub reads the issue forms' config (the security link shows) and the
  security policy, and private vulnerability reporting is on. The provider logos were seen in
  the built app, light and dark: before, only in a page of their own. Their markup goes into the
  page as it is, so a test now holds it to shapes and gradients, with no script, event handler
  or link; only our provider definitions supply it. Docs brought up to date: the three required
  checks and private vulnerability reporting in DECISIONS and 13.16, and Prettier's complaints
  about HISTORY.md. For 13.9: pockagent keeps no log file to fill an issue from, and the bug form
  can be filled in from its link. Waiting on Liam: the question for Anthropic, and xAI's new
  name. #412
- **pockagent.com in place of liamo.co** (Liam): the link at the foot of Settings → General now
  goes to pockagent.com, pockagent's website. 13.10 (the website) is Liam's, on Cloudflare, and
  13.9 sends bugs and feedback to GitHub issues, with no email (Liam, 21 December 2026). #413
- **13.9 Crash reports and Report a problem** (Liam: bugs and feedback go to GitHub issues, no
  email): crashes are kept on your Mac, never uploaded. After the app crashed last time, or the
  window crashes (it reloads), a notice offers Report a problem, which is also in the menu bar
  menu, Settings → About and ⌘K. It opens GitHub's bug form filled in with the version, macOS,
  Copy diagnostics' text and the crash, for you to read and send. The bug form gained a
  Diagnostics field. Tried by crashing a test app on purpose. No log file yet, so no log lines
  (ROADMAP). #415
- **Model menu: the model in use stands out** (Liam: "the active model isn't super clear"): the
  composer's model menu and ⌘K's list mark it as the sidebar marks the open chat, with a grey row
  and its name in medium. A plan's billing, and tool icons every model shares, go once in the
  heading, not on every row. Choose model moved from ⌘M (Minimize in most Mac apps, Liam) to ⇧⌘M,
  and opens the composer's menu on the model in use; the button's tooltip names it. In ⌘K, `model:`
  opens the model list, now every connected provider's, and `thinking:` or `reasoning:` the
  thinking levels. #416
- **Starred models** (Liam: "Starred models", from the roadmap's Starred models on keys): a star on
  each row of the model menu and ⌘K's model list, and Star in ⌘K's actions (⌘↩) on a model. Up to
  nine, numbered in the order starred, and ⌥⌘1 to ⌥⌘9 switch the chat to them. Settings and the
  cheat sheet show the nine keys as one row, like ⌘1 to ⌘9. #417
- **End-of-phase review** of Phase 13, and group C's (13.9, #413): typecheck, lint and 1,867
  tests pass, and the release pipeline is ready for v0.9.0 (`pnpm changelog release 0.9.0` takes
  the version package.json already has). Fixed: a window whose own page crashes as it loads
  reloaded for ever; past three reloads a minute it now asks, with Try Again, Report a Problem… and
  Quit pockagent (seen in a test app crashed four times). The dmg's name has no version
  (`pockagent-arm64.dmg`, Liam), so one link always downloads the newest, for the README and
  pockagent.com. The first release's notes gained Report a Problem. `experimental_generateSpeech`
  is `generateSpeech` now that the AI SDK made it stable. A doc comment in main sat on the wrong
  function. Left for the release: v0.9.0 itself, an update through GitHub to v0.9.1, and quitting
  on log out.
- **Pre-release review: never stuck without a window** (Liam: "no way pockagent can be locked
  out"): a damaged chats.sqlite failed at launch before the window or menu bar icon existed,
  leaving pockagent running invisibly; it now opens and says to restore a backup. A locked or
  unreadable file no longer reads as a wrong key, and key and JSON files are fsynced. #419
- **Pre-release review: Electron's fuses**: the signed app took `--inspect`, so any program could
  run code as pockagent and read its Keychain entry. `--inspect` and `NODE_OPTIONS` are off, and
  app.asar must match its hash. Run-as-node stays on for the command-line tool (ROADMAP). #420
- **Pre-release review: the dev server only in development**: a release loaded whatever page
  `ELECTRON_RENDERER_URL` named, with the app's API, so anything that could start pockagent could
  have a web page read every chat. Only a development build reads it now. #421
- **Pre-release review: crash dumps go after a week**: Crashpad kept every minidump, a copy of
  memory that can hold chat text and API keys, for good. Each launch deletes those over a week old. #423
- **Pre-release review: Vite 8.3.8**: `pnpm audit`'s one critical for something we run was Vite
  8.3.5's dev server (GHSA for remote code execution when it's reachable); development only. The
  rest of the audit is build tooling (node-tar in electron-builder), Windows-only (cross-spawn), or
  low (KaTeX, with `trust` off; semver's ReDoS, fed only GitHub's release feed). #424
- **Pre-release review: chats that won't open**: when a code can't help (no Keychain, a locked or
  badly damaged file), a message box offers Try Again, Show in Finder and Start Fresh…, where it
  was an error box and Quit at every launch. The unlock window gained Try again, and says to
  choose Always Allow after telling the Keychain no. #425
- **Pre-release review: save your recovery code**: without it a reset Keychain or a new Mac
  loses every chat, backups too, and only Settings → Privacy said so. Once you have 3 chats, a new
  chat shows a card with Show code… and Later (a week). #426
- **Pre-release review: review of the fixes** (Liam: "lets review the fixes"), a fresh reviewer on
  #419–#426: no new blocker, and these fixed. A new recovery key was deleted at a launch with the
  chats locked by another program, though it could be the only key to them; now both stay. Try
  again starts pockagent afresh, since Electron's Keychain access is set up once. The launch toast
  says "damaged" only for SQLite's own word for it. A key the Keychain decrypts to nonsense asks for
  the code. Message boxes take focus each time, and opening pockagent while it asks brings it
  forward. The recovery card sits above the greeting, not over it in a small window. SECURITY.md
  says run-as-node is known.
- **Release 0.9.0 named**: `pnpm changelog release 0.9.0` moved the Unreleased notes under
  `## 0.9.0 (21 December 2026)`; package.json already said 0.9.0. Liam tags v0.9.0 next. #428
- **v0.9.0 published** (21 December 2026): the Release workflow built, signed and notarized it from
  the tag; the dmg and the app inside pass Gatekeeper as notarized, with #420's fuses set. Liam
  tried the dmg and published the draft, so `releases/latest/download/pockagent-arm64.dmg` now
  serves it. pockagent.com doesn't resolve yet (Liam's, 13.10). #429
- **Release 0.9.1 named**: `pnpm changelog release 0.9.1` moved the Unreleased notes (#430–#434)
  under `## 0.9.1 (21 December 2026)` and set package.json to 0.9.1. Liam tags v0.9.1 next; it's
  also the release the GitHub update check tries from 0.9.0. #436
- **v0.9.1 published, and the first update through GitHub** (22 December 2026): the Release
  workflow's first try got no macOS runner and was cancelled after 15 minutes; a re-run built,
  signed and notarized it. The dmg and the zip's app passed Gatekeeper as notarized, signed by the
  same team as 0.9.0, and latest-mac.yml's checksum matched the zip. Liam published it, and his own
  installed 0.9.0 found it, downloaded the whole 120 MB zip, and Restart to Update reopened it as
  0.9.1. How much a second update downloads waits for 0.9.2. #437
- **Agent Path's card** (Liam: "add a link in settings to the vs code companion app … make it
  dismissable like the mangle link"): Settings → General shows Agent Path for VS Code under
  Mangle's card, on any computer, linking to the Marketplace, with an × that hides it for good.
  About keeps the link as a VS Code extension row (also in ⌘K), and the Command-line tool's hint
  says Agent Path uses it (Liam: "yes for both"). #446
- **Install with Homebrew** (Liam: "is there a way we can allow people to install via cli?"):
  [liamo94/homebrew-tap](https://github.com/liamo94/homebrew-tap) holds `Casks/pockagent.rb`,
  pointing at v0.9.1's zip; `brew audit --strict --online` passes, and it installed a notarized
  0.9.1 into a scratch folder. Publishing a release now updates the cask
  (`.github/workflows/homebrew.yml`), through a deploy key that writes only to the tap. #443
- **Memory review** (Liam: "ensure pockagent is as memory efficient as possible … both using too
  much ram and using up too much physical too"): the installed app used 190 MB across its
  processes, and 72 Mock chats in the built app held between 173 and 199 MB with flat JS heaps, so
  nothing leaks. Fixed: the installed update's second 120 MB copy in ~/Library/Caches, the
  document worker (30 MB or more) kept after its last file, the write-ahead log keeping its
  biggest size, and `pnpm dev` filling the data folder's Chromium caches (1.46 GB of Liam's 1.5
  GB). `scripts/screenshots/memory.mjs` runs the check again. Attachments copied on edit and
  fork, a chats file that never shrinks, idle MCP servers and OpenRouter's list in state.json are
  on ROADMAP. The 1.46 GB already in Liam's folder was deleted by hand, with his OK: the fix only
  stops new dev runs adding to it. #449
- **No red ✗ on main from macOS** (Liam: "its showing as main timing out on that test"). Tests
  (macOS) on main never ran a step: GitHub found no runner and cancelled it after 15 minutes, which
  marked the merge commits of #447, #449 and #454 failed. It now runs on pull requests only (and
  by hand); Linux still runs on main. #462
- **Folders are projects** (Liam, 26 December 2026: "yes, rename folders to projects", after his
  list of ideas that day). Every linked folder is called a project in the app, Project settings…
  works on any of them (Make folder a project… is gone), Settings → Projects and New chat in
  project… list every folder your chats use, and the home folder can't be a project at all. Words
  only: no stored names or ids changed. PR on `folders-to-projects`
- **Recent folders without the worktrees** and **Attach folder… starts in the linked folder**
  (quick wins, 31 December 2026). A worktree in Link folder…, Earlier and the `@` menu shows as its
  repo, from its `.git` file, not a git process; the chat's own folder stays. On Liam's Mac the
  list went from 59 folders to 26 (33 worktrees gone, every repo already there), at 12–13 ms
  either way; 60 made-up folders took 0.15 ms before and 0.65 ms after. Attach folder… opens in
  the chat's folder. #626

## Phase 14: A solid 0.9, then images and your own files (22 to 23 December 2026)

Planned with Liam on 22 December 2026 (in ROADMAP.md until the phase ended): A, a solid 0.9 (14.1 to
14.5, Review 1, release 0.9.2); B, making images (14.6, 14.7, Review 2); C, knowledge folders
(14.8 to 14.10, the end-of-phase review). Windows and Linux became Phase 15.

- **14.1 Codex's memories stay out of plain chat** (from the weekly harness check, #406). Codex
  0.179 can import Claude Code's memory, but only when you choose to in Codex; what reaches a
  chat is Codex's `memories` feature, which adds its memory summary to every thread. The harness
  check now plants a memory with the feature on: it reached plain chat, so `PLAIN_CHAT` turns
  `memories` off. Plain chat's tools on 0.179 are still only `message_user`.
- **14.2 The AI SDK raised, for Claude Opus 5.6 and Sonnet 5.6** (Liam asked for the new models;
  from #268 and #406). Out on 21 December, both showed with an Anthropic key at once, but the SDK
  we had sent Thinking Off as `disabled`, which they refuse; `@ai-sdk/anthropic` 4.0.127 sends
  the lowest effort instead. `ai` and every `@ai-sdk/*` package went up together, so Google's
  and xAI's providers came off their pins, with one `@ai-sdk/provider` left. The typed
  `providerOptions` found nothing, and the SDK's new retry can't double ours. With Liam's OK, one
  paid call each to Opus 5.6, Sonnet 5.6, GPT-6.3 Astra, Gemini 4 Neon and Helium and Grok 4.7,
  at Thinking Off and Max, all answered: Off went as each model's lowest level (`low`, `minimal`
  for Helium), Max as `max` for Anthropic and OpenAI and `xhigh` for Gemini and Grok.
- **14.3 The Agent SDK raised** (#454, from the checks #268 and #406). Agent SDK 0.3.317 to
  0.3.354: MCP servers now go on Claude Code's input, which one before 2.1.326 can't read (tried
  with 2.1.319), so a chat says to update it. Add login says a second login's instructions are its
  own (2.1.347). `HARNESS_CLAUDE` points the check at a Claude Code before you install it. Fewer
  cards for reading commands was the other half: Liam picked "a wider list of read-only commands",
  then asked whether it was right ("I want as little friction for user"). The harness check showed
  it would change nothing, since Claude Code 2.1.352 and 2.1.356 already run plain reads,
  `git status` included, and only ask about shell syntax and reads outside the folder. So a reader was
  built for those (`harness/reads-only.ts`), and Liam asked for a review: four rounds found 10, 9,
  10 and 3 ways past it (`sort -o$HOME/.zshrc`, `for PATH in .`, `cd src` by `CDPATH`, a file
  named `--output=x` matched by `sort *`…), and it went from a list of risky flags to a list of
  allowed ones per program. Liam then asked why it took all this, and chose to leave commands to
  Claude Code for now: the reader is parked on the branch `reads-only-reader`, with its tests and
  every round's fix, and in ROADMAP.
- **14.4 Spending limits that stop** (#461). The limits from 6.18 and 8.16a only warned. Past one
  now, on a model that charges per token, a background task stops before its next step, a
  scheduled prompt or a chat the model starts doesn't begin, and a send asks first: a bar above the
  composer, ↩ again to send anyway, which keeps going until the day or month ends. A reply already
  writing finishes. Tried in the built app with the Mock API key and a $0.0001 daily limit: the bar
  showed, ↩ again sent, and nothing stopped after.
- **14.5 A log file for Report a problem** (#463, from 13.9). Events, not content, in the data
  folder's `logs/pockagent.log`: starting and quitting, crashes, a window's uncaught errors, a
  failed reply (model and error), an MCP server or an update failing. Errors that quote words log
  only their name, and lines are scrubbed of user names, emails and key-shaped text. Report a
  problem adds the last 40 lines in a Log field, as many as fit the link; Settings → About → Log
  shows the file. Tried in the built app: a Mock API "401" reply was logged with its model and
  error only, and the report's link carried it.
- **Review 1** of Phase 14's group A (14.1 to 14.5). Six found, five fixed. Spending limits: a
  side by side send checked only the chat's model, so past the second model's limit main refused
  it with no way to keep going; the composer now asks for both. Regenerate, Rerun with model,
  Continue and an edit only toasted "Keep going from the chat", and Rerun's model isn't the
  chat's, so their toast now has Keep going, which keeps going for the model the reply is for and
  tries again. Every path that spends was checked; plans and local models never stop, and keeping
  going lasts the day or month. The log: Claude Code's failure text (which can be the model's
  reply), the last line Codex printed and JSON.parse's `SyntaxError` (which quotes what it read)
  went in as messages, and the window's uncaught errors logged main's messages, which can name a
  chat or a file; they now log only their name (`quoting()`, `windowError`). `scrub` missed keys
  of small letters and digits, `api_key=`/`password:` values, Basic headers, a link's login and
  `%2FUsers%2F`. Left alone: the report's diagnostics are cut by characters, not by their length
  in the link, which real diagnostics never come near. New in ROADMAP: keeping going from the
  quick answer view, ⌘K and the command line, and whether replays, Describe image, transcribing
  and voice should stop too. Tried in the built app with the Mock providers: the bar showed for a
  plan model beside Mock API and ↩ again sent both, and Regenerate past a new limit offered Keep
  going, which ran it. #465
- **Release 0.9.2 named**: `pnpm changelog release 0.9.2` moved the 39 Unreleased notes (#438–#465)
  under `## 0.9.2 (23 December 2026)` and set package.json to 0.9.2. Checked first on main 5c2d7520:
  typecheck, lint, the 2,009 tests and a production build (with its licence check) pass; no
  database migration since 0.9.1; every user-facing PR has its note. Liam tags v0.9.2 next; the
  update from 0.9.1 shows how much a second update downloads. #466
- **0.9.2 out** (23 December 2026). Tagged v0.9.2 on main 92dec2c3. GitHub's `xcode-27` Macs were
  scarce: attempts 1, 2 and 5 found none in 15 minutes and were cancelled, attempt 3 built and
  notarized the draft (dmg 94.7 MB, zip 120.6 MB), and a watcher that re-ran on the wrong signal
  made a second draft from attempt 4, which was deleted. Liam tried the dmg and published it; the
  Homebrew cask moved to 0.9.2, and the Site workflow failed for want of `SITE_DEPLOY_HOOK`.
  **A second update is small**: electron-updater's `computeOperations` on 0.9.1's and 0.9.2's
  blockmaps fetches 6.9 MB in 22 ranges and copies 113.7 MB from the 0.9.1 zip left in
  `~/Library/Caches/pockagent-updater` (byte for byte the release's). Liam's installed 0.9.1 then
  updated to 0.9.2 in about a minute; the cache now holds 0.9.2's zip and its blockmap, and #449
  removed the 120 MB `pending/` copy. The exact bytes weren't measured, since a release doesn't log
  the updater; ROADMAP has that.
- **pockagent.com rebuilds on a release** (23 December 2026). Liam made a Cloudflare deploy hook
  for the site's main branch and set it as `SITE_DEPLOY_HOOK`, then re-ran 0.9.2's failed Site run,
  which called the hook and passed. Each published release now rebuilds the site with its version.
  #438
- **The README links to pockagent.com** (23 December 2026, Liam). A line under its first
  paragraph. The site's Download for Mac button fetches the same dmg as the README's own link, so
  the install steps stay as they were.
- **xAI is SpaceXSI** (23 December 2026, Liam: "lets go with SpaceXSI", after a look at what
  others show: OpenRouter and models.dev say SpaceXSI, the AI SDK's docs still xAI). The provider's
  name, SpaceXSI's own symbol from its brand files, "formerly xAI" in its key note and ⌘K's search,
  and requests to `api.grok.com`, where its docs moved; its id, keys and model ids are unchanged.
  The README, PRIVACY and TRADEMARKS say SpaceXSI, and the README that its API is for business use.
- **Release 0.9.3 named** (23 December 2026, Liam: "pull latest main first, then do the
  release"). `pnpm changelog release 0.9.3` moved the 6 Unreleased notes (Phase 14's groups B and
  C, SpaceXSI and #478's icons) under `## 0.9.3 (23 December 2026)` and set package.json to 0.9.3.
  Checked on main 14758121: typecheck, lint, the 2,085 tests and a signed production build (with
  its licence check) pass. Unlike 0.9.1 and 0.9.2 it migrates the database (`projects.knowledge`,
  14.9), so the signed build opened a copy of Liam's 0.9.2 data (no keys.json, the command-line
  tool installed to a scratch folder, update checks pointed nowhere): the Keychain unlocked
  database.key with no prompt, the migration ran, and the CLI found 16 chats and showed one whole.
  Liam tags v0.9.3 next (or says to), then publishes it and updates from 0.9.2. #479
- **0.9.3 out** (23 December 2026). Tagged v0.9.3 on main 17eb21d4 (Liam: "tag, merge, etc"); the
  Release run found a Mac at once and built and notarized the draft first time (dmg 94.8 MB, zip
  120.6 MB). Liam published it; the Homebrew cask moved to 0.9.3 and pockagent.com rebuilt through
  `SITE_DEPLOY_HOOK`, both on their own. **The first update that migrates the database went
  through**: Liam's installed 0.9.2 downloaded 0.9.3 twelve seconds after it started and relaunched
  as 0.9.3 with his chats. The blockmaps say 6.9 MB of the 120.6 MB zip changed, as for 0.9.2.
- **Release 0.9.4 named** (24 December 2026, Liam: "yes go ahead, tag it too"). `pnpm changelog
  release 0.9.4` moved the 13 Unreleased notes (#481 to #489: Full access by default for Claude Code
  and Codex in a folder, the branch and pull request chips, secret requests, `@` projects and chat
  links, and Link folder…'s search, whole paths and Earlier) under `## 0.9.4 (24 December 2026)`,
  with the Full access note first, since anyone who never picked a mode stops being asked when the
  update lands. Checked on main f7bd9548: typecheck, lint and the 2,137 tests. No database migration
  and no dependency changes, so no signed build ahead of the tag. #490
- **0.9.4 out** (24 December 2026). Tagged v0.9.4 on main 5923557b; the Release run built and
  notarized the draft first time in 13 minutes, most of it waiting for a Mac (dmg 94.7 MB, zip
  120.6 MB). Liam published it; the Homebrew cask moved to 0.9.4 and pockagent.com rebuilt, both on
  their own. The blockmaps say 6.8 MB of the 120.6 MB zip changed since 0.9.3. Liam's installed
  0.9.3 updated to it four minutes after publishing and is running 0.9.4; the updater cache now
  holds 0.9.4's zip, the same size as the release's.
- **A sidebar that draws only what's on screen and fewer store subscriptions in each row** (25
  December 2026, the 10x hunt; both from ROADMAP's Ongoing: performance). The sidebar puts only the
  rows near the screen on the page, as a list whose rows say their place to VoiceOver, keeps your
  place when chats come or go above it, and a row draws again only when its chat changed. On a
  scratch copy of 3,000 chats in the expanded window: opening it 812 → 169 ms, switching chats 251 →
  62 ms, a key in the sidebar's search 151 → 17 ms, Mock's `huge` reply 64 → 120 frames a second,
  the JS heap 164 → 12 MB. Checked with Playwright on 3,000 and 50 chats in the built app: Pinned
  and dragging into, out of and within it, a tag filter, the oldest chat at the end and its
  right-click menu, the open chat scrolled into view, Tab, renaming while scrolling, search,
  ⌘-click, ⌘A, Done, a replying row and the unread dot, the ⌘\ list's ↑ and ↓ to a row out of sight,
  the view holding still (0 px) as a chat is made, moved up or marked done, and the accessibility
  tree. An independent review then reproduced the numbers. #513
- **10x win hunt: launch indexes** (25 December 2026). Partial indexes let launch find replies a
  quit left running and what's due to be purged without reading every message. They're made when
  the file opens rather than by a migration, so the schema version stays 45 and 0.9.4 still opens
  exports and backups. On a scratch copy of 3,000 chats, the composer was ready after 2.58 → 0.90 s
  from a fresh copy and 1.20 → 0.58 s again; with a purge due, 3.34 → 1.82 s. Making the indexes
  takes about 2 s once there. A purge 5 s after the window loaded was tried and dropped in review;
  ROADMAP's "The window before the clean-up at launch" became "A due purge off the launch path". A
  test fails if launch's queries read a whole table; `scripts/screenshots/launch.mjs` keeps the
  timing. #496
- **10x win hunt: the chat list from an index** (25 December 2026). `messages_by_chat_latest`, made
  at open in place of `messages_by_chat`, holds each message's `deleted_at` and `created_at` too,
  so finding each chat's newest message reads no message: listing 3,000 chats went 80 → 12.5 ms,
  and 490 → 107 ms the first time after launch. The recovery code card counts saved chats rather
  than listing them (152 → 0.1 ms). #500
- **10x win hunt: actions without a whole-table read** (25 December 2026). Indexes on `parent_id`,
  `bookmarked_at` and `compared_with`, and ↑'s history walking back from the newest message until
  it has 200 texts: Retry 1.2 s → 12 ms, deleting a version 550 → 10 ms, settling side by side
  195 → 0.04 ms, Bookmarks 197 → 0.2 ms, ↑ 212 → 0.12 ms, on 3,000 chats. #502
- **10x win hunt: search's best matches first** (25 December 2026). Active and archived chats'
  matches asked apart, each ordered by rank alone, so FTS5 returns the best first and SQLite stops
  at 50, and the active query skips archived chats' matches from a list rather than reading each:
  on 3,000 chats a common word 200–210 → 15–16 ms and one letter 280–300 → 38–44 ms, however many
  are archived, with the same results, order and snippets (a test checks them against the old
  query). Filtered searches are unchanged; ROADMAP has them. #511

- **14.6 Make images.** Ask in any chat and the chat model calls `make_image` with a prompt it
  writes; OpenAI's GPT Image 2.6, Gemini's Nano Banana 3 or xAI's Grok Imagine Image 2.0 draws it
  (`generateImage`). The picture is kept as an attachment of the reply, with Copy, Save and the
  prompt, and never sent back to the model. Settings → Tools picks the image model (first with a
  key otherwise); priced by picture or token in Usage. Claude Code gets it through pockagent's MCP
  server, and a picture whose call doesn't show (Claude Code without a folder) shows at the reply's
  end. Also fixed: a folded tool row hid the remember and chat-action chips. Tried in the built app
  with Mock (picture, prompt fold, refusal, Usage, Settings row); not yet with real keys. Trying
  Edit this (14.7) found Save and Copy broken in the built app: a `file://` window can't fetch
  `pockagent-attachment://` (CORS), and drawing such an image taints the canvas Copy uses; Save now
  gets the bytes through `images.kept` and Copy draws a `blob:` copy. Picking an image model in the
  model menu is a later item (Liam). #468
- **14.7 Edit this.** `make_image` takes `edit`, the ID of a picture in the chat, and sends it to
  the image model with what to change (`generateImage`'s `{ text, images }`; OpenAI and xAI use
  `/images/edits`). The model knows its own pictures' IDs; pictures you attach go with a
  `[Picture “name” (id: …)]` line where the chat has the tool. Edit this on a made picture attaches
  it at its own size. Tried in the built app with Mock: Edit this, then "change make it bluer",
  changed the attached copy found by its label. Not yet with real keys. #469
- **Review 2** of Phase 14's group B (14.6, 14.7). Five found, all fixed. Spending limits: the
  send checks only the chat's model, so in a Claude Code chat (a plan), or with the image model on
  another key, a picture, or a background task's many, spent past a limit unseen; make_image now
  asks `SpendingGate.stops` for the image model's provider and, past it, fails with why. Fork:
  copying a reply copied its picture under a new ID but kept the old one in the card, so the fork
  showed the picture twice and refused to change it ("no picture with the ID … in this chat"); the
  store now renames copied attachments in the copied parts. Claude Code: its Make images chip said
  it couldn't use them, though it does, so it couldn't be turned off. Copy and enlarging made a new
  `blob:` copy of a made picture on every click and never let it go; now one per picture, let go
  with it. The quick answer view didn't show a picture Claude Code made without a folder, and Edit
  this attached to whichever chat the full window last showed; it now shows, and Edit this is
  offered only in a chat, attaching to that chat. Also: Settings → Tools → Make images says why
  there's none under Local only, rather than asking for a key you have; the retry comment and the
  concept page said "tries once", where a busy server gets one more try. Checked and fine:
  temporary chats (pictures kept in memory, logged as temporary), Local only (no image model, no
  tool), the 9.19 asking after outside text (loop and Claude Code), Regenerate and a failed reply
  resuming from its tools, deleted replies and chats, and 14.4's background tasks. Left: pictures
  from `pockagent ask` and Edit this in the quick answer view (ROADMAP), and keeping going past an
  image model's limit when the chat's model didn't ask. Tried in the built app with Mock through
  `scripts/screenshots/app.mjs` on a fresh data folder, 22 checks: a picture made, shown once and
  loaded, Save's bytes; "fail" refused and not logged; "change make it bluer" changed the newest;
  Edit this attached it; a fork showed its picture once and changed it; a temporary chat made one;
  and chatting on Mock while Mock API drew at $0.04, past a $0.01 daily limit the second picture
  wasn't made or charged. #470
- **Group C planned** (23 December 2026): Liam took every recommendation (DECISIONS, Knowledge
  folders: the plan). Neither Ollama nor LM Studio was on his Mac, and Apple's
  `NLContextualEmbedding` tried there put the right passage first for 3 of 5 questions, so the AI
  SDK's four come first and Apple's went to Later.
- **14.8 Embeddings.** `embedMany` for OpenAI (text-embedding-3-small, 512 numbers), Gemini
  (gemini-embedding-001, 512, with its task type), and Ollama's and LM Studio's embedding models
  through `/v1/embeddings`; Mock's compares words. Vectors scaled to length 1, kept by model and
  text hash in `embeddings.sqlite` (encrypted with the chats' key, rekeyed with it, started afresh
  when the key doesn't open it, not backed up). Each batch logged as Embeddings with its price. A
  model you picked is never swapped for another when it can't be had. Settings → Tools → Search by
  meaning, with Try it; ⌘K finds it, and Make images, which 14.6 left out. Tried in the built app
  with Mock, 15 checks: the row, Try it close and apart, two calls in Usage, the same pair again
  from the cache with no call, embeddings.sqlite made, a failing model's sentence, picking, a pick
  that isn't there, Local only, ⌘K. No paid call. #471
- **14.9 A project's knowledge folder.** Settings → Projects → Knowledge folder. Its PDFs, Office,
  OpenDocument, iWork and text files (never `.env`, keys or lockfiles) cut into 9.18's passages and
  kept with their files in `embeddings.sqlite`, read again only when a file changes; embedded with
  the file's path and heading in front, by a model on the Mac at once or a provider after a yes to
  the tokens and cost shown, pausing past a spending limit. `search_knowledge` merges meaning and
  BM25 by reciprocal rank fusion; `read_knowledge` reads around a passage; both for models with
  tools and Claude Code, with a system prompt line to search first and name the file. Tried in the
  built app with Mock, 13 checks: the question with its tokens, nothing embedded before yes, the
  ready line, Usage, the menu, Index again embedding nothing new, a chat calling the tool and
  finding the right note first and never the `.env`, the question in Usage under the chat, Remove.
  No paid call. #472
- **14.10 Keeping it current.** Knowledge folders are watched (Node's recursive `fs.watch`, FSEvents
  on the Mac) and read again two seconds after the last change, but not after Stop; Settings lists
  what's indexed with each file's passages and size and the index's own size; vectors no passage
  uses are deleted with it, and removing a folder vacuums embeddings.sqlite. Fixed a paused
  folder's reason being replaced by "No embedding model". Tried in the built app with Mock, 10
  checks: a file added indexed and embedded with one call, an edit embedded again, a deleted folder
  forgotten, a picture changing nothing, What's indexed with its size and 31 rows, Remove shrinking
  the file from 2.4 MB to 24 KB, no watching after. No paid call. #473
- **End-of-phase review** of Phase 14, which was group C's review too (14.8 to 14.10, and how they
  sit with spending limits, the log and `make_image`). Six found, all fixed. Privacy: the folder
  walk reads hidden folders, so a notes folder holding `.config/gh/hosts.yml` or `.aws/config`
  would have had its logins cut into passages, sent to an embedding provider and found by searches;
  hidden files and folders are never read now (`isKnowledgeFile`), and `.git-credentials`,
  `.pgpass` and `credentials.json` count as files that may hold a key everywhere. It also stops
  Obsidian's `.obsidian/workspace.json`, rewritten as you type, being embedded again (and paid
  for) on every save. Keyword only was for good: nothing but another model could ask again; Index
  again does now. Data: a folder no project used stayed in embeddings.sqlite for good when
  projects changed while the app wasn't watching (a restored backup, an import, a remove cut short
  by quitting); the first sync of a launch now removes it (`prune`). Removing a folder while a new
  embedding model had restarted its indexing read it all back in after the remove. A new recovery
  code left embeddings.sqlite on the old key when nothing had opened it that launch, so the next
  open deleted it and what a provider was paid for; it's opened and rekeyed now. Accessibility:
  the status line announced every progress step (ten a second); it's `aria-busy` while indexing,
  and Try it's result sits in a live region that's there from the start. Checked and fine: Local
  only keeps embedding and searching on the Mac, a picked model is never swapped, every provider
  batch checks the spending limit and is logged as Embeddings, Claude Code gets the tools in a
  folder and in plain chat while Codex doesn't and isn't told it has them, knowledge results count
  as outside text (so `make_image` asks after one), and a key the chats don't open makes
  embeddings.sqlite start empty. Left in ROADMAP (Ongoing: images and knowledge): Stop lasting past
  a relaunch, a paused folder carrying on when the limit allows, indexing in the log, and asking
  Ollama for its models less often. Tried in the built app with Mock on a fresh data folder: the
  question with its tokens, hidden files and `.git-credentials` left out of What's indexed, Keyword
  only, Index again asking again, embedding after yes, a chat's `search_knowledge` finding the
  note, and the Settings section's accessibility tree. No paid call. #474

Phase 14 closed on 23 December 2026, the day after it was planned, with every task done: 0.9.2 out
and updating in 7 MB, pictures made and changed from any chat, and knowledge folders searched by
meaning and keyword. What it left (a picture's cost on its reply, Codex getting the tools, scanned
PDFs, models without tools searching knowledge, and the review's four) moved to ROADMAP's new
Ongoing: images and knowledge. The next phase comes from What could come next.

## Fixing what's broken (26 December 2026)

Liam, after a walk through ROADMAP: "Lets fix whats actually broken". The bugs hiding among the
Ongoing follow-ups, each its own PR, stacked.

- **`!` folders asked from main** (from Review 2 of Phase 8). The "Run commands in …?" question was
  the window's, and so was adding a folder to the list (`shell.allow`), so script running in the
  window could allow a folder and run there. Main asks now, in a macOS dialog on the window
  (`shell.ask`, one question per folder at a time); the window can only take a folder off the list
  (`shell.forget`, Settings' Remove). `CommandConfirm.tsx` is gone. #526
- **A session Claude Code deleted** (25 December 2026). Claude Code deletes sessions after 30 days,
  so a folder chat left longer failed its next reply with "No conversation found with session ID"
  and only the send after worked. That error (and Codex's "no rollout found" or "thread not found:") now starts a new
  session from the chat in the same send (`sessionGone`, tried once, only before anything
  streamed). #527
- **MCP servers that failed to start wait** (from Review 2 of Phase 9). One that failed to start
  was tried again on every send, so a missing command toasted each time and one that never
  answered held each reply for 30 seconds. It now waits a minute, then 5, then 15 before a send
  tries it (`START_RETRY_MS`), and only a try toasts; Restart, a sign-in or a change in Settings
  tries at once. #528
- **Background tasks: asked before quitting, and only the task counts** (both from Review 4 of
  Phase 9). ⌘Q and the menu bar's Quit pockagent now ask while tasks run ("2 background tasks are
  still running", Quit Anyway), since quitting stopped them without a word; a quit macOS starts
  doesn't ask. A task's chat stays a task's, so a message you sent there later also got 50 steps
  and the menu bar's count; now only the reply to the task's own message does. #529
- **Knowledge folders: Stop that lasts, and a paused folder carries on** (both from Phase 14's
  end-of-phase review). Stop only held until the next launch, which read the folder and went on
  embedding with a provider you'd said yes to; it's now kept in state.json and only Index again
  (or answering the cost question) goes on. A folder paused at a spending limit used to wait for
  a change, Index again or a relaunch; it now carries on when the limit is raised, when you keep
  going from a chat, or at a check every 10 minutes (a new day or month).
  #530
- **Tool definitions in the context estimate** (from the 10x win hunt). With many MCP servers,
  every request carried hundreds of KB of tool definitions that the chat's size and compaction's
  estimate left out, so a request could be judged to fit when it was far over. An estimate now
  adds them (`toolTokens`, also the knowledge folder's tools, which the composer's count left
  out), and leaving old messages out treats them as fixed; a provider's count has them already.
  #531
- **Plan mode with Claude Code 2.1.352** (found running the harness check, 21 December 2026). The
  check's plan-mode case failed because Claude Code's `ExitPlanMode` now shows a plan file the
  model writes first (`plans/<slug>.md` in its config folder), and the check's fake model passed
  the plan in the call instead, which Claude Code refused before asking pockagent. Run the real
  way, the plan file is written without asking, and only the question about `ExitPlanMode` has
  the plan: the call's row was `{}`, so the card showed no plan. The row now takes the plan from
  the question (`harnessApprover`), and the check follows the real flow (CHANGELOG-AI). #532

## Choosing and switching models (26 to 27 December 2026)

Liam: "If I want to change from claude to codex, I have to scroll all the way to the bottom", then
"can we review how pockagent works when changing models mid threads?", with "review my code in a
new thread and use codex" as the case to make work.

- **One picker for the model and thinking.** The model button opens one menu with the models,
  provider tabs (a list down the side in the expanded window) and the thinking levels, all
  reachable from the keyboard after ⇧⌘M. The menu keeps its size and every tab its place when you
  switch provider. #533
- **The next model knows what happened before it.** Claude Code and Codex transcripts now carry
  earlier tool calls and results; a note says what a harness changed in the folder and ran; a
  reply another model wrote starts with a note naming it, and the system prompt says those notes
  are pockagent's and names the model replying now. The live test found Haiku taking another
  model's note as its own in a long chat, which a short test had missed, until the prompt named
  it (LEARNING-LOG). #535
- **`start_chat` on a model you name.** "Review it in a new chat with Codex" starts the new chat
  on that model (`pickNamedModel`: a provider, a model, both, or a word of a name, as in "with
  astra"), on a copy of this chat's files, in the background with no card. Settings → Tools →
  Ask before another model (off) puts a card first. The tool's result names the model it picked.
  Two reviews' findings were fixed before merging, among them "Claude Opus" picking a key's Opus
  rather than Claude Code's. Chat tools for Codex stay in ROADMAP. #536
- **The README shows code.** The first screenshot is Claude Code fixing a bug in a made-up
  project, with its diff open, and the small window a React crash and its fix. The chats read
  and are dated like a developer's week. #551

## Phase 15: Git that finishes the job (28 to 30 December 2026)

Liam asked to "super power git" with pockagent; the plan, his answers and the red-team's findings
were Phase 15 in ROADMAP.md until the phase ended (#564). Liam's answers:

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

Moved into the phase from Ongoing: working in a folder: the rest of a chat's worktree (15.1),
agents' worktrees and branches kept in hand (#518's design, 15.2 to 15.4), stash and switch, pull
that can't fast-forward and the stack's actions (15.10), the branch for the model (15.11), and the
tools for your chats in Codex (15.12). Windows and Linux became Phase 16. #564

- **15.1 A project's chats get their own worktrees** (Liam: "say 5 threads can work on the same
  project and not overwrite each other"). Project settings and ⌘K: "New chats get their own
  worktree", made on a chat's first working reply, `!` or `@`; `!`, `@`, Link code, ⌘P and the
  branch chip then read the worktree, where they read the folder before. The setup command, a
  port per chat and "Another chat is changing files here" became 15.1b; removing a purged chat's
  worktree moved to 15.3. #569
- **15.1b Setting a worktree up, and a port each.** Project settings name files to copy into each
  new worktree and a command to run there; each worktree gets a port of its own as `PORT`, and
  Claude Code and Codex are told it and what setup did. A toast says when one is ready or why its
  setup failed. The plan gained a code review of their own for 15.6, 15.8 and 15.9 (Liam); the
  another-chat warning became 15.1c. #571
- **15.1c Another chat in the same folder.** While another chat's Claude Code or Codex replies in
  the same folder, neither in a worktree of its own, a note above the composer says so, with Open
  it and Give this one its own worktree. A `!` in a new, unsent chat of a project with the switch
  on says it runs in the project itself. #572
- **15.2 What's safe to remove.** `core/folders/settled.ts` answers whether a chat's worktree can
  go and its branch with it: merged (by the pull request's tip, so squash merges count, or in the
  default branch), pushed, or kept and why (changes, commits only it has, a stash, a rebase
  stopped part-way, submodules, an ignored file like `.env` changed). `gh` failing now says why
  (signed out, slow, offline) rather than "no pull request". Nothing uses it yet: 15.3 and 15.4
  do. #573
- **15.3a Mark done tidies up.** Marking a chat done removes its own worktree, once Undo has gone,
  when 15.2 says nothing in it is only there, and its branch once merged; one kept says why on the
  done chat, with Remove. Back from Done makes it again at the same path, from its branch or the
  default branch. Worktrees the purge left are tidied hourly. Settings → Tools turns it off.
  "Merged, so mark it done?" became 15.3b. #575
- **15.3b Merged, so mark it done?** A chat with a worktree of its own asks GitHub about its
  branch's pull request when the window shows, on waking and every five minutes while one is open;
  when it merges with everything on the branch in it, the chat asks "#518 merged. Mark done?", and
  its row gets a merged mark. Tried on GitHub with pockagent's own #564 (merged) and #569 (open).
  #576
- **15.4a Every worktree in one place.** ⌘K → Worktrees… lists every worktree of the project's
  repo, whoever made it, with its last commit, ahead and behind, and 15.2's answer; pick one to
  open its chat, start a chat there, open it in Finder, copy its path or remove it. Clean up merged
  shows what goes, least sure first, and looks at each again before it goes. Branches…, Delete on
  GitHub and the folder chip's count became 15.4b. #578
- **15.4b Every branch in one place.** ⌘K → Branches… lists the repo's branches with who made each,
  last commit, ahead and behind the default branch, pull request and merged (one `gh` call for the
  whole repo); pick one to check it out, open its pull request, delete it (an unmerged one shows the
  commits only on it first) or delete it on GitHub once merged, leased to the tip it checked. Switch
  branch… shows the same. Worktrees… gained Link this chat to it and Open in…, and the folder chip's
  tooltip counts worktrees ("4 worktrees, 2 merged"). #579
- **Phase 15 Review 1: group A**, each PR and the group together. Nine ways the removal paths could
  lose work or strand a chat, fixed with tests on real repos: new files hidden by
  `status.showUntrackedFiles=no`, no second look after asking GitHub (a reply starting, Undo, or a
  commit landing, whose branch `-D` then deleted), chats linked into a worktree, a chat replying in
  one, stale saves, the sweep taking a worktree mid-setup, Remove anyway removing more than it said,
  Delete on GitHub closing open pull requests when `gh` couldn't answer, and Worktrees… and tidy
  judging setup files differently. Worktrees… opens in 4.0 s, not 9.2 s, on pockagent's repo. Liam
  agreed all eight of its judgement calls: the merged note's promise and the merged watch stopping
  at a chat whose folder had gone (it read as no `gh`) were fixed in it; Branches… asking about a
  branch its list missed, watching by the chat's branch, and Worktrees… judging the chat's branch
  are on the roadmap, with the default branch from GitHub later. #580
- **Branches… asks about a picked branch the repo's list missed** (Phase 15 Review 1 follow-up). The
  repo's pull request list holds the newest 300, so an old merged branch showed as unmerged in
  Branches… while tidy called it merged; picking one now asks GitHub about it alone, and Delete
  branch and Delete on GitHub look the same way. #582
- **The merged watch follows a chat's branch** (Phase 15 Review 1 follow-up). Removing a not-done
  chat's worktree from Worktrees… stopped "#N merged. Mark done?" for good; now a chat is watched
  until its branch is gone. #583
- **Worktrees… judges a chat's own branch** (Phase 15 Review 1 follow-up). When an agent switched
  branches in its worktree, Remove deleted the branch it switched to and left the chat's, the
  opposite of Mark done; both now judge and delete the chat's branch. #584
- **Phase 15 Review 1b** (the follow-ups #580–#584). Delete branch now looks at the tip again after
  asking GitHub about the branch alone, so a commit made meanwhile isn't deleted; a full pull
  request list with a fork in it counts as cut short; and commits or stashes on a branch an agent
  switched to in a chat's worktree count as only there. Five smaller calls are in the PR for
  Liam. #585
- **Branches left behind** (Phase 15 Review 1b's calls 1–3, agreed by Liam). Mark done on a chat
  whose worktree was already removed now deletes its merged branch, once; the merged watch stops
  asking about a removed worktree whose branch was deleted elsewhere; and Worktrees… no longer names
  a branch that's gone. #586
- **15.5a The pull request chip's checks** (Phase 15 group B). The chip counts only required checks
  (`gh pr checks --required`), so a cancelled macOS job no longer turns pockagent's own pull
  requests red, and it opens a menu: Open on GitHub, the stack with each one's checks, and its
  checks. #587
- **15.5b Checks notices** (Phase 15 group B). A chat on its own branch is told when its pull
  request's checks pass (after running) or a required one fails: a row mark until opened, a line
  above the composer until closed, a notification when the window's hidden; asked every minute
  while checks run. #588
- **15.6a Merge when green** (Phase 15 group B). pockagent's own watcher merges a chat's pull
  request once its required checks pass, through GitHub's REST merge with the commit's sha: a card
  above the composer, the method asked once a repo, the chat's own push moves it on and anyone
  else's cancels it, kept in state.json across restarts. Live-merged sandbox #7. #590
- **15.6b `merge_when_green`** (Phase 15 group B). The merge watcher in words, for keys and Claude
  Code: it returns at once and the app waits, so no reply polls CI. Haiku merged sandbox #8 for
  $0.002. #591
- **15.6c One at a time, and stacks** (Phase 15 group B). A line per branch merged into, in the
  order asked ("2nd to merge, after #571"), one merge a pass; GitHub's stacks in one async merge
  once every layer is green; plain chains from the bottom, waiting for a restack after a squash;
  Merge when green on each row of the chip's stack. Live: sandbox stack #10 + #11, then #12, then
  #13. #592
- **15.6's own review** (Phase 15 group B). A fresh reviewer over 15.6a–c found 3 important and 8
  normal bugs, all fixed: a Cancel mid-pass could still merge, a chain could merge into a merged
  pull request's leftover branch, two asks at once made two requests; plus the line, the merge
  queue, stacks re-read each pass, `-R` on every `gh` call. #593
- **15.7 Fix it** (Phase 15 group B). On the merge card, the chip and the "Check failed" line: the
  failed jobs' lines from `--log-failed`, trimmed (143 log lines to 23 on the sandbox), go into
  the chat as its next message, to fix and push. #594
- **Review 2** (Phase 15 group B). Live on the sandbox: a pass (#18), a fail fixed by Claude Code
  through Fix it then merged (#1), a check that never starts (#19), a chain of two (#20 ← #21).
  Found live: a check that never starts held the line for the hour; now five minutes. Plus 11
  fixes from a fresh review of the group. GROUP B DONE. #595
- **Group B review** (Phase 15 group B). A second fresh review of #587–#595, report first; Liam
  agreed all ten. The worst two: a main → release pull request counted as below feature → main,
  so the tool merged main into release, and a base changed on GitHub was merged into. Plus the
  reflog rule for the chat's own push, stacks that held the line or stayed "Merging", required
  checks unread, Fix it's log as outside text, and marks for chats on their folder's branch. A
  third fresh review of the fixes found eight more (a blanket yes for the layers below, free-plan
  repos waiting for ever, own pushes unseen in single-branch clones or behind GitHub's lag, a lost
  job's Cancel and a pass that failed), fixed on the same PR. #596
- **15.8a Update branch** (Phase 15 group C). "Update from main" on the pull request chip and in ⌘K:
  the branch rebased onto its base and pushed with a lease, Undo pushing it back first. A separate
  agent broke the first design eleven ways in scratch repos (`--update-refs` moving other chats'
  branches, a `+` pushing over the lease, hooks, half-done rebases); each is refused or tested.
  Live on the sandbox's #19. #597
- **15.8b A waiting merge updates its branch** (Phase 15 group C). When GitHub says behind, the
  merge watcher runs Update branch itself and merges the new commit once green: only from the
  chat's own worktree, first in its line, no signing, three tries; the card says so first. #598
- **15.8 own review** (Phase 15 group C). A fresh reviewer and the 15.9 critic found thirteen:
  unpushed commits pushed and then merged, main rewritable with no `origin/HEAD`, a waiting merge
  stopping for good whenever the asking chat was still replying, gaps in the hold, a failed push
  leaving its own commits refused as someone else's, rerere, and words. All fixed with tests; 15.8b
  tried live on the sandbox's #23 with "up to date" required. #599
- **15.9a The agent fixes an update's conflicts** (Phase 15 group C). The chat's own Claude Code or
  Codex fixes Update branch's conflicts, one round per commit, while it can only read and edit;
  pockagent checks each reply, carries on and pushes, or puts the branch back. Also: ⌘K's Update
  branch, Pull and Copy branch name now use the chat's worktree. Haiku fixed live conflicts on the
  sandbox's #27 and #29. #600
- **15.9b A waiting merge has the chat fix its conflicts** (Phase 15 group C). A merge waiting for
  green whose branch conflicts (or whose update does) has the chat fix them, as a job outside the
  merge pass, then pushes, waits for checks and merges. Sandbox #31 went from conflicting to merged
  by itself. #601
- **15.9 own review** (Phase 15 group C). Nine findings, all fixed: quitting mid-fix, edits to
  gitignored files, Codex's edits-only, a stopped fix restarted from a stale copy, reports wiped by
  two updates at once, a merge giving up mid-rebase, a dropped commit pushed, "back as it was"
  when it wasn't, and conflicts waiting for checks GitHub never runs. Sandbox #33 merged live. A
  final review before the merge fixed five more: a quit mid-fix stopping the merge for good, the
  dropped-commit check refusing squash-merged layers, folders reached through a link, a link in
  conflict, and Codex edits with no files named. #602
- **15.10a Restack** (Phase 15 group C). A branch built on a pull request that merged by squash or
  rebase is rebased past that one's old commits: Update branch (the chip says Restack onto main),
  or by itself for a waiting merge on a chain's top. What to leave out comes from GitHub, after a
  critic's pass; the live run found GitHub's own base move is a different event. Sandbox #36
  restacked and merged by itself; #38 restacked from the chip. #605
- **15.10b Stash and switch** (Phase 15 group C). When changes would be lost switching branch,
  the toast offers Stash and switch; switching back offers them back, applied only onto a clean
  tree after a dry run. The stash carries a pockagent token since every worktree shares the stack,
  and switches never write over ignored files like .env. A critic's pass shaped it. #606
- **15.10c Pull that can't fast-forward** (Phase 15 group C). When both sides moved on, the toast
  lists what a rebase would replay, with Rebase and Abort; nothing pushed, Undo puts it back. It
  shares Update branch's rebase, now `replay`. A critic found the first design replayed commits
  the upstream had and could drop a force-pushed one unseen; Update branch got the ignored-file
  check too. #607
- **Review 3** of Phase 15 group C. Run live on the sandbox repo with Claude Code Haiku: a conflict
  the agent fixed, checks failing after a fix, a restack, Pull's rebase with Abort and Undo, and
  Stash and switch. All worked. Its fixes: the agent's prompt says nobody reads the reply until
  pockagent has pushed, the chip shows conflicts with the base, Pull's offer names files not
  committed and who fixes a conflict, Abort shows only with an agent to stop, Fix it waits for its
  push, the chip catches up with the merge card, the line under a fix says pushed and undone, and
  New branch is listed below matching branches. #610
- **15.11a The folder's branch** (Phase 15 group D). A model on keys in a git folder is told the
  branch and how many files have changes not committed, on the folder's tag. #611
- **15.11b use_worktree** (Phase 15 group D). Claude Code moves the chat onto a branch or pull
  request in its own worktree when its reply ends, then pockagent carries on there. One tool, not
  two; branches by their own name when free, a fork's code marked foreign. A critic's 13 findings
  shaped it (keys models get read_pull_request instead, in 15.11c). #612
- **15.11c read_pull_request and start_chat on a branch** (Phase 15 group D). A model on keys reads
  a pull request's description, files and diff through `gh`; `start_chat` takes `branch` or `pr`
  and starts a Claude Code or Codex chat in a worktree made there before its first reply. #614
- **15.11 review fixes** (Phase 15 group D). A fresh agent's review found 7 bugs and 6 smaller
  issues; Liam had all 13 fixed. A fork's pull request is never trusted through a folder above it,
  never set up when made again, and always gets a fresh worktree; a branch behind its pull request
  is moved up to it; Back restores the worktree's own record and offers stashed changes back;
  Stop during a switch works; a waiting merge is checked at the switch and on Back. #615
- **15.12a Our tools for Codex** (Phase 15 group D). Codex gets the tools for your chats (with
  use_worktree, knowledge and make_image) from a small MCP server pockagent runs on 127.0.0.1 for
  each reply, with its own token (`harness/our-server.ts`), passed on every thread start and resume.
  pockagent asks before a call by Claude Code's rules (Codex's own asking is off), and the harness
  check covers it. A critic agent tried to break it first; live with Codex: check out #44 with Back,
  and start_chat in plain chat. #616
- **15.12b request_secret for Codex** (Phase 15 group D). Codex asks for a secret on the card, as
  Claude Code does, kept by two hooks pockagent gives the thread (a `curl` to our server before
  and after each call), trusted by the hashes Codex gives them, never `bypass_hook_trust`. A post
  counts only for a call Codex said it hooked, once, for the command it then runs; anything that
  slips past while a secret is held stops the reply. A spike proved the hooks first, a critic agent
  tried to break the design, and the harness check runs it on the real Codex. #617
- **15.12 review** (Phase 15 group D). A report-first review of #616 and #617 (two independent
  agents, live checks on Codex 0.179) found 12 issues; Liam had all but one fixed. A secret command
  quoted in pieces no longer stops the reply; a file can't outlive its call; a second post for one
  call cancels both; only commands read a secret; the hooks' trust probe runs away from a fork's
  folder, once per Codex. It also fixed Codex subagents ending the reply (from 9.13). #618
- **End-of-phase review of Phase 15** (Phase 15 done, 30 December 2026). Two independent agents
  went over the whole phase, report first, each finding proved with a test or a shell before it
  counted; Liam had all 13 fixed. A fork's pull request is now outside text from the first call:
  pockagent's quiet tools ask, Claude Code asks before anything but a read, Codex before each
  command, a chat started from it is in Ask, git runs there without the repo's hooks, and leaving
  it takes a fresh worktree. `gh pr view` and `curl` in a command count as outside text. A switch
  or Back no longer deletes a changed `.env` or a stopped rebase, nor removes a worktree another
  chat uses. The merge watcher no longer takes your push from another worktree for the chat's;
  holds cover folders inside the repo; tidy waits while a merge waits. GitHub is asked at each
  chat's own pace, a GitLab repo says so rather than "signed out", an old git is refused by name,
  and `pnpm harness:check` checks `gh` and git. The forked stack went to Later. #620

## Quick wins (31 December 2026)

Small items from ROADMAP's Ongoing sections, each its own PR.

- **Two flaky tests** (Ongoing: code health, and UX and UI polish from 9.18). The watchdog's
  "counts bytes no stream part shows, like SSE comments" sent its SSE comments on real timers, so
  an event loop held up past the 100 ms limit (a full run on a busy Mac) cut the reply: with a
  150 ms stall every 10 ms the old test failed 30 times in 30, though six busy loops alone never
  made it fail. It now runs on a fake clock that moves 50 ms only once each comment has reached
  the client: 0 in 30 with the same stalls, 0 in 400 otherwise, and it still fails at once if the
  watchdog stops counting body bytes. The snapshot test ("undoes later turns' changes…") was
  already fixed by #249 (11.3), hours after the item was written: the copied index keeps the
  index's time, so git reads a same-size edit made in the second it recorded the file again. Under
  six busy loops the code before #249 failed 2 runs in 150 and today's 0 in 150. #630
- **A shell command labelled "css"** (from retaking the README's screenshots, Ongoing: UX and UI
  polish). highlight.js names a block's language by whichever grammar scores highest, however low:
  `git reset --soft HEAD~1` scored 1 in css, lua, perl and sql, and css came first. A block naming
  no language now reads as shell when every line starts with a command (`git`, `pnpm`, `brew`,
  `cd`…), as JSON when it parses, and otherwise takes highlight.js's guess only from 20 likely
  languages, scoring 4 or more and a tenth ahead of any unrelated grammar; anything less stays
  plain (`renderer/src/lib/code-language.ts`). No slower: the same scoring as before, skipped for
  commands. An independent review then found Python and JSON Lines read as css, "make sure you
  restart the server" as bash and a Dockerfile as SQL; now css needs a `{` and a `name: value;`
  line, JSON Lines are json, an English command word needs a flag, path, pipe or `=` after it, a
  block starting `FROM ` gets no guess, JSX is jsx or tsx, more commands count, and an unlabelled
  SVG gets its preview. #627
- **Resizing keeps your place** (from the review of the wider column). Scrolled up, a change of the
  chat column's width (a resize, the sidebar, ⌘⇧E) keeps the text at the top of the list there:
  MessageList notes a character there as you scroll and scrolls by however far it moved for 300 ms
  after each change, before the frame is drawn (`lib/scroll-anchor.ts`). Anchoring a whole row, as
  the roadmap suggested, wasn't enough: a long reply keeps its top while its text rewraps. Measured
  in the built app, 1300 ↔ 950 px: 68 to 91 px of movement before, under 1 px after, also through
  a dragged resize, with the same frame times. #631

## After Phase 15 (from 31 December 2026)

What Phase 15's reviews left under ROADMAP's "After Phase 15's git", the small ones first.

- **The default branch from GitHub, and branches asked about once** (Review 1 and Review 1b,
  Quick wins 31 Dec). The default branch is GitHub's (`gh repo view --json defaultBranchRef`,
  kept an hour per repo, `core/folders/default-branch.ts`), so a repo made locally whose
  default is `develop` no longer judges merged against `main`; without an answer it's git's guess
  as before. A branch the cut-short pull request list has none merged from is asked about alone
  (a reused name), and Delete on GitHub reuses that answer rather than asking again. Its review:
  every default candidate (GitHub's, `origin/HEAD`'s, `main`, `master`) stays as a default branch,
  so `main` in a `develop` repo is never offered for deletion. #628
- **Review 3's two nits** (Quick wins 31 Dec). A branch you named in a chat's worktree (Switch
  branch…, New branch) shows as made by you, not pockagent. A Changed row whose files the agent
  committed itself (Fix it's reply) drops Commit and Undo, offering Push or a pull request when
  something is left to send. Its review: committed is checked against the reply's snapshot (not
  files thrown away), only the newest row per folder looks, and the row's base is `defaultRef`'s,
  so a `develop` repo's pull request goes into develop. #629

## Skills and / commands (from 31 December 2026)

ROADMAP's "Skills and / commands", from Liam's ask on 31 December: a stack of five pull requests,
then a review. The section left ROADMAP once the review was in.

- **Skills under `$`.** `$` at the start of a word opens a menu of the chat's skills
  (`SkillMenu.tsx`); picking one, or typing `$name` and a space, writes `$name` as a link and sends
  the skill with the message, as an `@` mention attaches (`mentioned: '$name'`). Pasted names stay
  text with an offer; a saved prompt's own names count, in the composer and in core for scheduled,
  ⌃⌥A and command-line runs. The sent message shows them as links that open the SKILL.md. / lists
  skills last and writes `$name` too. In a Codex chat the menu adds Codex's own skills
  (`skills/list`), sent as Codex's `skill` input, which the harness check now covers. "A saved
  prompt with a skill" (Ongoing: UX and UI polish) went with it. #634
- **More / commands.** / has 44 built-ins under Chat, Model, Project and App, each a row in
  `shared/slash-commands.ts` that runs the ⌘K command of its name (its `when` decides whether the
  menu lists it, its `why` is the toast when typed in full and it can't run). Text after one is
  read by `lib/slash-run.ts`: `/compact` adds it to the summary's instructions (`keepLine`),
  `/model`, `/think`, `/mode` and `/persona` switch to the best match, `/new` sends it in a new
  chat. Recent above the headings, / picks counting toward ⌘K's, aliases (`/cost`), and the /
  commands on Keyboard shortcuts (`/help`). New ⌘K commands: Clear the composer, Review and Undo
  changes, the four modes and Next mode (⌥⇧⇥). "The mode in ⌘K and on the keyboard" (Ongoing:
  working in a folder) went with it. #635
- **`/btw`.** A side question the chat's model answers in a card above the composer, mid-reply
  too, with nothing added to the chat unless you click Add to chat. API models get the request the
  chat's next reply would send (mid-reply, the one in flight) with the question after it
  (`core/ai/side-question.ts`), tools and thinking unchanged, so the chat comes from the cache.
  Claude Code and Codex answer in a throwaway fork of their session (`forkSession` with
  `persistSession: false`; Codex's ephemeral `thread/fork`), which the harness check covers. A new
  request kind, `btw`. #637
- **`/clear` starts over.** `/clear` and `/reset` run ⌘K's new Start over in a new chat: same
  project, model, thinking, mode and persona, nothing in the context. A chat in its own worktree
  hands it and its branch to the new chat (`ChatService.startOver`), refused mid-reply; any other
  starts as ⌘N does. The /btw review fixes went into #637 first (next request rather than the last
  one, the link-project line, Add to chat refused where a session is kept). #638
- **The review commands.** `/code-review`, `/security-review` and `/init`, in a project, done by
  whoever works in the chat: Claude Code's own commands by their own names, Codex's review mode
  (`review/start`, with what you typed after it as the next turn), or pockagent's prompts
  (`core/ai/review.ts`) with the diff attached (`core/folders/review-diff.ts`). Nothing to review
  sends nothing. #639
- **Skills and / commands, review.** A review of the whole stack: a page can't pass as a Codex
  skill (`fenced` escapes `</skill>`), Codex skill links open, a failed skills listing isn't kept,
  pasted `/plan …` finds your own, `/clear` hands over a worktree where the project gives every
  chat one, Codex's review is found with attachments and a failed one isn't followed up. Two left
  from #638's review too: Undo on a temporary chat that started over gives it its worktree back
  (`ChatService.restoreChat`), and a whole name or alias ranks first in ⌘K and / ("reset" is Start
  over). The final review's four: Codex's `/code-review` compares a branch with its pull request's
  base (`pullRequestBase`), a Codex skill block needs this launch's key (`skill-key.ts`), `/new`
  with text keeps the new chat's earlier draft when its send stops, and ↩ in the `$` menu sends
  `echo $i` rather than picking a skill that only matched fuzzily. #640


## Waiting (from 31 December 2026)

ROADMAP's "A Waiting state, apart from Running", from Liam's list of 29 December. Liam asked for
it first, as a stack of two: Waiting for Merge when green, then Carry on when done.

- **Waiting, for merges.** A chat whose Merge when green waits shows an hourglass and "Waiting on
  #606’s checks · 12m" in the chat list, ⌘K and the menu bar's Active list; one waiting on you is
  amber ("#607’s Changelog failed"). Stop waiting cancels it. Worked out from the merges
  (`shared/waiting.ts`), not a ChatStatus, after a fresh review of the plan found every path that
  clears a status would wipe it; merges save `you` when they wait on a person. No new turn when a
  merge ends (Liam). #642
- **Carry on when done.** `carry_on_when_done` asks for a new turn once a pull request's checks
  finish or some minutes pass (Liam: those two first, a shell command later), and the reply ends;
  the chat shows Waiting, and pockagent's own message starts the next turn with the result
  (`core/chats/carry-on.ts`, waits in state.json). One that settles mid-reply waits for it, a
  queued message of yours first. Concept page: agent loop. #643
- **Fresh review, before merging.** It found seven bugs and four nits, all fixed in both: merges
  that need a person but didn't say so (a restack by hand, GitHub refusing), a chain's stuck layer
  hidden behind its top, a checks wait judging the commit before a push, a wait sent after Stop
  waiting, Stop waiting cancelling merges along with the model's wait, a held folder dropping the
  wait, and Mark done leaving it (Liam: Mark done cancels it). #642 #643
- **Waiting on a Claude Code background command** (ROADMAP's "Carry on when done, the rest").
  Checked first, against the harness check's fake API (#645), with the memory measured (#646): the
  SDK says what runs in the background, and Claude Code starts a turn of its own when it ends, but
  only while its input is open. Liam first picked ending the reply and waiting in a new one; a
  review of that plan found the hand-off between two processes on one session raced (a second
  process garbles the saved session), so he chose the simpler one: the reply stays open while the
  commands run, says so ("Waiting for “Run tests” to finish", Waiting's hourglass in the chat
  list), and Claude Code's turn with the result comes into it. A message you send meanwhile goes
  straight in. Its review fixed a reply that could wait for ever, a command that ends during the
  last step (its turn is held for too), the menu bar, the status order, side questions (refused
  in the background) and a reply holding a secret (it ends, as before), and found that Claude Code
  keeps a session's first system prompt (ROADMAP). The final review fixed a reply's tokens counted
  twice over three turns, a card answered during the wait, side by side, a subagent in the
  background (by default: refused beside a secret and on a side question; the Mac's sleep stops
  it) and the small window's header. #648
- **Claude Code gets the system prompt as it is now** (the bug #648's review found, ROADMAP's
  "Claude Code keeps a chat's first system prompt"). Deliberate on Claude Code's side: it records a
  session's first system prompt to keep the prompt cache and earlier thinking, and the SDK's
  `systemPrompt.snapshot: false` turns that off. pockagent now sets it for chats at work, so a
  changed system prompt, persona, memory or worktree note reaches the next reply and a side
  question. Measured against the harness check's fake API first: Claude Code's own part of the
  prompt stays the same from reply to reply (git status, the folder and the date go in messages),
  so the cache is only lost when what pockagent appends changes. A fresh review found what the
  record had been holding: a session started with a `/command` had the chat before it in its
  system prompt, and nowhere else. That part is now kept with the session (`preface`) and sent
  again on each run that carries it on. The undo note, which the record had repeated on every
  reply of a new session, now goes once, in the first message where a command doesn't need its
  start. #649
- **Your terminal, and a tab rather than a window** (ROADMAP, Liam 29 December). Settings →
  General → Terminal picks the terminal Continue on…'s claude and codex open in, listed first for
  "open in terminal". A running Ghostty gets a new tab through its AppleScript (1.4) instead of a
  second copy with its own Dock icon, and iTerm gets a tab; Terminal keeps a window. Warp can't
  run a command, so it hands claude and codex to the next terminal you have. A fresh review found
  an open iTerm no longer falling back to a window when scripting was refused, every script failure
  reported as a refusal, a 5 s wait in an iTerm with no windows, the macOS prompt's text not
  mentioning terminals, and Continue on… finding the CLIs on every open; all fixed. Ghostty's
  `shell:` prefix turned out not to work through AppleScript (tried live), so a path is quoted only
  when it needs it. #651

## Snooze (1 January 2027)

ROADMAP's "Snooze a chat", from Liam's list of 29 December. Liam asked for a Snoozed accordion,
coming back at the top, set times or your own, unsnooze from Snoozed, a notification, and the
times editable in Settings.

- **Snooze a chat.** Snooze ▸ on a row's menus, ⌘K's Snooze chat… (a page that reads a time as
  you type it: "friday 3pm", "in 2 hours", "12 jan"), and the selection bar. Snoozed sits at the
  end of the list above Done, soonest back first, each row saying when. Main wakes it
  (`core/chats/snoozes.ts`, one timer, woken again after sleep), so it comes back with the window
  hidden: `unsnoozed_at` counts as its newest activity, so it's at the top, with the unread dot
  and a notification unless you're in pockagent. A tool waiting for your answer brings one back
  early; sending in one unsnoozes it. Times in Settings → Chat → Snooze times (`snoozeTimes`).
  A fresh review found seven bugs before merging, all fixed (Keep chats erasing a snoozed chat,
  a card's wait undoing a snooze, the timer stopping after a failed look, and more). #647

## The orchestrator review (1 January 2027)

The first item of ROADMAP's "The full app": how pockagent works as an agent orchestrator,
report-first, against T3 Code, Claude Code 2.1.352 and Codex 0.179. Nothing in the app changed.

- **What it found.** pockagent starts work almost anywhere and waits well on the outside world,
  but a chat that starts another never hears back, nothing waits on another chat, the model can't
  see or steer the chats it started, nothing shows everything running at once, and waits stop at a
  pull request's checks and a timer. All three of the others close the loop: T3 Code's
  `delegate_task` wakes the parent with the child's answer, Claude Code's background subagents
  start the parent's next turn, and Codex's model waits on its subagents in the turn.
- **Two things the brief had wrong.** Claude Code's subagents weren't folded under their call
  (their calls are rows beside it), and a Claude chat could already hand work to Codex with
  `start_chat`; what was missing was the answer coming back. It also found that pockagent closes
  `codex app-server` at the end of a turn, which ends any Codex subagent or background terminal
  still running (read in the code, not tried).
- **What Liam chose** (all as recommended, and how many workers run at once after comparing Codex,
  Claude Code, T3 Code and Cursor): waiting on a started chat first, then Claude Code's subagents
  folded, `hand_off` on models on keys, then on Claude Code and Codex, Codex's subagents shown,
  and wider waits; workers as hidden chats; 4 at once in a reply, 2 of them harnesses, 20 in a
  reply, 8 across the app, one level deep. ROADMAP's "Agents that hand off work" has the plan, and
  the right panel's Running tab. #652

## Wait for a chat it started (1 January 2027)

- **Wait for a chat it started** (step 0 of ROADMAP's "Agents that hand off work", now gone from
  it). `start_chat`'s `tellMeWhenDone`: the chat ends its reply, shows Waiting ("Waiting on
  “Review #512” in Codex", amber "Needs you in …"), and pockagent wakes it with the started chats'
  last messages once the last has ended. `find_chats` and `read_chat` say what each chat is doing
  and which chats one started. A plan review found eight holes before it was built (DECISIONS.md
  has them). #653

## Claude Code's subagents folded (1 January 2027)

- **Claude Code's subagents folded under their call** (step 1 of ROADMAP's "Agents that hand off
  work", now gone from it). A subagent's calls fold under its "Hand off: …" row, with its model,
  time, a progress line (`agentProgressSummaries`) and Stop for that one (`Query.stopTask`); opened,
  its brief, calls and tokens, and its answer when it ran in the foreground. Its state comes from
  Claude Code's task messages, since most subagents run in the background. Tokens, not the cost the
  roadmap asked for: Claude Code says no subagent's cost. A plan review found seven holes first
  (DECISIONS.md). #654

## hand_off on models on keys (2 January 2027)

- **`hand_off` on models on keys** (step 2 of ROADMAP's "Agents that hand off work", now gone from
  it). A chat on an API key hands work to workers: fresh agent loops that know only their brief,
  on a cheap model by default, with the parent's tools under its mode and their cards in the
  parent. Several run at once (4 per reply, the rest queued; 20 per reply; 8 across the app, in
  Settings → Tools), one level deep. Each is a hidden chat deleted with its parent; its cost counts
  toward the chat's. A plan review found fourteen holes first (DECISIONS.md). #655
- **Its review after merge** (Codex): eleven fixes, among them a worker no longer sent the
  project's instructions and files, cards that show in a reply with a set shape, no worker starting
  while the Mac sleeps, and a Retry that no longer resets the reply's count (DECISIONS.md). #656

## hand_off to Claude Code or Codex (2 January 2027)

- **`hand_off` to and from Claude Code and Codex** (step 2 of ROADMAP's "Agents that hand off
  work", now gone from it, with the Running page below). A worker can run on Claude Code or
  Codex, in a worktree of its own when it edits, with a mode no wider than its parent's and no
  subagents of its own; at most 2 of a reply's 4 at once (Settings → Tools). A chat on Claude Code
  or Codex hands off too: its workers run in the background, and the reply stays open and carries
  on in the same session with their answers. Start the chat and be woken (`then: "wake"`) was cut
  for start_chat's `tellMeWhenDone`. A plan review found thirteen holes first (DECISIONS.md). #657
- **⌘K's Running page** (the rest of step 2). Running chats… became Running…: the workers running
  in any reply (hand_off's and Claude Code's subagents) with model, state, time, cost and Stop,
  then chats replying (saying what they wait on: a background command, a worker), then chats
  waiting on a merge, another chat or a timer. #658
