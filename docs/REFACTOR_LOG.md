# Refactor log

From an architecture review on 2026-12-04: maintainability, how easy the code is to follow, React
habits (effects, accidental state machines), library use, and how easy it is to change. Work
through it phase by phase; tick items off and note anything that changed on the way.

What's already good, so it stays that way: the layers and the ESLint rules that keep them apart,
`shared/message-parts.ts` used by both sides, the hand-written agent loop, the settings schema,
and the AI pieces named after their concepts.

## Phase 1: cheap fixes, no change in behaviour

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

## Phase 2: one run state per chat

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

## Phase 3: main pushes what it knows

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

## Phase 4: UI tidy-up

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

## Later

- [x] Markdown re-parses the whole reply on every token. Memoise per block (like `streamdown`)
      if long replies get slow.
      _Done in 5.1 (#84): finished blocks render once, and only the last one is parsed again._
- [ ] UI store tests: `handleEvent`, `send` for a new chat, `canCompact`. Needs the `@/` alias in
      `vitest.config.ts`.
- [ ] Split `store.ts` (mirror of main's data, UI state, drafts) if it keeps growing.
