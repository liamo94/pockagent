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
   each below 9 is listed under its checkpoints. Getting ready for a public release (below) comes
   next, as Phase 13, so the first public build is the polished one.

The core loop (hotkey in, ask, paste the answer back) stays the priority. If a quick-loop feature
in a later phase turns out to be cheap, pull it forward.

## Phase 12: Polish (done)

Closed on 16 December 2026 by the closing review (Liam's plan for group E), with no box ticked:
the checkpoints below say what keeps each page short of 9, and Ongoing (UX and UI polish) picks
them up.

The app works, but it still looks put together from parts. This phase makes it feel like one
native Mac app, good enough on every page to show someone. The order agreed at the start of the
phase (14 December 2026), one PR a task, in four groups with a review after each (the fourth's is
the end-of-phase review):

- **A. Fix first and foundations:** 1 to 6, and Review 1. Scoring every page (1) comes first, so
  the rest of the phase knows where the gaps are.
- **B. The look:** 7 to 11, then 21, and Review 2. xAI (9) follows the logos (8), so it brings
  its own.
- **C. Motion and speed:** 12 to 15, and Review 3.
- **D. First run, the window and settings:** 16 to 20, then 22 to 27, and the end-of-phase
  review. Settings' sections (20) follow the appearance settings (18), which add rows to them, and
  come before tools per model (22), which adds a page to them.
- **E. What the end-of-phase review left** (Liam, 16 December 2026): 28 to 32, lowest scores
  first: 30, 29, 28, 31, then 32 with Liam. A closing review follows, which lists every page still
  below 9 and why; the phase ends with it.

20 and 21 came from 12.1's scores: they cover what no other task did. 22 came from asking which
models can search (Liam, 15 December 2026), 23 and 24 from Review 2's scores, and 27 from Review
3. 25 and 26, and the additions to 18 and 19 marked "from Liam's list", came from Liam's list of
ideas on 15 December 2026; where they go in group D is his to say.

Animations stay under 200 ms, and with Reduce Motion they only fade (12.2). A PR that changes how
something looks shows it before and after, in light and dark and in the small and expanded window,
from the built app on a scratch data folder with Mock.

### Checkpoints

Every page scores at least 9 out of 10 on each of these:

- **Professional:** consistent with the rest of the app (the same sizes, states and components),
  aligned, and nothing looks put together from parts, in light and dark, small and expanded.
- **Easy:** what to do is clear without the docs, nothing you need is hidden, words say what they
  do, and errors say what to do next.
- **Accessible:** VoiceOver labels and announcements, everything reachable from the keyboard with
  a visible focus, contrast that passes WCAG AA, and Reduce Motion, Increase Contrast and the
  system text size followed.
- **Cool:** it has character. The look and the motion feel made on purpose.

Each page is scored in 12.1 and again at each review, with a line on what keeps it below 9. The
scores go after the page as Professional · Easy · Accessible · Cool. A box is ticked when all four
reach 9, and Liam has the last word at the end-of-phase review. The phase ends when every box is
ticked: a page still short by then gets a task of its own here, before the review.

Two scorers mark each page from the same screenshots without seeing each other's numbers: a fresh
reviewer agent that didn't build anything, and the Claude doing the phase. The lower score counts.
The bar for a 9 is Raycast, Linear and Things 3. The screenshots, both sets of scores and every
reason sit on a private scorecard page, https://claude.ai/artifact/1HDeJ3XuxEiyqdYocb6Wso, rebuilt
each round with `scripts/screenshots/` (DECISIONS, Polish checkpoints). The scores are kept in
`docs/scorecard/<round>.json`.

Scores at the baseline (12.1), then at Review 1 (after group A's foundations), then at Review 2
(after group B's look), then at Review 3 (after group C's motion and speed), then at Review 4
(halfway through group D, Liam's call), then at the end-of-phase review (after all of group D).
No box is ticked. At the end most pages are 7s, ⌘K is the best (8 · 8 · 7 · 8), the tool log
the lowest (Cool 5), and no Accessible score passed 7: still screenshots can't show VoiceOver.
Group C's motion doesn't show in stills either (Review 3 and this one checked it live), and
fresh scorers vary by a point either way. What's left below 9 became 28 to 32, group E.

The closing review, after group E, is the last number on each line: rescored blind from 188
screenshots (`docs/scorecard/closing.json`). Still no box is ticked. Ten pages rose somewhere and
none passed 8: Quick answer, ⌘K, the usage dashboard and Dialogs reach 8 on three of four, and
Accessible is 8 on seven pages (12.32 checked the accessibility tree and measured contrast; still
screenshots and no VoiceOver run by a person hold it there). The lowest are 6s: the expanded
chat's Professional (tables and code break out of the reading column, a point down), Accessible
on Audio, Usage, Shortcuts and Appearance (the segmented controls), Easy on Settings → Tools and
Privacy, and Cool on Privacy and the tool log. Under each page, what keeps it below 9 at the
close, from both scorers' reasons.

- [ ] Welcome and unlock: 6 · 5 · 6 · 6, then 6 · 5 · 6 · 6, then 6 · 5 · 6 · 5, then 6 · 5 · 6 · 5,
  then 7 · 7 · 7 · 7, then 7 · 7 · 7 · 8, then 7 · 7 · 7 · 8
  - Short at the close: Continue is outlined on one step and filled on the next; both connect cards
    say Recommended; the small window hides Other ways and Restore below the fold; the chat's title
    bar shows through setup, and three dots stand for four screens. Unlock looks like another app
    (its own grey and black, bigger buttons), its disabled Unlock is grey on grey, and Show in
    Finder doesn't look clickable.
- [ ] Chat in the small window: empty, streaming, a long chat, tool cards, errors: 6 · 7 · 6 · 7,
  then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7,
  then 7 · 7 · 7 · 7, then 7 · 7 · 7 · 7
  - Short at the close: A table's link column breaks URLs mid-word; a stopped tool shows two
    statuses and two retries (Didn't run, Stopped, Try again, Regenerate); the 429 box is red
    throughout; every reply carries a heavy row of actions, with a token count on some and not
    others; the jump button sits on code; thinking and web search are icons alone.
- [ ] Chat in the expanded window, with the sidebar: filters, search, Pinned, the selection bar:
  6 · 7 · 7 · 6, then 7 · 7 · 7 · 6, then 6 · 7 · 6 · 7, then 6 · 7 · 6 · 6, then 7 · 7 · 6 · 7,
  then 7 · 8 · 7 · 7, then 6 · 8 · 7 · 7
  - Short at the close: Tables and code run past the reading column to the pane's edge, so one reply
    has two left edges; the sidebar's tags don't line up and titles are cut before them; the open
    chat's light fill barely shows; the sidebar's type is small.
- [ ] Quick answer: 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 6, then 7 · 7 · 6 · 7, then
  7 · 7 · 6 · 7, then 7 · 7 · 7 · 7, then 8 · 7 · 8 · 8
  - Short at the close: Scrolled to the end, nothing on screen shows what you asked (its line is
    above); "↩ Open as chat" stays when typing makes ↩ ask; the mic goes once it answers; no hint
    for Esc.
- [ ] ⌘K and its pages: 6 · 7 · 7 · 7, then 6 · 7 · 7 · 7, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 7,
  then 7 · 8 · 7 · 7, then 8 · 8 · 7 · 8, then 8 · 8 · 7 · 8
  - Short at the close: The preview pane is mostly empty for commands; matches are bold in titles
    but pink in snippets; the list ends mid-row at the footer; a model row packs unlabelled globe
    and wrench icons, a green Your plan, a red check and ⌘↩; the footer's text is small.
- [ ] Settings → Providers: 6 · 7 · 7 · 5, then 7 · 7 · 7 · 5, then 7 · 7 · 7 · 6, then
  7 · 7 · 7 · 6, then 7 · 7 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 8 · 8 · 7
  - Short at the close: Add another key has no icon, so its text starts at another indent; Ollama's
    and LM Studio's address fields change the rows' shape; the key providers share one comma list
    while the rest get a row and a logo each; scrolled, nothing says which page this is.
- [ ] Settings → Chat: memory, personas, projects, tags, the vault, saved prompts: 6 · 6 · 7 · 5,
  then 7 · 6 · 7 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5,
  then 7 · 7 · 7 · 6, then 7 · 7 · 8 · 7
  - Short at the close: Opening Memory, Personas or Saved prompts doesn't bring that section into
    view; New persona… and New persona both appear; Translate into is a field among menus; the hints
    for Prompt cache and thinking are jargon; Archive chats here and Keep chats in Privacy are two
    retention settings in two places.
- [ ] Settings → Audio, Usage, Shortcuts and Appearance: 6 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then
  7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 7 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 7 · 6 · 7
  - Short at the close: A segmented control's picked option is a chip 1.1:1 against its track in
    both themes, measured, with only its darker text to tell it apart (Appearance, Theme, Message
    font, Density, a day or a month); Appearance's first row repeats the page's title; Mangle has no
    swatch; Shortcuts is a long list, mostly Set…, with no search; Voice gives a System Settings
    path and no button.
- [ ] Settings → Tools, MCP servers, skills and plugins: 5 · 6 · 6 · 5, then 6 · 6 · 6 · 5, then
  6 · 5 · 6 · 5, then 6 · 5 · 6 · 5, then 6 · 5 · 6 · 5, then 7 · 6 · 7 · 6, then 7 · 6 · 7 · 7
  - Short at the close: Models' chips sit above the defaults they override and all look on; the tool
    log's Open sits among the switches; shortcuts' own names and the dev-only look_up show as they
    are; "Turning it on asks macOS" is unclear; skills are 15 alike rows of cut descriptions.
- [ ] Settings → Privacy, Data, General and Developer: 6 · 6 · 7 · 5, then 7 · 6 · 6 · 5, then
  7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 6 · 6 · 5, then 7 · 7 · 7 · 6, then 7 · 6 · 8 · 6
  - Short at the close: Hard sentences ("become a backup's", "iCloud Drive say", "Off, nothing
    listens"); Clipboard chip, App you came from and Folders that can run ! commands don't say what
    they are, and the last has no control; Data has no entry in the list; the Mangle line ends
    General; plain lists of switches.
- [ ] The usage dashboard: 6 · 7 · 7 · 5, then 6 · 7 · 7 · 5, then 6 · 6 · 7 · 5, then
  6 · 6 · 7 · 5, then 6 · 6 · 7 · 5, then 7 · 7 · 6 · 7, then 8 · 8 · 8 · 7
  - Short at the close: One day of use is one bar at the edge of an empty chart; in and out differ
    only by colour; the Account table repeats Mock; chat rows don't look clickable; the range's
    picked segment is faint.
- [ ] The inspector: 7 · 7 · 6 · 6, then 7 · 7 · 6 · 6, then 6 · 6 · 6 · 6, then 6 · 6 · 6 · 6, then
  6 · 6 · 6 · 6, then 7 · 7 · 7 · 6, then 7 · 7 · 7 · 7
  - Short at the close: "(deleted)" looks about 3:1; nothing says "slow" is the chat's title; Diff,
    Wire, Stream and "Raw stream parts" aren't explained; the system prompt is a wall of monospace
    before the messages; the Stopped note has no icon. In dark a hovered row looks picked too.
- [ ] The tool log: 6 · 6 · 6 · 4, then 6 · 6 · 6 · 4, then 6 · 5 · 6 · 4, then 6 · 5 · 6 · 4, then
  6 · 5 · 6 · 4, then 7 · 6 · 7 · 5, then 7 · 8 · 8 · 6
  - Short at the close: The small window stacks two ways back (Tool log, All runs); Inspect the
    request is only in the expanded window; look_up is plain here and monospace in the chat; Result,
    Allowed and Model sit in uneven columns; no icon or colour for how a run ended; most of the
    window is empty.
- [ ] Dialogs and toasts: 6 · 6 · 6 · 6, then 7 · 7 · 6 · 7, then 7 · 7 · 6 · 6, then 7 · 7 · 6 · 6,
  then 7 · 7 · 7 · 6, then 7 · 8 · 7 · 7, then 8 · 8 · 8 · 7
  - Short at the close: The toast sits close to the small window's composer and has no icon; the
    System prompt dialog starts with your custom instructions, not this chat's prompt; no focus ring
    shows on its text box; the dark toast's white Undo is the brightest thing on screen.

### Tasks

1. **Score every page.** Done (12.1): 168 screenshots from `scripts/screenshots/`, scored by two
   scorers, the lower counting. No page reached 8 on anything; Settings, the tool log and the
   usage dashboard scored lowest, mostly on Cool. What no task covered went into the tasks below
   (marked "from 12.1") or became 20 and 21.
2. **Menus that animate.** Done (12.2): `tw-animate-css` turns on the animations the shadcn
   components already asked for. Menus, pickers, dialogs, ⌘K, tooltips and the / and @ menus fade
   in with a slight scale and a 2px slide, 150 ms; toasts move in 180 ms; with Reduce Motion they
   only fade.
3. **Smooth expand and collapse.** Done (12.3): ⌘⇧E fades the content out, changes size in one
   step and fades it back in with the sidebar in place, about 180 ms, so nothing rewraps or pops in
   on screen.
4. **Sizes as tokens, one set of states.** Done, in two PRs (Liam): a type scale, corner radii
   and control heights in `styles.css` with every one-off size on them (12.4a); then one set of
   states (grey hover, a darker pressed, the teal tint only for what's selected, one focus ring)
   and one look per kind of control: menu values with a chevron, a switch for on and off, removing
   as a bordered red button, one segmented control, and Settings rows named for VoiceOver (12.4b).
5. **One spinner, one empty state, one error box.** Done (12.5): macOS's spokes replace the 17
   spinners; a list that takes a moment says it's loading; a search that finds nothing offers to
   clear it; "Starting Claude Code…" fills its slow start; one error box, with a failed reply's ⋯
   and Inspect inside it; and toasts come up above the composer, clear of the title bar.
6. **Keep up with the harnesses** (Liam). Done (12.6): a Claude Code routine reads the release
   notes of Claude Code, the Agent SDK, Codex and the AI SDK every Monday against
   `docs/harness-check.md`'s list of what we rely on, and opens one issue (`harness-check`) when
   something touches us. Before an upgrade, `pnpm harness:check` runs the installed CLIs through
   pockagent's own code against fake model servers, sending nothing.
7. **Black and red.** Done (12.7): a new default theme, pockagent, in black and white with the
   red of the mascot's cap, light and near-black graphite dark; buttons are black or white and
   red marks the brand and what's selected. Mangle stays as a second theme (Theme in Settings →
   Appearance, "Theme: …" in ⌘K). The UI is 13px, messages 14px. Every text colour passes WCAG
   AA in both versions and controls 3:1, a switch that's off among them.
8. **Provider logos.** Done (12.8): each provider's logo sits beside its name in the composer's
   picker, Settings, ⌘K, the add-key form, the welcome screen and on replies that name their
   model, in the text colour. The logo is part of the provider's definition, so xAI (9) brings
   its own. Claude Code and Codex show their maker's mark; Apple Intelligence a chip, as Apple
   doesn't let other apps use its logo. With it, a key's name can be cleared, and removing a key
   with chats offers to move them to another key of the same provider.
9. **xAI (Grok)** (Liam). Done (12.9): xAI is a provider of its own, with your key from
   console.x.ai, through `@ai-sdk/xai` (pinned to 5.0.37, the release on our AI SDK packages).
   Prices and the dearer rate past 200K tokens come from models.dev; Grok 4.5 and later offer
   Low to High thinking, never Off; the Web toggle uses xAI's web search ($5 per 1,000); and
   each chat's id goes as `prompt_cache_key`, so its turns find their cache. Tried with Liam's
   key: levels, the cache, a web search and an image.
10. **The composer's row of pickers.** Done (12.10): one model button with the provider's logo,
    whose menu holds the other providers' models (opening in place, as a submenu didn't fit the
    small window); thinking as a lightbulb and its level; and Describe only when a connected model
    can see (`pickDescriber` now in `shared/`), so a saved prompt's new image isn't described in
    vain.
11. **Every screen in light and dark, small and expanded.** In two PRs (Liam). The chat is done
    (12.11a): a reading width of about 70 characters for replies and the composer, "Paste"
    everywhere, notes that don't spill, tables' Copy and Paste in a row of their own, wide
    diagrams at a readable size, the jump button on a fade, the sidebar's tags lined up, the quick
    answer's actions as buttons, and VoiceOver told when a reply ends. The rest is done too
    (12.11b): ⌘K full width, lifted and with a preview for commands, the menu bar's dots in red
    and amber with a warning sign for a failure, a tooltip on every icon button, snippets'
    "…" out of the highlight, a bigger dialog ×, and Increase Contrast. As first written: Long chat
    titles, model names and error messages truncate or wrap cleanly in the small window; every
    icon button has a tooltip with its shortcut; search snippets stop highlighting the "…" at
    their end as if it matched; and the new look is checked with Increase Contrast and VoiceOver.
    From 12.1:
    - Replies in the expanded window run to about 130 characters a line: give them a reading
      width.
    - The scroll-to-bottom button sits on top of code; a tool row's "Didn't run" and "Stopped"
      spill past its edge; a table's Copy and Paste overlap the next paragraph; the token count
      wraps onto two lines; a wide diagram shrinks until its labels can't be read; and replies say
      "Paste back" where code blocks say "Paste".
    - ⌘K: in the small window the model rows' highlight stops halfway across, the scrollbar sits
      over the first row, the expanded window's preview pane is mostly empty, and in dark the
      palette barely lifts off the page.
    - From 12.7: the menu bar's unread dot is still Mangle's teal (`resources/tray`,
      `scripts/make-icons.py`); draw it in the cap's red, with failed told apart by shape as the
      sidebar does.
    - From Review 1: the expanded composer stretches the whole pane, far from a reply's reading
      width; tags in the sidebar don't line up on the right; the quick answer has no Copy or
      "Continue in chat" in view, and its code block's scrollbar sits on the rounded corner; a
      dialog's × is a small target.
    - **Replies said out loud** (Ongoing: accessibility, from Review 1). Nothing in the UI has a
      live region yet: a finished reply isn't announced, nor a failed one (its `ErrorBox` isn't
      `live`, since an old error would be read out on opening the chat). Announce both, once,
      as they arrive; check `Loading`'s "Loading…" is read when it appears.
12. **The window opens like Spotlight.** Done (12.12): the window fades in as its content grows
    from 96% in 150 ms, from the cursor or the menu bar icon it opened from, and fades out as it
    shrinks to 98% in 100 ms, except when pasting back or picking a screenshot; Reduce Motion
    fades only. The answer view opens the same way, leaves through the same fade, fades through
    to the full window on ↩, and keeps the bar's look after you ask. As first written: It fades
    and scales in when it opens and out when it hides. The quick answer view's own fade takes 300 ms (`QuickView.tsx`): bring it under 200
    with the rest (from 12.2). From Review 2: the quick answer's header is only the question you
    typed ("long"), and its model button says "Mock ⌄" without the logo the composer's has; give
    it the bar's own look (mascot, the question, the model with its logo).
13. **Waiting for the first words.** Done (12.13): one shimmering line says what the reply waits
    for ("Waiting for Sonnet 5.5…", "Starting Claude Code…") and the seconds after 5; while the
    model thinks, its row shimmers "Thinking…", counts and shows the newest line of the thought;
    after, it says "Thought for 12s", saved with the reply. The quick answer waits the same way.
    As first written: A calmer waiting state before the first words than a bare spinner, with
    "Thinking" while the model reasons.
14. **Sidebar and composer motion.** Done (12.14): rows slide and fade as chats come, go and
    move (`@formkit/auto-animate`, still while you search), the composer eases to its height in
    120 ms, and attachment chips come and go like menus; any row drags into Pinned where the
    line shows, or out of it to unpin. As first written: Sidebar rows animate when a chat is
    added, archived, restored or deleted; the composer grows and shrinks smoothly as you type;
    attachments animate in and out. With the rows:
    - **Drag a chat into Pinned** (from 11.1). Only pinned rows drag, to reorder. Let a row from
      the list drop onto the Pinned section to pin it there, and a pinned row dragged out unpin it.
15. **Faster first words.** Done (12.15): connections to providers stay open a minute rather than
    4 s, and opening the window (or typing) opens one before you ask; measured with real keys,
    first words come 52 to 201 ms sooner. The inspector splits the wait into connecting, the
    answer beginning and the first words. Concept page: latency. As first written: Warm up
    connections (DNS, TCP and TLS to the chat's provider) when the window opens, and measure the
    time to the first token before and after. Concept page, and what that time is made of in
    LEARNING-LOG.
16. **Onboarding.** Done (12.16): three short steps on a first run, connect (what's on this Mac
    and signed in first, the rest folded under Other ways), try the hotkey, allow paste back, then
    "You're set"; Show welcome in ⌘K opens them again. The unlock screen shows the file in Finder
    rather than its path, with Quit and Start fresh… as buttons. As first written: add a key or
    connect Claude Code, try the hotkey, try paste-back. Builds on
    `Welcome.tsx`. From 12.1: the small window opens the welcome scrolled past its key field,
    with no heading in view; seven "or use …" lines offer no recommended way in; and the unlock
    screen prints its file's full path, broken mid-word. From Review 1: the unlock screen's Quit
    and Start fresh… are bare text (Start fresh should read as removing something), and Mock's
    "Dev builds only" and Ollama's URL field sit in a first-run screen meant for new people.
17. **Where the window opens, and its size.** Done (12.17): Window opens (Settings → Appearance,
    and ⌘K) is At the cursor, Where you left it, Centred or Under the menu bar icon for a
    shortcut; "Window size: …" and "size 60%" in ⌘K; ⌃⌘= and ⌃⌘− a step at a time (⌥⌘ is macOS
    Zoom's). As first written: Choose where it opens: at the cursor (now), where you
    left it, centred, or under the menu bar icon. And its size from the keyboard (Liam): a "Window
    size: …" page in ⌘K (small, medium, large, or a share of the screen such as 60%), "size 60%"
    typed straight in, and a pair of keys that grow and shrink it a step at a time. Sizes stay
    separate for the small and expanded window, as they are now (`state.json`). Not ⌘+ and ⌘−,
    which belong to text size: ⌥⌘= and ⌥⌘− perhaps, checked against macOS and our menu first.
18. **Appearance settings.** Done (12.18): Text size 90–140% (⌘+, ⌘−, ⌘0, easing, the type
    tokens only), a Message font (System, Rounded, Serif: Apple's own, read from the Mac), and
    Density (Comfortable or Compact). macOS doesn't share its text size, and the accent colour
    waits for 27. As first written: font and font size, following the system text size, and a
    compact mode. An accent colour if 7's theme leaves room for one. With it:
    - **⌘+ and ⌘− for text size** (from Liam's list). They do nothing now: our app menu
      (`main/menu.ts`) has no View menu, so Electron's zoom went with it. ⌘+, ⌘− and ⌘0 step the
      text size up, down and back, smoothly (the text eases to its new size; with Reduce Motion it
      just changes), with a toast saying the size ("Text size 115%"), remembered with the font
      size setting. Scale the type tokens from 12.4a, not the whole page as zoom does, so the
      window's controls and the sidebar's width stay put. In ⌘K too.
19. **Sidebar and ⌘K loose ends.** Done, in two PRs (Liam). ⌘K (12.19a): a footer saying what ↩
    does, ⌘↩ and esc; the provider's logo on Provider and Model; a scrim you can see in dark; what
    matched in bold; and each shortcut as a setting ("shortcut for new chat"). The sidebar
    (12.19b): each chat's scroll position kept for the session, No folder and Changed files in
    the filter, a code icon on chats that changed files with `has:changes`, Archive on hover, and
    a running reply's time. As first written:
    - **⌘K like Raycast** (from Review 2). A footer with its keys (↑↓ to move, ↩ to run, ⌘↩ and
      esc), the provider's logo on "Provider: …" and "Model: …" (a generic building and chip now),
      and in dark a scrim that dims the page behind the palette and dialogs; it barely shows on
      near-black.
    - Keep each chat's scroll position when you switch away and back.
    - **Bold what matched in ⌘K** (from 8.15b). `nearmatch` returns the ranges it matched; show
      them in each row, the way search snippets already mark theirs.
    - **Each shortcut as a setting in ⌘K** (from 8.15f). ⌘K finds "Shortcuts in pockagent" as a
      whole; "shortcut for new chat" could jump to that command's row. Add an entry per command in
      `SETTING_ENTRIES` (`shared/setting-entries.ts`), labelled as its row is.
    - **Chats without a folder** (from 8.7). The sidebar's filter lists projects and folders, but
      not "No folder". Add it last in `filterChoices` (`shared/chat-filter.ts`).
    - **Mark chats that changed files** (from Liam's list). A small code icon before the title of
      a chat where Claude Code or Codex changed files (a reply with a `changes` part, 9.16), and
      "Changed files" in the sidebar's filter beside "No folder", with a `has:changes` search
      filter to match. Tools being on isn't enough: the mark means files changed.
    - **Archive from the row** (from Liam's list). Pointing at a row shows Archive beside ⋯, so it
      takes one click rather than two (Unarchive on an archived row). The row is narrow: check
      that the folder's name and tags still fit, and that it's reachable from the keyboard.
    - **How long a reply has run** (from Liam's list). A running row shows only a spinner
      (`StatusDot`): add the time so far ("1:12") beside it, and on "Running chats" in ⌘K, so a
      long Claude Code run shows it's still going. Share the clock with "Longer `!` commands"
      (Ongoing), which wants the same on its chip.
20. **Settings in sections.** Done (12.20): ten pages, one at a time, listed on the left in the
    expanded window and in a menu in the small one; hints two lines at most; pockagent's tools named
    for people; the recovery code a warning card until saved; and Review 1's odd rows fixed. As
    first written: Settings is one scroll of 21 sections with no way to
    jump between them; in the expanded window it's a narrow column between empty margins, and it
    has no "Back to chat" where Usage and the inspector do. List the sections (a sidebar in the
    expanded window, a menu in the small one) and keep ⌘K's jump to a setting. Shorten hints that
    run to five lines, and show "None" for a shortcut nobody set as an empty slot, not as a key.
    With it:
    - **Tools described for people** (from Review 1 of Phase 9). Settings → Tools shows raw names
      (`fetch_page`, `run_shortcut`) and the description written for the model ("Use it to read a
      link the user gives…"). Give each tool a name and a short line for people.
    - **Rows that don't fit the pattern** (from Review 1): "Add another key", the main way to add
      Anthropic, OpenAI or Gemini, is last on the page; each section's title repeats as its first
      row's (MCP SERVERS, then "MCP servers"); Skills is a long list of switches with no search or
      count; Backups puts Choose… under its hint; Quick answers shows two menus side by side with
      no labels; the spending limit says "None" in the field and "None." in its hint; shortcut
      keys are set in a mono font where ⌥ sits off the baseline; and the recovery code, which
      you need to read your chats on a new Mac, looks like any other row.
21. **The usage dashboard, the inspector and the tool log** (from 12.1). Done (12.21): usage's
    tables share fixed columns with a Cost of its own, Spent is money, and the chart has a
    labelled scale; the tool log is a table grouped by day with our own filter menu; and the
    inspector's list, header, tabs, labels, buttons and empty pages match the rest. As first
    written: The chart has no values
    on its axis and no gridlines; the tables' columns don't line up from one table to the next;
    and Spent says "Nothing" above a Spent column of token counts. The inspector's request list
    is tiny type and its tabs are plain text. The tool log is a narrow strip in an empty page, and
    its filter is the system's own menu, which looks foreign in dark. From Review 1: usage's
    account and model names are muted grey and look disabled; the inspector calls every request
    "A chat", heads it "mock / mock", shouts "MESSAGES (2) · EVERY REPLY SENDS THE WHOLE CHAT
    AGAIN" in capitals, pairs an outlined Replay… with a plain Copy as JSON, and has a paragraph
    for an empty state, and in dark the request you picked isn't highlighted; a tool log row
    doesn't say who allowed it, and sets the tool's name in sans where the chat uses mono.
22. **Tools per model** (Liam). Done (12.22): Settings → Tools → Models by provider with a model
    able to differ, ⌘K's Tools in this chat and Tools for this model (turned on or off as you go,
    Liam's addition), local models with none of ours by default, Claude Code's and Codex's plain
    chat searching, and a globe and a wrench in the model menu. Left: trying Claude Code's and
    Codex's search live on Liam's plans. As first written: What a model can
    use is set in many places and shown in none.
    The Web toggle and Settings → Tools → Web search cover search, the plug menu covers MCP
    servers, Settings → Tools covers Calendar, Reminders and tools that never ask, and the rest is
    in code. Claude Code's and Codex's plain chats get no tools at all (`tools: []` in
    `harness/claude-code/cli.ts`, `web_search: 'disabled'` in `harness/codex/cli.ts`), so Sonnet on
    a key can search and Sonnet on your Claude plan can't, and nothing says so. Add one place to
    see and set the tools each model gets, by provider with a model able to differ (a page in
    Settings' sections, and "Tools for this model" in ⌘K), each with a default:
    - **Web search on wherever it exists,** now in Claude Code's plain chat too: its own
      `WebSearch` (`tools: ['WebSearch']`), enough turns for a search and a reply, the searches
      shown as "Searched:" rows with Sources as in a folder (`harness/claude-code/tools.ts`), and
      `no-tools.md` no longer saying it can't browse. The same for Codex's `web_search`. Find out
      first whether a search counts against the plan or costs extra, and whether `WebFetch` comes
      with it (asking per site, as `fetch_page` does).
    - **pockagent's own tools** (fetch, run code, remember, Mac tools, MCP) for every model that
      takes tools, as now. Decide whether small local models get them by default, and grey out,
      with the reason, what a model can't use (Apple Intelligence, a model models.dev says calls
      no tools).
    - **A chat still wins:** the Web toggle and the plug menu turn a tool off or on for one chat,
      over its model's default.
    - **Say what a model has where you pick it:** the model menu shows whether it can search and
      use tools, so "can you search?" has an answer before the model guesses one.
    Concept page: tools.
23. **The reply's row and wide content** (from Review 2). Done (12.23): tables and code up to
    48rem in a wide pane, the row Copy, Regenerate, Paste and ⋯ (Read aloud, Rerun with model and
    Inspect in it, named), tool rows that say why they didn't run with Try again, and the list
    making room for a toast. As first written:
    - In the expanded window, tables and code stay in the 30rem reading column and scroll sideways
      beside hundreds of empty pixels (12.11a left it): let them break out to the pane's width.
    - A reply's row is seven controls (Copy ⌄, Regenerate ⌄, Paste ⌄, Read aloud, ⋯, Inspect and
      the cost): keep the three you use and move the rest into ⋯, with labels where they're icons.
    - A tool row that "Didn't run" or was "Stopped" says why, and what to do.
    - The toast covers the reply's buttons in the expanded window, and its Undo is a 22px target.
24. **Usage, the inspector and the tool log, again** (from Review 2). Done (12.24): the way back in
    the title bar, one width, a chart of every day split in and out, no Cost column without prices,
    an inspector in words, and a tool log that says what it is and why a run stopped. As first
    written: 12.21 fixed what 12.1 and
    Review 1 named, and they still score 4 to 6 for Cool: a chart of one bar in an empty month
    (say what a quiet month is, and show the days), Spent "$0" beside Cost "—", the inspector's
    settings as raw JSON and its system prompt as one wall of text, and a tool log whose one row
    sits in an empty page. Make each a page you'd show someone.
25. **Voice, again** (from Liam's list). Two fixes shipped first, in #279: the window no longer
    hides behind macOS's microphone prompt, and replies to what you say aren't read aloud unless
    you turn it on (Settings → Audio). Done (12.25a and b): Stop from anywhere, a Mac voice or
    OpenAI's to read with, words as you speak on this Mac and with OpenAI, and your own dictation
    (ElevenLabs, Deepgram, Groq, your own server, or your own app), the last two Liam's.
    `gpt-live-transcribe`'s price, checked at the end-of-phase review, is $0.017 a minute; that
    review also moved ElevenLabs to `scribe_v2`, the model its docs now show. Left for Liam, as
    each costs money or needs a key: OpenAI's voice played aloud, and ElevenLabs, Deepgram and
    Groq with real keys. As first written:
    - **Stop reading from anywhere.** Reading stops only from the reply's own button or ⌘K's Read
      last reply aloud. Let Esc stop it, and while it reads show a Stop somewhere you can see it
      when the reply has scrolled away (the header, or a pill over the composer).
    - **Words as you speak.** The mic records, then transcribes when you stop, so you see nothing
      until the end. Show the words as they come: Apple's SpeechAnalyzer gives rough words while
      you speak and settles them as it goes, so the Swift helper can stream them to the composer.
      Decide what OpenAI as the transcriber does (its realtime transcription, or the words at the
      end as now). Concept page: transcription, and what streaming speech recognition is in
      LEARNING-LOG.
26. **When the Mac sleeps** (from Liam's list). Done (12.26): a streaming reply stops cleanly as the
    Mac sleeps and carries on by itself once it's awake and online; a tool's card waits on, and
    queued messages wait for it. Left: a real sleep with Claude Code and Codex mid-reply (the
    test's `pmset sleepnow` didn't sleep the Mac: a `caffeinate` assertion was held). As first
    written: Nothing handles it now: only
    the background-task
    scheduler hears the Mac wake (`powerMonitor` in `main/index.ts`). A reply streaming when you
    close the lid loses its connection and, as far as the code says, fails with an error, with
    Retry keeping its finished tool calls (9.2). What Claude Code and Codex do is untested. Try it
    first (`pmset sleepnow` mid-reply, with a key, Claude Code and Codex), then: note running
    replies on `suspend`, and on `resume` say "Stopped when your Mac slept" with Retry, or carry
    on by itself where that's safe (a harness's session can resume where it stopped). Concept
    page: streaming, on what a dropped stream costs.
27. **Calmer red, firmer edges, and the wait said out loud** (from Review 3). Done (12.27): switches
    black or white when on, what's selected grey with a red bar on the open chat, edges of 3:1 on
    fields, outlined buttons and the composer, VoiceOver told what a reply waits for and when it
    thinks, and the quick answer fading through from an open window. As first written:
    - **Red means too much.** It marks switches that are on, the selected chat and ⌘K row, Delete,
      errors and the brand, so the blind scorer read an enabled setting as a warning. Try switches
      in the primary buttons' black or white, or a quieter selection, alongside 18's accent colour.
    - **Edges under 3:1.** A field's border is about 1.4:1 against its background (`--input`), an
      outlined button's about 1.2:1 and the composer's 1.7:1 in light. 12.7 checked text and
      switches, not these, and WCAG asks 3:1 where the edge is what shows there's a control. Raise
      them or give fields a fill, and keep Increase Contrast stronger still.
    - **VoiceOver and the wait.** The waiting line is a `role="status"` that appears with its
      words already in it, which VoiceOver often doesn't read, and a chat's "Thinking…" isn't in a
      live region at all. Say both through `ReplyAnnouncer`, once each, and check with VoiceOver.
    - **The quick answer from an open window.** Asked while the window shows, it jumps from the
      chat to the bar: 12.12 animates it only from hidden. Fade through, as ↩ does the other way.

Tasks 28 to 32 came from the end-of-phase review's scores: what both scorers named that no task
covered. They're group E (Liam), in the order 30, 29, 28, 31, 32.

28. **The chat's small-window details** (from the end-of-phase review). Done (12.28): a table's
    text columns wrap in the small window (columns' minimum capped at 8 characters, headers
    counting their longest word), and one still too wide fades at its edge; the jump button sits
    at the right, clear of the text; a streaming reply ends in a blinking red caret, steady with
    Reduce Motion; ‹ › are always in the header, dimmed with nowhere to go. As first written: A
    wide table or diagram in
    the small window is cut mid-word at the edge, with only a thin scrollbar to say there's more:
    fade the edge, or let a table's text columns take the room. The scroll-to-bottom button sits
    on top of code and diagrams; give it a gutter, or move it clear. A streaming reply looks
    finished apart from the Stop button; show a caret or shimmer at its end. The empty chat's
    header has back and forward arrows in one theme and not the other.
29. **Settings with a point of view** (from the end-of-phase review). Done (12.29): each page has
    a coloured tile (red for the model pages, grey for the rest) in the list and at its top, with
    a line on what's there; Providers puts what's connected first, marked Connected; menus and
    fields line up as a column; Skills are grouped by source, a line each; Persona offers New
    persona… when there's none; MCP servers says what one is when there's none; the Set… boxes
    have 3:1 edges. As first written: Every page is rows of label,
    hint and control: correct, but Cool is 6 on all four Settings pages. Providers says which is
    connected only as grey "Ready"; give it a badge and line up its two text edges. Chat and
    Shortcuts have no page title where the others do. Menus change width row by row; Persona
    shows a greyed "None" with no way to make one there; MCP servers has no empty state; skills
    are a wall of cut-off descriptions; the dashed "Set…" boxes are under 3:1.
30. **One way to look at what happened** (from the end-of-phase review). Done (12.30): the tool
    log is a list beside the picked run as the inspector is, the small window showing a run on its
    own page; a run says who allowed it in words ("Didn't ask"); the tool log and the inspector name
    a deleted chat by its title; and the usage chart's bars pass 3:1, with tokens as its headline
    when nothing has a price. As first written: The tool log is filter chips over a table and the
    inspector a list beside its detail, for two pages of the same kind. The log's Allowed says "—" for a call that never asked, and with one row it's 90%
    empty. The inspector's rows all say "A deleted chat" in a screenshot run, so nothing tells
    them apart. The usage chart's tokens-in bars are under 3:1 against the page, and it spends
    its biggest number on "Not billed per token".
31. **The quick answer goes on** (from the end-of-phase review). Done (12.31): once it answers, the
    bar is a field for a follow-up (start typing, ↩ asks in the same chat, the answer under the
    last); what you asked is a small line above its answer; the model stays a menu, for the
    follow-up; and the answer fades under the bar when it scrolls. As first written: Once it
    answers, nothing says how
    to ask a follow-up; the question is set bigger than the answer; the model loses its chevron;
    and the code scrolls under the header with no edge.
32. **Accessible, checked for real** (from the end-of-phase review). Done (12.32), checked through
    the accessibility tree VoiceOver reads rather than by Liam with VoiceOver on: every message
    says who wrote it, the sidebar opens a chat from the keyboard, ⌘K's field and Settings'
    switches and menus have names, Connect says which provider, the model in use is said; toasts
    are dark in light mode and edged in dark (1.1 and 1.5:1 against the page before), and "Your
    plan" passes on a highlighted row (4.1:1 before). The dashed boxes and the chart measured
    fine. As first written: No page scored above 7 on
    Accessible, because still screenshots can't show VoiceOver, focus order or the system text
    size. Liam runs VoiceOver through the welcome, a chat, ⌘K and Settings, and the findings
    become fixes; contrast is measured where the scorers guessed (dashed boxes, the chart, the
    green "Your plan", the dark toast's edge).

## Ongoing: accessibility

Check these with every phase, not at the end.

- **VoiceOver run by a person** (from 12.32). 12.32 checked what VoiceOver reads, not how it
  sounds: the reply announcements, the menus and the welcome are still untried with it on.

- VoiceOver labels on everything, and a finished reply announced through a polite live region.
- Respect Reduce Motion and Increase Contrast.
- Follow the system text size.

## Ongoing: UX and UI polish

The goal is for pockagent to feel like one native Mac app. Phase 12 took the look, consistency,
motion, onboarding and the loose ends on the same screens; pick the rest from here between phases,
or alongside a phase that changes the same screen.

- **What Phase 12 left below 9** (closing review). Each page's reasons are under Phase 12's
  checkpoints and in `docs/scorecard/closing.json`. The ones that cost most: a segmented control's
  picked chip is 1.1:1 against its track (measured, both themes); in the expanded window tables
  and code break out of the reading column; the unlock window looks like another app; Settings'
  hard sentences and unclear names (Clipboard chip, Folders that can run ! commands); the tool
  log's two ways back in the small window.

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
    when you ask, with its chip showing the time so far (`RunningTime` and `formatClock`, from
    12.19b).
  - **Ask for `!` folders from main** (from Review 2 of Phase 8). Main refuses a folder that
    isn't allowed (`main/api/shell.ts`), but `shell.allow` and the "Run commands in …?" question
    (`CommandConfirm.tsx`) are the window's, so script running in the window could allow a folder
    and run there. Ask in `shell.run` with `dialog.showMessageBox` on the window instead, keep
    `allow` for Settings' Remove only, and drop the window's dialog.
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
  - **Starred models on keys** (from switching models by key, Phase 8). Star models in the
    picker and give them ⌘⌥1 to ⌘⌥9, for moving between more than the two ⌃⌘M swaps. Check the
    keys against macOS and our menu first.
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
  - **Talk to Claude Code while it works** (from 9.12). Working in a folder, Claude Code runs its loop
    in one call, so a message you send waits for the reply to end. Its SDK takes more messages while
    it runs (streaming input), as its terminal does: send them in, as 9.5 does between steps.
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
  - **Codex's other questions on a card** (from Review 3 of Phase 9). `item/permissions/requestApproval`,
    `mcpServer/elicitation/request` (which its own MCP servers' approvals use) and
    `item/tool/requestUserInput` are declined (`refusal` in `codex/cli.ts`). Ask them in the reply.
    Subcommand approvals that share one `itemId` (`approvalId`) need their own rows too.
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
  - **Ask before quitting with background tasks running** (from Review 4 of Phase 9). Quitting stops
    them (`chats.stopAll()` in `main/index.ts`) without a word. Say how many are running and offer
    Quit anyway, as the menu bar already counts them.
  - **Only the task counts as a task** (from Review 4 of Phase 9). A task's chat stays `task`, so a
    message you send there later also runs with 50 steps and shows in the menu bar's count. Count a
    reply as a task only when the task started it (`QuickChats.task`, a schedule).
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
  - **Don't retry a server that just failed to start** (from Review 2 of Phase 9). `McpServers`
    restarts a crashed server after 1, 5 and 30 seconds, but one that fails to start is tried again
    on every send: a missing command adds a toast each time, and one that never answers holds each
    reply for 30 seconds. Wait a while before trying again, unless you press Restart.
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

## Ongoing: providers and models

Add a provider when it's worth it, each in its own small PR (`core/ai/models/providers/`). xAI is
Phase 12's 9.

- **Start Claude Code and Codex before you ask** (from 12.15). Their replies take about 1.5 s to
  start, yet `pnpm harness:check` times the programs themselves at 45 to 170 ms against a fake
  API. First find where the rest goes, with a real login (the CLI's own requests, checking its
  login, the API's own wait), then start the CLI when the window opens on a harness chat, if
  that's where it is. What a process kept waiting costs (memory, a stale login) is part of it.

## Ongoing: learning

The repo is also how we keep up with AI. See [concepts/](concepts/README.md) and
[CHANGELOG-AI.md](CHANGELOG-AI.md).

- Update the concept page whenever its code changes, and log outside changes in CHANGELOG-AI.md.
- Add what each task taught about how models work to [LEARNING-LOG.md](LEARNING-LOG.md).
- Add a concept page with each new idea we build. The tasks above say which.
- When upgrading the AI SDK or Agent SDK, read their changelogs and note what's new and worth trying.
  Run `pnpm harness:check` before upgrading Claude Code, Codex or the Agent SDK (12.6).
  Phase 12's 6 checks the harnesses' release notes every week.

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
