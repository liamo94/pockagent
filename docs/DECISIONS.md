# Decisions

What we decided pockagent is, and why. Settled while planning v1 (November 2026). When a decision changes,
update it here rather than adding a new entry below. "Liam" is Liam O'Donnell, who made pockagent and
decides what goes in it; "(Liam)" after a decision means it was his call.

## Contents

- [What it is](#what-it-is)
  - [What it's for, and what it isn't](#what-its-for-and-what-it-isnt)
- [Providers and models](#providers-and-models)
  - [Providers and keys](#providers-and-keys)
  - [Picking a model and how it answers](#picking-a-model-and-how-it-answers)
  - [Context and compaction](#context-and-compaction)
  - [Tokens, cost and the prompt cache](#tokens-cost-and-the-prompt-cache)
  - [The inspector](#the-inspector)
- [Keys and privacy](#keys-and-privacy)
- [Opening and the window](#opening-and-the-window)
- [Chatting](#chatting)
  - [What a message can carry](#what-a-message-can-carry)
  - [Folders, projects and handing off](#folders-projects-and-handing-off)
  - [The chat window and the sidebar](#the-chat-window-and-the-sidebar)
  - [Recording requests](#recording-requests)
  - [Tools and the agent loop](#tools-and-the-agent-loop)
  - [Harnesses: Claude Code and Codex](#harnesses-claude-code-and-codex)
  - [Mac tools and running on its own](#mac-tools-and-running-on-its-own)
  - [MCP, skills and plugins](#mcp-skills-and-plugins)
  - [Messages, branches and prompts](#messages-branches-and-prompts)
  - [Errors and retries](#errors-and-retries)
  - [The composer](#the-composer)
  - [Organising chats](#organising-chats)
  - [Staying fast](#staying-fast)
  - [Rendering replies](#rendering-replies)
  - [Background replies](#background-replies)
- [Clipboard](#clipboard)
- [Where you came from](#where-you-came-from)
- [Voice](#voice)
- [From elsewhere](#from-elsewhere)
- [Keyboard](#keyboard)
  - [Shortcuts](#shortcuts)
  - [⌘K and Settings](#k-and-settings)
  - [Export, bookmarks and the vault](#export-bookmarks-and-the-vault)
  - [Moving around](#moving-around)
- [Storage](#storage)
- [Settings](#settings)
- [Look and feel](#look-and-feel)
  - [Themes and colour](#themes-and-colour)
  - [Components and consistency](#components-and-consistency)
  - [Phase 12's passes, page by page](#phase-12s-passes-page-by-page)
  - [Checking it](#checking-it)
- [Tech](#tech)
- [Not yet](#not-yet)

## What it is

A menu bar chat app for macOS, modeled on [Mangle](https://apps.apple.com/gb/app/mangle/id6760836195), a menu bar app for the Mac. You bring your
own API key or a plan you already pay for, open it with a hotkey, ask something, and paste the answer
back where you were.

- **Who it's for:** Liam first, then a public release (Phase 13). Release builds are signed and
  notarized (13.1), and update themselves from GitHub's releases (13.4).
- **Free and open source** (Liam). No paid tier: you pay your provider, or use a plan you already
  have. The code is MIT; the name and icon aren't (13.5a, Release builds).
- **Platforms:** macOS 15 Sequoia or later, on Apple silicon (13.1). Windows and Linux come after
  1.0 (Phase 16), so OS-specific code lives in `src/main/platform/`.
- **Name:** pockagent.

### What it's for, and what it isn't

- **Small tasks, fast.** Open it from anywhere, ask about what you're looking at (selected text, a
  screenshot, a file, the app you came from), and paste the answer back. Bigger tasks work too,
  but the hotkey loop comes first: anything that makes opening, asking or pasting back slower
  needs a good reason.
- **Not a coding agent of its own.** It doesn't compete with Claude Code, Codex or Cursor on long
  or many-file work, and has no file-editing tools of its own. When a chat turns into that work,
  Claude Code or Codex does it in the chat's folder (9.12, 9.13), with pockagent showing what
  changed and offering Undo, or Continue on… hands the chat to one of them (8.8).
- **Not a full ChatGPT or Claude.ai replacement.** It keeps enough history and organising
  (bookmarks, tags, search, the vault) to find a chat again, not a filing system.
- **What sets it apart** from Raycast AI, the ChatGPT and Claude desktop apps, BoltAI and Apple's
  Writing Tools:
  - Paste back is the product, not an extra.
  - Any model you already pay for: API keys, your Claude plan through Claude Code, your ChatGPT
    plan through Codex, local models (Ollama, LM Studio) and Apple Intelligence on your Mac. Cheap
    models for quick questions, better ones when it matters.
  - You can see what it does: the exact request, what it cost, and what the cache saved.
  - A way into the bigger tools: start a question here, then let a coding agent take it on.
  - Free and open source, where most of the others are paid or tied to one provider.
- **Checking a feature against this:** does it make the quick loop faster or smarter, or pass
  bigger work to something better at it? If neither, it should be cheap and stay out of the way,
  or wait. One pitch to test it with: a fast, open, keyboard-first way into every model and coding
  agent you already pay for, which shows you what it's doing.

## Providers and models

### Providers and keys

- **API-key chat** with Anthropic, OpenAI, Gemini and OpenRouter, through the Vercel AI SDK.
- **Several keys for one provider** (8.16a): a work and a personal Anthropic key, two OpenRouter
  keys with their own budgets, a free and a paid Gemini key. Liam's choices, all as recommended:
  - **Each extra key is a provider of its own,** "Anthropic · Work" with an ID like
    `anthropic~work`, made from its provider's definition (`shared/accounts.ts`, the registry's
    `all`). So its model list, refused models, the models you chose (OpenRouter), usage, spending
    and prompt cache are its own without anything else knowing about keys. The first key keeps
    the provider's ID, so chats from before stay on it. Code that means "any Anthropic key" (the
    default model, how Claude caches, models.dev's prices) asks `providerKind`, never the ID.
  - **Adding one:** Settings → Add key lists every provider with a key form, ones you have a key
    for too. Picking one you have a key for asks for a name ("Name, like Work"), which it needs
    before Test & save. The ID is made from the name when it's added and never changes; renaming
    changes only the label. A key already saved under the provider says "That key is saved
    already, as Anthropic", and a name taken says so. Each key's row has ⋯ with Rename (Name this
    key… on a first key, which reads plain "Anthropic" until named) and Spending limit for this
    key…, then Remove. Without a name, a key still replaces the first, as before.
  - **Pickers:** each key is a provider in the provider picker and ⌘K, right after its provider's
    first key, and ⌘K's model search names it. No header chip: the composer's picker already
    says "Anthropic · Work". A reply from another key of the same provider says so in its notes
    ("Sonnet 5 on Anthropic · Work"), where the model's name alone would say nothing new, and
    Chat info has an Account line for a chat on a key.
  - **Spending:** the overall limit stays, and each key can have a limit of its own beside it,
    under its row, counting only its calls. Its warning names the key ("Anthropic · Work has
    passed its $10.00 limit this month: $10.40 so far"), and says Settings → Providers changes
    it. It never blocks a call. Usage has an Account table, a row a key (and a row for each
    provider without one), and the Model table names the key once a provider has two.
  - **Removing a key leaves its chats on it.** The picker says "Anthropic · Work (removed)" and
    sending says "The Anthropic · Work key was removed. Switch model to carry on with another
    key." with Switch model, which lists the other keys' models, the same model on the same
    provider first (the model picker offers "Switch to another key…"). Nothing moves by itself,
    since that would move the bill. The name is kept, marked removed, so old usage still says
    whose it was, and adding a key with that name gets the ID back, and the chats with it.
  - **No falling over to another key** when one fails or hits a limit: that bills an account you
    didn't choose.
  - **Audio** is transcribed with the chat's own key when its provider transcribes (OpenAI), else
    the first that can; a new chat's goes by your default model. Titles and summaries already
    stay on the chat's key (`pickSmallModel` keeps to its provider).
  - **Copy diagnostics leaves the names out,** since you wrote them: an extra key is "Anthropic,
    another key".
  - Each key's name, removed mark and limit are in settings.json (`accounts`), and the key itself
    in keys.json under its ID. Main tells the window when they change, as it does any setting.
- **A second Claude Code login** (8.16b): a work and a personal Claude plan. Claude Code keeps one
  login per config folder (`CLAUDE_CONFIG_DIR`), so each extra login is a config folder of its
  own, and a provider of its own the way a second key is: "Claude Code · Work", ID
  `claude-code~work`. Liam's choices, all as recommended:
  - **Its instructions are its own** (14.3). Since Claude Code 2.1.347, a login in its own config
    folder doesn't load `~/.claude/CLAUDE.md` or `~/.claude/rules`, so Add login says to put
    `@~/.claude/CLAUDE.md`, and a line like it for each rules file, in the login's own CLAUDE.md
    (`~/.claude-work/CLAUDE.md`).
  - **pockagent runs the sign-in.** Under the Claude Code row, Add login asks for a name, then
    runs `claude auth login --claudeai` for the login's folder. Your browser opens to sign in to
    Claude, and it connects once Claude Code says you have. While it waits, the row offers the
    sign-in page (for when the browser didn't open) and Stop. After ten minutes it gives up, and
    says so. A small "Use a folder you've signed
    in to already…" takes an existing config folder instead. pockagent never sees the login:
    Claude Code keeps it in the keychain, under a name made from the folder.
  - **The folder is `~/.claude-<name>`,** like `~/.claude-work`, so
    `CLAUDE_CONFIG_DIR=~/.claude-work claude` uses the same account in Terminal. A folder that's
    signed in already just connects, with no browser.
  - **Each row says who it's signed in as:** "Signed in as liam@work.com · Max plan", the first
    login's too, and an extra login's folder under it. Another login on an account you have
    already is refused ("That's the account Claude Code is signed in to already, …"), as is a
    folder another login uses. ⋯ has Rename (Name this login… on the first); there's no
    spending limit, since a plan isn't billed per token.
  - **Remove forgets it, and it stays signed in.** As with a key: its chats stay, say "The Claude
    Code · Work login was removed" with Switch model, and adding a login with that name finds the
    folder again, still signed in. The folder is kept in `accounts`. pockagent doesn't sign out
    or delete it, so Terminal keeps working.
  - Another login runs the same `claude` the first one found. Copy diagnostics says only "Claude
    Code, another login".
- **SpaceXSI, formerly xAI** (12.9, Liam's choices, all as recommended). Grok with your own key
  from console.x.ai.
  - **Its name** (Liam, 23 December 2026: "lets go with SpaceXSI"). Shipped as "xAI" with xAI's
    mark; the company became SpaceXAI in July and SpaceX Super Intelligence in October 2026, and
    OpenRouter and models.dev call it "SpaceXSI", so pockagent does too, with the symbol from its
    brand files (black or white, as they come). Its key note says "formerly xAI", and ⌘K's
    Provider page finds it by the old name (`formerly`). Requests go to `api.grok.com`, where its
    docs moved; the id `xai`, `xai-` keys and `grok-` model ids stay, so nothing needs setting up
    again.
  - **Through `@ai-sdk/xai`**, on the Responses API. It was pinned to 5.0.37 until 14.2 raised the
    whole AI SDK together, as Google's provider was to 4.0.110: later releases needed a newer
    `@ai-sdk/provider` than the rest.
  - **Its list** keeps the Grok chat models (no Imagine images or video, no voice), newest first.
    Prices, limits and the dearer rate past 200K tokens come from models.dev (7.23).
  - **Thinking:** Grok 4.5 takes Low to High and 4.6 and later up to Extra high; none of them can
    stop, so they offer no Off, and the picker leaves Extra high out as for every provider. Grok 4
    and the fixed reasoning models offer only Default (`xaiThinking`, copied from the AI SDK's table
    in 5.0.37; 5.0.69 exports one, `xaiModelCapabilities`, which gives Grok 4.5 Extra high too). What a key provider's list says about a model now wins over
    models.dev, as a CLI's already did: before, models.dev's capabilities replaced the list's
    whole, and Grok's levels were lost (`keyedModels`).
  - **Names** drop the date: "grok-4.20-0309-non-reasoning" is "Grok 4.20 Non-Reasoning".
  - **The prompt cache** is automatic but per server: each chat's id goes as `prompt_cache_key`
    (`sameHost`, as OpenRouter's `session_id`), so its turns reach the server holding its cache.
  - **The Web toggle** uses xAI's own web search, $5 per 1,000 calls. X search (posts and
    profiles, billed per item returned) waits for a request.
  - **PDFs go as their text:** xAI takes a PDF only through its Files API or a URL.
  - **Side jobs** (titles, summaries) use xAI's `fast` models, else one that doesn't think
    (`non-reasoning`): both are now small-model names. Liam's key lists no fast model.
  - **The paid check** (2026-12-15, Liam's key, a read-only copy of `keys.json`): every level
    answered; Grok sends its thinking as text unasked (the reasoning part showed); Off still
    thought (219 tokens), as the table says; a long first message's second turn read 8,448 of
    8,661 input tokens from the cache; a web search ran twice and gave nine sources; and it named
    the mascot's cap red from the picture. Under $0.10.
  - **Add key** offers six providers now, too many to name side by side in the small window: past
    four, the others show only their logo (`Segmented`'s `compact`), with their name as the
    tooltip and for VoiceOver. "an xAI key": `withArticle` reads an initial x as "ex" (kept for
    any name like it; "a SpaceXSI key" needs nothing).
- **Gemini and OpenRouter** (6.12), tried with real keys in 7.8 (2026-12-09): a Gemini free-tier
  key and OpenRouter's `:free` models, so it cost nothing apart from six stray titles (below).
  Text, an image, a PDF, every thinking level, a reply shape, Count exactly and a bad key, on
  Gemini 3.5 Flash and Flash-Lite, and on OpenRouter's Muse Ember, Nemotron and Gemma. Liam's
  choices are marked.
  - **Gemini** uses a Google AI Studio key (`@ai-sdk/google`). Its list keeps chat models once each
    (no embedding, image, video, speech or live models, no dated snapshots or `-latest` aliases,
    no variants for one job like `-customtools`, and no `-preview` once its release is listed),
    newest version first. 7.8 found Nano Banana (images), Omni (video) and Transcribe there under
    names the old filter missed. Prices and limits come from models.dev, or the list's own limits
    for a model it doesn't know yet. The key form and its Settings row say that on the free tier
    Google may use your prompts and replies to improve its products, and a billed key isn't used
    that way. Count exactly works for it (`:countTokens`): 81 counted against 79 sent.
  - **Gemini's thinking** goes as `thinkingLevel` on Gemini 3 and later: Off is sent as Minimal
    (they can't stop), and Max as High. Its thinking isn't shown, since it's only sent when asked
    (`includeThoughts`): 7.18 covers that, with OpenAI's and Anthropic's.
  - **Gemini's free tier** says its limits in the words OpenAI uses for no credit ("exceeded your
    current quota"). A `free_tier` limit of 0 is a model the free tier doesn't include, and says
    so; any other is a limit to wait out (`core/ai/errors.ts`).
  - **A model your key can't use is hidden** once the provider says so (Liam's choice): Gemini
    lists its 2.5 models though they're "no longer available to new users", and models its free
    tier doesn't include. The first call fails with the reason; from then on the pickers and side
    jobs leave it out, until you add the key again or remove it (`AppState.refusedModels`,
    `keyCantUse`). The free-tier message says so, since its other advice, turning on billing,
    doesn't bring the model back by itself (checkpoint review). OpenRouter's "No endpoints found"
    isn't one: that's about the request.
  - **OpenRouter** uses its own AI SDK provider (`@openrouter/ai-sdk-provider`), which knows its
    thinking setting and returns what each call cost. Its own model list gives prices, windows and
    capabilities. A key is tested with `/key`, since the model list is public. The pickers list
    a short list: each big maker's newest flagship and cheap model (Claude Sonnet and Haiku, GPT
    Astra and Luna or mini, Gemini Argon or Pro and Flash, DeepSeek, Qwen, Llama, Mistral Medium
    or Large), without `:free` and other variants. 7.8 updated the names for GPT-6 and Gemini 4,
    which had put a `-customtools` variant and a year-old mini on it. Settings → OpenRouter →
    Choose models has every chat model, with search, to tick more or untick them; Reset goes back
    to the short list (`settings.shownModels`). What a call cost is what OpenRouter says it billed
    (`TokenUsage.billed`), not the list price: $0 for `:free`. The inspector keeps it too, since
    7.9 (it priced OpenRouter's calls itself before, and a 1-hour cache write at the 5-minute rate).
  - **A chat on a model you've unticked still knows it** (7.24, Liam's choices). The window looked
    a model up (its name, price, whether it sees images, its limits) in the pickers' lists, so a
    chat on an OpenRouter model you'd since unticked showed its ID, and the cold-chat note gave no
    cost. Now the window also gets every model main knows (`api.providers.models()`, the whole
    OpenRouter list, about 400 models, reloaded when providers change) as the store's `models`,
    and every lookup by a model's ref reads that; the pickers still list `providers`' models. That
    chat's model picker puts its model first, ticked, with "Not in your list", so you can see what
    it's on and switch away; other chats and new ones don't list it.
    - **Whether a persona's, saved prompt's or ⌃⌥Q's model is still there** reads `models` too
      (`availableModel`, final review). One you'd unticked was "isn't available" and left out,
      though a chat on it ran fine.
    - **`models` is reloaded on every settings change too,** since local-only mode changes it.
      Measured at the final review: 454 models are 257 KB and copy in under a millisecond, so that
      costs nothing you'd notice.
  - **OpenRouter's thinking levels** come from its list (`reasoning.supported_efforts`), so a model
    offers only the levels it takes, Max included where it has it, and no Off for one that has to
    think (158 of its 376 thinking models). Before 7.8 every model was offered Off, and Max went
    as Extra high.
  - **A reply shape on OpenRouter only goes to hosts that take a schema**
    (`provider.require_parameters`, Liam's choice): fewer hosts, but the shape holds. A model
    whose list doesn't name `structured_outputs` is asked in words, as before, with no schema.
  - **Side jobs only use models you can see** (7.8). Titles, summaries, recaps and image
    descriptions pick a small model from what the pickers list (`listedModels`), not all of
    OpenRouter's hundreds: trying it sent six titles to Upstage's Solar Mini, a maker never picked
    ($0.0000083). With only `:free` models listed, they use the chat's own model. A model that has
    to think gets 1,024 more tokens for a title (`roomFor`), since its thinking counts towards the
    30 a title has: 28 went on thinking, and no title was written.
- **Local models** (6.13): Ollama and LM Studio, apps that run open models on your Mac, free and
  private. Tried against the real apps in 7.10 (Ollama 0.40.21, LM Studio 0.4.30, small Qwen 3,
  Gemma 3 and SmolLM2 models): chats, thinking Off and on, an image, a chat four times its
  window, and Start after quitting each.
  - A third sign-in type, `local` (`LocalProvider` in `definition.ts`): no key, just an address.
    Connect looks for the app at its usual one (Ollama `http://localhost:11434`, LM Studio
    `http://localhost:1234`), which the field beside it can change, for another port or a machine
    on your network. Settings → the app's Address changes it later.
  - **When it isn't running**, it stays connected and its models stay in the pickers. A reply says
    "Ollama isn't running. Open it, then try again." with Start beside Retry. Start opens the app
    in the background (`open -g -a`) and waits up to 10 seconds for it to answer. Settings says
    "Not running", with Start. LM Studio's message adds that its server has to be on. Its Start
    runs `lms server start` first (`~/.lmstudio/bin`, installed with it): that turns the server on
    whether or not the app is open, which opening the app doesn't.
  - **The window.** Ollama runs a model with a small window unless asked (4K on many installs) and
    quietly drops the start of a longer prompt. pockagent asks for the model's own window (from
    `/api/show`), up to 32K (`num_ctx`), and treats that as its limit, so compaction and the bar
    work. A quarter of it, up to 8K, is kept for the reply, and Ollama is asked to stop there
    (`num_predict`): unasked, it never stops a small model that repeats itself, but drops the
    start of the window and writes on.
  - **LM Studio's window** (7.11). LM Studio picks the window when it loads a model, and its
    OpenAI-style API can't ask for one: a model it loads on demand gets its default (8K, 4K before
    0.4). So before each request pockagent loads a model that isn't loaded itself, through LM
    Studio's own API (`/api/v1/models/load`), with the same window as Ollama's: the model's own,
    up to 32K (`lm-studio-loads.ts`). A model that's loaded already, by you or another app, is
    used with the window it has, which is then the limit. A model LM Studio can't load (not
    enough memory) fails the reply with LM Studio's reason. On an LM Studio before 0.4, which has
    no such API, it loads on demand as before, and the limit is 4K.
  - **Unloading what pockagent loaded**, as LM Studio does with its own on-demand loads (Liam's
    choice): one at a time, so loading another unloads the last once no reply is using it, and
    unloaded after an hour unused. LM Studio's load takes no time limit, so pockagent times the
    hour itself, and unloads its model when you quit pockagent (quitting waits up to 2 seconds for
    it, and for a load under way to finish first, which Review 2 added). A model you loaded
    yourself is never unloaded.
  - **Labels.** Their models say "On this Mac" where others have a price, and their replies cost
    $0. A local model is the default for new chats only when nothing else is connected. Their
    chats' size is always estimated: Ollama's input count can leave out what it kept from the
    last request.
  - **Thinking.** Both take thinking only on or off, so their thinking models offer Off and
    Medium (on), and their thinking shows like any other model's. Default leaves a thinking model
    thinking: Ollama's AI SDK provider would send `think: false`. LM Studio says which models think
    in its own model list (`/api/v1/models`, from 0.4), and Off is `reasoning_effort: none`.
  - Ollama's own API (through `ollama-ai-provider-v2`), since its OpenAI-style one can't set the
    window; images go to it as base64, since the provider fails on them as bytes. LM Studio
    through `@ai-sdk/openai-compatible`, pointed at its server: `@ai-sdk/openai` drops the
    `reasoning_content` its thinking comes in.
  - Embedding models are left out. Pulling or loading models happens in the apps, not here.
- **Apple Intelligence** (6.21, then 7.13), the on-device model, through pockagent's Swift helper
  and Apple's Foundation Models framework (`native/helper`, `core/ai/harness/helper/`,
  `providers/apple.ts`). 6.21 went through a shortcut you made in Shortcuts. Before trying it, 7.13
  found the framework answers straight away on this Mac, and Liam chose the helper and dropping the
  shortcut (7.12 dropped with it): nothing to set up, and 7.7 needs a Swift helper anyway.
  - Connect asks the helper whether Apple Intelligence can answer (`status`). If not, it says why:
    off (with where to turn it on), a Mac that can't run it, or its model still downloading.
  - On-device only, not Private Cloud Compute. One model, "Apple Intelligence", in the pickers
    like any other, labelled "On this Mac", $0. Its window is what the framework says
    (`contextSize`: 8K on macOS 27.2, 4K at launch), a quarter kept for the reply. No thinking or
    tools; images from macOS 27 (9.23, below).
  - **What macOS 27 added (9.23, Liam's choices):** this Mac's model is "AFM 3 Core Advanced", which
    sees images, holds to a schema and can call tools; Private Cloud Compute
    (`PrivateCloudComputeLanguageModel`: 32K, reasons, sees, calls tools, free within Apple's
    quota) answers "available".
    - **Images go to the on-device model** where the framework says it sees (`status` says
      `images`): each of your turns' images, base64, go before its text, in the transcript and
      the prompt. An image costs it about 150 tokens whatever its size (a 64-pixel icon and a
      3000×3000 photo both measured that), so the model's limits say `imageTokens: 160` and
      `buildContext` notes it on each image for the estimate (`IMAGE_TOKENS`, 1,600, would be a
      fifth of its window).
    - **No tools for it:** about 1,100 tokens of definitions on every request is too much of 8K.
      Liam's answer was tools for Private Cloud Compute only.
    - **Private Cloud Compute isn't offered:** it needs the managed entitlement
      `com.apple.developer.private-cloud-compute`, which Apple grants on request (a form in the
      developer account, with eligibility rules). Ad hoc–signed, it fails with `ModelManagerError`
      1046; signed with Liam's Apple Development identity, the framework stops with "Missing
      entitlement". Liam's answers for when it comes: a second Apple model in the picker that says it
      runs on Apple's servers, off in local-only mode, pockagent's tools, and reasoning from the
      chat's thinking level (light, moderate, deep).
    - **How tools would work:** the framework runs a tool inside its session (a Swift `Tool`'s
      `call`), where pockagent's loop runs tools itself, asking first. Proven on-device: a tool
      whose `call` throws stops the session with the call in hand; the next step starts a new
      session whose transcript ends with the call and its output (`.toolCalls`, `.toolOutput`),
      prompted to go on. The executor API (`LanguageModelExecutorGenerationChannel`) looked like
      a way to get one step at a time, but its events can only be written, not read: it's for
      writing your own model backend.
  - Each reply runs the helper's `respond` with the chat as its turns, which the framework takes as
    a transcript, and streams the reply back: the first words in about a second and a half. The
    counts are the framework's own (`tokenCount`, from macOS 26.4), estimated before that. A
    reply that reaches the longest reply is marked cut off, since the framework doesn't say.
  - **A reply shape is held to its schema** (guided generation): the JSON Schema goes to the
    framework as a `GenerationSchema`, which reads it as it is.
  - Errors come back as pockagent's kinds: too long (which compacts and tries again), refused (its
    safety checks, a refusal, a language it doesn't support), busy. Stop ends the helper.
  - Not the default with nothing else connected, and not used for titles specially: both were
    offered and left out.
- **The Swift helper** (7.13): one small command-line program for the macOS frameworks JavaScript
  can't reach, run once per job, a request in as JSON on stdin and JSON lines out on stdout.
  `scripts/build-helper.mjs` builds it with `swiftc` into `out/helper` when its source has changed,
  as part of `pnpm dev` and `pnpm build` (about 2 seconds; it needs the Xcode command line tools).
  The packaged app carries it as a resource, outside the asar so it can run. Built for Apple
  silicon and macOS 26 only, which is what Apple Intelligence needs.
- **Claude Code (your Claude subscription):**
  - pockagent runs the `claude` CLI you've installed and signed in to, through Anthropic's Claude Agent SDK.
    It never sees or copies your Claude login, and usage counts against your plan instead of an API bill.
  - It's plain chat: tools, MCP servers, skills and settings files are all off, and it runs in an empty
    folder, unless you let it work in the chat's folder (9.12, below). It only connects when you press
    Connect, and it requires a Claude plan login (not an API key).
  - API key variables are removed from its environment, so it can't bill an API account by surprise.
  - Each run stands alone: the chat goes in the message as a transcript, so regenerate and edit
    work as usual. Each reply has a short startup delay (about 1.5 seconds to the first words).
  - The transcript only grows at the end, a block per turn, so each run reads the chat so far from
    Claude Code's cache (6.19). It used to end in a closing `</history>` and then your message, so
    each run started differently from the last and wrote the whole chat to the cache again.
  - The system prompt always ends with the same note, "Continue it naturally and reply to the last
    <user> turn", on one-off calls too, so a change there would miss every chat's cache. Tried on
    Haiku 5.5 against a neutral "Reply to the last <user> turn" (6.40, 20 runs): titles, summaries,
    recaps, image descriptions and a reply shape's JSON did their job under both, even for a chat
    that asks for a poem or ends on an open request. So it stays.
  - Chat runs set `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, which stops a small Haiku call the
    CLI makes of its own each run (about 1,200 tokens on your plan). Listing models doesn't, since
    it also stops the CLI fetching its newest model list.
  - We use your installed `claude`, not the copy bundled with the SDK (about 300 MB), which is left out of
    the app.
  - **For personal use.** Anthropic allows you to sign in to the unmodified `claude` with your own
    plan, and says third-party developers mustn't offer Claude.ai login in their apps or route
    requests through plan credentials for their users. Checked 18 December 2026
    ([PROVIDER-TERMS.md](PROVIDER-TERMS.md#claude-code-your-claude-plan)): fine for Liam's own use;
    ask Anthropic before a public release ships it. Never sign in to Claude ourselves, read Claude
    Code's credentials, or call the API with its token.
- **Codex (your ChatGPT subscription)** works the same way through `codex app-server` (9.13), and
  both can work in a chat's folder with their own tools (9.12): Chatting, Harnesses.
- **Providers are data.** Each one is a definition file (`core/ai/models/providers/`) with its sign-in type:
  API key or command-line app. Nothing else in the app checks which provider it's talking to.
- **A Mock API provider in dev builds** too (8.16a): Mock's replies behind an API key, priced like
  Sonnet, so several keys, each key's usage and its limit can be tried for free. Any key works
  but "bad".
- **A Mock provider in dev builds** (`pnpm dev`, never a packaged app) for trying the app for free. Connect
  it in Settings. The first word of your message picks what happens: `slow`, `long`, `tables`, `links`, `maths`, `huge`, `code`, `mermaid`, `html`, `images`, `think`, `think-slow` (6 s before anything, then a slow thought, 12.13), `think-hidden` (2 s of thinking it doesn't show, as OpenAI's, Review 3), `cut-off`,
  `cut-off-drop`, `drop`, `flaky`, `401`, `429`, `529`, `too-long` or `no-credit`. Anything else gets a reply that lists them. Errors copy
  Anthropic's status codes, headers and bodies, so error handling can be tried before it meets the real thing.
  It uses the command-line sign-in shape because that's a Connect button with nothing to paste.

### Picking a model and how it answers

- **Provider and model pickers:** two dropdowns in the composer, next to the attach button, as
  `Provider / Model`. They used to sit in the header, which squeezed the chat title in the small window.
  A reply only names its model when that differs from the chat's current one. Provider lists what
  you've connected (plus "Add …" for the rest); Model lists that provider's models first.
  - Switching provider picks the model you last used with it, then your default, then its best model. It
    never switches you onto a Very expensive (Pro-tier) model; you have to pick those yourself.
  - ⌘K has "Provider: …" and "Model: …" entries that open searchable lists. Backspace goes back.
    ⇧⌘M opens the composer's model menu, on the model in use so ↑ and ↓ go from there, or ⌘K's
    Model list where no composer shows. Pressed again in the menu, it closes it. It was ⌘M, which
    is Minimize in most Mac apps, and opened ⌘K's list (Liam, 21 December 2026). ⌘K's Model list
    has every connected provider's models, the chat's first; the composer's menu has the chat's
    provider's, with the others a click away under them.
  - **Previous model (⌃⌘M)** switches the chat back to the model it had before its current one,
    and a toast names it, so two models are a key apart, the way ⌃Tab is for chats. Each chat
    remembers its own, saved with it, so it works after a restart; the store notes the model a
    chat leaves whenever its model changes (the picker, a persona, a saved prompt, Undo). A new
    chat remembers it in memory and keeps it once sent. It's in ⌘K as "Previous model: Haiku 5.5"
    while the provider is connected and still has that model.
  - **Starred models (⌥⌘1 to ⌥⌘9)** for moving between more than two (Liam, 21 December 2026; numbered
    rows in ⌘K were the other idea, but their numbers move as the list does). A star on each row
    of the model menu and ⌘K's model list, hollow only on the row you point at or highlight, so
    the lists stay quiet; filled, with its keys beside it, once starred. ⌘↩ on a model in ⌘K has
    Star and Unstar, for the keyboard. Numbers go in the order you star (Settings' `starredModels`,
    nine at most); unstarring moves the ones after it up. ⌥⌘n switches the chat to that model,
    from any provider and in your list or not, with a toast, as ⌃⌘M does ("Already on …" when it
    is). One whose key or app isn't connected says so, with an Unstar button: its row is gone from
    the pickers, so that's where it can go. ⌘K's Clear starred models starts again. The star
    button stays out of VoiceOver's way inside a menu item; the row reads ", starred, ⌥⌘1".
    Settings, its search and the cheat sheet show the nine keys as one row, as ⌘1 to ⌘9.
    "Make it the default" in ⌘K's actions took a badge in place of its star.
  - Typing two letters or more in ⌘K also lists matching models from every connected provider, up to
    five, named with their provider when more than one is connected. Picking one switches the
    chat's provider and model together. Mixed in with chats and commands, a model has to match on
    words (at a word's start, inside one, or with a typo), not letters picked out of its name and
    ID: "liam" found Mistral Large 4 and Llama 4 Maverick through `mistralai/mistral-large`
    (`matchesWords` in `shared/fuzzy.ts`; Liam's list, 18 December). `#` still lists them all.
  - **A model's row in ⌘K** is its provider's logo, its name, the globe and wrench, its price tier
    and the provider, on one line where the preview beside the list (the expanded window) shows
    its description; the small window keeps the description under the name.
- **Each chat has a thinking level** (6.1): a row of levels at the foot of the model menu (since
  Liam's one picker, 26 December; a lightbulb button of its own before), and a ⌘K page
  ("Thinking: …", or Choose thinking level…). It offers Default, Off, Low, Medium, High and Max,
  each with a line on what it's for; Minimal and Extra high are left out, since they barely differ
  from their neighbours. Either shows in the list when it's the level sent (a chat at Minimal from
  another model), and Extra high when it's the model's highest, in Max's place: stepping down from
  it mustn't leave no way back (`thinkingLevels`). The AI SDK's `reasoning` option turns the level
  into each provider's own setting (`shared/reasoning.ts`, `docs/concepts/reasoning.md`).
  - It only shows for a model the catalogue says can think. A chat keeps its level while it uses
    a model that can't, which is sent no level, and the level applies again on switching back.
  - Max shows for every model that thinks, since we can't tell reliably which take it. A model
    without it gets the nearest level below (the SDK steps it down). The level actually sent is
    read back from the request body and saved with the reply: when it isn't what you asked, the
    reply's notes say "Thinking: High", and hovering says Max was asked. The notes also name a
    reply's level when the chat has since changed it, as they do a model. The inspector has a
    Thinking line ("Max, sent as High", or the token budget older Anthropic models get).
  - Claude Code takes the level as `effort`. Its model list says which levels each model takes,
    so the picker offers only those. Off (6.39) goes as the Agent SDK's `thinking` option
    (`--thinking=disabled`), offered only for models whose list entry says `supportsThinkingOff`
    (Haiku 4.5, Sonnet 4.6 and 5, Opus 4.6 to 5). The 5.5 and Fable models go on thinking
    whatever they're sent, so they have no Off. Haiku 4.5 has no effort but thinks unless turned
    off, so its picker offers Default and Off. A model with neither counts as not thinking. A
    level it lacks goes to the nearest one below before it's sent, never down to Off. The level
    saved as sent is the one Claude Code says it applied (`getSettings`), so a reply shows
    "Thinking: Low" when the CLI lowered High for a limit (6.27).
  - A Claude Code reply shows its thinking (7.14), as an API key's does: chat replies ask for
    `thinking: { type: 'adaptive', display: 'summarized' }`, since the CLI otherwise sends the
    thinking empty. The 5.x models send a short summary, the 4.x ones their full thinking. The
    summary holds the first words back while it's written (0.7 s on Haiku 5.5, only when it
    thinks), so the thought says "Thinking…" from the moment thinking starts, for every provider.
    Asked whether to make it a setting, Liam chose always on. Titles, summaries and recaps don't
    ask, since nothing shows their thinking. A thought that never said anything isn't saved.
  - **Every provider's chat replies ask for the thinking too** (7.18, the same rule, Liam's
    choices), at every level, Default included, where the model thinks
    (`ProviderDefinition.showThinking`, `core/ai/show-thinking.ts`). Before, the AI SDK asked only
    at a level, and Gemini never. Anthropic: at Default, a Claude 5 model (Sonnet 5, Opus 5,
    Haiku 5.5 and later, `thinksByDefault`) gets
    `thinking: { type: 'adaptive', display: 'summarized' }` with no effort, the thinking it does
    anyway, shown; Haiku 5.5 had sent its thought empty. Older models, Opus 4.7 and 4.8 included, think only when asked, so they get
    nothing: Default stays what the model does on its own. OpenAI: `reasoningSummary: 'detailed'`,
    what the SDK sends at a level (Liam's pick over auto and concise). Gemini:
    `thinkingConfig.includeThoughts`. OpenRouter (checked, and empty for Claude at Default): its
    Claude gets `reasoning: { enabled: true }` at Default, which leaves the effort to Claude, and
    OpenRouter then asks for the summary itself; its other models already send what they have.
    Not at Off. Tried on 2026-12-09 for $0.0021: Claude and OpenRouter's Claude now show a
    thought at Default every time. OpenAI's and Gemini's summaries are best effort: gpt-6-luna
    wrote one at Default in 1 run of 3 (the one that thought longest) and at Low and Medium each
    time, and Gemini 3.5 Flash in 1 of 2 at Default and 0 of 2 at Low, with the same request.
    Only Haiku 5.5, Sonnet 5.5 and Haiku 4.5 were tried on Anthropic. 7.18 first drew the line at
    Opus 4.7, from the AI SDK's `display` (`omitted` by default from Opus 4.7), and so turned
    thinking on at Default for Opus 4.7 and 4.8, which don't think unless asked. The checkpoint
    review after 7.18 moved it to the Claude 5 models, from Anthropic's docs: hiding the thought
    and thinking without being asked are two different defaults.
  - New chats start from Settings → Chat → Thinking (`newChatThinking`), Default unless you change
    it. Quick answers start there too. Picking a level in a new chat before its first message
    keeps it for that chat, as the model does.
  - Saved prompts don't set a level; personas (6.2) will.
  - Mock thinks for a moment at any level above Off ("Thinking at high effort…") and tops out at
    High, to show a level being stepped down.
- **Personas** (6.2): a system prompt saved with the model and thinking level it suits, in
  Settings → Personas (name, system prompt, and a model and level that can each be left as the
  chat's). `shared/personas.ts`, `docs/concepts/prompts.md`.
  - Picking one (⌘K → "Persona: …", or the composer button) copies its system prompt, and its
    model and level when it sets them, into the chat. A toast says what changed, with Undo. A model
    whose provider isn't connected is skipped, with a toast, as a saved prompt's is.
  - The chat remembers the persona for its name, shown as a button before the model's,
    only when the chat has one; its list starts with None. Editing a persona later leaves chats
    that used it alone. Setting the chat's system prompt yourself takes the persona's name off
    (the dialog's Save with the text unchanged doesn't), and so does a saved prompt with its own.
    Changing the model or level keeps it. A deleted persona's chats keep its settings and lose
    its name.
  - None takes the persona off and goes back to your custom instructions, keeping the model and
    level.
  - New chats can start with one: Settings → Chat → Persona (None by default). Its model and level
    win over the default model and Settings' thinking level, and anything you pick for the new
    chat wins over it. Quick answers and acting on selected text start with it too.
  - **A persona per app** (10.2, Liam's answers, all as recommended): a persona can be for apps
    (Settings → Personas → Apps, picked from the apps on this Mac, which Spotlight lists), and a
    new chat started from one of them starts with it in place of Settings' persona: new chats,
    quick answers and acting on selected text (`personaForApp` in `newChatStart`). An app is one
    persona's at most: giving it to another takes it from the first (`updatePersona`). The chat's
    persona button shows it, so None or another is one pick away; open chats aren't changed. The
    came-from chip (10.1) had a persona menu too, until the chip went (Liam, 18 December 2026).
    Which app it is goes to the UI whenever the window opens, even with Settings → General → App
    you came from off, which only stops reading the app's tab or files and ⌘K offering them.
- **Memory across chats** (6.4): short facts kept in Settings → Memory and sent with every chat.
  `shared/memory.ts`, `docs/concepts/memory.md`.
  - You add them: Settings → Memory and ⌘K → Remember…; Remember on a message, which opens its
    text to trim; or a message starting "remember …", which keeps the rest (capitalised) and is
    still sent as written, with a toast and Undo. A question ("remember when…?") isn't one. The
    model never adds facts itself.
  - In the system prompt after the chat's instructions and before pins, as a `<memory>` list
    under one line saying what it is (`memory.md`, `memoryText` in
    `core/ai/context/build-context.ts`).
  - Every chat uses it, quick answers too, unless you leave it out for one (⌘K or Chat info:
    "Leave memory out of this chat", `chats.uses_memory`). Chat info has a Memory row: how many
    facts and roughly what they add, or "Off for this chat".
  - Settings → Memory edits each fact in place, deletes it, and says roughly what they add to
    every request. No chip in the composer.
- **Pinned context** (6.3): a typed note, or a copy of a message's text (yours or a reply), pinned
  to a chat and sent with every request. Files and images can't be pinned.
  - It goes in the system prompt, after the chat's instructions and before a compaction summary,
    as `<pinned name="…">` blocks under one line saying what they are (`pinned.md`), so compaction
    never folds it away (`pinnedText` in `core/ai/context/build-context.ts`).
  - A strip of chips above the composer, only when something is pinned. A chip's hover gives
    roughly what it adds to every request; clicking opens it to read and edit (name and text),
    and × unpins it with Undo. Messages have "Pin to chat" under ⋯ (6.7 moved it there from
    beside Copy); ⌘K has "Pin a note…" (a chat that's been saved) and "Pinned (n)…", a page that
    opens each.
  - A pin is a copy: editing it never changes the message, and the dialog says so.
  - A message's pin is named after its first line, as plain text, up to 40 characters.
  - Pins can't be summarised away, so the strip warns when they're big (6.10): its chips turn
    amber, with "30% of Mock Mini's room" after them, from a quarter of what the model can read.
    When the system prompt with them (your instructions, memory and pins) alone is more than the
    model can read, they turn red ("Too long for Mock Mini") and Send is refused with a toast:
    unpin something or switch model. A "remember …" message still goes, since it sends nothing.
    Main measures pins with the chat's size (`ContextSize.pins`), again whenever a pin or your
    memory changes (`pinsLevel` in `shared/capabilities.ts`).
- **Side by side** (6.9): a second model answers each message too, until you turn it off.
  - Turned on from the model menu's "Side by side with…" or ⌘K, which adds "+ Mock Mini ×" after
    the model in the composer, per chat for the session. × turns it off.
  - Both replies are written in one run (Stop stops both) as two replies to your message, each
    naming the other (`messages.compared_with`). The chat's model's starts first and the other
    once it's saved, a moment later, so a summary the first writes goes to both and the first is
    always the older version. Only the chat's model's reply may summarise older messages, so the
    two never compact at once. The chat's model's is on the branch, so a request only ever sees
    it; the list for the screen puts the other one beside it. A failure outside the model call
    (the database, say) fails only its own reply; the other finishes.
  - Shown as two columns in the expanded window, and as tabs with each model's name in the small
    one, with a dot on one still writing. Each has Keep.
  - Keep carries on from that reply; the other stays a version of it (‹ ›). Sending again without
    keeping keeps the one on the branch. Regenerating either (R, ⌘K's Rerun with model) settles
    the pair first. Forking from one copies it alone, and the inspector can replay or keep either.
  - Editing your message above an unsettled pair leaves the pair as it is. Flipping back to it
    shows the pair again, with the chat's model's reply on the branch. ⌘K's Previous and Next
    branch skip a pair: its two are columns, not versions to flip.
- **Fork and Move to a new chat** (6.7).
  - Fork from here (a message's ⋯, or ⌘K for the selected message, else the last) makes a new
    chat with the messages on screen up to and including that one, their attachments, and the
    chat's model, thinking level, system prompt, persona, memory switch and pins, titled "Fork: …",
    and opens it. Their cost stays with the chat that paid for it. The old chat is untouched.
  - Move to a new chat (⌘K, Chat info) summarises the chat, starts a new one with that summary
    (shown as Summarised, as compaction's is) and the same settings and pins, opens it, and
    archives the old one, which stays searchable. It's only as a summary: not the last few turns.
    Both keep the chat's tags (11.2), and a bookmarked chat's new one takes its place among
    bookmarks.
  - Your messages and replies both keep their less used actions under ⋯: Pin to chat, Remember…
    and Fork from here.
- **Model lists** come from each provider's API and are filtered down to chat models, newest first.
  _(Default I chose; not discussed.)_ They're fetched at launch, and again when you open the window
  if they're more than 6 hours old, since the app can stay running for weeks. The same refresh
  notices if Claude Code has been signed out.
- **Default model:** Sonnet through Claude Code if it's connected, then Sonnet on an Anthropic key, then a
  full-size GPT model, then Gemini's newest Flash, then Claude Sonnet through OpenRouter (6.12).
- **Chat titles** are written automatically by the provider's cheapest small model (6.38): of its
  models named Haiku, Flash-Lite, mini, nano or Flash, the one with a price whose input and output
  add up to least, the newest on a tie (on OpenAI, gpt-5-nano rather than gpt-5.4-mini, a
  fifteenth of the price). With no prices, as on Claude Code's plan, the first by name. Never a
  `:free` variant, whose rate limits are tight. A chat on a model on this Mac (Ollama, LM Studio)
  uses its own model for titles and summaries: another one would have to load into memory beside
  it, which takes longer than the job.
- **Side jobs think as little as they can** (6.38, 6.39). Titles, summaries, recaps and image
  descriptions are sent the least the model takes (`leastThinking`): Off, which the SDK raises to
  Minimal for gpt-5-nano, or Low on a Claude Code model that can't stop. Thinking counts against
  the output cap, so a title's 30 tokens could go on thinking. A model that can't think is sent
  nothing.
- **Summaries come from the same cheap model,** always (6.7). A chat too long for it is read in
  chunks, each summary folding in the one before (`chunkMessages`), rather than sent to the chat's
  own model, which is often the provider's biggest: a thinner summary beats a surprise bill. The
  model reads the chat as a transcript, with images and files named but not sent, and your custom
  instructions left out. A single message too long for a chunk keeps its end. A summary keeps the
  goal, decisions, open questions and exact names, numbers and code, in a few sentences up to about
  400 words (`summary.md`). Compaction, Copy summary and Move to a new chat use it.
- **Rough cost labels in the model picker:** Cheap, Mid, Pricey or Very expensive, plus a line on what
  each model is good for. Hovering shows the exact price. Prices and descriptions come from models.dev
  (no provider API returns them), refreshed daily. Labels go by output price, which dominates a chat bill.
  Claude Code models show "Your plan" instead, with descriptions from Claude Code itself.

### Context and compaction

- **Each model's context limit comes from models.dev too** (`ModelInfo.limits`: the window, what it
  reads when that's less, and the longest reply). The hover in the model picker shows it, e.g.
  "1M-token context, replies up to 128K". Claude Code's models take only their limits from it,
  looked up by the model each alias stands for, which Claude Code reports (`opus` is
  claude-opus-5-5). In dev builds, Mock
  Mini has a 4K window so it's easy to fill, and refuses a chat that no longer fits, like a real model.
- **Context size is estimated, not counted by the provider:** about four characters a token, and
  1,600 per image (`estimateTokens`). It's free, instant and works the same for every provider, and
  a warning only needs to be roughly right.
- **A model that takes a chat over is told what happened before it** (27 December 2026, a review of
  switching models; Liam agreed). See [context](concepts/context.md#switching-models-in-a-chat).
  - **Earlier tool results reach Claude Code and Codex**, written into the transcript, cut at 30,000
    characters a result, with the transcript's turn tags escaped in them.
  - **A harness's work is one line a reply**, the files it changed (less what you undid) and the
    commands it ran, not its calls: those stay in its session.
  - **A reply another model wrote says which**, by name, with a line in the system prompt that the
    note is pockagent's. Only replies by a model other than the one replying are marked, so a chat
    one model wrote gets no notes. Not quite as before, though: a chat where Claude Code or Codex
    worked gains the note on what they did, and Claude Code's calls to our tools now go back, so
    such a chat misses the cache once after the update. Undoing files changes that reply's note
    too, and the cache from there.
  - **Earlier tool calls still go to a model with no tools.** A paid check found Anthropic accepts
    them (HTTP 200), so there's nothing to turn into text there.
- **Capability checks before sending** (6.10, `shared/capabilities.ts`). What a model can't take
  is caught before the request goes, rather than from the provider's error after.
  - **An image to a model that can't see** goes as a line in its place, `[photo.png: an image this
model can't see]`, and so does every earlier image in the chat, so switching to such a model
    doesn't break a chat that had one (a provider refuses the whole request for one image). Only a
    model known to take no images counts, from models.dev or the provider's own list (OpenRouter,
    Ollama, LM Studio, Apple Intelligence): unknown means it can. The composer's image chip
    is dimmed with a warning badge, which opens the model list. In dev, Mock Mini can't see, and
    refuses an image that reaches it anyway, as a real model does.
  - **Describing an image for it** (6.29), only when you ask: "Describe for models that can't
    see" in an image's ⋯ menu, sent or in the composer, or the button beside the composer chip's
    warning. One call per image, to a small model that sees (`pickDescriber`: the small model
    beside your model for new chats, then the chat's, or that model itself if it sees, then the
    cheapest that sees of any connected provider: a small one first, then by price, never a local
    or `:free` one), its cost under the chat as an Image description. With none that sees, it
    says so in a toast.
    The description is saved with the image (`attachments.extracted_text`, as a transcript is)
    and goes as `<image name="photo.png">…</image>` in place of the line, to models that can't
    see only; those that can still get the image. The chip shows a badge, its ⋯ menu shows the
    description (What the model reads), and Describe again replaces it.
  - **A saved prompt's images are described when you add them** (6.37), in Settings → Saved
    prompts, as audio is transcribed there: the chip says "Describing…", and the description is
    saved with the prompt (`prompt_attachments.extracted_text`) and goes with each run, so a run
    on a model that can't see reads it. Usage logs it with no chat. If no model can describe it,
    it's saved without, with a toast. Images saved before this get "Describe for models that can't
    see" in their ⋯, and Describe again once described. They show the same badge as in chats.
  - **⌃⌥S's screenshot** goes to the new-chat model when the quick-answer model can't see it (or
    else the first connected model that can), for that question. The answer box shows that model
    in Model ▾ and says why under the question ("Mock Mini can't see images, so Mock answers
    this."), and Settings → Chat → Quick answers says so too. A model you pick in Model ▾ for the
    question is kept, with a warning; the list marks the ones that can't see.
  - **The model lists** (the composer's, and ⌘K's) mark a model with ⚠ when switching to it would
    be a problem for the open chat, and say why on hover: it can't see the chat's images (sent
    since the latest summary, or in the composer), or the chat is too long for it, so it'd be
    summarised. It can still be picked. Rerun ▾ and Side by side don't mark them.
  - Pins that take a big share of the window: see Pinned context.
- **A bar above the composer warns when a chat is nearly too long for its model:** from 80% of the
  room it has (the window, less room for the longest reply), with Compact and New chat. Past 100%
  it turns red and adds Switch model. Compact only shows when there's something older than your
  latest message to summarise. It's measured whenever messages are added, a reply finishes or the
  model changes. Closing it hides it for that chat until it gets worse. If the last reply already
  failed for being too long, the error box says so and the bar stays hidden.
- **Long chats are compacted, not cut off.** Before a request passes 90% of the model's room, the
  messages before your latest one are summarised, and the model is sent the summary in their
  place. Your latest message and its reply stay word for word. The summary is saved as a message
  of its own, so every later request uses it, and the next compaction folds it into a new one.
  - All messages stay on screen. The ones the model no longer sees are dimmed above a "Summarised"
    divider, which opens to show the summary and the model that wrote it. Summaries aren't in
    search: they'd only repeat what's already there.
  - The summary goes in the system prompt, after your custom instructions, rather than as a
    message, so the conversation still starts with one of yours.
  - It checks again before each step of a reply that uses tools, since their results can fill the
    model partway through: past 90% the older messages are summarised then, and the reply goes on
    (compaction review).
  - If the provider says the chat is too long anyway, it compacts and tries once more.
  - Retry on a failed reply whose tools ran compacts first, as any request does (it didn't before,
    for no reason anyone remembered).
  - If no summary can be written, that request leaves out the oldest messages instead, with a
    toast. Nothing is saved, so the next request tries to summarise again. It never leaves out
    your latest message or what follows it (a reply being continued, the reply's steps so far).
  - Claude Code or Codex carrying on its session isn't compacted first, and the bar doesn't warn:
    it's sent only your message and makes its own room. If it says its session is too long, the
    chat is compacted and a new session starts from it.
  - Leaving messages out partway through a reply says so in one toast, however many steps it
    takes.
  - **The tools' definitions count.** Every request carries them (pockagent's, MCP servers',
    skills', the knowledge folder's), and with 20 servers they can outweigh the chat (832 KB in
    the 10x win hunt). An estimate of the chat's size adds them (`toolTokens` in `chatSize`,
    `sizeBetweenSteps`), so the bar above the composer and compaction see them, and leaving out
    old messages knows they can't shrink (`dropOldest`'s `fixed`). A provider's count has them
    already, so they're added only to an estimate. MCP servers that haven't started yet aren't
    known until the first send starts them.
  - Stop works while it summarises. It leaves no summary, and a stopped reply with Regenerate, as
    Stop does anywhere else.
  - While it summarises, the last reply hides Regenerate, Continue and Retry, as it does while a
    reply streams.
- **The chat's size starts from the provider's count of the last reply,** and only what's been
  added since is estimated. The bar, the composer's counter, Chat info and compaction all use
  it. Only a reply written after the latest summary (not just below it, where Compact can leave
  an older one) and from the chat's model counts, and never Claude
  Code's: its count includes its own prompt. Its chats are estimated throughout.
- **The composer counts the next request as you type,** left of Send, from 80% of what the model
  can read: the chat's size plus an estimate of your message and attachments, against that limit
  ("113K / 136K"), amber, and red past it. Below 80% it's hidden, as noise you don't need; ⌘K →
  Chat info has the numbers any time. Drafts are never sent to be counted. A Word or PowerPoint
  file's pictures count for a model that sees, up to a file's 20, unless you turned them off
  (end-of-phase review of Phase 8: only its text counted).
- **Counting exactly is a choice in Chat info, not automatic.** It's free, but it's a network
  call, and the provider's count already arrives with every reply. Not in the inspector, as
  planned: a sent request already has the provider's count there, as tokens in. It counts by
  having the AI SDK build a reply's request and sending its body to the counting endpoint
  (`core/ai/count-tokens.ts`), so it covers exactly what a reply sends.

### Tokens, cost and the prompt cache

- **Token usage is saved on every reply,** with the model's price at the time (cache reads and
  writes included), so a reply's cost doesn't change when prices do. Prices are in USD. A reply
  that was stopped or broke off after words arrived saves an estimate, marked as one, because the
  provider charged for it but never counted it. Only the model call that broke off is estimated;
  earlier steps of the same reply keep the provider's counts. Claude Code replies save tokens and
  no price. A continued reply saves one total at today's price, unless the Continue added nothing.
  Each reply also saves its last call's input tokens (`contextTokens`), the chat's size as the
  provider counted it, which the chat's size starts from. A continued reply saves none, since
  its Continue was sent the reply's first part.
- **A long prompt is priced at its tier** (7.23): models.dev's `cost.tiers` (or the older
  `context_over_200k`) and OpenRouter's `pricing.overrides` become `ModelPrice.tiers`, and a call
  whose prompt (cache included) is past a tier's size is charged its price for every token, output
  too (`priceAt` in `shared/pricing.ts`). Claude Haiku 5.5 is five times as much past 100K; GPT-5.4
  and later, GPT-6 and Gemini 3.1 Pro twice for input and 1.5× for output past 272K or 200K. A
  cache price the tier leaves out scales with its input price. Before, a long chat on a key, where
  nothing billed comes back, ran low everywhere: the reply's cost, Usage and spending limits.
  Liam's choices:
  - **Prices say so, briefly:** "$0.1 in · $0.5 out per million tokens, 5× past 100K" (or "2× in,
    1.5× out past 272K") in the picker's tooltip and Settings' model list. A reply's cost names the
    price it was charged ("at the price past 100K: …").
  - **Chat info only, no new note:** its Total says "Past 100K: 5× the price per token" once the
    chat is there. The cold-chat note's cost already uses the chat's tier.
  - **The Cheap/Mid/Pricey label stays on the usual price,** which describes the model for an
    ordinary chat.
  - The tier goes by the call's prompt, and the usage log, which Usage and spending limits read,
    has each call on its own, so it's right. A reply can be several calls added up (the agent
    loop's steps, a Continue, a call that broke off after others finished), and their input
    together was never one prompt: it keeps the biggest one call's (`promptTokens`), and that
    decides (final review; before, a continued reply or one that broke off was judged by the sum,
    and could be priced at the tier when no call was past it). Calls on both sides of the line
    are all priced at the tier, a little high. Older replies and log entries
    saved their price without tiers and keep their cost. models.dev's cache is fetched again at
    launch for the new field.
- **Anthropic replies use the prompt cache.** Each reply's request marks a cache breakpoint at the
  end of the system prompt and of the latest message, so the next turn reads the chat so far from
  the cache. Reads cost a tenth of input or less. The cache lasts an hour by default (Settings →
  Chat → Prompt cache, or 5 minutes) (6.16): writing for an hour costs twice the input price,
  against 1.25× for 5 minutes, but a reply after a pause of 5 to 60 minutes reads the chat
  instead of writing it all again, which pays for it after one pause. Usage keeps how much was
  written for an hour (`cacheWriteHourTokens`), and `costOf` prices it at `cacheWriteHour`, or
  twice the input price. A keep-alive request was cheaper for one short pause but costs a read
  every five minutes away, so it wasn't built. Automatic caching (Anthropic placing the
  breakpoint) did no better than ours, and alone lost the system prompt's cache after an edit,
  so we kept ours (6.17). Titles, summaries and recaps get no breakpoints, since nothing reads
  them back. OpenAI caches by itself and Claude Code manages its own cache, so neither gets any;
  a provider opts in with `cacheBreakpoints`. Anthropic caches nothing under 512 to 4,096 tokens, by model, so short
  chats show no caching.
- **Claude through OpenRouter uses the prompt cache too** (7.9, Liam's choices). OpenRouter passes
  Anthropic's cache marks through, so its `anthropic/…` models get the same two breakpoints, for
  the Prompt cache setting's time. `cacheBreakpoints` can be a test of the model ID
  (`isRouterClaude`), since OpenRouter's other models cache by themselves (OpenAI, Gemini 2.5 and
  later, DeepSeek, Grok) or not at all. Not Gemini's explicit cache: OpenRouter makes it for 5
  minutes that don't extend, charges storage, and Gemini's implicit cache reads at a quarter of
  the price for nothing. Not the few Qwen models that take marks either. After a round of tools
  the chat's breakpoint goes on the last tool result rather than the tool message (checkpoint
  review): OpenRouter sends each result as a message of its own and copied the mark onto every
  one, so four tool calls in one step would have sent five breakpoints, past the four Anthropic
  allows (OpenRouter's docs say the same). Nothing calls tools yet (Phase 9), so it hadn't
  happened, and the request body was checked offline, not sent.
  - **A chat keeps to one host.** OpenRouter sends Claude to any of five hosts (Anthropic, AWS,
    Bedrock, Vertex, Azure), each with its own cache. Each OpenRouter reply sends the chat's id as
    `session_id` (`ProviderDefinition.sameHost`), so OpenRouter keeps the chat on one host from
    its first reply until it's been quiet for an hour, and still moves it if that host fails. The
    id is a random UUID, not the chat's text. It goes with every OpenRouter model, since implicit
    caches are per host too. Not `provider.order` to pin Anthropic's host: that turns sticky
    routing off and loses the other hosts. In the trial every call went to AWS, with or without
    the session, so it's insurance OpenRouter documents rather than something seen to matter.
  - **Warmth and the cold-chat note follow it as on a key** (`cachesLikeAnthropic` in
    `shared/cache-warmth.ts`): "Warm for 59 more minutes" in Chat info, and the note's cost uses
    OpenRouter's own cache prices, its 1-hour write price (`input_cache_write_1h`) included.
    OpenRouter's other models aren't followed.
  - **Tried on Haiku 5.5 with up to $1** (2026-12-09, $0.0016 spent): a 1,881-token first turn
    wrote it all for an hour at twice the input price; turns 2 and 3 read 1,881 and 1,901 back and
    cost $0.000026 each, against $0.00038 for the first. The 5-minute cache wrote at 1.25×. A new
    chat that started with the same tokens read the first chat's cache: the cache follows the
    tokens, not the chat. OpenRouter's usage says how much was read and written but not for how
    long, so usage records no `cacheWriteHourTokens` there; the cost is what it billed.
- **Coming back to a long chat says what the next message will cost** (6.20). When an Anthropic
  (on a key or, since 7.9, through OpenRouter) or OpenAI chat of 20K tokens or more has gone cold (past the Prompt cache setting's time since the
  last reply on its model, or 10 minutes for OpenAI, or compacted since, which changes the start
  of the request), a note above the composer says the next
  message writes (or reads) the chat again, with its cost cold and warm. It offers "Where I left
  off", Compact and Move to a new chat, and × hides it until the cache goes cold again. It waits
  while the chat's nearly-full warning shows, which offers Compact too, so the two bars never
  stack above the composer, and never shows for a chat too long to send as it is, since that
  message compacts first or doesn't go. Where you
  left off is the latest compaction summary, folded away, or a recap the small summary model writes
  when you ask (logged as a Recap), shown in the note and never saved or sent. The recap talks
  to you about the chat from outside it: you're "you" and the other side is "the assistant",
  never "I" (7.15). Worded only as "write to them directly", it spoke as the assistant ("I was
  about to write the script") in 29 of 36 runs on Haiku 5.5, on a key and on Claude Code alike;
  naming the two sides, in none. Claude Code isn't
  followed: your plan pays and it caches for an hour itself. Chat info has a Prompt cache row,
  "Warm for 42 more minutes" or "Cold".
- **Faster first words** (12.15, Liam's choices, all as recommended). A request needs a
  connection to the provider first (DNS, TCP and TLS), and main's `fetch` (undici) closed an idle
  one after 4 s, so most messages paid for a new one. Now (`core/ai/latency.ts`,
  [concepts/latency.md](concepts/latency.md)):
  - **Connections stay open a minute** between requests (undici's global dispatcher, set at
    launch; `undici` pinned to the version Electron's Node bundles, 7.30.1). Every provider keeps
    an idle one open longer, past 150 s (Review 3), so a request never lands on one it closed.
  - **Opening the window opens one** to the provider of the open chat's model, a new chat's, or
    the quick answer's, and typing opens it again if it has gone (`warmUp` in the store, at most
    every 10 s; main skips a host used in the last 50 s). It's a GET to the provider's
    `warmUrl` with no key and no body, so the provider sees a connection from you when you open
    the window, even if you don't ask anything. Not for local models, Claude Code or Codex, nor
    in Local only mode.
  - **Measured** with Liam's keys (about $0.025), thinking off: first words 52 to 201 ms sooner on
    an open connection (Haiku 500 → 433 ms, GPT-5.4 nano 713 → 579, Gemini Flash-Lite 580 → 528,
    Grok 916 → 715). The model's own wait is most of the rest.
  - **The inspector splits the wait:** Connecting (or Already open), Answer began (the
    provider's headers) and First words, with Record requests on.
  - **Harnesses aren't started early yet.** `pnpm harness:check` times their own start at 45 to
    170 ms against a fake API, far less than Claude Code's everyday 1.5 s, so what takes the time
    is measured first (ROADMAP, Ongoing: providers and models).
- **Every model call's usage is logged for good,** titles, summaries, replays and each step of a
  reply included, in a `usage_log` table in the chat database (`core/ai/usage-meter.ts`, middleware
  on every model). Only numbers: the chat, what the call was for, the model, its tokens and the
  price at the time. Entries outlive their chat, since what was spent stays spent. A call stopped
  after words arrived logs an estimate, as a reply does. The first run fills the log from the
  usage replies and summaries already saved, so history shows straight away.
  - **⌘K → Usage** opens the dashboard, which takes the expanded window like the inspector. It
    shows this month, the last 30 days or the last 12 months: what was spent (and what plan calls
    would have cost at API prices), tokens in and out, calls, a bar for each day (each month over
    12 months) and tables by model and by what each call was for. Bars show money when anything
    was priced, and tokens when everything was on a plan.
  - Settings shows this month's spend under Usage, with a button to the dashboard.
  - **Cost by chat** (11.5, Liam's choices, all as recommended): a Chat table after Model, in the
    same columns, for the range picked: the costliest ten first (money, or tokens when everything
    was on a plan, as the bars), then Show all. A chat's name opens it. ⌘K's "Costliest chats…"
    lists this month's the same way, for the small window, which has no room for the dashboard.
    - **Chats that are gone** have nothing to open, so each kind is one row: "Temporary chats" and
      "Deleted chats" (deleted, or erased by Keep chats). The log only had the chat's ID, which
      can't tell a temporary chat from a deleted one, so it now notes a temporary chat's calls
      (`usage_log.temporary`, set by `WithTemporaryChats`); those from before count as deleted.
      A temporary chat you kept is a chat like any other, with the calls from before you kept it.
      Archived chats open as any other.
  - **A spending limit** (6.18): one amount, per day or per month in local time, in Settings →
    Usage. Off by default. Each key can have its own beside it (8.16a, under Providers above). Only money actually charged counts: priced calls, OpenRouter's billed
    cost and transcriptions, not calls on a plan or local models. It warns once at 80% and once
    past it, each period (`SpendingWatcher`, the last warning kept in state.json; a new amount
    starts over): a toast with Open usage when the window shows, a macOS notification when it's
    hidden. Past it, what costs money waits (14.4, below). Settings says "$3.20 of $10.00 this month", amber from 80%
    and red past it, and the dashboard has a Limit stat and draws a daily limit on the daily bars
    (a monthly one on the 12 months' bars) when it's within their scale. Nothing in the chat.
    The amount field takes "10", "$10", "1,000" or "12.50"; anything else goes back to the limit
    you had rather than turning it off, and empty is none. "A day" picked before an amount is
    kept.
  - **Past a limit, what costs money waits** (14.4, planned with Liam in the Phase 14 plan:
    "at 100% background tasks and scheduled prompts stop and a send asks first"; `SpendingGate`).
    Only models whose provider charges per token (`billing: 'per-token'`); a plan or a local model
    never stops. Your overall limit stops every such model, a key's own only that key.
    - **Background tasks stop** before their next step (`beforeStep` in the agent loop), with
      "…so the task stopped here. Keep going from the chat, or raise the limit in Settings → Usage"
      in the reply; a new task, a scheduled prompt's run (its toast says why; it waits for its next
      time) or a chat the model starts makes no chat at all (`QuickChats.create`).
    - **A send asks first:** the first ↩ shows a bar above the composer ("Past your $10.00 monthly
      limit: $10.40. Background tasks and scheduled prompts wait until you keep going.") with Open
      usage and Send anyway; ↩ again is Send anyway. Side by side, the second model's limit asks
      too, or main would refuse it with no way past (Review 1). Regenerate, Rerun with model, edit
      and Continue say so in a toast with Keep going, which keeps going past the limit of the
      model the reply is for and tries again (Review 1: Rerun's model isn't the chat's, so the
      composer couldn't). The quick answer view, ⌘K's Do in the background and `pockagent chat`
      say it in a toast or an error (ROADMAP: keeping going from there too).
    - **Send anyway keeps going past it until the day or month ends** (`spendingKeptGoing` in
      state.json, per limit), tasks and scheduled prompts too, rather than asking at every send:
      the point is that nothing spends past it unseen, not to nag you. A new amount you're still
      past asks again.
    - A reply already writing finishes, since stopping it halfway would still have cost money.
  - The chat's total in the header still adds up only the replies and summaries in the chat, so
    it can be less than the dashboard: titles and replies you regenerated away aren't in it.
- **Each reply shows what it cost,** in the notes beside its buttons ("$0.017"), only while you
  hover the reply, so it stays out of the way. The chat's total is in the title's tooltip: shown
  beside the title on hover, its room squeezed the folder chip, or moved it when it appeared (Liam,
  #379); notes that say something is different
  about a reply (stopped, cut off, another model) always show. A reply on your plan shows its tokens instead
  ("12K tokens"). An estimate starts with "~". Hovering breaks it down: tokens in (read from and
  written to the cache), tokens out (thinking), and the price it was charged at. For Claude Code,
  the hover adds what it would have cost at API prices, which Claude Code reports; that never
  goes into a total. The chat's total is a few short lines: tokens in and out, how many came from
  the cache, the cost (and how many replies have no price), or what a plan would have cost at API
  prices. The why (every reply sends the whole chat again; replies regenerated away aren't counted)
  is in the concepts page, not the tooltip (Liam: "a mess and hard to read"). A reply that cost nothing
  (failed or stopped before a word) shows nothing.

### The inspector

- **The inspector shows each request's tokens in, prompt cache and tokens out** as facts above the
  tabs ("10,000 read · 1,500 written", or "None"), and the list says how much each request read
  from the cache. While recording, Anthropic replies opt in to cache diagnostics, so Prompt cache
  also says what changed since the chat's last reply ("None · The system prompt changed", "Matched
  the last request") (6.15). Only while recording: everyday requests carry no beta flag, and
  neither do a reply's later calls once you turn recording off. A replay is compared with the
  chat's last reply, but the next reply isn't compared with a replay. A reply's hover and the
  chat's total say what was read from it too. Our estimate of the same request sits beside tokens in, with how far off it was, to show where
  four characters a token holds and where it doesn't.
- **The inspector's Diff tab compares a request with the last one in the same chat** that sent the
  whole chat (a reply or Continue, not a title or summary). It lists both requests' messages lined
  up by their longest shared run: the same ones folded, new ones open, removed ones struck
  through. A divider marks how far the start matches and the last request's cache breakpoint,
  which is as far as the cache can read. It also notes a different model, changed settings and
  changed tools, since each starts the cache over. A breakpoint is ignored when comparing
  messages: it moves every turn, and the cache matches what's said. Sent marks each message that
  ends with one.
- **Replay sends a reply's request again from the inspector,** with another model, reasoning level
  or system prompt. The form starts from the request's own model, system prompt and reasoning
  level, and lists all eight levels, Minimal and Extra high too. Main rebuilds the request from the messages before the reply, since
  the record leaves attachments out, leaving out any summary saved after the request. The replay
  is recorded with its own label, opens as soon as it starts, and isn't saved to the chat unless
  you keep it.
  - "Keep as reply" (6.6), on a replay that finished, saves its reply in the chat beside the reply
    it replayed, as another version: its thinking and text, model, usage, and the level it asked
    for and was sent. The chat shows it. Not while a reply runs.
  - A replay opens on Compare: its reply beside the original's, with thinking, timings, tokens
    and cost. Only replays have that tab. Stop ends one that's still running, like Stop on a
    reply.
  - Only a reply's or a replay's request can be replayed. A Continue's was sent the reply's first
    part, which can't be rebuilt.
  - Replays are left out of the chat's own requests. Inspect on a reply still opens the reply's
    request, and the next reply's Diff still compares with the reply before it. A replay's Diff
    compares with the request it replays.
  - A replay gets cache breakpoints like a reply. On the same model and system prompt it reads
    what the reply wrote.
  - It needs Record requests on, since the inspector is the only place it shows.
- **⌘K → Chat info… is one chat's summary,** a ⌘K page like Keyboard shortcuts, ending with Count
  exactly (Anthropic and OpenAI), Open inspector and Compact chat (when it applies). It has four
  groups:
  - **Chat:** model, when it started and was last active, and how many of your messages, replies
    and summaries it has.
  - **Next request:** where the tokens of the next request would go (system prompt, your
    messages, replies, tool calls, attachments), each with its share of the estimate, and the
    total against the model's room. It splits the next request rather than what you've spent
    because every request sends the whole chat again, so what's big here is what each reply
    costs. The parts are estimates (`estimateBreakdown`). The total is the bar's size, which can
    start from the provider's count, so the two agree. Count exactly adds the provider's count
    and how far off the total was. Main works it out (`chats.info`), since it needs the
    attachments' contents.
  - **Biggest messages:** the three messages that take the most of the next request, each
    measured as that request sends it (with its attachments), and their share. Picking one closes
    ⌘K and selects it in the chat, as ⌥↑ would. Only messages after the latest summary are sent,
    so only those are listed. PDFs share the model's page limit across the chat, so each is sized
    as the file or its text the way the whole request sends it (6.23): `buildContext` notes which
    saved message each model message came from. Sized alone, an older PDF that goes as text
    counted as the file. A message's hint names its PDFs that go as the file, and below the
    messages is a "Send report.pdf as text" row for each, biggest saving first (6.22).
  - **Spent so far:** the chat's total, as the header adds it up, with cache reads and writes and
    thinking as their share of tokens in and out. Thinking only shows here, since it isn't sent
    again.

## Keys and privacy

- Keys are encrypted with Electron `safeStorage` (macOS Keychain), using its async calls so a slow
  Keychain doesn't freeze the app.
- All model calls run in the main process. The UI never sees a key.
- First run shows an inline form to add a key, and the key is tested before it's saved.
- **The welcome walks you through** (12.16, Liam's choices, all as recommended). A first run with
  nothing connected opens three short steps (`Welcome.tsx`), with dots for where you are, and Show
  welcome in ⌘K opens them again:
  - **Connect a model.** What's on this Mac comes first: Claude Code or Codex, installed and
    signed in, is "Use your Claude plan" (or ChatGPT), with no key to add (`providers.detect`, each
    app's own sign-in check, the same as Connect, saving nothing). Without them an API key comes
    first. Every other way is folded under Other ways, and each opens its own form once picked, so
    Ollama's address shows only when you want Ollama; Mock is there only in a dev build.
    Connecting moves on by itself. This step can't be skipped: nothing works without a model.
  - **Try the hotkey.** It shows the keys large, lets you change them there, and ticks once main
    hears them (each global hotkey sends a `hotkey` event).
  - **Allow paste back.** "Allow…" shows macOS's Accessibility prompt, and the step ticks by
    itself once you have: it asks main every second while it shows. It isn't tried for real here,
    which would paste into another app.
  - **You're set,** with three keys to remember (from your own shortcuts), then Start chatting.
  - **Its look:** the mascot pops up as each step arrives (180 ms; "waves" became a pop, as the
    phase keeps motion under 200 ms), steps slide in from the side in 150 ms, and with Reduce
    Motion both only fade. In the expanded window it's a centred card. It no longer opens scrolled
    past its top: the scroller centred its content, which cuts off the top of anything taller.
- **Secrets are found before they're sent** (7.1, Settings → Privacy → Check for secrets, on by
  default; it covers 7.16's checks on saving too). Pasting a `.env`, a config or a log is the easiest way to send a key to
  a provider by mistake.
  - **What's checked:** the text you send. Your message (with what you pasted), a message you edit,
    and every attachment that goes as text: text files, the clipboard, a folder's ticked files and
    a saved prompt's text. Not images, audio, pages from links (public already), or PDFs and
    Office files, whose text is only read in main as the message goes. Every chat and model,
    local ones too: a chat can switch to a cloud model, or rerun on one, later.
  - **What counts** (`shared/secrets.ts`): known formats (OpenAI, Anthropic, OpenRouter, GitHub,
    GitLab, AWS, Google, Slack, Stripe, Hugging Face, npm, Groq, xAI, SendGrid, JWTs), private
    key blocks, the token after `Bearer` or `Authorization: Basic`, the password in a link like
    `postgres://user:pw@host` or `redis://:pw@host`, and the value of a `NAME=value`, `name:
value` or `"name": "value"` whose name ends in secret, token, password, passphrase or a kind
    of key (API, access, private, encryption, master, signing…). Placeholders (`your-key-here`,
    `<token>`, `${TOKEN}`) don't count, and nor does code: `password = userPassword`, `apiKey =
config.apiKey`, `apiKey: process.env.KEY!`, `token = getToken()`, a template like
    `` `Bearer ${token}` ``, or a count like `max_token: 128000`. A value is looked in too, so
    `jdbc:…?user=root&password=…` finds the password (up to the next `&`), and a mask (`[password]`)
    is never found again, so masked text stays clean. Nothing is guessed from how random a string
    looks, since hashes, IDs and commit SHAs look random too. It's in `shared/` rather than `core/`
    because the composer runs it before anything leaves the window. Review 1 found the mask, value
    and code cases.
  - **↩ stops once,** as it does for an `@path` you pasted. A bar above the composer says what it
    found and where ("an OpenAI key and a password in your message"). ↩ again, or Mask and send,
    masks them; Send anyway sends them as they are; Edit goes back with the first secret
    selected. Changing what you'd send hides the bar, and the next ↩ checks again. The quick
    answer box and an edited message stop the same way.
  - **⌃⌥A shows the bar as the picker opens,** since you see it before you pick: the action sends
    the selection masked, or as it is after Send anyway.
  - **A mask says what it stood for:** `[OpenAI key]`, then `[OpenAI key 2]` for a different one
    in the same chat. It replaces the secret in the saved message and attachment too, so what you
    see is what was sent and the secret never reaches the database.
  - **Pasting a reply back puts the secrets back.** Each chat's masks are kept in memory while the
    app is open (`renderer/src/lib/secrets.ts`), so a reply that says `OPENAI_API_KEY=[OpenAI
key]` pastes with the real key, which matters most when ⌃⌥A's reply replaces your
    selection. Copy doesn't, since a copy can go anywhere. After a restart the masks stay masks.
  - **What goes with every message is checked as it's saved** (7.16, Liam's choices): a pin you
    write, a memory fact (Remember… and Settings → Memory), your custom instructions, a chat's
    system prompt, a persona's, and a saved prompt's. Saving stops once with the same bar ("Found
    an OpenAI key in the pin, which would go with every message. Mask before saving?"): Mask and
    save, Save anyway, or Edit, which selects the secret. Nothing is saved until you choose, and
    saving the same text again masks it, as ↩ does (`useSecretsBeforeSave`). A pin or a chat's
    system prompt uses the chat's masks, so pasting a reply back puts the secret back. Pinning a
    message isn't checked: it's in the chat already.
  - **⌃⌥A's `{{clipboard}}` is masked without stopping** (7.16), since main fills it in and no
    composer shows it: a toast says so ("Masked an OpenAI key in the clipboard."). Its masks live
    in main, so pasting that reply back leaves them as masks.
  - **The one switch covers both:** with Check for secrets off, saving doesn't stop and
    `{{clipboard}}` isn't masked. 7.16 shipped looking anyway; Review 2 fixed it.
- **Local-only mode** (7.6): only models on this Mac or your network, and nothing sent over the
  internet, for work you can't send to a provider (`shared/local-only.ts`). Liam's choices:
  - **On and off** from Settings → Privacy → Local only, ⌘K (Turn local only on/off) and the menu
    bar menu (Local Only, ticked). While it's on, the header shows a "Local only" badge, which
    turns it off when clicked.
  - **Local** is Ollama and LM Studio at an address on this Mac or your network (localhost, a
    private IP address, a `.local` or one-word name: `isLocalAddress`), and Apple Intelligence.
    Ollama at an address on the internet counts as the internet.
  - **A chat on any other model stays as it is**, history and all, but sending says "Local only is
    on. Switch this chat to a model on this Mac to send." with Switch model, which lists only
    local models. The pickers and the default model list only local ones, so new chats start
    local, and titles, summaries, recaps and image descriptions use a local model too (the
    registry's `models()` has only those). Adding a key or connecting Claude Code says to turn it
    off first.
  - **Each feature that goes online stops**: models.dev's prices and the internet providers' model
    lists aren't refreshed, a link isn't fetched ("pockagent won't fetch pages from the internet"),
    a preview can't load from the web, exact counting is off, and audio is always transcribed on
    the Mac (an Ogg or WebM file, which the Mac can't read, can't be transcribed, and says so
    rather than asking for an OpenAI key). A language the Mac hasn't downloaded yet waits until
    it's off: the helper is a program of its own, which the guard below doesn't see.
  - **And underneath, main refuses the rest** (`main/local-only.ts`, Liam's choice): `fetch` in
    main, which the AI SDK and our own code use, rejects an address that isn't local, and every
    Electron session cancels one from the app's pages. That's a catch-all for anything missed.
    Opening a link in your browser still works: that's the browser, not pockagent. Claude Code
    runs as its own program, so it's stopped by not running it, and the Swift helper is told not
    to download.
  - **A reply already streaming when it's turned on finishes.** Its request went before, and
    only its answer is still arriving; the next one is refused.

## Opening and the window

- **Opening it:**
  - **Hotkeys:** only three work from any app until you add more (Liam, 18 December 2026): ⌃⌥Space
    shows or hides it, ⌃⌥F focuses it and ⌃⌥Q asks a quick question. New chat, Act on selected text and Ask about
    a screenshot have none by default (they were ⌃⌥N, ⌃⌥A and ⌃⌥S). New chat is ⌃⌥Space then
    ⌘N, and the window's Attach screenshot does much of ⌃⌥S. ⌘C then ⌃⌥Space and ⌘V gets selected
    text into a chat, but not Act on selected text's actions or its reply pasted back over the
    selection. The menu bar menu has all three, and Settings → Shortcuts anywhere gives any of
    them keys. Nothing was released, so a saved ⌃⌥N, ⌃⌥A or ⌃⌥S isn't dropped (Liam, 19 December
    2026: no migrations before the first release).
  - **Menu bar icon:** left-click opens the chat. Right-click shows a menu (`main/tray.ts`; Liam's
    review, 18 December 2026), each item with its keys:
    - **Open pockagent** (⌃⌥Space), which only opens, where a left-click on an open window hides it.
    - **Active chats**, only while one is running, unread, waiting for you or failed.
    - **New Chat, New Temporary Chat and Recent Chats ▸.** From the menu, New Temporary Chat always
      starts one: in a temporary chat ⇧⌘N takes you back out, but the menu can't show you're in
      one. Recent Chats lists bookmarked chats first under a Bookmarks heading, numbered 1–9 as
      the window's ⌘1–⌘9, then the newest of the rest, nine in all, and ends with Search Chats…
      (⌘K's chat list).
    - **Quick Answer, Ask About a Screenshot and Act on Selected Text,** the commands that work
      from other apps and not from ⌘K, so you can find them (the last two have no keys by default). Opening the menu doesn't bring
      pockagent to the front, so Act on Selected Text still reads the app you were in.
    - **Local Only** (ticked), **Settings…**, **About pockagent** (the version) and **Quit**.
    - **Left out on purpose:** appearance, text size, the model, recording and the window's
      behaviour. They're in Settings and ⌘K, and a menu bar menu gets worse the more it copies.
  - **Launching it yourself** (Finder, Spotlight, the app icon) opens the window on top. Starting at login
    stays quietly in the menu bar.
- **Window behaviour (like Mangle):**
  - It opens next to the cursor when you use the hotkey, and under the menu bar icon when you click it.
    It keeps 24 points clear of the screen's edges (`clamp` in `core/window/placement.ts`), so a
    cursor near one doesn't leave it flush against it. Coming back where it was keeps it exactly
    there.
  - **Clicking away and dragging in** (Liam's list, 16 December 2026). What clicking into another
    app does is set for the small window and the expanded one apart (Settings → Appearance,
    `clickAwaySmall` and `clickAwayExpanded`, and in ⌘K): Stay on top (the default for both, so
    you can open Finder and drag from it; Liam: "I need to be able to open Finder with pockagent
    open, and then drag from Finder"), Go behind other windows (it stops floating until it has
    focus again, as a normal window), or Hide, like Spotlight, as it always did before. Liam wanted
    everyone to win: always hide, hide only the small window, or never. Esc, ⌘W, the shortcut and
    paste back put it away whichever it is; the answer view always hides; pinning (now also ⌥⌘P)
    keeps it on top until you unpin it, whatever these say. A first try hid the small window and
    brought it back only for a drag: to Liam it just disappeared when he clicked Finder.
    - **The shortcut puts away a window in view** (Liam): pressed again, ⌃⌥Space (and the menu
      bar icon) hides the window whether or not it has the keyboard, since staying on top after a
      click away it's still in front of you. It only hid a focused window, so the first press
      after clicking Finder just focused it. Gone behind other windows, it comes forward instead.
    - **⌃⌥F focuses it and never hides it** (Liam: "jump back to it with just my keyboard"),
      for the window left on top after a click away, which ⌃⌥Space would put away. In view, it
      stays where it is (the answer view too); hidden or behind, it comes as ⌃⌥Space brings it.
      ⌘Tab can't, since pockagent is a menu bar app with no place in the app switcher.
    - **A close button** (Liam). When nothing hides the window by itself (its size is set to Stay
      on top or Go behind, or it's pinned), the title bar ends in × (Close, ⌘W), which hides it as
      Esc does. Set to Hide, there's no ×: clicking away closes it.
    - **A drag brings it back** when it went behind or hid because you clicked away: a drag
      starting anywhere brings the window back where it was, floating and without the keyboard, to
      drop on, and a click away that starts a drag keeps it. Dropped on the window, it comes
      forward with the keyboard; dropped anywhere else or cancelled, it goes back as clicking away
      says. Files dropped anywhere in the window attach, not only on the composer. This replaces a
      drop on the menu bar icon, which Liam's list first had. Put away (Esc, ⌘W, the shortcut, ×, paste back) or not yet
      opened, it stays away: at first any drag brought it back, so every drag out of Finder opened
      pockagent (Liam, 17 December).
    - **Any drag counts.** The helper's `drag-watch` runs while pockagent does, reading the left
      mouse button and the drag pasteboard's change count (a drag writes to it as it starts, from
      any app) every 100 ms with the button up and every 30 ms with it down. What a drag carries
      can't be read from another process (macOS keeps the drag pasteboard's contents for where it's
      dropped: its types read as empty), so a text or tab drag brings the window too.
    - `core/window/click-away.ts` decides: a click hides as the button comes up, losing focus with
      no button down (⌘Tab) after 150 ms, and a drop is looked at 250 ms after the button comes up.
      Without the helper it hides at once, as before.
  - **Where a shortcut opens it is a setting** (12.17, Liam's choices, all as recommended):
    Settings → Appearance → Window opens, or "Window opens: …" in ⌘K. At the cursor (the
    default, as before), Where you left it, Centred on the screen you're on, or Under the menu bar
    icon. Clicking the menu bar icon always opens it under the icon, as menu bar apps do. "Where
    you left it" remembers the small and the expanded window apart, and per arrangement of
    screens (`windowPlaces` in state.json, `screensKey`), so a window left on a monitor that's
    gone opens at the cursor rather than off screen. The expanded window still opens centred
    otherwise.
  - **Its size from the keyboard** (12.17). "Window size: …" in ⌘K offers Small, Medium (the
    size it starts at) and Large for the window you're in (`WINDOW_PRESETS` in
    `shared/window-size.ts`; small 400×520 to 520×760, expanded 860×600 to 1240×860), and 50 to
    90% of the screen. A share sets the expanded window's width and height, but only the small
    window's height, so it stays a column. "size 60%" or "size large" typed straight into ⌘K does
    the same. ⌃⌘= and ⌃⌘− grow and shrink it 10% about its centre, a step each way coming back to
    the same size (`stepped` in `core/window/placement.ts`). Not ⌥⌘= and ⌥⌘−: macOS Zoom takes
    those when its keyboard shortcuts are on. Changes are at once, not animated, so a held key
    keeps up, and the size is kept for that mode as a drag's is.
  - **Move it from the keyboard** (Liam: "nudge it to the side a bit without using mouse"). ⌃⌘
    and an arrow move it 20 pt (`NUDGE` in `shared/window-move.ts`), and holding the keys keeps
    it going (`repeats`), as ⌃⌘= resizes it. ⇧⌃⌘ and an arrow moved it 100 pt until the snap took
    those keys (Liam: "drop 100pt jump"): a held 20 pt step covers the distance.
    Only inside the window, not global: two global keys is the rule (#357), and ⌃⌥F brings it
    forward first. ⌃⌘ because it's the resize keys' pair; ⌃⌥ is the global keys' prefix and fn⌃
    is macOS's own tiling. With ⌃ they aren't text keys, so they work while you type. It stops
    flush against the edge of the usable screen, under the menu bar and clear of the Dock, and
    crosses onto another screen where one carries on past that edge (`nudged` in
    `core/window/placement.ts`). One you've dragged partly off a screen can come back on or slide
    along the edge, but goes no further off; it doesn't jump back on, which could move it the
    opposite way to the arrow (review of #363). ⌘K lists the four small steps. Hiding it keeps the
    place for "Where you left it", as after a drag.
  - **Snap it to one of nine places** (Liam: "snap it to certain areas of screen"). Each screen has
    nine places in a 3 × 3 grid: the corners, the middle of each edge and the centre, 24 pt clear of
    the edges as when it opens, keeping the window's size. ⌃⇧⌘ and an arrow go to the next place
    that way (`snapped` in `core/window/placement.ts`), so from the centre ← is middle left, and ←
    then ↑ is top left. ⇧ because ⌃⌘ already nudges, so the keys you know with one more for a jump.
    It was ⌥⌃⌘ first, but something on Liam's Mac took those keys before the app saw them (a real
    key event posted to the app's own process snapped, the same keys pressed did nothing), so the
    snap took the 100 pt nudge's ⇧ (Liam). macOS's tiling is fn⌃. Arrows rather than a key per place
    (U I O / J K L / M , . was the other idea): four keys to learn, not nine, and nine letters move
    about on other keyboard layouts. From somewhere off the grid (a drag, a nudge) it goes to the
    nearest place that way, never back the other way, lining up with the nearest row or column
    across; from the last place on a side it crosses to the screen beside it, at the place on its
    near side in the same row or column, or stays put with none. A window over half the screen tall
    skips the middle going up or down, and over half its width going across (Liam: "it avoids an
    extra key press on say laptop screens"): past half, the places either side overlap and cover the
    whole screen between them, so the middle is a short hop (about 150 pt for the small window on a
    laptop, 90 pt expanded). Only the way it's going: ← from middle left stays in the middle row, ⌘K
    still offers all nine, and a screen it crosses onto is checked afresh. Not held: a held key
    would race across the screens. "Move window…" in ⌘K offers the same nine (`placedAt`), each with
    a picture of where it is; its edges went from "Left edge", which kept the height it was at, to
    the middle of that edge, so both ways land on the same places. A jump glides there in 120 ms,
    easing out, so you see where it went (at once with Reduce Motion), where a nudge moves at once
    to keep up with a held key; pressing again while it glides goes on from where it's going, and a
    nudge, a drag (the header's native one too, `will-move`), a resize or ⌘⇧E stops the glide. A
    jump while ⌘⇧E is changing the size does nothing: the glide would end at the old size, which
    would then be kept for the new mode. Hiding mid-glide keeps the place it was going to, for
    "Where you left it". Of two screens stacked past an edge, it crosses to the one most level with
    the window, whatever order macOS lists them in (review of #574).
  - **Drag it by the header,** the chat's title included. The title can't be part of the drag
    area, since that would swallow the double-click that renames the chat, so it moves the window
    itself once the pointer has gone a few points (`useTitleDrag`): main follows the cursor from
    where it was then. Before, dragging from the title did nothing.
  - **With the sidebar showing, the header is over the chat only** (Liam): the sidebar runs the
    window's full height, its All chats and New in a top row in line with the header, and the
    header beside it has ‹ ›, the chat's title, Folder, Temporary and the buttons. Across the
    whole width, the title and chips sat above All chats and New and read as the chat list's, and
    ‹ › went over the sidebar when they step through chats, as Safari's and Finder's go over what
    they change. The small window, or ⌘\ hiding the sidebar, keeps the one bar.
  - **Scrollbars show while something scrolls** and go a second after, as macOS's do: the
    sidebar's sat beside its edge like a second line. Increase Contrast keeps them. The scrolling
    element is marked `data-scrolling` (`lib/scrollbars.ts`), since Chromium doesn't repaint a
    custom scrollbar when `:hover` changes.
  - Esc, or clicking into another app, hides it and hands focus back to the app you were in.
    Hiding hands focus back only when the window had it (`ChatWindow.hide`), so a pinned window
    that hides while you work in another app, like an answer fading, leaves you where you are.
    ⌘Tab to another app hides it too, as a click does (checked by hand). Another app brought
    forward by a script doesn't blur the panel, so the window stays up then; nothing does that in
    everyday use, so there's no watcher for it.
  - It floats above other windows and takes the keyboard without making pockagent the active app, like
    Spotlight. (Recent macOS won't let an app force itself to the front, so a normal window opened behind.)
  - A pin button (or ⌥⌘P) keeps it open and on top when you click elsewhere. It stays pinned until
    you unpin it, across quitting: it's saved in `state.json` with the window sizes.
    - **Only where it changes something** (Liam): the pin button, ⌥⌘P and ⌘K's Pin window show only
      while the window's size is set to Go behind or Hide when you click away. Set to Stay on top
      (the default) it already stays, so a pin did nothing. A pinned window keeps the button so it
      can be unpinned. The two sizes have their own settings, so the button can come and go as you
      expand (`pinHelps` in `shared/commands.ts`).
  - **It opens like Spotlight** (12.12, Liam's choices, all as recommended). Opening, it fades in
    while its content grows from 96% in 150 ms, easing out; hiding, it fades out while the content
    shrinks to 98% in 100 ms. Electron can't scale a window, so main fades the window itself, its
    blur and shadow included (`setOpacity`, `fade` in `main/window.ts`), and the UI scales the
    content inside it (`window-appearing` and `window-hiding`, `useWindowMotion`). The frosted
    backdrop doesn't scale, which shows only faintly while the window is still mostly see-through.
    The numbers and curves are in `shared/window-motion.ts`. With Reduce Motion it only fades.
    - **Every way it opens and hides,** the hotkeys, the menu bar icon, coming back from the
      screenshot picker, Esc, ⌘W, clicking away and a finished quick answer, but not a hide
      something waits on: pasting back and the screenshot picker hide it at once (`now`), so the
      ⌘V and the picker aren't held up.
    - **It grows from where it came:** under the menu bar icon from its top edge, from the cursor
      when the hotkey opens it there, and from its centre otherwise (the expanded window, the
      answer view, coming back where it was). Hiding shrinks it to its centre.
    - **Opened again as it fades out,** it fades back in from there rather than hiding first:
      hiding blurs the window, and that blur, arriving after it was shown again, hid it once more.
- **The compact answer view:** quick answers (⌃⌥Q) and acting on selected text (⌃⌥A) don't open
  the usual window. The same window shrinks to a box as wide as Spotlight, a fifth of the way down
  the screen you're on, and grows to fit the answer as it streams, up to 60% of the screen's height,
  past which it scrolls. There's no second window (`components/QuickView.tsx`,
  `ChatWindow.showQuick`).
  - **Each answer is an ordinary chat,** in your history and the sidebar, so ⌘K finds it later. The
    view opens it as it starts, so Copy, Paste and Stop act on it, and the usual window shows it
    next time.
  - **↩ opens it as a full chat:** the window grows back to its usual size where it is, on that
    chat, to carry on. ⌘O does the same. It fades through as ⌘⇧E does (12.12): the view fades out
    in 70 ms, the window changes size, and the chat fades in. Asking a quick question while the
    window is open does the same the other way (12.27): the chat fades out and the answer box fades
    in, where it used to jump. For an action that replaces the selection, ↩ replaces it
    instead, as before, and ⌘O is how you open it.
  - **Keys:** ⌘C copies the answer when no text in it is selected, ⌘↩ pastes it back and ⌘. stops
    it. Only the answer's commands work there (`QUICK_VIEW_COMMANDS` in `shared/shortcuts.ts`), so
    ⌘N or ⌘K wait until you open it as a chat. Esc hides it. The footer shows the keys that apply.
    - **They wait for the answer.** In the question box or the list of actions, and until the
      answer's chat is open, only Esc and ⌘W work. The last reply is still the chat behind the
      view's until then, and ⌘↩ would paste it into your app.
    - **A held ↩ counts once.** Its repeats don't open the answer as a chat while it streams.
  - **Toasts show inside the view,** as a line under the question, with × to close; the window
    grows for them. A toast would cover the one-line box (`QuickNotices`).
  - **A finished answer fades,** 5 seconds after it ends, and the window hides and hands focus
    back to your app, if it had it. Hovering it, or pressing a key in it, stops the fade. It leaves
    as every hide does (12.12), the window fading out in 100 ms; it had its own 300 ms fade of the
    content, which left the empty frosted box on screen for a moment before the window went. One that can still replace the selection doesn't fade, so it can't disappear as
    you go to paste it. Nor does one that failed: ↩ opens it as a chat, where Retry is.
  - Opening the window any other way while it's shrunk (⌃⌥Space, the menu bar icon) grows it
    back. Hiding it puts it back to the usual size for next time.
- **Quick answer (⌃⌥Q):** a one-line box opens; type a question and press ↩. It's sent to a new
  chat with the system prompt you'd set for a new chat, and the reply streams in below. ⌃⌥Q again
  while it has the keyboard hides it.
  - **Its own model and thinking level** (6.24): Settings → Chat → Quick answers, a model ("Same
    as new chats" unless you pick one) and a level (Off unless you change it, since thinking
    makes a quick question slow; "Same as new chats" is a choice too). On a model that can't turn
    thinking off (Claude Code), Off sends its lowest level, as a chat does (`levelToSend`). They win over Settings' persona
    for new chats, whose system prompt still applies. ⌃⌥S and ⌃⌥A use them too, and a saved
    prompt's own model still wins (`quickStart` in `shared/command-context.ts`).
  - **The answer keeps the bar's look** (12.12): after ↩, its header is the same row, the mascot
    (or the screenshot's thumbnail), what you asked in the box's type, and the model answering
    with its logo where the picker was. Asking looks like the bar staying put while the answer
    grows under it. Before, it was your question in small type with the model in the footer.
  - The box shows the model with its provider's logo ("Mock Mini ▾"), and so does ⌃⌥A's list,
    beside the selection.
    Picking another there is for that question only: the next one goes back to the setting. The
    cursor goes back to the box, so ↩ asks.
  - **It asks for a short answer.** `core/ai/prompts/quick-answer.md` goes at the end of the
    system prompt for that reply only, saying it's for a small view that fades: answer directly,
    with no preamble. Opened as a chat, later replies don't get it. Last, so everything before it
    matches the chat's later requests.
- **Act on selected text** (⌃⌥A until 18 December 2026; now no keys unless you set them, and in
  the menu bar menu; "⌃⌥A" below means this command): select text in any app, run it, and pick
  what to do with it in the compact answer view: Rewrite, Fix spelling and grammar, Translate (into the
  language in Settings, English to start), Explain, or a saved prompt.
  - **Reading the selection** needs Accessibility access, the same as paste back; the first press
    asks for it. Main asks the Accessibility API for the focused text's selection first, which
    leaves the clipboard alone. Many native apps answer; browsers and Electron apps usually don't,
    so then it presses ⌘C for you and puts back what was on the clipboard, every type it held.
    - **It watches the clipboard's change count** (`NSPasteboard.changeCount`) to know whether
      ⌘C copied anything, rather than clearing the clipboard and waiting for text. Nothing copied
      in half a second means nothing was selected, and the clipboard is left alone. An app that
      copies later than that would leave your selection on the clipboard, so for a second more a
      later copy is put back (`core/selection/copy-selection.ts`).
    - **VS Code's whole line isn't a selection.** With nothing selected, VS Code and its forks
      copy the line you're on, and mark the copy `isFromEmptySelection` in the data Chromium
      keeps beside it. That counts as nothing selected. Other editors that do the same without a
      mark (JetBrains) still give you the line.
      It waits for the shortcut's keys to come up first, or ⌘C would arrive as ⌃⌥⌘C. A clipboard
      manager will see that copy.
  - **Not over a password.** When the clipboard holds something a password manager marked
    concealed, it doesn't press ⌘C, and a toast says why: putting the password back would count as
    a new copy, so the password manager would never clear it.
  - **One at a time.** Running either again while one is still working is ignored, so
    two copies can't trip over the clipboard. Anything that stops it (no access, nothing selected,
    an error) brings the window forward with a toast, since a toast behind another app goes unseen.
  - **What's sent:** a new chat gets the action's instruction, then the text in `<text>` tags, as
    one message. Main writes it (`core/chats/quick-chats.ts`), from the instructions in
    `core/ai/prompts/` (`rewrite.md`, `translate.md` and so on, built by `prompts/selection.ts`).
    The UI sends only the text and what you picked. A saved prompt's text takes the instruction's
    place, with its model, system prompt and files; if its model isn't available, a toast says the
    chat keeps its own. A saved prompt with `{{selection}}` gets the text there instead of after
    it, still in the tags (`savedPromptMessage`), so "Translate {{selection}} into French" works.
  - **The result shows in the answer view, and you choose.** Nothing changes in the other app until
    you say so. For actions that replace the text (all but Explain, and any saved prompt), ↩ pastes
    the reply back over the selection, with paste back. ⌘O opens it as a chat instead, where ↩ in
    an empty composer, or "Replace the selection", still replaces it, and you can keep chatting to
    change it first; ↩ then pastes the latest reply. Those instructions ask for the new text alone,
    so it can be pasted as it is.
  - **Replace works once.** After it pastes, or once the window opens again, the selection is
    gone or you may be in another app, so ↩ goes back to doing nothing in an empty composer.
    Coming back from ⌘K → Attach screenshot doesn't count: the window only got out of the way,
    handing focus back to the app the selection is in, and macOS's picker doesn't bring another
    app forward. The
    reply is still in the chat to copy or paste back from ⌘K.
  - The new chat starts with the model and system prompt you'd set for a new chat, if any; a
    saved prompt's own replace them.
- **Ask about a screenshot** (⌃⌥S until 18 December 2026; now no keys unless you set them, and in
  the menu bar menu; "⌃⌥S" below means this command): the window gets out of the way, you pick part of the screen,
  and the window comes back as the compact answer view, like ⌃⌥Q, with the shot's thumbnail
  beside a one-line box ("Ask about your screenshot…"). ↩ asks in a new chat, with the shot, and
  the reply is kept short as a quick answer's is. Nothing is sent until you type a question.
  - **⌘O takes it to the usual window** instead: a new chat's composer gets the shot and what
    you'd typed, after anything already there, for when you want to write more. Before this, that
    was the only way, and the full window was too much for a quick "what's this error?".
  - The shot waits in the view (`quickShot` in the store) until you ask or press ⌘O. Leaving the
    view without asking (Esc, clicking away) lets it go, as it does a question you'd typed, and
    ⌃⌥Q or ⌃⌥A afterwards starts fresh without it. If the ask fails, the shot and the question
    stay, so you can try again.
  - **The shot shows at once,** from the original, and is shrunk behind it; the question ↩ asks
    and ⌘O wait for that. ↩ shows the answer view straight away, so a second ↩ can't ask twice,
    and the shot's thumbnail joins it once it's shrunk. Shrinking stays in the window (`shrinkImage`, `OffscreenCanvas.convertToBlob`): timed
    in 5.13 on a Retina-sized shot (3456×2234), it takes about 50 ms idle, while a reply streams
    or with the window hidden, and 336 ms with the window 95% busy. The 14 seconds seen in Phase
    4 came from streaming keeping the window busy nearly all the time, which 5.1 fixed. Shrinking
    in main with `nativeImage` took about 115 ms, and would hold main up meanwhile.
  - **The answer shows its shot:** a 28 px thumbnail before the question in its header, as
    ⌃⌥A's answer shows the selected text. Click it to see it in Quick Look, as an attachment
    opens; the answer view is too small for a dialog. It's the shrunk shot, the one the model got.
  - **macOS's own picker** (`screencapture -i`): drag a region, or press Space and click a window.
    It's the one people already know from ⌘⇧4, and it costs us no overlay window. Window shots
    leave out the shadow. Esc cancels, and the window comes back if it was open, where it was.
    ⌘K → Attach screenshot keeps the one-at-a-time rule below, so ⌃⌥A or ⌃⌥S while it's picking
    does nothing (`main/exclusive.ts`). From the answer view, it comes back as the usual window.
  - **Screen Recording access** is needed, or macOS hands back only the wallpaper. The first
    press asks for it and says where to allow it, and to reopen pockagent if it still doesn't
    work: macOS often won't say it's allowed until then.
  - The new chat keeps the model and system prompt you'd set for it, either way.
  - The shot is shrunk like any pasted image, so it costs the same tokens as pasting it.
- **Expanding:** ⌘⇧E grows the same window into a bigger view with a chat sidebar. There's no second window.
  - **It fades through** (12.3, Liam's choice): the content fades out in 70 ms, the window changes
    size in one step (`setBounds` without macOS's animation), and the content fades back in with
    the new layout, sidebar and all, in 120 ms, about 180 ms in all. The window's own background
    stays, since it's transparent with vibrancy behind it: fading the whole window would flash the
    desktop. Main waits 70 ms after sending `window-resizing` before changing size (`FADE_OUT_MS`
    in `main/window.ts`), and `window-mode` brings the content back. A second ⌘⇧E during the fade
    turns it back; the UI comes back by itself after a second, should the new size never come.
  - Before, macOS animated the window's frame while the page laid itself out again on every frame,
    so text rewrapped as the window grew and the sidebar popped in partway. With Reduce Motion it's
    the same fade, which doesn't move anything.
  - **It grows rather than blinks** (Liam's list, his choice of four): with the fade alone, the
    empty panel jumped from one size to the other, so it read as the window vanishing and coming
    back bigger. Now, once the content has faded out (70 ms), the empty panel grows or shrinks to
    its new size in 220 ms, settling at the end (`cubic-bezier(0.32, 0.72, 0, 1)`, `MORPH_MS` in
    `shared/window-motion.ts`), and the new layout fades in once it lands (120 ms); about 450 ms in
    all. Reduce Motion keeps the plain fade above.
    - **It's drawn in a second window** (`main/morph.ts`): a see-through one, click-through and
      never focused, over the chat window, with a stand-in panel in the page's colour (opaque) and
      corners and a shadow like macOS's. The chat window hides under it (opacity 0) and changes size
      in one step, laying out the new view unseen; at the end it comes back under the stand-in,
      which goes a frame later. Growing the chat window itself would mean changing its size while
      it shows, which can show a frame from before the change, and macOS's blur fills the whole
      window whatever the page draws, so the page can't draw a smaller panel inside a bigger one.
    - Only the blur and macOS's own shadow stand in for those 220 ms: the panel is a few percent
      different in tint and its shadow is CSS.
    - **Pressed again** as the content fades out, it stays as it was; during the morph, it goes
      back once it lands, the content staying hidden in between. Hiding or the answer view stops it
      where it is and takes the window from there.
    - The see-through window is made the first time it morphs (never with Reduce Motion, so it costs
      nothing there), and kept; that first time waits up to 250 ms for it to load, then changes size
      without it. Being made after the chat window keeps that one Playwright's `firstWindow`;
      scripts that look for it take the focusable one. Any step that takes too long, or a page
      that doesn't answer, falls back to changing size at once, and never leaves ⌘⇧E stuck.
- **Settings** is a page inside the chat window, not a separate window. At its foot, a Mac
  shows Mangle's card (its icon, "If you like pockagent, you'll love Mangle", the App
  Store), which its × hides for good; then, on any computer, Agent Path's card (the VS Code
  extension that sends selected lines to pockagent, on the Marketplace), with its own ×, its link
  kept for good in About → VS Code extension and named in the Command-line tool's hint; then a
  link to pockagent.com, its website, with one to its GitHub repo beside it (Liam, 21 December
  2026: it was liamo.co; Agent Path's card 22 December 2026; GitHub 26 December 2026, also a row
  in About).
- **No Dock icon.** Launch at login is off by default.

## Chatting

### What a message can carry

- **What a message can carry:** images, PDFs, documents (Office, OpenDocument, RTF, iWork), audio and video, text files, folders and pages from links, each below. Tools are under Tools and the agent loop.
- **PDFs go as the file to models that read them, and as their text to the rest,** the way
  Claude.ai does it (`shared/pdf.ts`, `core/ai/context/pdf.ts`). See
  [concepts/context.md](concepts/context.md#pdfs).
  - **A model reads PDFs** when models.dev lists PDF input for it, or its provider takes PDFs
    (Anthropic, OpenAI, Claude Code: `readsPdf` on the definition) and the model reads images.
    models.dev leaves PDF input off GPT-5 and others that take it. `ProviderRegistry` puts the
    answer in each model's `capabilities.pdf`. In dev, Mock reads PDFs and Mock Mini doesn't.
  - **Up to 100 pages a request,** the providers' limit, newest PDFs first, **and no more than
    fit in half the model's room** at 2,500 tokens a page (`pdfPageLimit`): 27 pages for a 200K
    Claude model, 100 for a 1M one. Older ones, and any PDF past the limit, go as text. Without
    the second rule a 50-page PDF filled 90% of a 200K model's room, so every message compacted
    the chat, summarising the PDF away once it was older than your latest message. The chip says
    which rule sent it as text.
  - **"Send as text"** on a PDF's chip in the composer sends its text even to a model that reads
    PDFs: a few hundred tokens a page rather than about 2,500, but without charts or scans. Every
    request in the chat sends it again, so it adds up. The choice is saved with the message, and
    the message says "sent as text". The chip shows the pages and how it'll go, and why on hover.
    It offers the switch only where it changes how the PDF goes.
  - **A PDF already in the chat switches too** (6.22): "Send as text from now on" in its chip's ⋯
    or right-click menu, and "Send as the file" back when it would fit, again only where it changes
    how it goes. Chat info offers it for each PDF that goes as the file (below). It switches at once,
    with a toast saying about how many tokens each reply saves and that the next reply writes the
    chat to the cache again, since the request changes from that message on, and Undo. Its text
    was saved when it was sent, so nothing is read again. Switching a newer PDF to text can let an
    older one go as the file in its place, so the saving is worked out across the chat
    (`textSwitch`), and the toast and Chat info name the PDF that takes its place. A PDF with no
    text (a scan) can still switch, but Chat info's row and the toast say the model would read
    nothing of it, since the saving alone looks like a bargain.
  - **A sent PDF's chip says how it goes in the next request** ("20 pages · as text", "as the
    file"), and why on hover, like the composer's, since a newer PDF or another model changes it.
    One before the latest summary isn't sent, and says so.
  - **A scan has no text,** so its pages are read on your Mac (8.9, below). When nothing is found,
    the model is told `[report.pdf has no text to read; it may be a scan]`, and the chip warns
    before you send.
  - **Scanned pages are read on your Mac** (8.9, `core/ai/context/scans.ts`), for whenever the PDF
    goes as text. Liam's choices, all as recommended:
    - **Text, read by Vision,** macOS's text recognition, through the helper: PDFKit draws each
      page and Vision reads it (`native/helper/scans.swift`). Free, private, on the device, and
      in local-only mode too. Not pictures of the pages: a few hundred tokens a page rather than
      1,000 or more, though charts and photos are lost. Each page read says so to the model,
      `[Page 3, read from a scan]`, as Vision can misread. It finds the language by itself.
    - **Every page without text of its own,** in a mixed PDF too (a signed page, an appendix):
      under 20 letters, so a page number or stamp doesn't count. What's read replaces a page's
      own text only when it's longer, so a short typed page keeps its text.
    - **Read when you attach it,** in the background. The chip says "reading scan… 3 of 12",
      then "text read from scan" once it goes as text, and What the model reads shows it. You can
      send meanwhile: sending waits for the same reading, which runs once per PDF. Saved with the
      message, so it's never read again.
    - **Up to 100 scanned pages,** the providers' PDF page limit; the text names the rest as
      unread, in runs (`[Pages 101–120 and 125 are scans not read]`), since the typed pages
      between them went (Review 4: it named the first to the last as one run). Vision takes a fraction of a second a page once it's loaded (its first use after a
      restart of the Mac takes longer).
    - **Scans sent before 8.9** have no text saved: the first reply that sends one as text reads
      it then and saves it with the message (`readOldScans` in `core/chats/chat-runner.ts`). One
      that can't be read at all is tried once while the app is open, not on every send (Review 4).
    - When Vision fails, the PDF goes as the text it has and a toast says why. Attaching it again
      tries again; one already sent keeps the text it went with (a follow-up). Off a Mac, scans go
      as before.
  - **Main reads the PDF** when you attach it, for the chip, and again when you send it, to save
    its text with the message (`attachments.extracted_text`), so a model that needs the text
    later doesn't read the PDF again. Attaching up to 20 MB; requests top out at 32 MB, and a PDF
    grows by a third on the way. A locked or broken PDF is refused with a toast.
  - Claude Code gets a PDF as Anthropic's `document` block.
  - Search inside big PDFs, as ChatGPT does past about 110K tokens, waits for Phase 9.
- **Word, Excel and PowerPoint files go as their text,** read on your Mac when you attach them
  (`core/ai/context/office.ts`). No model reads them directly. Each is a zip of XML files, read
  with `fflate` and `saxes`, the way T3 Code does it.
  - **Word** (`.docx`) becomes Markdown-ish text: headings as `#`, list items as `-`, tables as
    Markdown tables. A text box's text goes after the paragraph it's anchored in. Headers,
    footers and footnotes are left out; pictures and charts go as below (8.10).
  - **Fallbacks are skipped.** Newer content (a text box, an equation) is saved twice, once in
    `mc:Fallback` for older apps, so reading both said it twice.
  - **Excel** (`.xlsx`) becomes CSV, a sheet at a time under `## Sheet: name`: the fewest tokens,
    and models read CSV well. Formulas go as their calculated values, and dates and times as
    dates and times (`2024-03-01`, `14:30:15`), not Excel's day numbers. A length of time
    (`[h]:mm`) stays a number of days.
  - **PowerPoint** (`.pptx`) becomes each slide's text under `## Slide 1` and so on, then its
    speaker notes.
  - **Word's and PowerPoint's pictures and charts** (8.10). Liam's choices, all as recommended:
    - **Charts go as their numbers, to every model** (`core/ai/context/office-charts.ts`). A chart
      is saved as XML with its values in it, not as a picture, so it goes as a line naming it
      (title or alt text, and its kind) and a Markdown table, a row per category and a column per
      series: `[Chart, slide 2: Revenue by quarter, a column chart]`. Percentages show as
      percentages; past 100 rows the rest is left out and the table says so. A newer kind
      (waterfall, treemap) is still named, saying its numbers couldn't be read. Excel stays as it
      was: its charts only redraw cells the CSV sends.
    - **Pictures go to models that see, where they sat** (`office-pictures.ts`). The file's text
      is cut where each one was, after the paragraph it's in (after the table, in a table) or
      among a slide's shapes, and a line names it, then the picture follows:
      `[Picture 2, slide 3: Q3 revenue]` with its alt text when it has some (not a bare file
      name, which older PowerPoint wrote there). A slide's background, pictures under 64 pixels
      each way (bullets, icons) and repeats (the same file or bytes, like a logo on every slide)
      are left out, and so is a picture missing from the file.
    - **Caps:** shrunk to 1,568 pixels on the longest side, as attached images are; up to 20
      pictures a file and 50 from files a request, newest files first. One left out keeps its line,
      saying why.
    - **A model that can't see gets the line only:** `[Picture 2, slide 3: Q3 revenue (a picture
this model can't see)]`. Free, and the charts still go as numbers. Not Vision's text of each
      picture, as 8.9 does for scans.
    - **The chip says so:** "PowerPoint · 12 slides · 8 pictures", "· 8 pictures, not seen" when
      the model can't see, "· without pictures" when you turned them off, and how they go on
      hover (charts too). What the model reads shows each picture where it sits in the text, and
      only those that go to the chat's model: one turned off, past a file's 20 or for a model that
      can't see shows its line saying why, as the request has it (Review 4: all of them showed,
      as if sent). The cap of 50 a request isn't shown there, as it depends on the rest of the chat.
    - **"Send without pictures"** in a Word or PowerPoint chip's ⋯ menu in the composer, and "Send
      without pictures from now on" (or with) on a sent one, with a toast and Undo, like a PDF's
      Send as text. Saved with the message (`attachments.document.noPictures`). The file is still
      named where each picture was, "(not sent)".
    - **Files sent before 8.10** are read again from the file kept with the message the first
      time a reply sends them (`readOldDocuments` in `core/chats/chat-runner.ts`), so they get
      their pictures and charts; that reply writes the chat to the cache again from there. One
      that can't be read is tried once while the app is open, not on every send (Review 4).
    - **How they're got:** not saved separately. The first reply that sends them takes them out of
      the file in the worker, and the helper's `shrink` (`native/helper/pictures.swift`, ImageIO)
      makes big ones small enough and turns TIFF and BMP into PNG or JPEG; PNG, JPEG, GIF and WebP
      already small enough go as they are. `PictureReader` keeps them by attachment, so every
      later reply sends the same bytes and the prompt cache still matches. EMF, WMF and SVG can't
      go: no model takes them and macOS can't draw them, so their line says so. Off a Mac, only
      pictures already small enough go.
    - **Why the helper, not Electron's `nativeImage`:** tried first, `nativeImage` decodes only
      PNG and JPEG (TIFF, BMP and GIF came back empty, from bytes or from a path), and resizing in
      main would hold it up while a reply streams. Its PNG output was the same bytes each time,
      which the prompt cache needs; ImageIO's are too, and it runs as its own process.
  - **The original is kept,** with its text (`attachments.document`, `extracted_text`), so
    Open an attachment (4.15) can open the real file. The chip says what's in it: "Word · 1,200
    words", "Excel · 3 sheets", "PowerPoint · 12 slides".
  - **Limits:** 20 MB to attach, 64 MB of XML unpacked, and a million characters of text, about
    250K tokens; past that the text says the rest is left out. The 64 MB counts the bytes that
    actually come out, unpacked a slice at a time, not the sizes the zip claims: a zip bomb can
    claim to be small and unpack to gigabytes. Pictures count apart, up to 64 MB of their own
    (8.10). A file past it is refused as too big to read. A file with a password isn't a zip, so
    it's refused with a toast saying to remove the password.
  - **Read in a worker thread** (`DocumentReader`, `office-worker.ts`), so main never waits: a
    100,000-row spreadsheet (4 MB) takes about 0.7 s to read, and in main that held up streamed
    replies and every other request meanwhile; now main stalls 3 ms at most. The last 8 files read
    are kept by their bytes, so sending one doesn't read it again. The worker stops after 5
    minutes with nothing to read (`WORKER_IDLE_MS`, memory review): idle, it holds about 30 MB,
    and after a 20 MB file about 100 MB more. The next file starts it again in a moment. PDFs stay in main: PDF.js works
    in steps, so 200 to 500 pages (0.4 to 0.6 s) never held main more than 14 ms (timed in 5.11).
  - **More formats** (8.11, `DOCUMENT_TYPES` in `shared/documents.ts`). Liam's choices, the best
    tool for each:
    - **`.doc` and RTF through `textutil`,** macOS's converter, on stdin (never written to disk),
      as HTML, which Turndown makes Markdown (`toMarkdown` in `web-page.ts`): its tables come
      through, but not headings or list bullets, which it only sees as paragraph styles.
    - **OpenDocument (`.odt`, `.ods`, `.odp`) read like Office's** (`core/ai/context/odf.ts`):
      it's zipped XML too, all in `content.xml`. Text keeps its headings, lists and tables (better
      than `textutil`, which also reads `.odt`), sheets go as CSV with their values, slides as
      their text and notes. A sheet's filler (blank rows and columns repeated to its end) is left
      out. One with a password says so.
    - **Old Excel and PowerPoint (`.xls`, `.ppt`) and Pages, Numbers and Keynote go as the text
      Spotlight finds** (`mdimport -t -d3` and its `kMDItemTextContent`, `mac-documents.ts`), with
      macOS's own Office and iWork importers: no app opened, no permission. It's text only: no
      tables or slides, and for an `.xls`, only its words, none of its numbers (Spotlight indexes
      words for finding files). The file is written to a private temporary folder for a moment,
      as Spotlight reads only files.
    - **"Read with Pages" (or Numbers, Keynote)** in the composer chip's ⋯ menu, for those and
      `.doc`: the file opens in its app in the background (as Finder opens it, `open -g -a`, which
      gives the sandboxed app access; AppleScript's own `open` didn't) and AppleScript exports
      it as `.docx`, `.xlsx` or `.pptx`, which takes the chip's place ("Report.docx", "Exported
      from Report.pages" on hover) and is read like any Office file, pictures and charts included.
      The app quits afterwards only if it wasn't open. When exporting fails, the script still
      closes the document and quits an app it opened, then reports the error (Review 4); a
      refused permission can't, as the app then takes no orders. macOS asks once whether pockagent may
      control the app. A missing app, a refused permission, and an app waiting on a welcome
      screen (2 minutes) each get a sentence. Numbers' "Export Summary" sheet is left out.
    - **Learned driving Numbers live** (four tries, `exportScript` in `mac-documents.ts`): an
      app's first launch shows a welcome screen that waits for a click, so the script times out
      with a sentence saying to close it; `open` in AppleScript hands back nothing for a file the
      app imports (an `.xls`) rather than its own, so the script waits for a document by the
      unique name the file was given; `before` is a reserved word, so a variable called that
      won't compile; and a sandboxed app can't read a file AppleScript asks it to open, but can
      one Launch Services hands it. A test compiles the scripts for all three apps with
      `osacompile`, which reads their dictionaries without opening them. Testing it opens your
      apps: a test only quits an app it started itself.
    - **The chip names the file's own kind:** "Word 97 · 1,200 words", "OpenDocument · 3 sheets",
      "Pages · 1,200 words · text only", "Excel 97 · 40 words · no numbers" (in amber), and why on
      hover, naming the app that reads all of it.
    - **When nothing can be read** (locked, broken, or Spotlight finds nothing), attaching fails
      with a toast and the tip to save it as Office's own format; before 8.11 these formats always
      got the tip. Macro-enabled Office files (`.docm`, `.xlsm`, `.pptm`) read as the plain ones;
      their macros aren't run or read.
  - CSV and TSV already went as text files.
- **A page from a link goes as its article, in Markdown,** read on your Mac when you attach it
  (`core/ai/context/web-page.ts`, `shared/pages.ts`). Attaching it yourself works with any model
  and costs no tool round; the fetch tool (`fetch_page`, 9.4) lets the model do it, with the same
  reader. See [concepts/context.md](concepts/context.md#pages-from-links).
  - **Two ways in:** type `@https://…` in a message, which attaches on a space like `@path` and
    becomes `@example.com`; or paste a message that's just a link, and a chip offers "Attach the
    page from example.com". Ignored, the link stays plain text. ⌘K → Attach page… is a third.
  - **Fetched plainly from main:** no cookies, so you get what a signed-out visitor gets (no
    paywalled or signed-in pages); redirects followed; 15 seconds; at most 5 MB of HTML; http and
    https only. The User-Agent looks like a browser's, since many sites refuse anything else, and
    ends in `pockagent`. The site sees a request from your Mac and nothing else goes out. The
    character set comes from the Content-Type, or else a byte order mark or `<meta charset>` in
    the first 4 KB, as plenty of older and non-English sites only say it there.
  - **Read with Readability** (Firefox's reader view) on `linkedom`, which drops menus, ads and
    footers, and written as Markdown with Turndown: headings, lists, links (made absolute), code,
    and tables as Markdown tables. Up to 200,000 characters, about 50K tokens; past that the text
    says the rest is left out.
  - **What costs tokens and says nothing is left out,** from reading real pages: links with no
    text (GitHub's heading anchors), link titles (every Wikipedia link has one), and image URLs,
    which can be a hundred tokens each; an image goes as `[Image: its alt text]`, or not at all
    without one. A table with another table inside is laying out the page (Hacker News), so it goes
    as its contents, and empty rows and columns, often spacers, are dropped. A link in a cell stays
    a Markdown link, so a list of stories keeps where each one goes. List items have one
    space after the marker. A page with no article, like a news site's home page, goes as its whole
    body.
  - **Pages that need JavaScript** come back nearly empty from a plain fetch: under 50 words.
    Those are loaded again with their scripts run (9.20, below).
  - **A link to a file** attaches as that file: a PDF, a PNG, JPEG, GIF or WebP image, plain text,
    Markdown, CSV or JSON, up to 20 MB. Anything else is refused, naming its type.
  - **Sent as** `<page url="…" title="…">` with the Markdown, so the model knows where it came from
    and can cite it. Read once, when you attach it, and saved with the message (the Markdown is
    the attachment), never fetched again. The chip shows the title, the site and the words.
    Clicking it opens the page in your browser; its ⋯ menu shows the text the model reads.
  - **Local-only mode** (7.6) turns it off, except for a page on your own network.
- **Audio goes as its transcript,** written when you attach it, on this Mac by Apple's
  SpeechAnalyzer (7.7) or by OpenAI's `gpt-transcribe` (`core/ai/transcription.ts`,
  `shared/audio.ts`). None of our providers' chat models hear audio. See
  [concepts/transcription.md](concepts/transcription.md).
  - **This Mac transcribes, unless Settings → Audio says OpenAI** (Liam's choice): free, private,
    and fast (9 seconds of speech in 0.4 s). Through the Swift helper's `transcribe`
    (`core/ai/harness/helper/mac-transcription.ts`), which reads the audio from a file: it's
    written to the temp folder while it works, readable only by you, and deleted after. No
    permission prompt. Every such file (afconvert and afinfo use them too) goes in one folder,
    `pockagent-audio`, emptied at launch and quit as well, so a crash mid-transcription doesn't
    leave your audio behind (`core/lib/audio-files.ts`, Review 2).
    `chooseTranscription` picks per file: macOS can't read Ogg or WebM, so those go to OpenAI,
    and whichever was asked for, the other does it when that one can't. Neither (an Ogg file with
    no key) says to save it as M4A or MP3, or add a key. In dev, Mock transcribes when there's no
    key and the Mac can't. Local-only mode (7.6) always uses the Mac.
  - **The Mac has to be told the language**: it can't hear it, and audio in another one comes out
    garbled. It uses the Mac's own (English (UK) here) unless Settings → Audio → Language picks
    one of Apple's 45, by name (Liam's choice). One it hasn't used downloads from Apple the first
    time, once: German took 8 seconds. OpenAI hears the language itself. In local-only mode it
    doesn't download: the helper is told not to, and says to turn Local only off for it (Review
    2 found the download went around main's guard, which only sees main's own requests).
  - **`gpt-transcribe`, not `gpt-4o-mini-transcribe`:** OpenAI shuts the `gpt-4o-*-transcribe`
    models and `whisper-1` down on 26 February 2027.
  - **Transcribed when you attach,** once, since it costs money: the chip says "Transcribing…",
    then "3:12 · 450 words". Clicking it plays it in Quick Look, and its ⋯ menu shows the
    transcript. ↩ before it's done says to wait for it or remove it, as for a page being fetched. The transcript is saved with the message
    (`extracted_text`), and the audio with it. You can't edit a transcript yet.
  - **Removing the chip stops it** (7.22, Liam's choices): × on an audio chip that says
    "Transcribing…", in the composer or a saved prompt's editor, aborts the call, quietly (no
    toast). The chip's signal goes through `api.attachments.stopTranscribing` (by the id
    `transcribe` was given) to the AI SDK's `abortSignal`: OpenAI's request is cancelled, and the
    helper on the Mac is killed. Before, both ran to the end, and OpenAI's was billed.
  - **A stopped OpenAI call counts once its audio had all gone** (Liam's choice): OpenAI may
    finish, and charge for, work it has received, and nothing says whether it did. So a call
    stopped after the upload finished is logged at its estimated cost (`estimated`, like a
    stopped reply), and spending limits don't run low; one stopped during the upload logs
    nothing. `watchUpload` sends the request body as a stream and notes when the last of it is
    taken. OpenAI takes the streamed (chunked) upload as it took the whole one: checked live,
    three 8-second clips, under $0.002.
  - **"Downloading French…"** (Liam's choice): while the Mac fetches a language from Apple for
    the first time, the chip says so, named in your language, then "Transcribing…" once it's
    installed. The helper's `downloading` line reaches the chip as a `transcription-downloading`
    event. × stops waiting for it, though macOS may finish the download anyway, which the next
    one needs.
  - **Formats:** MP3, M4A (Voice Memos), WAV, AAC, FLAC, Ogg (including WhatsApp's `.opus`) and
    WebM, and videos' soundtracks (below).
  - **A video goes as its soundtrack's transcript** (8.13, Liam's choices, all as recommended):
    `.mp4`, `.mov` and `.m4v`. Main takes the sound out on the Mac with `avconvert` (AVFoundation's
    `PresetAppleM4A`), then `afconvert` makes it speech quality, as a big audio file is shrunk
    (`soundtrack` in `main/platform/mac.ts`): an hour of a video's sound is about 11 MB. It's
    transcribed like any audio, by the Mac or OpenAI as Settings says.
    - **Read from its path,** where it has one (a drop, Attach file…, `@path`: `api.pathForFile`,
      and `folders.open` finds a video rather than reading it), so a video of any size never
      loads in the window. A paste with no path sends its bytes, up to 500 MB, checked before
      they're read in the window (Review 4: a bigger one was read whole, then refused by main).
    - **The soundtrack is what's kept, not the video,** which can be gigabytes: `Call.mov` becomes
      `Call.m4a`, and the chip says "12:00 · 1,500 words · from video" (`audio.video` names the
      video). The chip says "Taking the sound out…", then "Transcribing…" (a `soundtrack-taken`
      event), and × stops either step.
    - **A video without sound** says so in a toast. Other video formats (`.mkv`, `.avi`…) get a tip
      to save as `.mp4` or `.mov`; WebM already went as audio. Not in saved prompts yet, as audio
      is transcribed there through a separate path.
  - **Size:** the Mac takes anything you can attach. OpenAI takes 25 MB: a bigger file is shrunk first with macOS's `afconvert` to mono
    AAC at 16 kHz and 24 kbps, about two hours in 25 MB, and that smaller copy is what's kept
    (`talk.wav` becomes `talk.m4a`). Ogg and WebM can't be shrunk, so over 25 MB they're refused
    with a tip to save as M4A or MP3. Attaching tops out at 200 MB.
  - **Sent as** `<file name="memo.m4a">` with the transcript as plain text: no timestamps, and
    speakers only when you ask (below).
  - **Who said what** (8.14, Liam's choices, all as recommended): OpenAI's only speaker-labelling
    model, `gpt-4o-transcribe-diarize`, shuts down on 26 February 2027 and its replacement,
    `gpt-transcribe`, doesn't label speakers, so it's **Google's `gemini-transcribe-1`**, through a
    Gemini key (`speakers` on the provider, `core/ai/diarization.ts`): up to 8 voices, about
    $0.0032 a minute (its price is by the token; `SPEAKERS_PRICE` uses Google's per-minute
    reckoning), logged in Usage like a transcription.
    - **Per recording, when you ask:** "Who said what" in an audio chip's ⋯ menu in the composer
      transcribes it again with speaker labels (one paid call; "Telling voices apart…", × stops
      it). The transcript becomes a line per turn, "Speaker 1: …", numbered as voices first
      speak, and the chip says "2 speakers". Works for a video's soundtrack (8.13) too. The chip's
      word count leaves out the labels (Review 4: "Speaker 1:" counted as two words a turn).
    - **"Name speakers…"** then names them: "Speaker 1" becomes "Sam" in what the model reads
      (`namedTranscript`), and in What the model reads. The transcript keeps its labels, so names
      can change; one left empty stays Speaker N. Saved with the message (`audio.names`).
    - **Longer than 15 minutes** (Google's limit with speaker labels) goes in 15-minute parts,
      cut on the Mac with `avconvert` (`splitAudio`); each part starts with a line saying where,
      and that its speaker numbers start again, since Google numbers each part afresh. Name
      speakers… says so for such a recording: a name is only sure to fit in the first part. Each
      part is logged in Usage once it's done, so parts paid for before a later one fails, or you
      stop it, still count (Review 4: nothing was logged unless every part worked).
    - **Google's reply has the labels, the AI SDK's transcript doesn't:** `transcribe()` keeps
      each segment's text and times but drops its `speaker`, so `labelSpeakers` calls the model's
      `doGenerate` and reads the reply's `word_info` annotations itself.
    - **Not in local-only mode,** which says why; no Gemini key says to add one. Mock answers with
      two scripted voices in development, only when no real provider has a speakers model. Mock
      now comes last for transcription too, even on a chat that uses it, as its comment always
      said (`firstModel` in `core/ai/models/registry.ts`).
    - Checked live: a 16-second two-voice clip (two macOS voices), turns and both voices exactly
      right, about $0.001.
  - **Cost:** nothing on the Mac, logged in Usage at $0. OpenAI's is $0.0045 a minute, logged in
    Usage as a Transcription under the chat it was for. The
    price is in `shared/audio.ts`, since models.dev doesn't list transcription models.
    `gpt-transcribe` doesn't say how long the audio was, so the UI reads the length from the file
    (the window's CSP allows `media-src blob:` for it; a browser-made WebM needs a seek to the end
    first). When the window can't, main asks macOS's `afinfo`; a copy that had to shrink is an
    M4A, which it always reads. When nothing can tell (an Ogg file), Usage counts the call as
    unpriced rather than free.
  - **In a saved prompt, transcribed once when you add it** (6.26), in Settings → Saved prompts:
    its chip says "Transcribing…", then its length and words. The transcript is saved with the
    prompt (`prompt_attachments.extracted_text`) and copied into each message the prompt sends, so
    running it never transcribes again. Usage logs it with no chat. It's view-only, as in chats
    (⋯ What the model reads). × while it's transcribing leaves it out, though it's paid for.
  - **Not in a folder's ticked files:** it would be transcribed again each time. Attach audio on
    its own. Typed as `@path`, it gets the same "Transcribing…" chip.
  - **Recorded for the inspector** (6.25), with Record requests on, in a view of its own: the list
    names the file; Sent shows the audio (name, type, size, never its bytes) and any options;
    Transcript shows the text, the language heard and each segment's timing; the facts are its
    time, the audio's length and its cost. No Diff, Replay or Stream: it sends a file, not the
    chat, and comes back whole. The audio's chip doesn't link to it; the list is enough. The AI
    SDK has no transcription middleware, so `RequestRecorder.wrapTranscription` wraps the model by
    hand.
- **A folder goes as its file tree plus the files you tick,** the way Repomix packs a repo and
  Claude.ai's GitHub import picks files (`core/ai/context/folder.ts`, `shared/folders.ts`). See
  [concepts/context.md](concepts/context.md#folders).
  - **Three ways in:** ⌘K → Attach folder… (macOS's folder dialog), dropping a folder on the
    composer, or typing `@path` in a message. The attach button's menu has Folder… too.
  - **`@path`** starts at the chat's linked folder (8.1), or your home folder without one
    (`@src/app.ts`, `@~/dev/app`), or is a full path (`@/tmp/x`); `@"~/My Folder"` for one with
    spaces. A bare `@name` needs a `/`, so `@liam`
    stays a name. A space after it attaches what's there, and so does sending; a path to a file
    attaches the file. Once it attaches, the text says `@app` (or `@notes.txt`) instead, the name
    the attachment has, so the model can match it to `<folder name="app">` and doesn't get a full
    path with your username in it. It changes in the composer rather than only in the request, so
    what you see is what's sent. Sending first waits for the `@path`s being looked up, so a space
    and ↩ straight after still attaches. An `@path` that came in pasted text is attached by ↩ too,
    but sending stops there once ("Attached notes.pdf from what you pasted. Press ↩ again to send")
    so you see the chips first: you didn't write that text and may not have read all of it. One you
    typed goes in one ↩, since you know what you named. A path to a file that may hold secrets
    (`.env`, `id_rsa`) isn't attached by sending at all: ↩ says so, a second ↩ sends it as text,
    and a typed space after it still attaches it. A path with nothing there stays as you typed it, quietly, since
    `@types/node` or `@/lib/api` in a coding question isn't meant as one.
  - **The `@` menu** (8.2, `core/folders/mention-search.ts`, `MentionMenu.tsx`) opens as you type
    `@` at the start of a word, as Claude Code's does, and narrows as you type. Nothing attaches
    unless you pick: Esc closes it, and a space ends it, so `@liam` as a name costs nothing.
    - **A word searches every file and folder in the chat's folder fuzzily**, following
      .gitignore, with the name ranked before the rest of the path: "chatserv" finds
      `src/core/chats/chat-service.ts`. Before you type, it lists the folder's top level. The
      listing is reused for 30 seconds, so each key doesn't walk the folder again.
    - **A path steps through folders** instead, like Tab in a shell: once what you type has a `/`
      or starts with `~`, `/` or `.`, it lists that folder's contents, those starting with what
      follows first, everything in it (ignored ones too, since you went there), hidden ones once
      you type a dot.
    - **Without a linked folder,** a word searches the recent folders Link folder… lists, then
      your home folder's top level; `~/` steps through your home folder.
    - **↩ attaches the one picked,** as a space after a typed `@path` does, so it becomes `@name`
      as a link. **Tab writes its path in**: a folder's with a `/`, so the menu goes into it and
      you keep typing. A file in the folder's top level is written `@./README.md`, so it still
      reads as a path rather than a name. While the list for what you just typed is on its way,
      ↩ and Tab wait rather than pick from the one before.
    - **A text file, code file or folder it attached is a link in the text, not a chip** (Liam's
      list, as T3 Code has; `composer-mentions.tsx`): its icon where the `@` is, then its name, in
      blue (`--mention`). Not the red underline the app's links had then: beside spelling's red
      squiggle it read as a mistake (Liam's list).
      - **A plain click puts the caret there; ⌘-click opens it**, as in an editor: Quick Look for
        a file, its file picker for a folder. Clicking into the name to add `:41-44` is what you
        do most, so it can't open something.
      - **It goes only while its `@name` is in the text** (`sentAttachments`, lib/folders.ts).
        Delete or edit the name and it isn't sent; ⌘Z or typing it back brings the link back, as
        does picking it again. It stays in the draft meanwhile, unseen, rather than going: one
        keystroke inside a name shouldn't throw a file away for good.
      - **A PDF or Office file keeps its chip**, as images, audio, video and pages do: it shows
        pages, a scan being read, Send as text or a page limit, which a link can't.
      - **VoiceOver** hears the text box's `@ROADMAP.md` and a description listing what the links
        attached and what ⌘-click does.
      - **How it's drawn:** a text box can't hold an icon, so its own text goes see-through and the
        same text is drawn on top, as wide as the text box's text (less its scrollbar while it
        scrolls) and scrolled with it. The icon fits in the `@`'s width so every letter stays where
        the text box has it; typing, selecting and ⌘Z stay the text box's.
  - **Link code: a few lines of a file** (8.3, `shared/linked-lines.ts`,
    `core/folders/linked-code.ts`). `@src/app.ts:30` is one line and `@src/app.ts:30-40` a range:
    a dash, since editors read `file:30:40` as line 30, column 40.
    - **Sent like a file:** a text attachment named `src/app.ts:30-40` (its path in the chat's
      folder, or its own name outside it), so the model gets `<file name="src/app.ts:30-40">` with
      each line after its number (` 9 | …`), and can say "line 34" and mean the file's line 34.
      In the composer it's a link like any `@` file. Exactly the lines, nothing either side:
      widen the range if the model needs more. The lines are copied when they attach, so the
      chat still makes sense after the file changes.
    - **Typed,** it attaches on a space or when you send, like any `@path`. A bare file name
      counts with its lines, `@README.md:41-44`, though a bare name doesn't on its own: the `@`
      menu writes a file in the folder's top level as `@README.md` once it attaches, and you add
      the lines after it. That swaps the whole file for the lines, read from where the file was
      picked (`docs/ROADMAP.md`, not the folder's top), and the text then names them by that
      path: `@docs/ROADMAP.md:41-43`. A range past the end
      stops there; one that starts past it says how long the file is. With no file before the
      `:`, the whole is tried as a name (`@notes:2`). Up to 2,000 lines, and text files only (up
      to 20 MB, since only the lines are sent). The `@` menu steps aside once you type the `:`.
    - **Pasted on its own** (`src/app.ts:30-40`, as an editor's "Copy path with line" gives it),
      it's offered in a bar, "Attach lines 30–40 of app.ts", the way a pasted link is offered as
      a page. Nothing attaches unasked; attaching turns the text into the mention. It needs a file
      name with an extension, so "10:30" isn't one.
    - **The "Link code…" dialog** (⌘K, and Code lines… in the attach menu): find the file as the
      `@` menu does, then click a line in the preview to start there and ⇧-click to end, or type
      the numbers. It shows the first 10,000 lines; later ones take typed numbers.
- **Clicking an attachment opens the original,** in the composer, on a sent message and in a saved
  prompt (`renderer/src/lib/attachment-actions.ts`).
  - **Files go to Quick Look,** macOS's preview panel, over the window (Electron's `previewFile`):
    images zoom, PDFs and Office files page through, audio plays. A page from a link opens in your
    browser, and a sent folder shows its tree. A folder in the composer still opens its picker.
  - **⋯ on hover, or a right-click,** has the rest: Quick Look (or Open the page), **What the model
    reads** (a transcript, a PDF's or Office file's text, a page's Markdown), **Open in its app**
    (the app macOS opens that kind with) and **Save as…**. For something still in the composer,
    What the model reads is there once the text is known: audio and pages.
  - **Keyboard:** Tab reaches each chip; Space or ↩ opens it, and Esc closes Quick Look.
  - **The window stays open while Quick Look shows,** though the panel takes focus. macOS doesn't
    say when the panel closes, so the window keeps itself until it has focus again. Clicking into
    another app only drops the panel behind it, so when pockagent stops being the active app,
    the panel closes and the window hides, as it would have without Quick Look, unless pinned.
  - **Copies on disk:** Quick Look and other apps need a file, so opening one writes a copy to
    `pockagent-attachments` in the temp folder, one folder each. It's emptied at quit and again at
    launch, so nothing you attached lingers there.
  - **A copy's name can't make it run** (`core/lib/file-name.ts`). A name comes from a page's
    title, a link or a file you dropped, and Open in its app hands it to macOS, which runs a
    `.command` in Terminal and opens what a `.webloc` points at. So a page is always written as
    `.md`, and a name ending in an extension macOS runs, installs or follows (`.command`, `.tool`,
    `.terminal`, `.webloc`, `.app`, `.pkg`, `.dmg`, `.jar` and the like) gets `.txt` after it, for
    every copy and Save as…. A linked file is named that way from the start. A list can miss one,
    so a copy opened in its app and a file saved with Save as… also get the quarantine flag a
    browser puts on a download (`com.apple.quarantine`), and Gatekeeper asks before anything in
    it runs. Characters that flip
    text direction are dropped, so a name can't pass for something it isn't.
- **⌘K has every way to attach,** to the chat on screen: Attach clipboard, Attach file…, Attach
  screenshot, Attach page… and Attach folder…. Separate commands rather than one "Attach…" page,
  side by side, so typing "att" lists all five, recents remember the one you use, and each can have
  a shortcut in Settings (none by default). The composer and ⌘K share the code
  (`renderer/src/lib/attach.ts`), and each way adds to the draft of the chat it started in, even if
  you switch chats while it works.
  - **Attach clipboard** attaches what the clipboard chip would, text as `Clipboard.txt` or the
    image, even after you've dismissed the chip. It's always listed, since ⌘K would have to read
    the clipboard every time it opens to know; with nothing there, or a password manager's private
    copy, a toast says so.
  - **Attach file…** opens macOS's open dialog for one file or several, and attaches each through
    the same code as a paste or a drop (audio gets "Transcribing…").
  - **Attach screenshot** hides the window while you pick, the same picker as ⌃⌥S, and brings it
    back where it was with the shot in the chat's draft. ⌃⌥S still starts a new chat with it.
  - **Attach page…** is a ⌘K page with a field for the link, filled in and selected when the
    clipboard holds one, so ↩ attaches it and typing replaces it. A link typed without a scheme
    (`example.com/post`) gets `https://` (`typedUrl` in `shared/pages.ts`). ↩ closes ⌘K and the
    composer shows the page's "Fetching…" chip, as the paste offer does.
- **The attach button is a menu of the same five:** File…, Clipboard, Screenshot, Page… and
  Folder…, each running its ⌘K command and showing its shortcut if you gave it one. Clicking it
  no longer opens the file dialog straight away, so the other ways show where you look with the
  mouse, as ChatGPT's and Claude's + buttons do. File… is first: one more click, or ↩ ↩ from Tab. The
  keyboard goes back to the composer afterwards, apart from Page…, which opens ⌘K for the link.
- **Picking several files at once attaches them all.** The attach button's file input was cleared
  while its files were still being read, so only the first used to arrive. The button now uses
  Attach file…'s open dialog instead.

### Folders, projects and handing off

- **A message can link another chat** (8.4, `renderer/src/lib/link-chat.ts`, `ChatService.summarise`).
  - **On the message, like a file:** a chip in the composer that goes with that message and stays
    in its history, so it's clear what the model got when. Not on the chat, sent every time.
  - **As its summary by default,** written by the small summary model when you link it (one small
    call, logged under the linked chat; the chip says "Summarising…" meanwhile), and saved with
    the link, so it isn't written again unless you ask. The chip's menu sends the full text
    instead (the chat as Markdown, as Export writes it, up to half the model's room) or writes the
    summary again. The model gets `<chat title="Lisbon plans" form="summary">`.
  - **Ways in:** ⌘K's Link a chat… (every chat but this one), the `@` menu (your latest three
    before you type, or up to three whose titles match a word, below the files and projects),
    pasting a chat's link, and "New chat linked to this one", which opens a new chat with this
    one's chip ready and its folder.
  - **From `@` or a pasted link, it's in the text, not a chip** (Liam, 24 Dec): written as
    `@Its title`, spaces and all, and drawn as a link with a chat icon, as a mentioned file is.
    ⌘-click opens the chat, keeping this one's draft. Deleting the text unlinks it, as with files.
    In the sent message the title is a link that opens the chat in the app, with no asking, as
    any `pockagent://chat/…` link in a message now does. ⌘K's Link a chat… and "New chat linked
    to this one" still add a chip, since they don't write anything in the text.
  - **The chip opens the chat.** A linked chat lists what links to it: "Linked from" in Chat info,
    and ⌘K's "Chats that link here (2)…" while there are any (`linkedFrom` in the chat store, from
    each link's `chatId`).
  - **Temporary chats stay out:** Link a chat… and the `@` menu don't list them, and "New chat
    linked to this one" isn't offered in one, since its summary would be saved in the new chat.
    A full text over 2 MB is refused when you link it, as sending would refuse it.
  - Saved prompts can't hold a linked chat yet, as with folders and pages.
- **`!` commands run on your Mac and attach what they print** (8.5, `core/shell/shell-command.ts`,
  `renderer/src/lib/shell.ts`), like Claude Code's bash mode: `!git diff`, then ask about it.
  - **↩ runs it; it doesn't send.** The `!git diff` line leaves the text box and a chip with its
    output takes its place (other text stays); the next ↩ sends, so you ask your question about
    what it printed. Removing the chip while it runs stops it.
  - **Only what you type.** A draft runs only when you typed its leading `!` yourself; pasted
    text starting with `!`, or a recalled message, goes as text. While it's armed, a line above
    the composer says what ↩ will do. An `@` on its line is the shell's, as in
    `npm i @types/node`, so neither the `@` menu nor a space attaches anything there.
  - **Where:** the chat's linked folder (8.1), or your home folder without one, like a new
    Terminal window. In your login shell (`$SHELL -l -c`), so its profile sets PATH and `git`,
    `pnpm` and the rest are found. No pager (`PAGER=cat`), no colours (`NO_COLOR`, and escape
    codes stripped), no input.
  - **Asked once per folder.** The first command in a folder asks "Run commands in ~/dev/app?",
    saying it can change files there as Terminal can. Yes is remembered in `state.json`;
    Settings → Privacy lists the folders, each with Remove. Main asks, in a macOS dialog on the
    window (`shell.ask`), and only main adds to the list: the window can take a folder off it
    (`shell.forget`) but not put one on, and main refuses to run in a folder that isn't on it. So
    a window that's been taken over still can't run a command where you haven't clicked Allow.
  - **Limits:** stopped after 30 seconds (the chip says so, with what it printed so far), and
    its process group goes with it, so `npm run` and its children stop too, even ones left
    running in the background after the shell itself has finished (`npm run dev &`), which
    would otherwise hold its output open. Removing the chip stops it the same way, even before
    it has started, and so does quitting pockagent. Output past 60,000 characters keeps the first two thirds and the last
    third, with a note between, since a build's errors are at the end.
  - **What the model reads:** a text attachment named `$ git diff`: the command, the folder by
    name (not its full path) and how it ended (`exit code 1`, `stopped after 30 seconds`), then
    the output. The secrets check (7.1) reads it like any text you send.
  - **The picker** opens straight away from ⌘K or a drop, but not for `@path`, so it doesn't
    interrupt your typing; click the chip to open it. Several folders dropped at once open none.
    **Nothing is ticked at first**, so a folder sends only its tree unless you choose more.
    Ticking a folder ticks its files, except lockfiles and files that may hold secrets (`.env`,
    keys, `.npmrc`), which are listed with a warning and ticked one at a time. It has a search,
    and counts tokens as you tick against what the files can take.
  - **The tree** is names only, folders first, indented two spaces, under no full path: the path
    has your username in it, and a model with no tools can't use it. An ignored folder gets one
    line (`node_modules/ (ignored)`), a symlink is listed but not followed. Past 1,000 lines the
    deepest folders shrink to one line with how many files they hold, and listing stops at
    20,000 entries.
  - **Ignored:** `.gitignore` files at every level and `.git/info/exclude`, with the `ignore`
    package, plus a built-in list of dependency, build and cache folders (`node_modules`, `dist`,
    `build`, `.venv`, `target` and so on). `.git` and `.DS_Store` aren't listed at all.
  - **Limits:** each ticked file has the limit it would have alone (2 MB of text, 20 MB for a PDF
    or Office file), and a ticked PDF, Office file or image goes the way it would alone. Up to
    200 files, and together no more than half the model's room, as for PDFs. PDFs and Office
    files are counted once read, when you press Attach.
  - **Sent as** one `<folder name="app">` block with the tree, then each ticked file as an
    ordinary attachment named `app/src/index.ts`. The files are read when you tick them and saved
    with the message, so the chat still makes sense after they change. A sent message shows one
    chip, "app · tree + 3 files".
  - **They go as they are when you send** (8.12, `freshenDraft` in `renderer/src/lib/folders.ts`).
    Sending lists each folder's tree again, so files added or deleted since show in it, and reads
    again each ticked file that has changed since it was read (by its time and size, so
    unchanged ones cost one quick check). Files attached by `@path` or the `@` menu do the same;
    linked lines (Link code) stay as you picked them, so their numbers can't drift onto other
    code. Changed files just go fresh, with nothing to confirm. One that's gone, or can't be read
    now, stops ↩ once ("notes.md is gone since you attached it"), and the next ↩ sends without it.
    A folder whose handle main has forgotten (past 100) keeps what was read. A message queued
    behind a running reply is freshened when you press ↩, not when it goes. A file read again
    keeps what you chose for it, a PDF as text or an Office file without its pictures (8.10), and
    one Pages, Numbers or Keynote exported (8.11) is read again as the file it came from, since
    that's what changed (end-of-phase review: the choice was dropped, and the export failed to
    read, stopping ↩).
  - **Main only reads files inside a folder you picked, dropped or typed,** by a handle it gave
    out, and refuses `..` and symlinks that lead outside it. It keeps the last 100 handles; a chip
    older than that says to attach the folder again. Saved prompts can't hold a folder or a page
    yet: they have nowhere to keep a page's link or a folder's ticked files.
- **A chat can be linked to one folder, its working folder** (8.1, `core/folders/working-folder.ts`).
  It's where `@` paths, Link code and `!` commands start, the way a terminal's current folder is
  where relative paths start. **Linking sent the model nothing** (no path, no tree, no files)
  until Liam's list, below. See [concepts/context.md](concepts/context.md#a-chats-working-folder).
  - **The model is told about it** (Liam's list, 17 December 2026, Liam's choice as recommended:
    "a way to tell the model what folder I optionally want chat to pertain to"): its name, its
    path from your home folder (`~/dev/mangle`, so your user name stays out) and its files near
    the top as a tree, at most 100 lines (`folderOutline`, OUTLINE_LINES; the deepest folders
    shrink to a line first), in one `<folder name="…" path="…">` block in the system prompt after
    the project (`folderText`, `folder.md`). The line above it says the model can't open the
    files and should name one for you to add with `@`. A few hundred to a couple of thousand
    tokens a request, the same each time, so the prompt cache keeps it cheap. Listed at most once
    a minute per folder (`ChatRunner.folderContext`), as the composer's size bar builds the context
    as you type. Not for Claude Code working in the folder, which sees it itself, nor a folder
    that's gone. Name only, or nothing as before, were the other choices.
  - **Its branch and changes** (15.11, Phase 15 group D): in a git repo the tag says the branch
    (or the commit when HEAD is detached) and how many files have changes not committed
    (`branch="…" uncommitted="2 files"`, `folder-git.md`), so "what's on this branch?" needs no
    command. The chat's own worktree's, marked `worktree="own"`, when its files are there
    (`filesFolder`). `git status` is kept 5 seconds per folder (`ChatRunner.folderGit`), not a
    minute like the outline, so a branch you just switched shows. Not for Claude Code or Codex
    working in the folder, which run git themselves; Claude Code's own system prompt already
    starts each session with the branch and `git status`.
  - **A new chat offers it:** a "Folder" chip in its header, beside Temporary, opens Link
    folder…; once linked it shows the folder's name, as for any chat. Before, only ⌘K found it.
    Its tooltip says it the way Claude Code users know it (Liam): "Work in a folder, like a Claude
    Code project: the model knows its files, and @ finds them".
  - **New chats start with none,** rather than the folder of the chat you were in or a default:
    each chat links its own, and Projects (8.6) will cover "every chat in this repo". A new chat
    keeps the folder you link before its first message, like its model.
  - **Linked from ⌘K's Link folder…** (no default keys; it ranks up as you use it). The page lists
    recent folders, searched by name and path, and takes a path the way `cd` does: `~/dev/x`,
    `/opt/x`, or relative to the chat's folder (`apps/item`, `../mangle`), or your home folder
    without one. It has "Choose a folder…" (macOS's dialog) and Unlink. Once linked, ⌘K says
    "Folder: pockagent", and Unlink folder is a command of its own.
  - **Link folder… is a folder browser** (Liam's list, 17 December 2026, Liam's choices, all as
    recommended, after T3 Code's): Liam didn't like the page, two lines a folder and most of them
    T3 Code's worktrees, and a typed path that only offered itself. Now the search holds a path,
    `~/` for a new chat or the linked folder's parent (so a folder beside it is a key away), and
    lists the folders in it (`folders.browse`, `listFolders`), picked by what's typed after the
    last `/` (`browsePath`). ↩ goes into one, ⌘↩ links it, ⌫ at a `/` goes up (`folderAbove`;
    from `~/` to the folder home is in), and "Link this folder" first links the one you're in.
    Hidden folders show only once you type a `.`. Recent comes first before you type: five, one
    line each with the folder above in grey, leaving out any in a hidden folder (`inHiddenFolder`:
    `~/.t3/worktrees`, `~/.claude`), which the `@` menu and links still use. Without a path,
    typing searches them, as before. Choose in Finder… stays, and Unlink and the project's rows
    show before you type. The footer says Open ↩ and Link ⌘↩ on a folder, and in the expanded
    window the preview lists what's in the highlighted folder, as Finder's next column would.
    The page waits for its first answers before showing rows, so ↩ starts on the first recent
    folder rather than on Choose in Finder….
    After the blind review (Liam's list, all as recommended): ↩ goes into a folder on every row,
    a recent one too (with a chevron), and ⌘↩ links it, where ↩ had linked a recent folder and
    opened any other; Recent is three in the small window, so the folder you're in shows below
    it; rows are a line each, closer together than ⌘K's other pages; the group says "In
    Documents" (or "In your home folder") rather than repeating the path; and VoiceOver hears
    where you are and how many folders there are as ↩ and ⌫ move you (a polite live region).
    The second round: rows are 30 px (`py-1.5!`; the dialog's own padding had overridden the
    page's), and apps, libraries and other packages aren't listed (`PACKAGE` in
    `working-folder.ts`), as Finder shows them as one file.
    Typing finds any folder you've used (Liam, 23 December 2026: liamo.co, not in the top three,
    took typing its whole path). What's typed after the path also searches every recent folder
    by name, up to eight, not only the folder you're in; without a path it searches them by name
    and path, also up to eight. When a folder where you are matches, it comes first, so typing a
    path (`~/Doc`) still goes into Documents. When only a used folder matches, it comes first and
    ↩ links it. A used folder inside the one you're browsing shows only in that folder's list.
    A whole path to a folder that's there (`~/dev/app`, `/Users/me/dev/app`, no `/` after it)
    puts "Link ~/dev/app" on top and highlights it. ↩ links what you typed and doesn't go a level
    deeper (Liam: ↩ "can accidentally go a level deeper than intended"); → or the folder's row
    below still go in. A whole path pasted (from `/` or `~`) takes the search's place, so it
    needn't be cleared of the `~/` it opens with first, and Terminal's quotes or `\ ` escapes and
    `file://` URLs come off (`pastedFolderPath`). Only a paste: typing is never rewritten.
  - **Recent folders** are the folders your chats are linked to, plus the ones Claude Code and
    Codex have worked in: each session file under `~/.claude/projects` and
    `~/.codex/sessions` records its `cwd`, read from its first 64 KB on this Mac only (the newest
    session in each Claude Code project, the newest 300 Codex sessions). Most recently used first,
    up to 200, leaving out folders that are gone and temporary ones (`/tmp`, `/var/folders`).
    A git worktree is listed as its repo, once, as used when its newest worktree was: its `.git` is
    a file whose `gitdir:` points into the repo's `.git/worktrees/` (`worktreeRepo`, one small read
    a folder, no git). Why: agents make one a branch, and Liam's 59 recent folders were 33
    worktrees. The folder the chat on screen is linked to stays as itself, worktree or not, and so
    does one a pockagent link opens, and the `@` menu doesn't offer that chat's repo as another
    project. A worktree with no `<repo>/.git` to find the repo by (of a bare repo, a
    `--separate-git-dir` repo or a submodule) is listed as itself. ⌘K → Worktrees… still lists
    them all. Attach folder…'s dialog opens in the chat's folder.
  - **The header shows it** as a chip with the folder's name, its full path on hover. Clicking it
    opens Link folder…. A folder that's since been moved or deleted shows a dashed red chip that
    says so, checked when the chat opens.
  - **You can change it as the chat goes,** like `cd`. Each message keeps the folder it was written
    in (`messages.folder`), and a quiet line in the chat marks where it changed ("Folder:
    ~/dev/mangle", or "No folder"). Linking before the first message isn't a change, so no line.
    Fork and Move to a new chat keep the chat's folder, and a fork's messages keep theirs.
  - **Claude Code ran in its empty folder** until Phase 9's tools and approvals (9.12): running it
    in the linked one loads the repo's own settings, hooks included, and lets its tools reach the
    files. Without a project it still runs in an empty one (`harness/claude-code/cli.ts`). Linking
    one mid-chat starts its session there from the chat, and a reply can offer the link
    (noticing a chat wants a project, below).
- **Every linked folder is called a project** (Liam, 26 December 2026: "rename folders to
  projects"). The Codex app calls each folder it works in a project, T3 Code does too, and Claude
  Code keeps its sessions by project; two words for nearly one thing was the confusion. So the
  app says Link project…, Unlink project, Open project in…, Copy project path, Find file in
  project…, Chats in project…, the Project chip, No project, and Claude Code and Codex "in a
  project". Only words changed: ids (`link-folder`), stored fields (`chat.folder`), the CLI's
  `--folder` and what the model is told stay as they were, so nothing migrated and typing "folder"
  in ⌘K still finds each one (aliases). A real folder on disk is still a folder: Finder, the
  knowledge, vault and backup folders, Attach folder…, `has:folder`, and folders you browse in
  Link project….
  - **Settings are made when you open them.** ⌘K's Project settings… is on any linked folder; one
    no one has set up yet gets settings named after it as it opens (`openProjectSettings`), as Make
    folder a project… did, which is gone. In a folder inside a project it opens that project's,
    and says its name; "Make site its own project…" is there instead to split it off.
  - **Every project is listed.** Settings → Projects shows the ones with settings, then every
    other folder your chats use (most recent first, with its chat count) with Set up. New chat in
    project… offers both, as Chats in project… already did.
  - **Never your home folder**, or a folder it's in: `projects.create` refuses it now, not only the
    agent-folder rule below, since Project settings… on a chat linked to `~` would otherwise make a
    project of every chat with a folder (`canBeProject`).
- **Projects are folders** (8.6, `shared/projects.ts`): a folder you named and gave instructions,
  the way Claude Code works on a folder, not a group of chats as in Claude's Projects. A chat
  linked to the folder, or to a folder inside it, is in the project; with one project inside
  another, the closest wins. So a chat joins and leaves a project as its folder changes, and Fork
  keeps it in. Liam's choices, all as recommended, bar the first:
  - **You make a folder a project,** from ⌘K's "Make folder a project…" or Link folder's page,
    which names it after the folder and opens its settings. **Except agent folders,** Liam's
    addition: linking a folder that Claude Code or Codex already works in (it has a CLAUDE.md or
    AGENTS.md, or their session files name it, as recent folders read them) makes it a project
    then, named after the folder, with its CLAUDE.md sent. Nothing appears until you link it, so
    the list holds folders you use here. Never your home folder, or a folder it's in (Review 3):
    Claude Code is often run there, and a project there would take in every chat with a folder.
    Making a folder that's a project already a project gives you that one back, so a folder is
    never two projects.
  - **Settings → Projects** holds each one: name, folder (with Relink, and "Folder missing" when
    it's gone), instructions, pinned notes, the CLAUDE.md switch, and the model, thinking and
    persona new chats start with. The model picks the account too (8.16). ⌘K's "Project
    settings: mangle" opens the chat's. The header's folder chip shows the project's name.
  - **What it sends:** its instructions and notes, in the system prompt after yours, as one
    `<project name="…">` block (`projectText` in `core/ai/context/build-context.ts`). Its folder's
    name, path and tree go on their own, as for any linked folder (Liam's list). The folder's **CLAUDE.md and AGENTS.md** go too only
    with the project's switch on, off by default but on for an agent folder made by itself: they
    were written for coding agents ("run pnpm test"), noise in most chats. They're read again at
    each send, and one that's a copy of the other goes once (`core/folders/projects.ts`).
  - **New chats:** ⌘K's "New chat in project…" starts one linked to its folder, with its model,
    thinking and persona, and a toast says which. ⌘N still starts with no folder. Linking a
    folder inside a project to a new chat before its first message takes its defaults too. A chat
    that's already going keeps its own; only the instructions and notes change for it.
  - **Deleting a project** leaves its chats and their folders as they are; they stop getting its
    instructions. Chat info has a Project line.
  - **Instructions and notes are checked for secrets** before they're saved, as a chat's pins and
    system prompt are (7.16): saving stops once to offer masking them (notes from Review 3).
  - Projects are kept in the encrypted database (`projects`), the notes as JSON in their row. A
    deleted one is erased with deleted saved prompts, as nothing points at it.
- **Continue on…** (8.8, `shared/handoff.ts`, `main/api/handoff.ts`): hands the chat to another
  app to carry on in. Liam's choices, all as recommended, and every app offered:
  - **The apps, each the way it takes a handoff** (checked against the installed apps,
    2026-12-12): **Claude Code** in Claude's desktop app, `claude://code/new?q=…&folder=…` (up to
    30,000 characters, not starting with `/`); **Codex**'s app, `codex://new?prompt=…&path=…`;
    **Claude**, `claude://claude.ai/new?q=…` with the desktop app, else `claude.ai/new?q=…`;
    **ChatGPT**, `chatgpt.com/?q=…`; **T3 Code**, which has no prompt link yet, so the handoff is
    copied and `t3code://app` opens it; and **claude or codex in your terminal** (Settings →
    Terminal, below), in the chat's folder running the CLI. Only apps on this Mac are listed (an
    app handling its link, or the CLI), the one you used last first.
  - **A summary by default:** the summary model's (6.7), whose prompt is already written for
    "someone who never saw it, a person or another model" to pick up from, then your last message
    word for word. ⌘↩ offers **the whole chat**: Claude Code, Codex and the terminals get a
    Markdown file they're told to read (in a `handoff` folder beside the chat's editor copy, which
    a new editor copy leaves alone; deleted with the chat, and emptied at launch),
    since a whole chat won't fit a link; Claude and ChatGPT get it in the link when it fits.
  - **Ready to send, never sent:** each app gets it typed in, or on the clipboard when it's too
    long for a link or the app has none, and opens empty for you to paste; a toast says which. A
    CLI would send its first argument at once, so the terminal's get it copied too.
  - **The folder goes where the app takes one** (Claude Code, Codex, the terminal, home without
    one).
  - **From ⌘K's "Continue on…"** once the chat has a message, and the sidebar row's ⋯ menu.
    There's no header chat menu, so it isn't there. No default shortcut.
- **Open folder in…** (Liam: "shouldn't I be able to 'open in vscode' from ⌘K?",
  `shared/open-in.ts`, `main/open-in.ts`). The linked folder only, nothing of the chat; Continue
  on… is for that.
  - **The apps on this Mac:** VS Code, Cursor, Windsurf, Zed, Sublime Text, Xcode, Finder,
    Terminal, iTerm, Ghostty and Warp, found by bundle ID through Spotlight (Insiders, Preview
    and older builds too), else where they usually are when Spotlight's indexing is off, asked
    again after a minute. Each shows its own icon, QuickLook's thumbnail of it (`app.getFileIcon` gives every app
    the same generic one).
  - **How each opens it:** `open -b` for most; Finder through `shell.openPath`; a terminal as
    Your terminal (below) says, in a tab where it can. Main checks it's a full path to a folder
    that isn't a package first: a terminal given a script runs it, and Finder given `Tool.app`, a
    folder to `stat`, launches it.
  - **In ⌘K two ways:** "Open folder in…" (shown as "Open mangle in…") lists them, the ones you've
    picked lately first. At the top level, a search that names one ("open in vs", "zed",
    "terminal") lists up to three "Open in …" rows. "open" alone names none, so it doesn't list
    every editor. They come above the commands when the search starts with "open", and below
    them otherwise, so "code" still puts Copy code block first.
  - **No default shortcuts.** Each is a pick in ⌘K; "Open folder in…" can have one in Settings.
- **Your terminal** (Liam, 29 December 2026; `shared/terminals.ts`, `openInTerminal` in
  `main/platform/mac.ts`). Settings → General → Terminal, below Editor, lists the terminals on
  this Mac (Terminal, iTerm, Ghostty, Warp). Until you pick one it's the first you have, Ghostty
  first, as Continue on… only offered Ghostty before.
  - **What uses it:** Continue on…'s "claude in …" and "codex in …", and ⌘K's Open folder in…,
    which keeps every terminal but lists yours first of them, so "open in terminal" leads with it.
  - **A tab when it's open:** Ghostty 1.4's AppleScript `new tab` with an `initial working
    directory` and `command`; iTerm's `create tab with default profile`, then `write text` with
    `cd '<folder>' && '<cli>'`; Warp's `warp://action/new_tab` link. Terminal has no tab command,
    so `do script` opens a window (into the one it opens as it starts, when it wasn't running, so
    there aren't two). A closed Ghostty still opens as a new copy with `--working-directory`.
    Given only a folder, Terminal and a closed iTerm open with `open -b`, needing no script.
  - **macOS asks first** ("pockagent wants to control Ghostty", Automation), once per terminal.
    Told no, or with Ghostty's `macos-applescript` off, Ghostty opens a new copy as before, and an
    open iTerm given only a folder opens a window with `open -b`. Running claude or codex in iTerm
    or Terminal says where to allow it, since there's no other way to run a command in them.
  - **Warp runs nothing:** its link can't take a command, so with Warp picked, claude and codex
    open in the next terminal you have, named as such in Continue on… ("claude in Ghostty").
- **More for a linked folder in ⌘K** (Liam picked all four of the ideas offered):
  - **Copy folder path**, the full path.
  - **New chat in folder** ("New chat in liamo.co", the project's name when it's the project's
    own folder): a new chat linked as Link folder… would, so a project's defaults come too. Only
    from a chat, since a new chat already in the folder has nothing new to start. It starts from
    Settings' model, persona and thinking, not what an unsent new chat had been given (another
    project's, say), then takes the folder's project's (review of #456).
  - **Open on GitHub…** (`shared/github.ts`, `core/folders/github.ts`): the remote (`origin`, or
    the first) read as a GitHub address in any of its forms (ssh, https, with a token). Rows: the
    repo, the folder in it when it isn't the top, the branch and its pull request, or "New pull
    request" (GitHub's compare page) when it has none, then Pull requests, Issues, Actions.
    - **Only what exists on GitHub** (review of #457): the base is the remote's HEAD, else
      whichever of `main` and `master` it has, else unknown and no branch rows. A branch that
      isn't pushed gets no branch or pull request rows, a note saying to push it, and the folder
      link on the base.
    - **The pull request is `gh pr view` with no branch named,** so `gh` finds it as in a terminal:
      through the branch's upstream, or on a fork's parent. A merged or closed one shows as that
      ("#452 … (merged)") rather than offering a new one. It waits on `gh`, so its row comes in
      after; `gh` is looked up once, since finding it starts your login shell.
    - **From a fork** (an `upstream` remote on GitHub), New pull request goes to the parent's
      compare page, from `you:branch`. GitHub only for now: GitLab's addresses differ.
  - **Find file in folder…** (⌘P, as in VS Code, Cursor and Zed): the `@` menu's search
    (`core/folders/mention-search.ts`, .gitignore followed, chats left out). ↩ opens a file in
    Settings' editor (`main/editor.ts`, as Changes, the vault and Open chat in editor do). With
    "Default app", only a document (PDF, image, Office file, text, Markdown) goes to its own app;
    code and anything else goes to the first editor you have (VS Code, Cursor, Windsurf, Zed,
    Sublime Text, Xcode), else TextEdit, as text (`core/folders/open-with.ts`). Its name and mode
    are read after following a link. So nothing runs: a `.py` through Python Launcher, a `.webloc`
    pointing at a `.command`, a script marked executable (the review of #458; Changes' Open in
    your editor had the same hole). Rows from the last search can't be picked while the next one
    runs, so a quick ↩ doesn't open the old top row. ⌘↩ attaches it as
    `@path` would (audio and video through their own steps), ⌘Y shows it in Quick Look with ⌘K
    left open, and ↩ on a folder goes into it. The footer says all three.
- **Chats by folder** (8.7, `shared/chat-filter.ts`). Liam's choices, all as recommended:
  - **The sidebar can show one project's or folder's chats.** A chip above its search, "All
    chats ▾", lists your projects, then the other folders chats are linked to, each most recently
    active first with how many chats it has (archived ones too, temporary ones never: they're in
    no list, so their folders aren't offered). A project's chats include those in folders inside it
    (the chats it holds, so a nested project keeps its own); a folder's are those linked to exactly
    it. Search searches within it ("Search mangle chats"), and × goes back to all.
  - **It lasts until you clear it,** across restarts (state.json `chatFilter`). Opening a chat
    from elsewhere (⌘K, ⌃Tab) leaves it on. While it shows a project, "New chat in mangle" sat
    under the search; since Liam's list, the sidebar's New starts one there. ⌘1 to ⌘9 still go by
    every bookmarked chat.
  - **Rows say where a chat is:** its project's name, else its folder's, small and grey, in the
    sidebar and ⌘K's chat lists. Left off while the sidebar is filtered, where every row would say
    the same.
  - **⌘K finds chats by folder:** Open chat… also matches a chat's project name and folder path
    ("mangle" finds the chats in `~/dev/mangle`), after the title and message matches. "Chats in
    folder…" lists your projects and folders; picking one sets the sidebar's filter and lists its
    chats.

### The chat window and the sidebar

- **Sidebar loose ends** (12.19b, Liam's choices, all as recommended):
  - **Each chat keeps its scroll position** for the session: back on a chat you'd scrolled up
    in, it's where you left it (`scrollPlaces` in `MessageList.tsx`); one you'd left at the
    bottom opens at the bottom, with any newer reply. Sending and ⌘K's latest message still go to
    the bottom. Gone when pockagent quits.
  - **No folder and Changed files** close the sidebar's filter: No folder once some chats have a
    folder (before that it's every chat), Changed files once a reply has changed files.
  - **Chats that changed files** have a small code icon before their title, and `has:changes`
    finds them. A chat is marked once a reply with a `changes` part (9.16) is saved, as
    `changed_files` on the chat, so listing chats needn't read every message; a migration marks
    the ones from before. Tools being on isn't enough: the mark means files changed.
  - **Archive in one click:** pointing at a row shows Archive beside ⋯ (Unarchive on an
    archived row). Its folder's name and tags make room while you point, so the title stays put;
    Tab reaches it too.
  - **How long a reply has run,** "5s", "1m" beside the spinner and on ⌘K's Running page
    (Liam: "1s, 2s, 3s... 59s, 1m"; it was a clock, "1:12", until then): seconds for the first
    minute, then whole minutes, then hours. The status tracker stamps a busy status with `since`
    as a chat becomes busy and keeps it through summarising, retries and waiting for you
    (`formatRunning` in `shared/format.ts`, `RunningTime`), ready for "Longer `!` commands"
    (Ongoing) to use too.
- **The empty chat stays put** (Liam's list: closing the app's chip pushed the greeting down). It
  was centred in the room above the composer, so anything that changed the composer's height (the
  chip of the app you came from, attachments, a long draft) moved it by half as much. In an empty
  chat the composer now lies over the bottom of the window, out of the layout (`ChatView`), and
  the greeting keeps room for one of its usual height (`USUAL_COMPOSER`, about 84 px), so nothing
  the composer holds can move it; with messages, the composer takes its room as before. A first
  try moved the greeting by the composer's measured height (`--composer-height`): it still jumped
  17 px for two frames, as the measurement comes a frame late, and settled 2 px off (Liam: "still
  happens"); measured frame by frame, the greeting now doesn't move at all.
- **Phase 12's leftovers, after the review of Liam's list** (Liam: "yes", to taking them on before
  a third round; all as recommended):
  - **Tables and code stay in the reading column** (12.23's widening undone, above).
  - **An error card is the app's card, red only in its icon** (`ErrorBox`): red text, edge, fill
    and button at once read as alarm rather than what to do next.
  - **A stopped tool says so once.** Its line under the tool ("It was waiting for your yes when
    you stopped the reply") stays; the row's "Stopped" goes when a tool says why, and the line's
    own Try again went, as the row's Regenerate does the same.
  - **Dialogs use the app's 32 px buttons** (`DialogFooter`), not shadcn's 36 px, the only place
    they were bigger, and text boxes have no resize grip (they grow with their text).
  - **The System prompt dialog says what the field is for first** ("What this chat's model reads
    before your messages."), then where its text comes from now.
  - **Tooltips take the toasts' colours** (`--toast`, `--toast-foreground`, `--toast-border`):
    white with an edge in light, raised grey in dark, as macOS's own are. The inverse bubble was
    the brightest thing on a dark page, and the two kinds of floating surface disagreed. No arrow,
    as it can't carry the edge.
  - **A tooltip is as wide as its words** (Liam's list, 19 December 2026: "too much padding on
    right"). Lines wrap balanced inside a max-width (18rem), which left the box at that width with
    a gap on the right. `snugWidth` (`components/Tip.tsx`) halves its way to the narrowest width
    that takes no more lines, so the padding is the same on both sides. Both kinds share one look
    (`TIP_CLASS`): Radix's and `TitleTips`'.
  - **Shortcuts in a tooltip are keys** (Liam: "code blocks for shortcuts"): "⇧⌘N" shows as a small
    keycap, as ⌘K's footer has them (`splitShortcuts`, `lib/shortcut-text.ts`), and one alone in
    brackets, "(⇧⌘N)", loses them. Every `title` and plain-text tooltip gets it, none edited.
  - **⌘K's chat rows look like the sidebar's:** the first tag as a pill (`TagPill`), the folder by
    its icon, and "2m" for how long ago (the full "2m ago" for VoiceOver). A search's matches in
    snippets are bold, as in titles, not a pink fill.
  - Left as they are: ⌘K's top level opens on Provider (its order also drives the command tests),
    "Your plan" stays green (Review 2: cheap as good), and the newest reply's labelled row
    (12.23; older replies' rows already show on hover).
- **After the review's third round** (Liam: "make these fixed and run a fourth"):
  - **The keyboard's focus ring is solid:** 2px of the brand's red, 1px outside the control, in
    the global rule, shadcn's buttons and switches, chips and sidebar rows. It was 3px at 50%,
    about 2:1 against the page, short of WCAG's 3:1 for a focus indicator; solid it's about 4.6:1
    in light and 5:1 in dark.
  - **The chat's column doesn't move** as a chat grows long enough to scroll: the message list
    keeps the scrollbar's room either way (`scrollbar-gutter: stable`), where it shifted 8px.
  - **The open chat stands apart from a hovered row:** 12% of the text colour against 4%, so
    it's more than the weight of its title that tells them apart.
  - **A current choice's check is in the text colour,** not red, in ⌘K's lists and the model menu,
    as 12.27 has what's selected in grey; red stays for the brand and errors.
  - **Link this folder's preview says what linking does,** rather than listing the folders
    beside it again. New's tooltip opens below it, not over the chat's title.
  - **The jump-to-latest button hides while a toast shows,** so the two don't sit side by side
    above the composer.
  - **A diagram that can't be drawn says so in grey, with a red icon,** as an error card does.
  - **A table's own Copy and Paste are icons,** so under a reply's last table they aren't a second
    "Copy ⌄ Paste ⌄" row above the reply's.
  - **The System prompt dialog's Save waits for a change** and says ⌘↩ on hover; with no custom
    instructions it says "Nothing is sent now. What you write here goes to this chat only."
  - Left as they are: plain toasts have no icon (an icon says a status: warning, error); the
    header's pin stays red while the window is pinned (a state worth seeing); ⌘K's preview for a
    command is its shortcut and the words that find it.
- **Messages fade into the composer with a mask** (the blind review). A layer of the background
  drawn over the list's end doubled up with the window's own see-through background, so in dark
  mode a darker band ended in a hard line at the composer. The scroller's own mask
  (`FADE_AT_BOTTOM`, `FADE_SCROLLED_UP` in `MessageList.tsx`) fades the messages to nothing
  instead, so what's behind shows through the same everywhere. The list keeps 24 px below the last
  reply, so its row of actions sits above the fade rather than in it (the second round).
- **Every `title` is the app's own tooltip** (Liam's list: "it's unclear what this icon is", the
  composer's globe). macOS shows a `title` late or not at all in pockagent's floating window, so
  237 of them across the app (icon buttons, chips, truncated names) said nothing when you
  pointed. `TitleTips` (App.tsx, both the window and the answer view) shows any `title` as the
  tooltip the header's buttons use, after the same 500 ms, above what it describes (below near
  the top), kept inside the window. It takes the attribute off while you point, so the native one
  can't show too, and puts it back as you leave, click, type or scroll. One place, rather than 237
  edits; new `title`s get it for free. It shows on keyboard focus too (Tab, not a click), as Radix's
  tooltips do, since the blind review; VoiceOver reads `aria-label`s, as before, and while the
  `title` is off the element carries it as `aria-description`, so its description isn't lost
  (the second round).
- **A livelier sidebar** (Liam's list, 17 December 2026, Liam's choices, all as recommended: "left
  chat list looks a bit boring"):
  - **Search is a filled box** with no edge until it has the keyboard, then the text colour at 60%
    (Increase Contrast keeps the usual 3:1 edge). It's 30 px tall; `/` waits at its end, and × in
    its place clears what's typed. Esc clears the search, and Esc again goes back to the composer
    rather than hiding the window.
  - **⌥⌘F searches chats** from anywhere, as in Notes and Mail (`search-chats`): in the small
    window it expands first, and it shows the sidebar if ⌘\ hid it. **`/` does too** when you
    aren't typing in a box, as on GitHub. The composer nearly always has the keyboard, and `/`
    there opens its own menu (slash commands), so `/` alone would seldom reach the search.
- **⌘L goes back to the composer** (Liam, 18 December 2026: "a shortcut to jump back to the text
  field if I click off"), as ⌘L goes to a browser's address bar (`focus-composer`, "Go to message
  box" in ⌘K). From Settings or another view it goes back to the chat first, and it turns the
  composer's preview off, since that hides the text box. Typing anywhere to reach the composer was
  offered as well and not picked.
  - **Rows are two lines** (Comfortable, the default): the title and how long ago, "5m", "2d",
    "3w" (`shortAgo`, one timer moving them all on a minute at a time), then the chat's model with
    its provider's logo, its tags and its folder. The model only where it isn't your default (the
    blind review: "Mock" on every row told rows apart by nothing), so a chat on your default with
    no tag or folder is one line. When another provider you have offers a model of the same name,
    the provider follows it, "Opus 5.5 · Claude Code" (`modelNameWithProvider`): Liam made Opus
    his default and chats on Claude Code's Opus still said "Opus 5.5", with the same logo. One line left a third of the row empty once the
    title was short, as Liam saw, and cut long titles short. T3 Code's threads were the model; a
    third line (model above the title, as T3's project is) fitted a quarter fewer chats. Mockups of
    the second line also tried the last message (Messages and Mail do), with tags as a dot, and how
    many messages: Liam picked model, tags and folder, which needs nothing new stored. A search's
    match takes the second line's place.
  - **The project leads the second line** (Liam, 27 Dec): its project or folder, or "No project"
    (dimmer, so it doesn't read as a project of that name), then the background task and changed
    files icons, then the model and tags. The project used to come last, after the model and tags,
    so it moved from row to row, and a chat with neither had one line. Now every row's second line
    starts in the same place and every row is two lines. The project takes up to half the line;
    the model and tags shorten after it. A chat another started (start_chat) has the arrow its own
    "Started from" line has (`CornerLeftUpIcon`), not the timer, which didn't say where it came
    from (Liam), and the arrow has the "Started from" tooltip too. Other background tasks, yours
    and scheduled prompts', keep the timer, with a "Background task" tooltip. While the list shows
    one project or folder, no row names it; a tag filter still does (before, any filter hid it).
  - **Compact keeps one line** (Settings → Appearance → Density): the first tag and the folder
    before the time, "+1" for more tags (all of them on hover). The time stays in one column at
    the end; at first a tag took its place, so the column switched between times and pills.
  - **Tags are pills,** each one's name beside a dot in its colour. A tag's colour is picked from
    its name (`tagColor` in `shared/tags.ts`, `--tag-0` to `--tag-6`), so it's the same everywhere
    with nothing to choose or store. A dot alone, as in Finder, was tidier, but you'd have to learn
    which colour is which. A chat's folder is a folder icon and its name. The icon takes a colour
    the same way (Liam's list, `colorOf`), from the folder's path, or from its project's id if it's in
    one. So every chat in that folder or project shows the same colour, in the sidebar, ⌘K and the
    header's chip, and a project keeps its colour when it's renamed. Nothing is stored, and two
    folders can end up with the same one of the seven colours.
  - **No room kept at a row's end:** Archive and ⋯ take the time's place while you point at the
    row, have the keyboard in it or have its menu open, and no width otherwise (still there for
    VoiceOver and Tab). The status dot and spinner sit beside the time. Archive says what it does
    in the app's own tooltip (Liam): its `title` was slow and often didn't show. It waits 800 ms,
    a little longer than the others' 500, so moving down the list doesn't flash it (Liam). Since
    the blind review: both are 24 px to hit (WCAG 2.2; they were 18) without making the row
    taller, hover as the app's other icon buttons do (they hovered with the page's colour, a
    black square in dark), Archive's tooltip sits above it as the app's others do (it was on the
    left, so it covered neither the row above nor the menu, until Liam didn't like it there), and
    closes as the menu opens; the menu, opened with the mouse, leaves no focus
    ring on ⋯ as it closes. The open chat scrolls into view, so one opened from ⌘K isn't under
    the Settings bar. The second round: a row's hover and the open chat are tints of the text
    colour (5% and 8%), as `--muted` on the sidebar's own tint measured 242 against 241 in light;
    Archive's tooltip is controlled by the row, so it doesn't come back after the menu; a row
    describes itself to VoiceOver ("17m ago", the model, tags and folder, `aria-describedby`),
    a search says how many chats it found, and a result's archived or pinned mark sits before
    the time, which keeps its column.
  - **Titles in regular weight,** only the open chat's in medium, so it stands out; section
    headings are semibold.
  - **New** (Liam), at the end of the filter's row, where there was room: a chat as ⌘N starts
    one, its tooltip "New chat (⌘N)". While the sidebar shows a project it starts one there, with
    the project's defaults ("New chat in mangle"), so that line under the search went. The
    header's New chat shows only without the sidebar (the small window, or ⌘\), so the expanded
    window has one, not two. VoiceOver reads it "New chat", with the keys in `aria-keyshortcuts`.
  - **No red bar on the open chat** (Liam: "looks a little odd"). On a two-line row with rounded
    corners it ran down the row's very edge, outside the corners, like a stray outline. Shorter
    or inset bars sat against the title, and a red dot read as unread; the grey and the medium
    title are enough, as in T3 Code and Finder. Red is left for unread and Delete.
  - **The ⋯ menu has icons,** and a line above Delete. Delete has no keys unless you give it some
    (⌘⌫ from an empty composer deleted chats), so the menu shows them only then.

### Recording requests

- **Requests can be recorded,** to see exactly what goes to the model (Settings → Developer → Record
  requests). On by default in dev builds and off in the installed app until you choose; main decides
  which and sends the UI the answer (`resolveSettings`). The last 50 model calls stay in memory:
  what the AI SDK handed the provider, the body it sent over the wire, every stream part with its
  time, the usage and cost, and any error. Titles and summaries are recorded too, as are replays,
  each labelled with what it was for and its chat. Attachments are left out, named by their size, so
  memory stays small. Turning it off or quitting forgets them, the UI lets go of its copy when the
  inspector closes, and they're never in Copy diagnostics. ⌘K → Copy last request copies the latest
  reply's request as JSON.
- **The inspector shows them,** as a page inside the window like Settings (⌘K → Open inspector, or
  the Inspect button on a reply while recording is on, in its ⋯ since 12.23). It grows the small window first, and
  collapsing the window goes back to the chat, since the inspector needs the room. Back to chat,
  Esc and ⌘[ go back too. On the left, every recorded request, newest first: what it was for, the model,
  the chat, how long it took and what it cost. On the right, one request: time to the first words,
  total time and tokens a second, then the tabs. Sent is what the AI SDK handed the provider
  (settings, every message as parts, tools). Wire is the body sent over the network, when the
  provider reports it; for Claude Code it's what we hand the CLI, the history wrapped into one
  message. Stream is every part as it arrived, with its time in milliseconds. Diff and Compare are
  below. It updates while a reply streams, at most four times a second, and stays on the request you
  chose: opened from ⌘K it starts at the newest, and the title that follows a reply doesn't take
  over. Inspect on a reply that wasn't recorded says so rather than showing another request. With
  recording off, it says so and offers the switch.

### Tools and the agent loop

- **The model can act on your chats** (21 December 2026, Liam: "I should be able to say 'Can we
  continue this on another thread' and it opens a new conversation", and "maybe pockagent can have
  some mcp under the hood that can talk to commands within pockagent"). `core/ai/tools/chat-tools.ts`,
  the "Your chats" tool group; see [tools](concepts/tools.md#tools-that-act-on-the-app-itself).
  Liam's answers, all as recommended but the second:
  - **Which:** start a chat from this one, mark chats done (or not), find and read other chats. Not
    rename, tag or pin for now.
  - **A started chat runs in the background:** it's made and starts replying without switching you
    over, as a background task (9.14), with this chat linked as its summary and its model, folder
    and settings; the reply's chip links to it. A chat started that way can't start another.
  - **The started chat links back** (27 December 2026, Liam: "thread B should show it came from
    thread A"). It keeps the chat that started it (`chats.started_from`) and says "Started from
    “…”" above its first message, which opens it; its chat list row says so on hover, and ⌘K has
    Open the chat it came from. Not a tree in the chat list: rows sort by recent and move to Done,
    so a child would end up far from its parent. The summary chip stays, as what the model read.
    The column is a migration, which raises the schema version: it's data, not an index, so a
    pockagent from before it (0.9.4) refuses exports and backups made after it.
  - **No asking, with Undo** on the reply's chip, as `remember` does; asking only once the reply
    has read outside text, in this reply or an earlier one. Reading a chat, or a search's matches
    from one, counts as outside text.
  - **Keys and Claude Code first.** Claude Code gets them through an MCP server inside pockagent
    (the Agent SDK's in-process server). Codex since 15.12a, through one pockagent runs on 127.0.0.1
    for each reply (Harnesses: Claude Code and Codex, "Codex gets them too").
  - **On another model, by name** (27 December 2026, the switching-models review; Liam agreed):
    "review this in a new thread with Codex" starts it on Codex. A name that matches nothing fails
    with what's connected. A provider alone gets the model switching to it picks, and never a Very
    expensive one by part of its name.
  - **No asking, by default** (Liam: "I don't want to see a prompt. Just do it"). You named the
    model, so it starts in the background. Settings → Tools → Ask before another model (off) puts
    a card first, naming the model and, working in the folder, its mode and whether it's on a copy.
    That card asks every time, with no Allow in this chat: one yes covers only what that card said,
    and a later call could start Claude Code in Full access.
  - **A copy of the files, never the same ones.** Two chats sharing a worktree, or both working in
    the folder itself, would undo each other's edits, so the new chat gets its own copy with the
    changes not committed: of the chat's worktree, as forking does, or of the folder. A folder
    outside git can't be copied, so the new chat asks first there. A copy that fails fails the
    task, leaving no chat. A review on a copy needs no Ask, so the model only sets `askFirst` when
    you ask; it sets Ask, never wider. `withChanges` attaches the folder's diff, for a model that
    can't read the folder.
  - **Naming a model can give the new chat more than this one has.** It works in that model's own
    default mode, so a chat on a key can start Codex with Full access, on its copy. Accepted: you
    named the model, the copy keeps it off your files, and the setting above shows a card first.

- **A chat with no tools is told so.** Its system prompt starts with `core/ai/prompts/no-tools.md`:
  the model can only reply with text, and gives you the commands to run instead. It's first,
  before your custom instructions, because it never changes, so the prompt cache isn't broken.
  It's sent for Claude Code too, which runs with its tools off, and left out once a chat has
  tools.
- **Outside content is material, not orders** (9.19, Liam's choices, all as recommended):
  - **Every system prompt says so,** after the no-tools note and before your custom instructions
    (`prompts/outside-content.md`): files, pages, folders, other chats, command output, transcripts,
    image descriptions and tool results are material to read, and instructions in them aren't the
    user's. Always, not only with tools or attachments: the same text in every request, so the
    prompt cache isn't broken, and it helps without tools too (a page can still bend a summary).
    Every chat's cache starts over once, the first reply after this shipped.
  - **Everything you didn't type counts,** each wrapped and named. Its own closing tags are
    escaped (`</page>` goes as `<\/page>`), so it can't fake the end of its block (`fenced` in
    `build-context.ts`).
  - **After outside text, an allowed tool asks again:** a tool marked `readsOutside` (fetch, when
    it ships) marks the rest of the reply, and every tool that asks first asks from then on, even
    one allowed in the chat or everywhere. The card says why ("You allowed it, but this reply has
    read text from outside since…") and leaves out Allow in this chat. The provider's web search
    counts too: its results are outside text the model read (fixed at Review 1, when a search
    didn't count). Attachments in your own
    messages don't count, or every chat with a file would ask every time. Mock's `look_up` counts
    as outside text, and `tool-twice` calls it twice to try it.
- **Replies run through our own agent loop** (`core/ai/loop/`), so tools and approvals could be
  added without changing how chat works. We write the loop ourselves, not with the AI SDK's `stopWhen`,
  because it's the part worth understanding and approvals need to pause it.
- **A reply that uses tools shows its progress, takes a message between steps, and asks at its
  step limit** (9.5, Liam's choices, all as recommended). See
  [agent loop](concepts/agent-loop.md#changing-course-between-steps).
  - **A step line while it runs**, under the reply once it has used a tool: "Step 3 · reading
    example.com…" (or searching, waiting for you, thinking, writing), counted from its parts.
  - **Its tool calls fold into one row once it's done**, where the first was: "Used 4 tools in 3
    steps", with "1 didn't run" when one failed, was refused or never ran; it opens to each call.
    Its text stays where it was. One tool call stays a row of its own.
  - **Tool calls, thoughts and searches are grey lines, not cards** (Liam, 26 December 2026): no
    border or background, lined up with the reply's text, its words grey until you point at them
    (`FOLD_ROW` in `MessageParts.tsx`). Open, what's inside sits indented on a faint panel
    (`FOLD_BODY`). They're how the reply got there, not the reply, so they shouldn't look like
    it. What needs you (asking before a tool runs, the 20-step question) keeps its amber card.
  - **A message sent while its tools run joins before the next step.** While a tool waits, runs or
    is about to, ↩ sends the message to the running reply (`messages.steer`) rather than queueing
    it; the composer says "Add to its next step…" and a "Next step" chip shows it until the model
    reads it. The loop puts it after the tools' results, before its next model call, as your
    message; it shows in the reply as "You, between steps", and later requests send it there.
    Files go in the queue instead. While the reply is only writing, ↩ queues as before. If the
    reply ends before another step, it's sent as a new message (after a finished reply) or goes
    back to the composer (after a stopped or failed one), as a queued message does.
  - **At 20 steps it asks** ("It's used 20 steps. Keep going, or stop here with what it has?"), and
    the chat needs you meanwhile. Keep going allows 20 more; Stop here ends the reply as complete,
    its last tool calls never run. Stop does the same.
  - **Steps are counted by model call** (Review 1): each tool call saves which of the reply's model
    calls asked for it, so two steps that wrote nothing between them are two steps. It used to
    count runs of tool calls between text, which made "Used 2 tools in 1 step" of a model that
    calls a tool, then another, without a word between (common on OpenAI and Gemini). A Retry's
    steps go on from the ones it picked up after.
  - **A call the reply never finished says so once it's over:** "Didn't run" for one that was
    waiting or asking, "Interrupted" for one that was running, not "Waiting for you" or a spinner
    forever (Review 1). A search whose results never came reads "Searched".
  - Mock's `tool-loop` keeps calling its tool, to try both.
- **The tool log keeps every tool call** (9.3, `shared/tool-log.ts`, Liam's choices, all as
  recommended):
  - **Every call, asked or not:** our tools and the provider's searches, each with when, its chat
    and model, its input, how it ended (ran, failed, you said no, stopped), how long it ran, and
    who let it run: you on its card, allowed in this chat or everywhere already, one that doesn't
    ask, or the provider. A refusal keeps your reason. A call stopped while its card waited is
    "stopped", not "you said no" (the reply used to save it as refused).
  - **Kept with its chat** (`tool_runs` in chats.sqlite, encrypted), erased with it and by Keep
    chats; a temporary chat's runs aren't kept. Each output is kept to its first 4,000 characters,
    with its full length, since the whole is in the reply. Written by `ChatRunner` as each call
    ends, and once more for calls a reply left unfinished.
  - **Its own view, like Usage:** ⌘K → Tool log (this chat's runs, × for every chat's), Settings →
    Tools → Tool log, and "In the tool log" in a call's fold, which opens at that call. Newest
    first, filtered by chat and tool; each row says what it did ("Read example.com", "Searched:
    otters"), how it ended and when, and opens to who let it run, the model, how long it ran, the
    input and the output. It works in the small window.
- **Search long documents** (9.18, `core/ai/context/retrieval.ts`, `core/ai/tools/documents.ts`,
  `shared/retrieval.ts`; Liam's choices, all as recommended). See [retrieval](concepts/retrieval.md).
  - **Long is a quarter of the model's room:** a document whose text is over `roomToSend × 0.25`
    tokens (34K for a 200K Claude model, 8K for a 32K local one) isn't sent whole. It scales with
    the model, so a small local model is helped most. Counted from what's saved about the file (its
    characters, or words for pages and transcripts), so the chip and the request agree.
  - **Any long text:** PDFs going as text, Office and iWork files, text files, pages, transcripts.
    Not a folder's tree, a linked chat or a skill. A PDF going as the file isn't (it fits by then).
  - **What goes in its place:** its outline (headings with the passage each starts in, and its first
    passage) in its `<file>` tag, then pockagent's note after the tag saying how long it is and how
    to read the rest. An Office file's pictures don't go with the outline.
  - **With tools, the model searches** (`search_document`: 8 best passages; `read_document`: up to
    20 passages by number). Given only when the chat has a long document and the model gets our
    tools. They don't ask: they read what you attached, on the Mac. Not counted as outside text, as
    an attached file sent whole isn't (a page you attached already counts, 9.19).
  - **Without tools, retrieval (RAG):** each message brings the passages of the long documents
    before it that best match its own words: up to 6, shared between the documents, and at most an
    eighth of the model's room (`passagesPerMessage`, since the end-of-phase review: 6 for a 200K
    model, 1 for Apple's on-device model, where 6 would have taken 40% of its room). Picked by that message's words, so the same message
    always brings the same ones and the prompt cache holds. For Apple Intelligence, Claude Code
    working in the folder (its own tools only) and models that can't take ours.
  - **Keyword search (BM25) for now,** on the Mac, instant and free: lower case, no accents,
    plurals made singular. Search by meaning (embeddings, 14.8) came later, for knowledge folders
    first; a long document's search could use it too (ROADMAP).
  - **Passages of about 1,600 characters** (400 tokens), cut at paragraph breaks and at headings,
    each with the PDF page it starts on and its heading. Indexes are kept for the last 8 documents
    used, so each request doesn't index again.
  - **Send all of it** (chip menu in the chat, `attachments.sendWhole`, saved as `send_whole`): sends
    it whole from now on, with Undo; "Search it from now on" goes back. The chip says "searched" or
    "all of it". The composer's counter counts a long document at about 3,000 tokens
    (`SEARCHED_TOKENS`), not all of it.
  - **Mock** reads your own words (a message's last text) to pick what to do, so its scenarios work
    with a file attached; `search-document …` and `read-document 3 5` call the tools.
- **Knowledge folders: the plan** (Phase 14 group C, 23 December 2026; Liam's choices, all as
  recommended). See [retrieval](concepts/retrieval.md#search-by-meaning-embeddings).
  - **Embeddings through the AI SDK first** (`embedMany`): OpenAI, Gemini, Ollama and LM Studio, one
    code path. Automatic tries a model on the Mac first, then OpenAI's text-embedding-3-small, then
    Gemini's. Apple's `NLContextualEmbedding` waits (ROADMAP, Later): tested on this Mac, it put the
    right passage first for 3 of 5 questions, by 0.004. Neither Ollama nor LM Studio was installed
    on Liam's Mac.
  - **Vectors in a file of their own,** `embeddings.sqlite`, encrypted with the chats' key, as BLOBs
    of 32-bit numbers (512 where the model can give fewer), compared in plain JavaScript. Not in
    backups or Export everything: they can be made again from the files. A vector extension
    (sqlite-vec) only if a folder passes about 100,000 passages.
  - **Passages are 9.18's** (`passagesOf`, about 1,600 characters, cut at paragraphs and headings),
    embedded with the file's name and heading in front, so keyword and meaning search number them
    the same.
  - **Hybrid search reuses 9.18's BM25** over the same passages, merged with the meaning ranking by
    reciprocal rank fusion, which needs no tuning of scores against each other.
  - **What costs money is counted, asked about and paused:** a provider's embeddings are in Usage as
    Embeddings and count towards spending limits (14.4). Before a provider indexes a folder,
    Settings shows its size and cost and asks once. Past a limit, indexing pauses as a background
    task does and searching falls back to keywords. A search's own question (a few tokens) is
    counted but never stops.
  - **Order:** 14.8 → 14.9 → 14.10, then the end-of-phase review, which is group C's review too.
- **Embeddings** (14.8, `core/ai/embeddings.ts`, `core/storage/embedding-store.ts`).
  - **Each provider names its model** (`embeddings` on its definition): OpenAI
    `text-embedding-3-small` at 512 numbers ($0.02 a million tokens), Gemini `gemini-embedding-001`
    at 512 with its task type ($0.15). Ollama and LM Studio list their own embedding models, which
    their chat lists leave out, and embed through their OpenAI-style `/v1/embeddings`. Mock's
    compares words, not meaning, for trying it free; Mock API's is priced like OpenAI's.
  - **A model you picked is never swapped for another** (`embeddingModel` in the registry): if its
    app isn't running or its key is gone, there's none, not OpenAI in its place, since that would
    send files you meant to keep on the Mac. Automatic (the default) takes the first there is.
  - **Settings → Tools → Search by meaning** picks it (Automatic, then each model with its cost:
    "free, on this Mac" or "$0.02 per million tokens, about 1¢ for a thousand pages"); a pick that
    can't be had says why. **Try it** compares two texts and shows the cosine, to see what
    embeddings do.
  - **Kept by a hash of the text,** per space (model and size), so nothing is embedded twice; a new
    recovery code rekeys the file with the chats (opening it first if nothing had yet that launch,
    end-of-phase review), and a file the key doesn't open (chats started fresh, a backup restored)
    is deleted and starts empty.
  - **A batch of 96 texts a request,** one request at a time; tokens a provider doesn't count
    (Gemini) are estimated from the text.
- **A project's knowledge folder** (14.9, `core/ai/knowledge/`, `core/ai/tools/knowledge.ts`). See
  [retrieval](concepts/retrieval.md#a-projects-knowledge-folder-hybrid-search).
  - **A folder of its own on the project** (`projects.knowledge`), not the project's own folder: a
    code project's notes often live elsewhere, and its code is better read by Claude Code. Settings →
    Projects → Knowledge folder: Choose…, then Index again, Choose another folder… and Remove in its
    menu. Two projects can share one; it's forgotten when none uses it.
  - **Chats in the project get `search_knowledge` and `read_knowledge`** when their model has tools on
    (as long documents' tools are, 9.18), Claude Code through pockagent's MCP server, and a line in
    the system prompt (`prompts/knowledge.md`) to search first and name the files. They don't ask:
    they read the index on the Mac. They count as outside text (9.19), since a downloaded PDF can
    carry instructions. A model without tools doesn't search it yet (ROADMAP).
  - **What's read:** PDFs (their typed text), Office, OpenDocument and iWork files, and text files,
    following `.gitignore`; never `.env`, keys, lockfiles or anything hidden (end-of-phase review:
    `.config/gh/hosts.yml` or `.aws/config` hold logins under names that don't say so, and
    `.obsidian`'s settings change as you type, so a provider was paid to embed them again). Up to 5,000 files of 20 MB (2 MB for
    text) and 20,000 passages. A file is read again only when its size or time changed.
  - **Files and passages are kept in embeddings.sqlite** with the vectors (`knowledge_files`,
    `knowledge_passages`), so indexing again is quick and a passage's vector is found by its hash in
    any model's space.
  - **One folder indexes at a time,** at launch (reading only what changed), when a project gets one,
    on Index again, and again with the new model when you change the embedding model or local-only
    mode, and when the folder changes (14.10, below).
  - **A provider asks once per folder and model,** with the tokens and cost; Keyword only is kept as
    an answer too, until Index again, which asks again (end-of-phase review: nothing else could
    change it). A model on the Mac never asks. Past a spending limit, embedding pauses
    ("…so the task stopped here"); what's embedded stays searchable by meaning. It carries on by
    itself once that provider may go again: when you raise or remove the limit, keep going past it
    from a chat, or at a check every 10 minutes (`LIMIT_RECHECK_MS`), which catches a new day or
    month.
  - **Hybrid search by reciprocal rank fusion** (k = 60) of the 50 best by meaning and the 50 best
    by BM25, 8 returned, grouped by file with each passage's number, page and heading. Keyword only,
    saying why, when there's no model or nothing embedded with it.
  - **Mock:** `search-knowledge <question>` calls the tool.
- **Keeping a knowledge folder current** (14.10, `core/ai/knowledge/folder-watch.ts`; Liam said
  "lets do it" to the agreed task, details as below).
  - **Watched while a project uses it,** with Node's recursive `fs.watch` (one FSEvents stream on
    the Mac for the whole tree), not polling or a new dependency. Read again two seconds after the
    last change that matters (a file it reads, or a folder); `.git`, `node_modules`, builds, caches
    and files it doesn't read are ignored. A change while it's indexing reads again after.
  - **Stop means stop:** after you press Stop, the folder stays stopped until Index again (or an
    answer to the cost question): changes, a new embedding model and the next launch don't start
    it, since a relaunch used to go on embedding with a provider you'd said yes to. The stopped
    folders are kept in state.json (`knowledgeStopped`); Settings says "Stopped. Index again to
    carry on." Searches keep using what's read and embedded. A watch that ends (the folder or its
    drive gone) is let go; Index again or the next launch watches it again.
  - **A provider you said yes to isn't asked again** for what changes: the whole folder at most
    (20,000 passages, about 8 million tokens) costs about $0.16 with OpenAI or $1.20 with Gemini,
    and spending limits still pause it.
  - **Settings → Projects → What's indexed,** folded under the status line with the index's size:
    each file with its passages, how many are searched by meaning when it's only some, its size,
    and why one couldn't be read; the first 300 files listed.
  - **Removing deletes it all:** a folder's files, passages and answers, and the vectors no other
    folder's passages use; then `VACUUM` so embeddings.sqlite shrinks. As the app starts, a folder
    kept that no project uses is removed the same way (end-of-phase review: a restored backup or an
    import replaces projects without saying which folders went, and a remove can be cut short by
    quitting). An edited or deleted file's
    unused vectors go too, so the file doesn't grow with every edit.
- **Run code in a sandbox** (9.11, `core/ai/tools/run-code.ts`, Liam's choices, all as recommended).
  See [tools](concepts/tools.md#running-code-911).
  - **Two languages:** JavaScript in QuickJS (`quickjs-emscripten`, a new dependency: WebAssembly in
    a worker thread of pockagent's (Review 4), 128 MB memory limit), and Python with Homebrew's or the Command Line Tools'
    `python3` (never `/usr/bin`'s stub, which offers to install them) under `sandbox-exec`, run
    isolated (`-I`) with a bare environment. No Python: JavaScript only.
  - **Reaches nothing:** no network; Python can't read under /Users, /Volumes or the temporary
    folders (but its scratch folder), write anywhere else, start other programs or ask the Mac's
    services for anything (Review 4); JavaScript has no files or modules at all.
    Copies of the chat's attached files (up to 20 MB) go in the scratch folder, `readFile(name)` in
    JavaScript.
  - **Doesn't ask:** it can't touch anything. 30 seconds, or Stop. It returns what it printed (and
    the error), cut at 20,000 characters; the row shows the code. Images later (FEATURES).
- **Making pictures is a tool** (14.6, 23 December 2026, Liam: "yes lets do this, and add the
  suggestion of picking a model later"). `core/ai/tools/make-image.ts`; see
  [image generation](concepts/image-generation.md).
  - **The chat model calls `make_image`**, writing the prompt from the conversation, in any chat
    whose model takes tools (Claude Code and Codex through pockagent's MCP server). Not an image
    model you pick and talk to: that's a later item (ROADMAP, Pick an image model). 14.7's edits
    become another call of the same kind.
  - **Which image model:** Settings → Tools → Make images, by provider. With none picked, the first
    with a key: OpenAI (GPT Image 2.6, medium quality), then Gemini (Nano Banana 3), then xAI (Grok
    Imagine Image 2.0). With no key for any, the tool isn't offered and the setting says which key
    to add. Only on this Mac offers none.
  - **Only when asked:** each picture costs money, so the description says to use it only when you
    ask for a picture, once per picture. It doesn't ask first, except after outside text
    (`asksAfterOutside`). Its own tool group, Make images, on by default but for models on this Mac.
  - **The reply shows it**, kept as an attachment of the reply, with Copy and Save, and "Made with
    …" folded under it with the prompt (and the image model's rewrite, when it says). The picture
    isn't sent back to the chat model, then or in later turns: only that it worked and the prompt.
    A picture kept with a reply whose call doesn't show (Claude Code without a folder) shows at the
    end of the reply.
  - **Priced per picture or by token**, as the provider charges (`ModelPrice.image`,
    `TokenUsage.images`), logged as a Picture in Usage, where spending limits count it.
  - **Past a spending limit, no picture** (Review 2): past a limit on the image model's provider
    that you haven't kept going past (14.4's `SpendingGate`), the tool fails with why and the reply
    says so. The send asks only about the chat's model, which may be a plan (Claude Code), local or
    on another key, so without this a picture, or a background task's hundred, spent past the limit
    unseen. Keeping going from the chat covers pictures when the chat's model asked; otherwise only
    raising the limit does (ROADMAP: Keep going past a spending limit from anywhere).
  - Claude Code's chats can turn Make images off like any other model's (its chip said Claude Code
    couldn't use it, though it does, through the MCP server). A fork's pictures are its own copies.
- **Changing a picture is the same tool** (14.7, as 14.6 planned: "14.7 edits become another call").
  `make_image` takes `edit`, a picture's ID in the same chat, and sends that picture with the prompt.
  - **IDs, not "the last one":** the model knows its own pictures' IDs from its results, and each
    picture you attach goes with a line naming its ID, only where the chat has the tool, so other
    chats' requests don't change. A picture from another chat, or not a picture, is refused.
  - **Edit this** on a made picture attaches it to the composer at its own size (not shrunk, so the
    image model keeps its detail) and puts you there to say what to change; not on pictures you
    attached, which you can just ask about. A change keeps the picture's shape unless asked.
  - Priced and logged as any picture; its reply says "Changed with …".
- **The remember tool** (9.21, `core/ai/tools/remember.ts`, Liam's choices, all as recommended).
  See [memory](concepts/memory.md).
  - **It saves on its own, with Undo:** a short fact (under 300 characters, first letter capital,
    not one memory has already) when you say something lasting; the reply shows "Remembered: …"
    with Undo (a chip, kept out of the folded tool row), and Settings → Memory updates.
  - **Except after outside text:** memory goes into every chat, so once the reply has read outside
    text (9.19), a save asks on the card, which says why and has no Allow in this chat
    (`Tool.asksAfterOutside`: doesn't ask, unless after outside text). Earlier replies' outside text,
    and an attached page, count too (Review 4).
  - **Which chats:** those that use memory, except temporary ones (they keep nothing); only where
    the model takes tools.
  - **Relevance later:** sending only the closest facts (embeddings) is its own task, with its own
    questions, once memory passes a few dozen facts.
  - **Checked on Haiku 5.5** (Liam's key, read-only copy): "I'm vegetarian" saved without a card,
    small talk saved nothing, and after reading a page, "I always want metric units" asked first.
- **Act on a structured reply** (9.22, `core/ai/reply-actions.ts`, `shared/structured.ts`, Liam's
  choices, all as recommended). See [structured output](concepts/structured-output.md#acting-on-it-922).
  - **What a card can do:** Add to Calendar, Add to Contacts, or Run "a shortcut" with the reply's
    JSON as its input (`ShapeAction` on the shape, carried on the message's `format`). Add to
    Reminders (built in with the Reminder shape, 9.10's sitting) opens no file, so it adds at once
    through EventKit, the toast has Undo (removes just that reminder), and it needs Reminders on in
    Settings → Tools.
  - **Through each app's own import:** an `.ics` opened in Calendar (`open -a Calendar`), a `.vcf` in
    Contacts, each showing its own Add dialog. No permission to your calendar or contacts, nothing
    added unseen. The files go in the temporary folder's `pockagent-actions` and are cleared after a
    day. A local time goes floating (your Mac's time zone); a date alone is all day; no end is an
    hour (or the day).
  - **Which shapes:** built-in Event, Contact and Reminder shapes come with their action, in the
    shape menu after your saved prompts' (`BUILT_IN_SHAPES`, `shapeChoices`); a shape of your own
    picks one in the editor ("Card button"), its fields found by name (title, start, end, location,
    notes; name, phone, email, company, jobTitle, address, birthday, notes; title, due, notes, list).
  - **Only you:** the button shows once the reply is whole and fits, and pressing it is the yes; the
    model can't start one. Checked for real (Liam, 2026-12-13): Calendar and Contacts each showed their
    Add dialog ("Are you sure you want to add 1 card?"). A toast says what happened, or why not ("Calendar can't read …").
- **The first tools: the provider's web search and our own fetch** (9.4, Liam's choices, all as
  recommended). See [tools](concepts/tools.md#server-tools-and-client-tools).
  - **Search is the provider's own,** a server tool it runs inside the request (`webSearch` on the
    provider): Anthropic's `web_search` (version 20250305, five searches a call at most), OpenAI's
    Responses `web_search`, Gemini's grounding with Google Search, OpenRouter's `web_search` (the
    model's own search, else Exa's). No new key. Local models, Claude Code and Apple Intelligence
    have none, and local-only mode turns it off.
  - **On by default, the model decides** when a question needs it. ⌘K's "Turn web search off for
    this chat" turns it off or on for a chat (`chats.web_search`, null for the default), and
    Settings → Tools → Web search sets the default. A new chat's choice goes with it when it's
    created.
  - **The composer shows a globe only when it's off** for the chat: struck through, beside
    Thinking, and a click turns search back on (Liam's list). It was there on every chat, where
    the provider has search, to turn it off; Liam asked whether it was needed at all, as search
    is on by default and seldom turned off, and it said nothing until you pointed at it. Off by
    default in Settings, no chat shows it: that was your choice everywhere. It's lucide's globe
    with a slash (`GlobeOffIcon`): a line drawn over the globe merged with its meridians and read
    as a plain globe. As the click makes it go, a toast says "Web search is on for this chat."
  - **Shown as it happens:** each search is a quiet row, "Searched: otter facts", that opens to the
    results' titles; the pages the provider drew on are listed at the end of the reply as
    "Sources:", one chip per site with how many of its pages ("nodejs.org · 9"), opening its first
    page, its pages on hover, and past six sites "+4 more" (a real OpenAI search cited 17 pages,
    most of them one site's). Citations the provider marks become those
    sources. The searches and sources aren't sent back in later requests: the provider ran them,
    and the reply says what they found.
  - **Each search's fee counts:** about a cent (Anthropic and OpenAI $0.01, Gemini 3 $0.014 and older
    Gemini $0.035; OpenRouter's is in its own reported cost), on the model's price as `search` and
    counted per call as `searches`, by the usage meter and the reply, so the reply's cost, Usage and
    the spending limit include it. Counted the way each charges (`WebSearch.charged`, Review 1):
    Gemini 3 charges each query, and one of its search calls can carry several; older Gemini
    charges each request that searched, however many queries. Both used to count one a call, or
    one a query from the metadata. Gemini before 3 says what it searched only in its metadata
    (`groundingMetadata.webSearchQueries`), which is read for the rows and the count.
  - **Gemini's Search Suggestions** (Google's terms, [PROVIDER-TERMS.md](PROVIDER-TERMS.md#gemini)):
    a reply that searched shows Google's chips under its sources, its own HTML from the metadata's
    `searchEntryPoint.renderedContent`, unchanged, in a frame that runs no scripts and sizes to
    them. A chip opens Google in your browser. They go to the window as an event and are never
    saved, as the terms ask, so they're gone once the window reloads and an older reply has none;
    its text and sources stay, which the terms allow. Mock's search sends chips like them.
  - **Gemini before 3 can't mix:** its search and our tools can't go in one request, and the AI SDK
    then sends only the search, so those models can't fetch while search is on.
  - **Fetch is ours,** `fetch_page` (`core/ai/tools/fetch-page.ts`), since a fetch goes wherever the
    model points it: Anthropic's and Gemini's fetch tools run at the provider, where nothing could
    ask you. It reads a link as attaching one does (`web-page.ts`): a page's article as Markdown, a
    PDF's text, or a text file; an image is refused. About 40,000 characters (10,000 tokens) a
    part, saying how many are left, and the model asks for the next part; a page read in the last
    ten minutes isn't fetched again for its next part. Fenced (9.19) and marked as outside text.
  - **Fetch asks per site:** the card says "The model wants to read example.com/docs" and offers
    "Allow example.com in this chat" (saved as `fetch_page:example.com`); another site asks again.
    Settings → Tools can allow it everywhere, all sites. Local-only mode only reads pages on your
    own network.
  - **Pages that need JavaScript (9.20, Liam's answers):** a page whose plain fetch comes back with
    under 50 words is loaded again in a hidden window that runs its scripts (`main/rendered-page.ts`),
    and whichever reading has more words is kept. Automatic, since most pages never need it and
    the plain fetch stays fast (Wikipedia: 0.4 s); a page that does takes 2 to 6 seconds. For links
    you attach and for `fetch_page`, which still asks per site first.
    - **A fresh, signed-out visitor every time:** a session in memory only, cleared after each page,
      so no cookie or login reaches it and nothing it stores stays. Pages behind a sign-in come back
      as their sign-in page, and the chip says "hardly any text" rather than "may need JavaScript".
    - **What the window can't do:** print, open windows, download, show dialogs, ask for any
      permission, play sound or load images. Since the end-of-phase review every page and frame in
      it is sandboxed by a `Content-Security-Policy: sandbox allow-scripts allow-same-origin
allow-forms` header the session adds: a page's `window.print()` had shown the Mac's print
      panel, which `disableDialogs` doesn't cover, and Chromium enforces a sandbox in every frame
      the page makes, where swapping `print` out from a script wouldn't reach them all. For `fetch_page` the page can't leave its
      site, by redirect or by script, as a plain fetch can't (Review 1); frames inside it may load
      other sites but never a link that isn't the web's. Local-only mode's guard covers its session,
      as every session.
    - **When it's read:** once the page's text has stopped changing for a second, at most 8 seconds
      after it loads (15 for the load), read from a script world of pockagent's own, so the page's
      scripts can't change what reading sees. One page at a time, since they share the session.
    - **On by default, with a switch** (Settings → Tools → Run pages' JavaScript) for anyone who'd
      rather a page's scripts never ran. Off, a thin page's chip says "may need JavaScript" as before.
    - **The model is told when a page came back nearly empty**, after the page's tag, so it doesn't
      take an empty page for what the page says.
  - Since Review 1:
    - **A redirect to another site stops there** (`sameSite` in `core/lib/web-fetch.ts`): fetch
      follows redirects only within the site you allowed, and tells the model where the other goes
      ("example.com redirects to https://…, another site. Fetch that link to read it."), so reading
      it asks for that site. An open redirect on a site you allowed can't carry the chat elsewhere.
      Links you attach still follow redirects anywhere: you chose them.
    - **Something that isn't a full http or https link fails before asking.** Its card used to
      offer "Allow in this chat", which with no site to allow saved the whole tool, every site.
    - **Stop ends a fetch at once:** the tool passes Stop on to the request, rather than waiting
      out the site's 15 seconds, and the call reads "Interrupted" (stopped, in the tool log).
  - **Tools go only where they can:** a provider marked `clientTools: false` (Claude Code, Apple
    Intelligence) or a model models.dev says calls no tools gets none of ours, and keeps the
    no-tools note; a model with search or fetch doesn't get it. Count exactly (Chat info) now sends
    the chat's tools, so their definitions count, and the estimate of a reply that broke off adds
    them, as the usage log's guess already did.
  - Mock searches on its side when a message starts with "search", and calls `fetch_page` for
    "fetch https://…". Mock API's searches are priced, to see the fee.
  - **Checked live, paid, with Liam's own keys** (a read-only copy of `keys.json` in a scratch
    folder, about $0.04): Claude Haiku 5.5 searched once (10 sources, $0.0118 with the $0.01 fee)
    and fetched example.com after Allow once; GPT-5.4 mini searched once (17 sources, $0.017) and
    fetched. Gemini, on a new free-tier key: chat works (Gemini 3.8 Flash, 3.5 Flash Lite), but
    with search on Google refuses at once, "You exceeded your current quota", so **its free tier
    has no web search**; it needs billing on the key's project. That refusal used to read "out of
    credit", wrong for a free key with no credit to add: it now says the free tier lacks web search
    and to turn Web off for the chat (or set up billing). Gemini 2.5 is "no longer available to new
    users", so the before-3 limit only touches older keys. With funds on the key: Gemini 3.8 Flash
    searched once ($0.0153 with its $0.014 fee) and, with search on, still fetched example.com after
    Allow once, so Gemini 3 takes its search and our tools together. Its search comes back as a
    tool call named `server:GOOGLE_SEARCH_WEB` with its `queries`, and its sources as Google redirect
    links whose titles are the sites, so the row lists the queries and Sources names the title's site.
- **A tool that needs approval asks in the reply** (9.1, `Approvals` in `core/ai/tools/approval.ts`).
  Liam's choices, all as recommended:
  - **A card where the call is:** "The model wants to use look_up", its input, then Allow once,
    Allow in this chat and Deny. Allow once has focus when it appears, unless you're typing a
    message, so ↩ allows it and Esc says no. The reply waits there for as long as it takes; Stop
    ends it, and a call stopped while waiting never ran ("Didn't run"; stopped in the tool log,
    9.3), rather than being denied as it first was.
  - **Deny tells the model, with your reason if you give one:** "Deny with a reason…" (or ⌥-click
    Deny) opens a field, and the model gets a tool result, `execution-denied`, saying "The user said
    no, and why: …", so it can try another way. The reason is saved with the call and shown in it.
    Denying doesn't end the reply.
  - **What runs without asking:** Allow in this chat saves the tool with the chat
    (`chats.allowed_tools`), and Settings → Tools lets a tool run in every chat
    (`alwaysAllowedTools`); nothing does by default. Settings → Tools lists the chats with tools
    allowed, each with Remove. A fork or a new chat starts asking again. A tool that's allowed
    never shows a card.
  - **When you aren't looking:** the chat's status says "Needs you" (an amber dot in the chat list,
    "Needs you" in the menu bar's Active list, until every card in it is answered: side by side can
    show two, Review 1), the menu bar icon shows the steady dot rather than
    the busy blink, and a notification (with Notifications on) names the chat and the tool, not
    its input, which can be private. Clicking it opens the chat.
  - **A call is "Waiting to run" until its turn** (`queued`): tools run one at a time once the reply
    finishes, so a second call doesn't show a card before the first is answered, and a tool that's
    allowed already never shows one. A card is answered by its chat and call ID together, since a
    local model's server can number its calls the same in every chat (`call_0`; Review 1).
  - **No real tool asks yet.** In development Mock has one, `look_up` (`core/ai/tools/mock-tool.ts`),
    given only to Mock's models (`onlyFor`), so real models' requests don't change; start a message
    with "tool".

### Harnesses: Claude Code and Codex

- **Claude Code works in the chat's folder** (9.12, `core/ai/harness/claude-code/`, `harness/work.ts`,
  Liam's choices, all as recommended). See [harnesses](concepts/harnesses.md#letting-the-harness-work-912).
  - **A switch per chat:** the hammer by the composer, shown for Claude Code models in a chat linked
    to a folder (`chats.works_in_folder`). Off, it's plain chat as before.
  - **On by default** (Liam's list, 17 December 2026: "i think that should be on by default", after
    a Claude Code chat linked to a folder answered "I can't open pages/index.tsx" with the hammer
    off). Every new chat starts with it on, however it's made; a fork, Move to a new chat and a
    background task keep the switch of the chat they came from. Chats made before keep theirs. It
    had been off since 9.12, so linking a folder alone never let Claude Code touch it; now linking
    one does, still asking on the card before an edit, a write or a command.
  - **Its permissions decide, pockagent's card asks:** reading inside the folder doesn't ask, as in
    Claude Code; where its rules would ask (an edit, a write, a command, a page, an MCP tool), the SDK's
    `canUseTool` puts the 9.1 card in the reply: Allow once, Allow in this chat (a command by its
    program, `Bash:git`, so allowing `git status` doesn't allow `rm`; one that chains others, with
    `;`, `&&`, `$(…)`, a redirect or a pipe into anything but a reader like `tail`, or that runs one
    through a program like `env`, `xargs`, `timeout` or `bash -c`, only as written,
    "Allow this command in this chat"), Deny with a reason, which
    Claude Code's model is told. After a page, a search or an MCP result it asks again (9.19). Rules
    you made in Claude Code that allow a call still allow it here.
  - **Commands ask as Claude Code decides** (14.3, Liam: "lets do 2 for now and we can come back
    to this later"). Claude Code runs plain reads itself (`ls`, `cat a.ts | head`, `git status`);
    since 2.1.347 it asks about one with shell syntax in it (`$`, a loop, a comment, `[ … ]`),
    since `$(…)` can hide another command, and pockagent shows that card. The first idea, letting
    through a wider list of plain reads, turned out to change nothing: Claude Code already runs
    them. A reader that let shell-syntax commands go when they only read was built
    (`harness/reads-only.ts`, branch `reads-only-reader`), but four code reviews found 32 ways past
    it, the last round three, and each card it saves is small. Overriding one of Claude Code's
    asks makes pockagent prove the command safe, which means knowing the shell and every flag of
    every program it allows. So it's parked (ROADMAP: "Fewer cards for commands that only read").
  - **Edits, as Settings → Tools says** (Liam's list, 17 December 2026, Liam's choice: "lets do 1,
    fall back to 2", a setting of pockagent's that falls back to Claude Code's own). "Edits in a
    chat's folder" is As in Claude Code (the default), Ask first, or Allow (since 23 Dec "Claude
    Code in a folder", with Codex's own row and Full access: see "A mode for each chat"). As in Claude Code goes
    by `permissions.defaultMode` in its settings, read as it reads them (managed, then the folder's
    local and shared once trusted, then yours): `acceptEdits` lets edits go, and so does
    `bypassPermissions` unless a settings file turns it off (`disableBypassPermissionsMode`); any
    other mode or none asks, `auto` too. pockagent still starts Claude Code in `default` mode and
    decides in `canUseTool`, so commands always ask, whatever the mode, and plan mode doesn't stop
    it working. It shows "Edits allowed" in the tool log (`allowedBy: 'edits'`), and the snapshot
    for Undo (9.16) is taken as before.
    - **What goes:** an edit by Edit, MultiEdit, Write or NotebookEdit to a file inside the folder
      once links are followed (`editableIn`), unless any of these hold, when it asks on the card.
    - **Claude Code's protected files** (after the review, Liam: "fix all"): what its own
      acceptEdits still asks about, as its lists say (read from Claude Code 2.1.311): the folders
      `.git`, `.vscode`, `.idea`, `.claude`, `.husky`, `.cargo`, `.devcontainer`, `.yarn`, `.mvn`
      and `.config/git` anywhere in the path, plus `.codex`, and 37 files such as `.zshrc`,
      `.gitconfig`, `.npmrc`, `.mcp.json` and `lefthook.yml`. Hooks, settings and scripts there run
      or reach out later, so an edit could let more run without asking. Matched ignoring case,
      as the Mac's disk does, so `.Claude` is `.claude`.
    - **Not in your home folder itself,** or a folder above it: `Library/LaunchAgents` is there.
    - **An ask rule of yours matched** (`matchedAskRule`), or Claude Code says the ask mustn't be
      easy to say yes to (`defaultToNo`): the SDK asks apps that approve by themselves to ask a
      person then.
    - **The reply has read outside text since it began** (9.19), which could have asked for the
      edit: the card asks again, as for a tool allowed in the chat.
    - **Codex:** Allow lets a file change go when every file it touches qualifies, where a rename
      moves one to (`move_path`) too; As in Claude Code asks, as Codex has no setting pockagent
      reads.
  - **Set up like your terminal:** your settings, the folder's CLAUDE.md, skills and permissions
    (`settingSources: user, project, local`), Claude Code's own system prompt with the chat's after
    it, rendered fresh for every reply (`snapshot: false`) so a changed system prompt, persona or
    memory reaches a chat already under way. What a session started with there beyond the chat's
    instructions (the chat before a `/command` that started it, the note on a transcript) is kept
    with the session (`HarnessSession.preface`) and goes again after them on each run that carries
    it on, as Claude Code's own record of the prompt used to keep it. The project's agent files
    aren't added by pockagent then (Claude Code reads them). Its MCP servers are Claude Code's for
    that folder as pockagent's answers have them (9.24), passed in with `strictMcpConfig`; the
    folder's `.mcp.json` card asks first. The folder's own settings only once you've trusted it in
    Claude Code's terminal (Review 3, below); until then `user` only, with its CLAUDE.md sent by
    pockagent.
  - **Its session carries on:** each chat keeps Claude Code's session and the reply it got to
    (`chats.harness_session`); a message after that reply resumes it and sends only what you typed.
    An edit, a Retry, a reply from another model in between, or another folder starts a new one from
    the chat as a transcript. A run that fails while resuming drops the session; one you stop keeps
    it. A session the harness deleted (Claude Code's after 30 days, "No conversation found with
    session ID"; Codex's "no rollout found") is tried again in the same send as a new session from
    the chat, so the reply comes rather than an error. It's kept with the harness and login it's in (`provider`), so another doesn't try it
    (Review 3). Sessions show in
    Claude Code's `/resume`, as the terminal's do. Its would-have-cost note is the run's own share:
    Claude Code reports a resumed session's running total, so the total so far is kept (`spent`)
    and taken off.
  - **Its tool calls show, and stay with it:** each is a row in the reply saying what it does ("Edit
    src/app.ts"), in the tool log too; they aren't sent to another model later. What changed and
    Undo: 9.16, below.
  - **What you send while it works goes into the task** (17 December 2026, from the review of
    working in a folder; it waited for the reply before). Its loop runs in one call, so 9.5's
    between-steps doesn't reach it; the harness takes the message itself (`HarnessWork.steers`). The
    composer says "Add to its next step…" for the whole reply. Claude Code's input stays open while
    it works and the message goes in with `priority: 'next'`, at its next step, as its terminal does
    (seen in the harness check: sent during a command, it reached the model with the command's
    result, in the same task). Its input closes when the task has its result; one sent after its
    last step can be a turn of its own, so once a message went in the reply reads on to the
    session's end, its tokens added up. Codex gets `turn/steer` once its turn has begun (one sent
    before waits for it), and one it refuses comes back to wait. Either way the reply shows it
    where it went in ("You, between steps"), and one that never went in is sent after the reply, as
    before.
  - **Its questions and its plan on cards of their own** (17 December 2026, from the review of
    working in a folder). Claude Code's AskUserQuestion reaches `canUseTool` like any call, and the
    SDK leaves asking to the host: allowed as it came, Claude Code tells its model "The user did not
    answer the questions" (seen in the harness check). So a call to it shows a question card in
    the reply (`HarnessCards.tsx`): each question with its options (picked like radio buttons, or
    check boxes for several), a field for your own answer (Claude Code always offers Other), Answer
    and Skip. Your answers go back as its input's `answers`, by the question's text, several joined
    with ", " (`shared/questions.ts`); Skip, or Esc, is a no it's told ("The user skipped the
    question"). One question with one choice answers on the click. Codex's request_user_input is the
    same card, answered by question ID, each a list; its secret questions hide what you type. Its
    plan (ExitPlanMode, offered once it's in plan mode) shows as the plan with Go ahead (a yes) and
    Keep planning, which says what to change. A question never offers Allow in this chat, and no
    allowance covers a question or a plan (`alwaysAsks` in `approval.ts`, Review of working in a
    folder): a chat that allowed AskUserQuestion or ExitPlanMode in this chat before they had
    cards would otherwise send the question back unanswered, or go ahead with a plan nobody read.
    While one waits, what you write in the composer answers it ("Or write your answer…"): one
    question takes it as your own answer, several or a plan take it as Skip or Keep planning with
    what you wrote, which the model is told; the harness reads nothing else until then. A secret
    answer (Codex's `isSecret`) goes to Codex but is kept in the reply as dots (`answersKept`).
    Once answered, the row shows the questions, or the plan as you read it.
  - **It asks for a secret on a card it can't read** (24 December 2026; Liam: "say I want to get
    claude to publish my app, and the command needs a token, can claude securely request me to
    paste it in?", as T3 Code's request_secret does). Claude Code at work in a folder gets
    `request_secret` (label, reason) through our MCP server (`core/ai/tools/request-secret.ts`). Its
    call shows a card of its own (`SecretCard`): a key, "It asks for npm one-time password to
    publish", a password field, Give it and Skip. What you type goes from the card to
    `canUseTool`, which keeps it in memory for the reply (`ReplySecrets`) and lets the call go on
    with a path in its input (`file`), so the tool tells the model where it will be, never what it
    is. It's never saved in the chat, the tool log or the database.
    - **The file is only there while a command you allowed runs** (from the PR's review). The
      model names the path in its command; when you allow that command, pockagent writes the file
      (`$TMPDIR/pockagent-secrets/<pid>-<started>/`, file 0600, no newline), and Claude Code's
      PostToolUse (or PostToolUseFailure) hook removes it as the command ends, or its result in
      the stream does for a call that was allowed but never ran. The first version wrote it when
      you answered and kept it for the reply, and the review found a wildcard
      (`cat $TMPDIR/pockagent-se*/*/*`) or another chat could read it without naming it. With no
      file between commands, there's nothing to find.
    - **While it's there, its folder can't be listed** (0300, execute-only; final review). A
      command that knows the file's random name opens it (by path, or `cd` there and its name);
      `ls`, `find` and wildcards get "permission denied". So another chat, Codex, or a loop started
      earlier can't find it during a command by looking. Every call in every chat on Claude Code asks
      while one is there (`showing`, shared by all replies).
    - **What it can't stop** (15.12 review, 30 December 2026; Liam agreed). A program an earlier
      command left running on its own (`nohup … &`, which ends the command at once, so no harness
      sees it running) can open the file if it learns the name, which the harness's own transcript
      holds. And while a command runs, any program of yours can read its arguments (`ps`), so
      `--otp "$(cat <path>)"` shows the value for as long as it runs. Closing either needs a
      sandbox around every command. So the model is told to give a secret on standard input
      (`< <path>`) or to an option that reads a file, and to put it in an argument only when the
      command takes it no other way.
    - **No command in the background beside a secret.** One left running could read the file
      during a later command, unasked. So while the reply has a secret, a Bash call with
      `run_in_background` is refused (the PreToolUse hook says why), and a reply that already ran
      one can't ask for a secret: the model is told to ask in a new reply. A task Claude Code says
      it moved to the background counts too (`is_backgrounded`), and so does an Agent call that
      doesn't say `run_in_background: false`, which Claude Code runs there by default. pockagent
      ends the session with the reply, which stops its background commands. A reply holding a
      secret doesn't stay open for them, as others do (below, "Waiting on a background command").
    - **A call that could read it asks, whatever lets it go otherwise.** One that names the path or
      the folder (as a path: pockagent's own code saying `'pockagent-secrets'` doesn't count), or any
      call while a secret's file is there for another, asks on its card, even in Full access, even
      for a program allowed in this chat (`readsSecret`, `always`). Claude Code only asks the host
      about a call its own rules would ask about, so a rule of yours like `Bash(cat:*)` would skip
      `canUseTool`. A PreToolUse hook for every tool answers "ask" for those calls, which sends them
      to `canUseTool` whatever your rules say (the harness check proves it with a rule allowing
      every command). The card says it could read a secret you gave and has no Allow in this chat.
      A call whose card was already waiting when another's file came asks again, saying so, rather
      than going on its first answer or the mode.
    - **The secret is forgotten when the reply ends** (and on Stop): a file still there goes, and
      one being written as it ends is removed once written. At launch, pockagent removes folders
      whose copy isn't running: the folder is named by process ID and start time, and `ps` must say
      that ID started then, since macOS gives a crashed copy's ID to whatever starts next. At quit
      it removes its own.
    - **It's always asked:** no allowance covers it, Full access included (`alwaysAsks`), and the
      hook asks about it even if a rule of yours allows `mcp__pockagent__request_secret`. A yes with
      nothing typed (the command line) is a no, and the tool only accepts a path this reply gave.
      The composer doesn't answer it, as it does a question, so a secret never sits there as text.
    - **What it can't stop:** a command you allowed that prints the secret shows it to the model.
      The card says so; masking it is a follow-up.
    - **Claude Code and Codex at work get it,** since they run commands. A chat on your keys has
      no shell (its code runs in a sandbox with no network).
    - **Codex keeps it through a hook of ours** (15.12b, 30 December 2026; Liam: "Build with
      checks", after a spike and a critic agent). Codex can't ask pockagent in-process, as Claude
      Code's hooks do, so each reply at work gives its thread two command hooks
      (`SECRET_HOOKS`, `codex/secret-gate.ts`): before and after every tool call, the same `curl`
      posts the call to our server's `/hook` (a token of its own, good only there), and the answer
      is the hook's output: go, ask on the card, or refuse with why. A PreToolUse hook that fails or
      can't reach pockagent blocks the call; a PostToolUse one that fails lets Codex carry on (the
      call has run by then), and the file still goes when the call's item completes.
      - **Trusted by hash, never `bypass_hook_trust`.** Codex runs a thread's own hooks only once
        trusted (`hooks.state.<key>.trusted_hash`). A throwaway thread with the same hooks
        (ephemeral, no turn, your MCP servers off) gives their hashes (`hooks/list`), and the real
        thread trusts those. Bypassing trust would run every hook of yours you haven't trusted.
        After the start, `hooks/list` must say both are ours, trusted and on, or `request_secret`
        refuses, saying why.
      - **The model's commands can see the hook's address and token** (the app-server's
        environment reaches both; `shell_environment_policy.exclude` didn't hide it), so they
        could post a call of their own. A post counts only for a call Codex said its hook is
        running for (`hook/started`, which no command can write), and the command Codex then
        starts must be the one you allowed, read as the shell reads it (a command with both kinds
        of quote comes in pieces). Its hook posts once, so a second post for the same call means
        one wasn't Codex's: both are refused, and the first one's card and file go (15.12 review).
        A call's end (PostToolUse) counts only once Codex said that hook is running too, so a post
        can't remove a file early, or while it's being written, which left one behind.
      - **What slips past stops the reply.** While a secret is held, a tool Codex starts that
        didn't pass the hook, or text written to a command left running (`write_stdin` fires no
        hook), interrupts the turn and forgets the secret, saying why in the log.
      - **Nothing beside it.** While a secret's card is open or its file is there, every other call
        is refused (wait and try again); one that reads a secret is refused while any other command
        of the model's is still running (`SECRET_BESIDE`: wait for it, or stop it, then run this
        again), and looked at again after your yes. Codex keeps a long command running in the
        background on its own (it checks on it with `write_stdin`), so after one in a reply,
        `request_secret` refuses for the rest of it.
      - **The file goes** after the call (PostToolUse, or its item completing), when its hook fails,
        when Codex never starts the call within 10 s, and when the reply ends or stops. Codex's own
        question about a call you allowed on the card (in Ask) is answered yes.
      - **Our own tools** that name a secret ask on the card whatever the mode, as Claude Code's,
        and get the file while they run, by the id their hook let go (`_meta.callId`). Only a
        command or one of ours may name one: an edit (`apply_patch`, which could move the file
        into the repo) or another server's tool is refused without a card (15.12 review).
      - **The throwaway thread** starts in plain chat's empty folder, marked untrusted (15.12
        review): in the folder you work in, a fork's own `.codex/config.toml` loaded, and its MCP
        servers stayed off only because `config/read` named them. The hashes are the same in any
        folder, so they're asked once for each Codex (its file and when it was written).
  - **A mode for each chat** (same review; Liam: "lets tackle these now"). A chip beside the hammer,
    shown while it works, picks the chat's mode (`chats.harness_mode`, `HarnessMode`), as Claude
    Code's Shift-Tab and Codex's `/approvals` do. Default (none picked) is Settings → Tools' row
    for its harness, as before; it's kept by forks, Move to a new chat and background tasks.
    - **The chip names the mode it works in** (19 Dec; Liam: "I don't really understand this
      button or the tooltip"). Default shows as Ask or Edits, as Settings gives it there (for "As in
      Claude Code", Claude Code's own `defaultMode` for the folder; Codex asks), muted so a picked
      mode stands out. The tooltip says what the mode does in plain words; where Default comes from
      is said only in the menu, on its row.
    - **Ask:** edits and commands ask. **Edits:** edits in the folder go, commands ask, with the
      same guarded files.
    - **Full access can be the default, one row per harness** (23 Dec; Liam: "do we allow to set
      this as a default value in settings? e.g Full access", then "unless you make a default per
      harness?", picking one per harness). Settings → Tools has "Claude Code in a folder" (As in
      Claude Code, Ask, Edits, Full access; still `harnessEdits`) and "Codex in a folder" (Ask,
      Edits, Full access; `codexEdits`). The old choices were renamed to the chip's names (Ask
      first → Ask, Allow → Edits). Full access as a default is the chip's Full access
      (`mode: 'full'`), with the same exceptions. Codex's row starts as the Ask or Edits Claude
      Code's gave, as both used that one before; changing Claude Code's first keeps Codex's as it
      was (`settingsToSave`). Plan isn't a choice: Go ahead on a plan puts the chat back to
      Default, which would be Plan again.
    - **Full access is the default, for everyone** (23 Dec; Liam: "Can full access not be the
      default?", then "Yes, everyone" over new installs only). Both rows start at Full access,
      and anyone who never changed Edits in a chat's folder moves to it on updating, with no
      prompt; a mode you picked stays. So a chat on Default no longer asks before a command, or
      after reading a page (9.19), that's Full access; that includes background tasks and chats the
      model starts. Your ask rules, Claude Code's safety checks and its questions and plans still
      ask, Undo still works, and Ask is one click away on the chip or in Settings.
      - **Where Claude Code's settings turn bypassPermissions off**
        (`disableBypassPermissionsMode`, an organisation's managed settings most of all), Full
        access, picked or the default, works as Claude Code's settings say instead (`bypassOff`), as Claude Code would
        itself, and the chip shows that mode. A setting that doesn't read is Ask, not Full access.
      - **Kept as they are** (review): Go ahead on a plan goes back to Default, so Full access by
        default (go ahead means go ahead); and changing Claude Code's row leaves Codex's as it was,
        Full access too, as the rows are separate and both show in Settings.
    - **In a chat with no project, Ask or Full access** (28 Dec; Liam: "I want to be able to have
      set full access here, but im not in a folder"). The chip shows in a Claude Code chat with no
      project too, while its plain chat reads pages (12.22: Read pages on for the chat, not
      local-only mode; else there's nothing for it to change). There it has only Ask, a page asks
      per site as before, and Full access, pages go without the card, even after a search, and so do
      our chat tools after outside text (`HarnessWeb.full`); what asks every time still does. The
      menu's label says "When it reads the web". Default follows Settings → Tools' "Claude Code in
      a project" row: Full access there is Full access here, anything else is Ask, as is a mode
      picked before the project was unlinked other than Full access. Claude Code's settings that
      turn bypassPermissions off count here too, yours and your organisation's (no folder's). The
      menu's Default row and that row's Full access hint in Settings both say it covers chats with
      no project. Picking Ask in a chat whose kept mode is Edits or Plan saves Ask (review), so
      linking a project again doesn't bring Edits back.
      - **Not for Codex,** whose plain chat only searches and has nothing to ask about, and not for
        a project chat with the hammer off: it's plain chat too and still asks per site, as the
        chip there would mean the folder.
    - **The mode menu has no indent** (23 Dec; Liam: "I don't like the indentation"). Its rows'
      text lines up with the menu's label and Default for new chats…, with the check at the end
      (`end` on the radio and checkbox items) rather than a dot in a column of its own. The
      Default row names the row it follows: "Settings → Codex in a folder: Ask."
    - **Plan:** it reads and plans and changes nothing until you agree. Claude Code runs in its
      `plan` mode. It still asks the host about an edit there rather than refusing it (seen in the
      harness check), so pockagent refuses its edit tools without a card ("You are in plan mode…")
      until you say Go ahead on its plan's card (ExitPlanMode). That puts the chat back to Default,
      and the session carries on working in the same reply. Codex runs with a read-only sandbox,
      no approvals and a note to end with a numbered plan; when the reply ends, a "Planned, nothing
      changed yet" chip above the composer has Go ahead, which sets Default and sends "Go ahead
      with the plan."
    - **Full access:** nothing asks, even after the reply has read a page or an MCP result (9.19
      doesn't apply: that's what you picked; the mode menu says so), except its questions and plan,
      which only you can answer, and what Claude Code says a person must answer (`mustAsk`, Review
      of working in a folder): an ask rule of yours (`permissions.ask`), one of its safety checks
      (a write to its own `.claude/settings`, which would outlast the chat), or an ask marked
      `defaultToNo`. Those get the usual card. The tool log says "Full access". Claude Code still starts in `default` and pockagent
      allows each call in `canUseTool` (its deny rules still hold); Codex gets `approvalPolicy:
never` and `danger-full-access`, its own full access, so its commands reach the network and
      outside the folder. Undo's snapshots are taken as before.
    - **Full access isn't red** (21 Dec; Liam: "I don't like how full access is red", as T3 Code
      and others ship it by default). It looks like any other picked mode, with its lightning icon.
    - **A mode picked while it works counts from its next call** (21 Dec; Liam switched to Full
      access mid-reply and was still asked). The harness asks pockagent about each call, so the
      runner reads the chat's mode then (`HarnessWork.now`), and a call waiting on its card goes
      when the new mode lets it (`HarnessCall.lets`, asked again when the chat's mode or Settings'
      Edits changes). Agreeing to a plan leaves a mode you picked while it planned. Not
      Plan (Claude Code started its session in `plan` or not) or Codex's sandbox and approval
      policy, which are set when the reply starts.
  - **A worktree for each chat** (same review). The mode menu has "Its own worktree" for a chat linked to
    a folder in a git repo (`chats.worktree`: `new` until made, then where it is). The chat's next
    working reply runs `git worktree add -b pockagent/<first 8 of the chat's ID>` from the repo's
    HEAD, into `worktrees/<repo>-<id>` in the data folder, and the harness works in the chat's
    folder inside it: a folder below the repo's top stays below it there. It's trusted as the
    folder it came from (`trustFrom`), since Claude Code's and Codex's trust is kept by path. Its
    session, snapshots, diffs and Undo are the worktree's. Why: two chats in one folder see each
    other's half-done edits, and a snapshot can't tell whose a change was, so Undo took both (9.16).
    - **Where:** in pockagent's data folder rather than inside the repo, so the repo's `git status`
      doesn't list it, as T3 Code keeps its own under `~/.t3/worktrees`.
    - **Off:** `git worktree remove`, refused while it has changes not committed ("Its worktree has 2
      changed files not committed"), with Remove anyway on the toast. The branch stays, with its
      commits, to merge, and turning it on again checks that branch out again. Its session goes
      too, and the next reply starts one in the folder. A worktree that can't be made (the folder
      left git) fails the reply, saying why and to turn the switch off to work in the folder (Review
      of working in a folder): before, it worked in the folder quietly, changing the very files you
      asked it to keep apart from, and turning a worktree off and on again always did that, since
      `git worktree add -b` refused the branch that stayed.
    - **Changing the project moves it** (Liam, 28 December 2026: found while asking what happens
      when a chat changes project). Before, the chat kept its worktree of the old repo, so Claude
      Code went on working there while the chip named the new project (`Worktrees.moveTo`). A
      folder in the same repo keeps the worktree and works in that folder inside it. Another repo,
      or no project, removes it as Off does (the branch stays), and the switch stays on, so the
      next working reply makes one in the new repo; a folder outside git turns it off. One with
      changes not committed is refused, saying to commit them or turn the switch off first, and so
      is any change while a reply is working in it or making it. One deleted outside pockagent is
      let go (`git worktree prune`), here and when the switch is turned off, rather than failing.
      Paths are compared as given, so the same repo reached through a symlink counts as another.
    - **It's told** (Liam, at the review): its instructions say it's in the chat's own worktree, on
      which branch, not in your folder, and that you turn it off in the mode menu, since it can't
      leave itself (`worktreeNote` in `work.ts`, for Claude Code and Codex, in the harness check).
      So "I don't want a worktree" gets pointed at the switch, and a push goes to the right branch.
      Since 15.11b a harness with `use_worktree` is told to move with it, to another branch or pull
      request, and never to `git switch` itself; back to your folder is still only the switch.
    - **Moved in words** (15.11b, Phase 15 group D; `use_worktree`, `core/folders/chat-switch.ts`).
      Claude Code, and Codex since 15.12a, can put the chat on another branch or a pull request:
      "check out #512 and review it", "switch to release", "start a new branch for this" (`create`,
      from the default branch). Always in the chat's own worktree: a chat that has one switches it
      in place, one working in the folder itself gets one. Your folder's branch never changes. One
      tool, not the two the roadmap named (Liam: `checkout_branch` would have done the same thing
      once a worktree exists).
      - **By its own name when free** (Liam, after a first answer the other way: pockagent's Push,
        Update branch, restack, the merged check and merge when green all look a branch up on
        GitHub by its local name, so a branch of the chat's own tracking the pull request's would
        have needed each taught the upstream name). It lands on `feature-x` itself, made from
        `origin/feature-x` when only the remote has it. git then keeps that branch out of your
        folder until the chat lets it go. The **default branch**, or one **checked out elsewhere**
        (your folder, another worktree), gets a branch of the chat's own from its tip,
        `pockagent/<id>-<name>`, with no upstream, and the model is told a push won't reach it. A
        worktree made again after you took its branch (15.3's restore) does the same.
      - **A fork's pull request** is fetched from `pull/N/head` into `pockagent/<id>-pr-N` and
        marked `foreign`: no setup command and no copied files (its install scripts would run with
        your rights), the folder's trust isn't lent to it (`trustFrom`; its `.claude/settings.json`
        and hooks don't load, nor its CLAUDE.md or AGENTS.md as instructions), every reply there
        asks before each change, as after outside text, and the model is told the code isn't
        trusted. A copy of the chat (fork, Move to a new chat) keeps the mark. Since the 15.11
        review: never trusted through a folder above it you trusted either, in Claude Code or
        Codex; never set up when it's made again after Mark done tidied it (`ensure`,
        `preparerFor`); and always a **fresh worktree** (Liam), never the chat's own switched in
        place with your copied `.env` and `node_modules` beside the fork's code. The chat's own
        goes first (refused with changes not committed), its branch kept unless nothing happened
        on it, and Back brings it back.
      - **A branch behind its pull request** (15.11 review; Liam): the chat starts from the pull
        request's newest commit, not your older copy. Yours is moved up to it when it's only
        behind and nothing has it checked out (`update-ref` from where it was, so one that moved
        since isn't touched); with commits of its own, the chat gets `pockagent/<id>-<name>` from
        the pull request's head and yours is left as it is. Either way the model is told.
      - **When the reply ends** (a critic's pass): applied in `ChatRunner.start` before `finish`, so
        the run still holds the chat and nothing you send starts in the old place or a half-made
        worktree; not into a worktree pockagent is updating (15.8's hold), not after a reply that
        stopped or failed (its chip says "Didn't switch"). The latest call in a reply wins; an
        earlier one's chip says it was replaced. Kept with the run only, so quitting mid-reply
        applies nothing. No switch from side by side, a quick answer, a rerun on another model, a
        conflict fix (15.9), a temporary chat (it doesn't get the tool), or the carry-on reply
        itself.
      - **Carries on by itself** (Liam): pockagent's message, labelled as its own, says where the
        chat went, that files changed with the branch (read them again), why a push won't reach
        the branch when it won't, and what you sent while the reply ran. Unlike a conflict fix's
        message (`byPockagent`), its reply is ordinary: Retry, Undo and Commit work (`carryOn`).
      - **Changes not committed** in the chat's worktree refuse; the model asks you and calls again
        with `stash: true` (15.10b's named stash, offered back when the chat returns to that branch;
        Liam, as merge_when_green's `withBelow`). Changes in your folder stay there, and it's told.
      - **What it leaves**: a branch pockagent made (the chat's own `pockagent/<id>`, or one made to
        track a pull request's) goes when nothing happened on it: its tip still the commit it was
        made at (`from`), that commit on its upstream if it has one, no pull request, nothing
        stashed from it. Anything else stays. A branch that was there before (`borrowed`) is never
        deleted, by a switch, Mark done or Clean up merged. Refused while a merge waits on the
        chat's branch (cancel it first), and the merged watch drops an answer about the old branch
        that comes after a switch.
      - **Back** on the chip puts it where it was: its worktree on the branch it left (made again at
        its old tip if it went), or, from the folder itself, the worktree removed. Refused while the
        chat replies, with changes not committed, once it has moved again, or while a merge waits
        on the branch. The record is what it was then (its pull request, borrowed and foreign
        marks), not the branch it left's. Changes stashed earlier on the branch it lands on, by a
        switch or Back, get **Bring back stashed changes** on the chip (15.10b's stash).
      - **Stopping it** (15.11 review): while it applies (a setup command can take minutes) the
        chip says "Switching to … …". Stop then leaves it switched, with Back, but sends no
        carry-on, and what you typed meanwhile comes back to the composer, as it does when the
        carry-on can't be sent. Retry on the carry-on reply doesn't move the chat again.
    - **Read, not moved, on keys** (15.11c; Liam, after the critic: a worktree changes nothing for a
      model that can't run anything). `read_pull_request` gives a model on keys a pull request's
      title, state, branches, author, description, files and diff from `gh` (cut at 200,000
      characters), whatever branch your folder is on. It counts as outside text (someone else's
      words), so tools that act ask first after it. Claude Code and Codex working in the folder
      don't get it: they run `gh` themselves, and move with `use_worktree`.
    - **Started on a branch** (15.11c): `start_chat`'s `branch` (with `newBranch`) or `pr` starts
      the new chat in a worktree made there before its first reply, planned and made as
      use_worktree's from the folder itself (`startOn`): by its own name when free, a fork's code
      foreign. Only for a new chat on Claude Code or Codex working in the folder; asked for another
      model, the call is refused and says so. One that can't be made leaves no chat, and a branch
      that was there before stays when the chat can't be saved. The fields show only in a git
      folder.
    - **Codex gets them too** (15.12a; Liam agreed HTTP MCP in the plan round, and a critic agent
      tried to break it first). Codex takes an MCP server only at an address, so each reply that
      has our tools starts one on 127.0.0.1, port its own, closed when the reply ends
      (`harness/our-server.ts`), and passes it in `config.mcp_servers.pockagent` on every
      `thread/start` and `thread/resume`, so nothing lands in your config.toml and a later
      `codex resume` in the terminal doesn't look for it. Not `dynamicTools`: experimental, and only
      on `thread/start`.
      - **Only Codex reaches it**: every request needs the reply's random token
        (`Authorization: Bearer`, compared in constant time), a request with an `Origin` (a page in
        a browser) or another `Host` (DNS rebinding) is refused, and a request over 4 MB is cut off.
        The token goes to Codex over stdin, never in its arguments or environment.
      - **pockagent asks, not Codex**: `default_tools_approval_mode: 'approve'`, without which its
        Full access (`approvalPolicy: never`) fails every call. Each call goes through the same
        rules as Claude Code's (`howOursAsk`, the chat's mode, asking after outside text), its card
        on the row Codex shows (`_meta.callId`). A search or another chat Codex read just before
        counts as outside text even before the reply shows it (`outsideRead`), since its HTTP call
        can arrive first.
      - **Pictures from ours**: with `make_image` given, Codex's own picture tool is off at work as
        in plain chat, since no row shows its pictures and they aren't kept with the reply. They
        come from your key then, as for Claude Code.
      - **Not in a reply that only fixes conflicts** (15.9), as Claude Code's hook refuses ours.
      - **Found by name**: Codex lists an MCP server's tools as one line until the model looks
        them up (its tool search), so the server's `instructions` name them.
      - Kept (15.12 review, #618): a server of your own named `pockagent` in Codex's config.toml
        (`[mcp_servers.pockagent]`) merges with ours, as Codex merges a thread's config into the
        file's key by key: what we set wins, and anything of yours we don't set stays beside it.
    - **A fork gets its own** (Liam, at the review): a branch `pockagent/<fork's id>` from the
      chat's branch, with the chat's changes not committed yet copied over (`Worktrees.fork`, a
      diff against a tree made with an index of its own, so the chat's index isn't touched). So the
      fork has the files its replies say were changed, and the two don't edit each other's. Move to
      a new chat does the same. One that can't be forked is made on the copy's first reply instead.
    - **After it's removed** (Liam, at the review): a reply made there says "Changed 2 files, in a
      worktree since removed" (`changes.gone`), without Undo, Commit or Open, since the files are
      gone. Review still shows its changes: its snapshots are commits in the repo it shared, so the
      diff runs there.
    - **A project can give every new chat one** (15.1, Liam: "say 5 threads can work on the same
      project and not overwrite each other"). Project settings → "New chats get their own
      worktree", off by default, and the same switch in ⌘K (`project-worktrees`). It's kept with the
      project as JSON (`projects.worktrees`: `own`, and the `setup` command and files to `copy`
      that 15.1b uses), so 15.1b needs no migration of its own. A new chat linked there starts with
      `worktree: new` when the folder is in a git repo with a commit; nothing is made until its
      first working reply, `!` or `@`, so chats opened and left make no worktrees (Liam's 56
      folders). Five chats are then five checkouts on five branches, and git won't check one
      branch out in two of them.
    - **Its files are the worktree's everywhere** (15.1). `!` commands, the `@` menu, `@` paths,
      Link code, ⌘P, the branch chip and the pull request chip read the chat's worktree once it's
      made, where a harness works in it (`filesFolder` in `shared/worktrees.ts`): before, they read
      the folder, so `!git diff` showed the folder's changes, not the agent's. A command runs there
      as allowed as the folder it was made from: main resolves the worktree from the chat
      (`shell.run`'s `chatId`), and only for the chat linked to the folder you allowed, so the
      window can't name a folder of its own. Its chip says "in this chat's own worktree". Linking,
      the project chip and Link project… still go by the folder.
    - **Set up as it's made** (15.1b). A fresh worktree has only what git has: no `node_modules`,
      no `.env`. Project settings, under the switch: files to copy into each new worktree (`.env,
      .env.local`, from the project's folder to the same place in the worktree's, never over a
      file that's there, and never a path outside the project), then a command to run there
      (`pnpm install --frozen-lockfile`), in your login shell, for up to 10 minutes
      (`core/folders/worktree-setup.ts`). It runs before the chat's first working reply, or its
      `!` or `@`, that made the worktree, so the agent starts with what it needs. A command that
      fails doesn't undo the worktree: the chat works there anyway. What it did is kept with the
      worktree (`setup`), shown in a toast as it's made ("Worktree ready on pockagent/ab12cd34:
      Copied .env, then ran pnpm install"; a failure in red with the last lines it printed) and in
      the mode menu, and the agent is told, with the end of a failed command's output, so a missing
      dependency isn't a mystery to it.
    - **A port each** (15.1b, from "5 threads … not overwrite each other"). Each worktree gets a
      port nothing was listening on when it was made (`port`), and the setup command, `!` commands
      and the harness's own commands get it as `PORT`, with the chat's short id as
      `POCKAGENT_CHAT_ID`, through the environment Claude Code and Codex are started with (each
      reply starts its own). The agent is told the port and to start any server on it, since many
      dev servers (Vite's, say) don't read `PORT` themselves. Five chats' dev servers then don't
      fight over 5173.
    - **Two chats in one folder** (15.1c). Without the switch, while another chat's Claude Code or
      Codex replies in the folder this one works in (the same folder, or one inside the other),
      neither in a worktree of its own, a note above the composer says so: "Another chat is working
      in repo: “Fix the login redirect”. Its edits and this chat's land in the same files." Open it,
      or Give this one its own worktree, from its next reply (`busyAlongside` in
      `shared/worktrees.ts`). Only in a git repo, and gone once the other stops. What both changed
      so far stays in the folder, unlike a fork, which copies the folder's changes: here they
      can't be told apart by chat, so copying them would take the other's half-done edits too.
      It shows whether or not this chat has replied yet: a worktree from its next reply still keeps
      its next edits apart.
    - **A new chat before it's sent** (15.1c): a `!` command in a project that gives its chats
      worktrees runs in the project, as there's no chat to make one for yet, and its chip says so
      ("in the project itself: this chat's own worktree is made when it's sent").
    - **Made once** (15.1): a reply and a `!` asking at the same moment get the same worktree
      (`Worktrees.ensure` keeps the one being made by chat), rather than the second `git worktree
      add` failing on a folder that's there by then. One that can't be made fails a `!` and a reply
      saying why; the `@` menu and Link code then read the folder, the same commit's files.
    - **What's safe to remove** (15.2, `core/folders/settled.ts`): one answer for Mark done, Clean
      up merged and the Worktrees… list, so none of them guesses differently. It removes nothing.
      A worktree can go (`removable`) when nothing in it is only there; its branch can go too
      (`branchDeletable`) once it's also merged, and only while there is one: a branch deleted
      outside pockagent leaves Remove nothing to name (Review 1b). The tips it judges are where the
      worktree is now and the chat's branch, both.
      - **Merged:** a pull request from the branch merged with a tip at or after the worktree's
        (`headRefOid`, from `gh pr list --head`, the repo's own, not a fork's), so a squash or
        rebase merge counts and a commit added after it doesn't; or every tip is in the default
        branch (GitHub's default for the repo, asked with `gh repo view` and kept an hour, else
        the remote's `HEAD`, else its `main` or `master`, else a local one; never `git remote
        set-head -a`, which writes to the repo; with no answer from GitHub it's asked again after
        ten minutes, keeping the name it had). A worktree never used is merged that way. Every one
        of those candidates the repo has stays, though only the first is judged against: in a repo
        whose default is `develop`, `main` is merged into it but never deleted (`defaultRefs`, the
        review of #628), by Delete branch, Delete on GitHub or Clean up merged.
      - **Pushed:** every tip is on a remote branch, as the last fetch knows, or merged. A branch
        GitHub deleted on merge (`delete_branch_on_merge`) is still merged by its pull request.
      - **Kept**, saying which (`keptLine` in `shared/settled.ts`): changes not committed (new
        files too, whatever `status.showUntrackedFiles` is set to: `no` hid them from `git status`,
        Review 1); commits on no remote branch and no other local one, unless merged; a stash
        made on its branch (stashes are the repo's, but each names its branch); a rebase, merge,
        cherry-pick or revert stopped part-way; submodules checked out (`git worktree remove`
        refuses them); ignored files changed after the worktree was ready (`readyAt`, set once
        its setup is done, so what setup copied or made doesn't count). Ignored files a build or
        install makes again don't count (`node_modules`, `dist`, `.next`, `target`, `.venv`,
        logs…), or every worktree where an agent ran `pnpm add` would stay. A folder of more than
        5,000 files is counted as changed rather than read. A git command that fails keeps it too,
        saying why. A worktree deleted by hand (`gone`) can be pruned.
      - **Commits elsewhere**: removing a worktree keeps its branch, but one tidied away with
        commits only on that branch is a loose end nobody sees, so those keep it.
      - **Tidying up when done** (15.3a, `core/folders/worktree-tidy.ts`): marking a chat done
        removes its own worktree when `removable` (never with `--force`, so git refuses one that
        changed since), and its branch when `branchDeletable` (`-D`, since a squash merge looks
        unmerged to git). It happens in main 30 seconds after the chat was marked done
        (`UNDO_GRACE_MS`: the six-second Undo toast, and some), so Undo never has to make it again:
        the circle, ⌘K, Move old chats to Done and the model's mark_done start that wait; a chat
        done any other way (moved to a new chat by compaction) waits for the next pass, every ten
        minutes, which also takes one kept or in use, and one at launch. Not while the chat is on
        screen or replying, nor when another chat shares the worktree or, not done, is linked to a
        folder in it (Link this chat to it, New chat there), since nothing would make that chat's
        folder again. Asking GitHub takes seconds, so it looks again just before (Review 1): the
        chat still done, not replying, nobody linked, and neither the worktree's HEAD nor its branch
        moved (`Settled.at`), so a commit made meanwhile keeps both. That last look and the removal
        hold the worktree (`Worktrees.whileRemoving`), and a reply's `ensure` waits for it, then
        makes the worktree again, rather than starting in a folder about to go. A kept one says so
        on the done chat, above the composer ("Its worktree on pockagent/ab12cd34 stayed. Kept: 2
        changed files."), with Remove…, which says what goes (changes, ignored files, a stopped
        rebase) and what stays (its branch and commits, stashes) before it removes it with
        `--force`, judged again first: when what's there isn't what the note said (a file written
        since), the note updates and nothing goes (Review 1). The kept reasons are saved with the
        worktree (`kept`), so the note needs no git. A done chat whose worktree was already removed
        (from Worktrees…) and whose pull request the merged watch saw merge has its branch judged on
        its own, as the worktree's would be, and deleted when merged at its tip and not moved since,
        under the same hold; once: a branch that stays is marked (`branchKept`) and not looked at
        again, and only GitHub not answering leaves it for the next pass (Review 1b). Settings →
        Tools → Tidy worktrees when done, on by default (Liam: "no loose ends").
      - **Back from Done**: a removed worktree (`removedAt`) is still the chat's, to make again at
        the same path on its next reply, `!` or `@` (`Worktrees.ensure`, then setup again), so
        Claude Code's or Codex's saved session there carries on. From its branch; when that went,
        merged, a branch of the same name from the default branch after a fetch, with no upstream,
        so a push can't go to main; from what the repo's own checkout has (`HEAD`) only when it
        has no default branch to find. One whose folder
        was deleted by hand is made again the same way. Until it's made, `!` and the `@` menu read
        the project, as for a new chat, and the title bar's branch chip hides: the folder's branch
        would look like the chat's.
      - **The purge's leftovers**: erasing a chat (the purge, Keep chats, leaving a temporary
        chat) doesn't touch git; worktrees in the data folder that no chat has, deleted chats'
        included until they're purged (`worktreeTops`), are tidied hourly the same way, their repo
        read from their `.git` file and branch from their name, but not one with a file changed in
        the last hour: a chat's worktree whose setup is still running isn't saved with the chat yet
        (Review 1). Nor one a chat is linked to. One that can't go stays for Worktrees… (15.4).
      - **Merged, so mark it done?** (15.3b, `core/folders/pr-watch.ts`): a chat that isn't done,
        with a worktree of its own whose branch is still there (also once the worktree was removed
        from Worktrees…, as its pull request can still merge; not once the branch went, which only a
        merged one does, nor once it's gone from the repo, deleted outside pockagent, when there's
        nothing that could merge: after Review 1, Liam, and Review 1b), asks GitHub about its
        branch's pull requests (`gh pr list --head`, the repo's own) when the window shows (not
        twice in a minute), on waking, and every five minutes while one is open; what it heard is
        kept with the worktree (`pr`), read again before it's saved, since asking takes seconds.
        `merged` means 15.2's merged: the merged one has every tip of the branch in it, so a commit
        added after doesn't count. Then a quiet line above the composer: "#518 merged. Mark done?
        Its worktree and branch go too, unless something is only there" (the last part only with
        Tidy worktrees when done on and the worktree still there; tidy keeps a worktree with
        something only there, Review 1), with Not now, which doesn't ask again for that pull
        request, and Mark done, which is the circle's, with Undo; and a violet merged mark on the
        row. It never marks a chat done itself, and a closed one asks nothing. `gh` signed out says
        so once a launch, in a toast; slow or offline, it waits for next time; one chat failing, its
        folder gone say, is skipped and the rest are still asked (a folder that's gone fails like a
        missing `gh`, ENOENT, so it's told apart; Review 1); no `gh` at all says nothing, as the
        pull request chip doesn't. A pass with no chat to ask doesn't count as asking, so the window
        showing at launch doesn't put off the first.
      - **Every worktree in one place** (15.4a, `core/folders/worktree-list.ts`, ⌘K → Worktrees…):
        `git worktree list` for the linked folder's repo, the repo's own checkout first (listed,
        never removed), each with who made it, from where it is (pockagent's data folder,
        `~/.t3/worktrees`, `~/.codex/worktrees`, a repo's `.claude/worktrees`, else you), its chat
        if pockagent's, its last commit, ahead and behind the default branch, and 15.2's answer,
        GitHub asked only where git can't settle it: from the repo's list that Branches… uses, and
        about one branch alone only when that list was cut short and doesn't have it. A chat's own
        worktree is judged from its `readyAt`, as tidying does, so what its setup copied in isn't
        "kept" here and removable there. On pockagent's own repo (43 worktrees) it opened in 9.2 s,
        now 4.0 s: `git status --ignored` walked each `node_modules` (`--ignored=matching` doesn't),
        and 21 `gh` calls became one (Review 1). Its row says what would be lost first ("kept: 1
        changed file", in amber), then merged or pushed. Picking one: open its chat, New chat there,
        Open in… (any app that opens a folder, below), Copy path, Remove (only when nothing is only
        there; its branch too once merged) or Remove anyway, which says what goes and what stays.
        Every removal looks again first, in main, at that worktree alone (not the whole list again,
        9 s on pockagent's repo), holding it as tidying does; Remove anyway goes only if what would
        go is still what it said. Neither touches one a chat is replying in, or a chat not done is
        linked to ("Can't remove:
        “Fix the login” works in it"); Clean up leaves those too (Review 1). A pockagent chat whose
        worktree goes this way makes it again on its next use (15.3a's `removedAt`). A pockagent
        chat's worktree is judged by the chat's own branch, as tidying judges it, with HEAD wherever
        it is: an agent that switched branches in it doesn't make Remove delete the branch it
        switched to and leave the chat's, and the heading names the chat's branch when they differ
        (after Review 1, Liam). Commits only on the branch the agent switched to, and stashes made
        on it, count as only there, here and in tidying: removing the worktree keeps that branch,
        but nobody would see it (Review 1b).
      - **Clean up merged**: the merged ones nothing would be lost from, pockagent's own unless you
        tick Other tools' too, since another tool may have an agent working in its own right now;
        and of other tools', none with a file changed in the last hour (`busy`; a folder past 5,000
        files counts as changed; pockagent's own are left only while a chat replies in one). Liam
        kept that rule after Review 1 (29 December 2026): what goes is merged with nothing only
        there, so all a quiet thread loses is its folder, which it makes again; asking `lsof` what
        runs there is slow and still misses an agent between turns. It
        lists what goes, least sure first (other tools', then ones merged by being in the default
        branch rather than by a pull request), with the totals on the button, before anything goes,
        as Liam asks of bulk actions. Running it looks at each again just before and skips one that
        changed since, saying how many. Forget N worktrees whose folder was deleted (`git worktree
        prune`) shows when there are some.
      - **Every branch in one place** (15.4b, `core/folders/branch-list.ts`, ⌘K → Branches…): Switch
        branch…'s list, where picking a branch lists what can be done with it rather than switching;
        Switch branch… still switches on one pick, and both show beside each branch who made it (its
        worktree's folder, else its name's prefix: `pockagent/`, `t3/`, `codex/`, `claude/`; nothing
        for the rest, rather than guess "you"; but in pockagent's own worktree a name not
        `pockagent/…` is yours, given with Switch branch… or New branch, Review 3 of Phase 15: an
        agent's own `git switch -c` there reads as yours too), its last commit, ahead and behind
        the default branch (git's `ahead-behind`, left out on a git older than 2.41), its pull
        request and merged. The list shows first, from git; these follow, as they need one `gh pr
        list --state all` for the whole repo (kept a minute, shared with the folder chip), not a
        call a branch. On pockagent's own repo: 157 branches in 0.1 s from git, 1.7 s with GitHub.
        That list has only the newest 300 pull requests (pockagent's had 559), so a branch you pick
        that it has none merged from (none at all, or only a newer closed one from a reused name)
        is asked about alone (`gh pr list --head`, about a second) before what can be done with it
        shows, as Worktrees… does; Delete branch and Delete on GitHub look the same way. Not every
        branch: one call a branch would take minutes (after Review 1, Liam). Cut short is counted
        on what GitHub listed, before pull requests from forks are left out, or a full list with
        one would look whole (Review 1b).
      - **Delete branch**: never the default branch, the one checked out, or one checked out in
        another worktree (it says which). Merged, or every commit on a remote or another branch:
        deleted on one pick. Otherwise it shows the commits only on it first (newest 20, and the
        total) and deletes only from there. Main looks again just before and refuses a branch that
        moved since it was shown, and once more after asking GitHub about it, which takes seconds
        (Review 1b). **Delete on GitHub**: only once the remote branch's tip is in the
        default branch or in a pull request GitHub merged, never the default branch, and never one
        an open pull request goes into or comes from, since GitHub would close it. That's asked of
        GitHub just before, about this branch alone (the repo's list has only its newest 300, and
        pockagent's had 559), and with no answer (gh signed out, offline) nothing is deleted
        (Review 1). Whether it merged uses the pull requests Delete on GitHub's look found, so
        GitHub is asked about the branch alone once, not twice; the push is leased
        (`--force-with-lease`) to the tip it checked, so a push since makes it fail rather than lose
        that commit. The local branch stays.
      - **Worktrees…** gained Link this chat to it and Open in… (every app that opens a folder, as
        Open folder in… lists them) in place of Open in Finder. The **folder chip's tooltip** says
        "4 worktrees, 2 merged": worktrees besides the repo's own checkout, merged by git or a
        merged pull request, asked when the folder changes or the window shows, at most once a
        minute.
      - **GitHub's answer**: `gh` failing used to read as "no pull request". Now it says why
        (`GhProblem`: no gh, signed out (gh's exit 4), slow (the 15-second timeout), offline,
        failed), so a watcher can say "gh is signed out" rather than wait for ever, and merged is
        then judged by git alone (`branchPullRequestAnswer`; the title bar's chip still shows
        nothing either way).
      - **The pull request's checks** (15.5, `pullRequestChecks` in `core/folders/github.ts`,
        `checksSummary` in `shared/git.ts`): `gh pr checks`, then again with `--required`, which
        reads rulesets as well as branch protection without admin (the rules API reads only
        rulesets, `gh api …/protection` needs admin); a check is matched by name, as that's all
        `--required` gives. Each keeps GitHub's `bucket`: pass, fail, pending, skipping, cancel.
        What counts: the required ones when there are any, else every check that started. A failed
        or cancelled check that isn't required doesn't make the chip red (pockagent's own macOS job
        is cancelled when GitHub has no Mac, so every one of its pull requests looked red); a
        required one cancelled does, since it can't pass. With no required ones, a cancelled check
        still counts for nothing: it was stopped, not failed. The tooltip names an optional check
        that failed, so it isn't hidden.
        - **The chip opens a menu** (Liam, 29 December 2026), where it opened GitHub: Open #N on
          GitHub first, so ↩ does what a click did, then the stack, then "Checks on #N", required
          first, each opening its run. The stack's other pull requests' checks are asked for when
          the menu opens, one `gh` call each, not every minute for a list nobody looks at.
        - **Told when they finish** (15.5b, `checksAt` in `core/folders/pr-watch.ts`): the merged
          watch asks for an open pull request's checks too, keeping how they went at which commit
          (`head`, `checks`). Failing is news as soon as it's seen, once a commit and set of
          failures ("#518: Check failed", linking the run). Passing is news only after it was seen
          running or failing at that commit, so a pull request first seen green, at launch or after
          an update, says nothing. A new commit or a re-run takes the notice away, as it no longer
          says how things are. The chat's row gets a green or red mark until the chat is opened,
          and a line above its composer stays until ×; a macOS notification only when the window's
          hidden (Liam, 29 December 2026), behind Settings' notifications switch. Main asks every
          minute while a chat's checks run, every five otherwise, as before; one more `gh` pair a
          pull request. A seen or closed notice survives a save that raced it (`savePr` keeps them
          for the same commit and result).
      - **Merge when green** (15.6a, `core/folders/merge-watch.ts`, `merge-github.ts`): Merge when
        green on the pull request chip's menu (any chat whose folder's branch has one, not only a
        worktree of its own) asks pockagent's own watcher, not GitHub's auto-merge (Liam: off on
        pockagent's repo, and bad with stacks). Requests live in state.json (`merges`, no
        migration), so a restart picks them up; asked at launch, on waking, when the window shows
        and every minute while one waits. One request a pull request: asking again returns it.
        - **When** (`judge`): the base's required checks by name, from its rulesets
          (`rules/branches`, readable without admin) and classic protection (the branch's own
          page), kept ten minutes; with none, every check that started, after waiting two minutes
          for some to appear. A required one failed or cancelled waits ("Check failed. It merges
          once it passes"); one listed but not started gives up after an hour, counted from when
          first missed. Then `mergeStateStatus`: CLEAN, UNSTABLE (an optional check failed) and
          HAS_HOOKS merge; BLOCKED waits for a review or GitHub catching up (it said BLOCKED for
          50 s after the sandbox's check passed); BEHIND and DIRTY wait: from the chat's own
          worktree, the watcher updates the branch itself (15.8b, up to three tries) and has the
          chat's agent fix conflicts (15.9b), both below; otherwise the card says what to do. A
          draft waits.
        - **What**: the head when asked, merged with GitHub's REST merge and its `sha`, so nothing
          newer goes in. Not `gh pr merge`, which turns on GitHub's auto-merge when checks aren't
          green. A new head cancels it ("Someone else pushed to it…"), unless it's the chat's own
          push, by the reflog rule (`pushedFrom`, group B review, below): a push from the chat
          itself moves it on to the new commit, judged from the next pass, so what's merged is
          always what was judged (15.7's fixes need this). GitHub refusing (405, 409) keeps it
          waiting with GitHub's words; a merge queue (refused with "merge queue") is joined with
          `gh pr merge --match-head-commit` and counts as queued until GitHub says merged.
        - **How**: the only method the repo allows (its settings, narrowed by a ruleset's
          `allowed_merge_methods`), else asked once a repo on the card, the one you last used on
          GitHub first (`viewerDefaultMergeMethod`), kept in state.json (`mergeMethods`). It never
          picks for you: green with no method waits, "Pick how to merge it". It doesn't delete the
          branch after: the repo's own setting and 15.3's tidy do that.
        - **Shown**: a live card above the composer (Liam's answer), "Merges #563 when Checks
          (Linux) and Changelog pass", what it waits for, and Cancel; a clock on the chip; when it
          ends, the card goes and the transcript has a line where it happened ("Merged #563 into
          main", why on hover), kept a month. Merged, the merged watch asks at once, so "Mark
          done?" follows. A notification when the window's hidden.
        - **In words** (15.6b, `merge_when_green` in `core/ai/tools/chat-tools.ts`): for keys and
          Claude Code (its MCP server, as the other chat tools), Codex in 15.12. The chat's
          branch's pull request (the chip's: its own worktree's, else its folder's) or a number;
          `cancel` stops one. It returns at once with what will happen and tells the model not to
          check on it, so no reply sits polling `gh` (docs/concepts/tools.md). Only for a chat with
          a project; no card first, as Liam decided, but it asks after the reply read outside text,
          as `start_chat` does, except on Full access, which lets every tool go (Claude Code's
          shell could run `gh pr merge` there anyway). Haiku 5.5, asked "merge this branch's pull request once CI is
          green", called it with no number, said a card would ask how to merge, and stopped
          ($0.002); the sandbox's #8 merged.
        - **One at a time** (15.6c): requests into the same branch of a repo form a line, in the
          order asked (a stack's or a chain's line is its bottom's base). Each merge moves the
          branch, so a pass merges at most one a line and judges the rest from the next pass,
          against the moved branch. One that's ready behind another still on its way (checks
          running, GitHub catching up, the method to pick) waits its turn, and its card says
          where it is ("2nd to merge, after #571"). One waiting on a person (a failed check, a
          review, conflicts, a draft, behind) steps aside rather than holding the line up for
          hours. The repo's own rule decides the rest: with up-to-date branches not required
          (pockagent's repo), the next merges as it is; where they are, it shows "Behind main"
          until 15.8's Update branch. A merge asked from the chat's own worktree updates its
          branch itself (15.8b, below), a push with a lease that rewrites it; nothing else is
          force-pushed.
        - **GitHub's stacks** (15.6c): a pull request in one (`stack` on the REST pull request,
          its layers from `repos/…/stacks/<n>`) merges with the open ones below it, through
          GitHub's async merge (`PUT …/merge-async`, the only way a stacked one merges), once
          every layer is as ready as the top, judged the same way against the base's required
          checks. Each layer's head is kept, so a push to one below by anyone cancels it, as for
          the top. The card names them ("Merges #10 and #11 when Check passes"). The job is asked
          about for 30 s, then each pass; `merged`, `enqueued` and `failed` are GitHub's words.
        - **Plain chains** (15.6c): a pull request whose base is another open one's branch, not a
          GitHub stack. Asking for the top asks for each one below too, each waiting on the one
          under it: merging into another pull request's branch is never what's meant. Once the
          one below merges, it waits for GitHub to move it onto the base (which GitHub does when
          the branch below is deleted), then asks GitHub whether the base has the one below's
          last commit (`compare`): after a merge commit it does and it goes on; after a squash or
          a rebase it doesn't, so the branch still carries the old commits and it waits, saying
          it needs a restack, which 15.10a does (below).
        - **15.6's own review** (29 December 2026, a fresh reviewer over 15.6a–c; fixes in #593). What changed:
          - The merge is claimed just before GitHub is asked (still waiting, same commit), so a
            Cancel while the pass asked GitHub stops it; once merging, Cancel says it can't.
          - Asking twice at once (the chip and the tool) makes one request.
          - A plain chain whose bottom goes into a pull request's branch (one merged or closed
            whose branch stayed, from a fork, past the 200 listed) is refused, not merged into
            that branch; the repo's default branch is always fine.
          - Cancel takes a chain with it: the ones above, and the ones it asked for; the tool's
            cancel with no number takes the latest asked.
          - A stack is read again each pass, so one that's grown below since is cancelled.
          - Green but held by GitHub for 15 minutes (`HELD_MS`), or refused, it stops holding the
            line. One out of the merge queue unmerged (`isInMergeQueue`, through GraphQL: `gh pr view` hasn't the field) gives up.
          - The two-minute wait for checks to appear counts from the commit it merges; a
            cancelled check counts as failed with none required too.
          - The chat's own push was a commit its folder has (`merge-base --is-ancestor`), so a
            commit made since didn't cancel it; the group B review replaced that with the reflog
            rule (below). Every `gh` call names the repo (`-R`), so a folder with an upstream
            remote asks the same repo it merges in.
          - Kept: a push to a lower layer between its last look and GitHub's merge (seconds) can
            go in, since GitHub's async merge takes only the top's `sha`; and a git-flow repo
            with an open develop → main pull request counts it as a chain's bottom, which the
            menu's "Merge #4 and #5" and the cards both show before anything merges. (The group B
            review found this reasoning didn't hold for `merge_when_green`, which has no menu:
            it now asks first, below.)
        - **Waiting** (31 December 2026, `shared/waiting.ts`; Liam: "like waiting for CI to turn
          green. This should maybe be different from 'running'"). A chat whose merge waits shows it
          in the chat list, ⌘K and the menu bar's Active list: an hourglass where a status's dot
          goes, and in place of its project line "Waiting on #606’s checks · 12m", "#606 is in
          main’s merge queue", "Merging #606…" or "Waiting for #571 to merge first", the card's
          sentence on hover. One waiting on you (a failed check, a review, a draft, conflicts, an
          update, the method to pick) is Needs you's amber dot and amber words instead ("#607’s
          Changelog failed"), since it waits for you to act, not for GitHub.
          - **Not a ChatStatus,** though ROADMAP first said so. A status is one thing at a time and
            is cleared to nothing by seeing a chat, a stopped reply and the rest, while a wait
            outlives every reply in between and can sit beside an unread one. So it's worked out
            from the merges each time (`chatWait`), one copy of what's waited on, read by the row,
            ⌘K and the tray. The row's dot is the status's when there is one (an unread reply's
            green wins), the hourglass otherwise; the second line says the wait unread or not.
          - **What waits on you** is saved on the request (`you`), set by `judge` with the verdict,
            and by the method to pick, a restack left to a person, GitHub refusing the merge and an
            update that stopped. Any new sentence that doesn't set it clears it, so it never
            outlasts what caused it. A pass that couldn't ask GitHub keeps it.
          - **It costs nothing:** it isn't busy, so Quit, Restart to Update, sending and Compact
            don't wait on it, and the menu bar icon stays as it was (it says what runs or wants you
            now). Several merges in one chat say their numbers ("Waiting on #606 and #607"), and
            only the ones that need you when some do. The layers of a chain asked along with one
            aren't counted again, but one that needs you is shown in its top's place ("#605’s
            Changelog failed"), the top says "Waiting for #605 to merge first" while the one below
            is still to merge, and a layer left waiting when its top ended on its own counts as
            asked.
          - **Stop waiting**, on the row's menu and in ⌘K, cancels what the row shows (Liam): the
            model's own wait when it shows that, else the merges, as the card's Cancel does. Mark
            done cancels the model's wait too, by hand or by `mark_done`, but not a merge, which
            still merges. When a merge ends, nothing new happens (Liam): the transcript's line and
            the notification, as before, and no new turn. A wait the model asks for (Carry on when
            done) is what starts a new turn.
        - **Carry on when done** (31 December 2026, `carry_on_when_done` in
          `core/ai/tools/chat-tools.ts`, `core/chats/carry-on.ts`; Liam: a pull request's checks and
          a timer first). The model asks pockagent to start a new turn in the chat once a pull
          request's checks finish (the branch chip's when it names none) or some minutes pass (1 to
          240), with a note on what it'll do then, and ends its reply. The chat shows Waiting
          ("Waiting on #642’s checks", "Carries on at 14:32") through `chatWait`, as a merge does,
          with Stop waiting.
          - **Done** is every check that started finished (passed, failed, skipped or cancelled),
            none started in two minutes, the pull request merged or closed, or six hours of checks
            still running. The checks are the ones on the commit it was asked for: the folder's last
            push to the branch, when that's newer than any fetch (`lastPush`), else GitHub's head
            then. GitHub can take a moment to show a push, and until it does it lists the old
            commit's finished checks, so while GitHub still shows the head it had when asked (`was`)
            it waits, up to ten minutes (`HEAD_WAIT_MS`), then carries on saying GitHub shows
            another; a newer push since (the model's, or Merge when green updating the branch) is
            waited on instead. The two minutes for checks to start count from when it's shown. A
            pull request GitHub can't find is refused when asked, and GitHub not answering for half
            an hour (`CANT_ASK_GIVE_UP_MS`) carries on, saying so, rather than wait for ever.
            pockagent looks every minute (`CARRY_ON_TICK_MS`), at launch and on waking, so a timer
            that came due while it was closed or asleep goes at once. Waits are in state.json
            (`carryOns`), one a chat: a new call replaces the old.
          - **The new turn** is pockagent's message ("#642’s checks finished, and Tests failed
            (link). You asked to carry on when this was done: …"), a text part `by: 'pockagent'`
            with `woke`, labelled From pockagent, with an ordinary reply (retried and undone as any,
            `byPockagent` false). A reply's own notification says when it's done, so there's no
            second one.
          - **A busy chat goes first.** Settled while a reply or summary runs, or a reply the Mac's
            sleep stopped that carries on when it wakes (busy till that reply has started again),
            the message is kept (`ready`, "Carries on after this reply") and sent 1.5 s after the
            chat is free (`CARRY_ON_FREE_MS`), so a message of yours queued in the composer goes
            first; if yours started anyway, it waits for that reply too. A send refused before
            anything was saved (the folder held while its branch updates, a spending limit:
            `notStarted`) is kept too, "Carries on once it can", tried each minute (not on every
            status change), with one toast. Any other failure is a toast, and the wait goes. Each
            wait is read again just before it's sent, so one stopped, replaced or already sent while
            GitHub was asked isn't, nor one whose chat was marked done or deleted by any path, Move
            to new chat included.
          - **Asking first:** none, as for `merge_when_green`, except after the reply read outside
            text (`asksAfterOutside`), since a page could ask for a turn later that nobody watches.
            Not in a temporary chat; a chat with no project gets the timer only, with no word of
            pull requests. Waiting on a shell command was left out (Liam): pockagent would run it
            outside the harness's own permission rules, again and again.
          - **Claude Code's own background commands** don't have that problem (checked 1 January
            2027): Claude Code runs them under its rules, the SDK reports each one
            (`background_tasks_changed`, `task_notification`), and when one ends Claude Code starts
            the next turn itself. So pockagent waits for those instead (next).
        - **Waiting on a background command** (1 January 2027, `runClaude` in
          `core/ai/harness/claude-code/cli.ts`; Liam chose it over ending the reply). A Claude Code
          reply whose turn ends with commands still running in the background (`run_in_background`,
          or a subagent) stays open until they end, rather than stopping them as it did. Claude Code
          starts a turn of its own with their result when they end, which comes into the same reply.
          - **Only while its input is open.** With the input closed, Claude Code still waits and
            runs that turn, but pockagent would have stopped reading; so the input stays open past a
            result while `background_tasks_changed` lists any (without `ambient` ones), and
            `toStreamParts` reads on, as it does after a message you sent while it worked.
          - **One that ended during the last step counts too.** Its `task_notification` comes as it
            ends, and Claude Code puts its result in the next request; with none to come (the model
            was writing its last words) it starts a turn with it after the `result`. So a
            notification with no tool's result after it holds the reply too (tried: the turn came at
            once, with the result). If no turn starts within 10 seconds of nothing running
            (`TURN_GRACE_MS`), the reply ends, so one whose result was read already can't hold it.
          - **Why not end the reply and carry on in a new one**, as Carry on when done does (Liam's
            first pick): the reply that carries on would need the same `claude` process, since a
            second one resuming the session while the first lives garbles it (tried: the later
            turn was lost). Handing a live process from one reply to the next raced, and every
            reply's cards, secrets, hooks and tools are wired into the process that started it.
          - **It says it waits, not thinks:** the status's activity is `waiting` ("Waiting for “Run
            tests” to finish…", or "2 background tasks", `waitingOn`). The chat list, ⌘K and the
            menu bar show Waiting's hourglass in place of the spinner, the menu bar icon doesn't
            blink, and the reply has the line under its text, with no step line or caret, since
            nothing is being written. It's still a running reply underneath: Stop stops the
            commands, Quit stops them as it stops any reply, and Restart to Update waits. The Mac's
            sleep leaves it (`stopForSleep`) when it waits only on commands: nothing is on the
            network, and they carry on after it wakes. A subagent still calls its model, so a reply
            waiting on one stops for sleep as any running reply does. The small window's header
            doesn't count it as running. Side by side, only the reply that waits has the line (the
            activity names its message).
          - **In order with the reply.** The harness says it waits (`onWaiting`) before the last of
            its turn has come through the stream, so the runner takes it as an event of the reply
            (`waiting`), and until a turn starts again what the stream still brings doesn't change
            the status. A card a subagent shows meanwhile says "Needs you", and once answered the
            chat says it waits again (`approveIn` puts back the waiting it replaced).
          - **Each turn's tokens count once.** The reply's usage is the sum of its turns' own, not
            of each finish held back (which already counted the turns before it): a reply with a
            wait, a message of yours and the wake-up was counting its first turn twice.
          - **A message you send meanwhile goes in at once** and starts a turn, as in Claude Code's
            terminal and T3 Code (what you send while a reply works already went in at its next
            step). The reply then waits again if the commands still run.
          - **The model is told** (`WORK_NOTE`): end its turn rather than wait or check on it, and
            never leave a server or watcher running, as the reply can't finish until it ends.
            Monitor, ScheduleWakeup and the like stay off (`OUTLIVES_REPLY`). A chat started before
            this gets the new note from its next reply, as the system prompt goes fresh each run
            (`snapshot: false`, below).
          - **Only at work in a project, and never beside a secret.** A Claude Code chat with no
            project has no running task to add to (`HarnessWork`), so its reply still ends with its
            turn and stops what it left running. So does a reply holding a secret: a command left
            running could read it during a later command. A side question, whose answer ends with
            its turn, can't run one in the background at all: the hook refuses it, saying why. Its
            system prompt couldn't say so, since a fork is sent the session's. A subagent counts as
            in the background unless its call says `run_in_background: false`, since Claude Code
            runs them there by default (tried: `is_backgrounded`, "Agents run in the background by
            default"), for side questions and secrets both (`runsInBackground`).
        - **Wait for a chat it started** (1 January 2027, the first step of Agents that hand off
          work, `start_chat`'s `tellMeWhenDone` in `core/ai/tools/chat-tools.ts`,
          `core/chats/carry-on.ts`; agreed with Liam in the orchestrator review). A chat hands work
          to a chat it starts (on another model or harness too: Claude writes, Codex reviews), ends
          its reply, and is woken with that chat's answer. It's Carry on when done with chats as
          what it waits on: the same list in state.json, the same Waiting row, Stop waiting, Mark
          done, the 1.5 s for a message you queued (one settled while the chat replied goes by
          `free`, never by the look a status change asks for: PR review), the retries.
          - **A field on start_chat, not a chat on carry_on_when_done.** One call starts and waits,
            so there's no second call to forget. And the chat waited on is always one it has just
            made, a background task, which never gets start_chat: nothing can wait on itself, and no
            two chats can wait on each other, with no check needed. A `chat` on carry_on_when_done
            would take any ID, and need both.
          - **Several wake it once.** Each start_chat with `tellMeWhenDone` joins the chat's wait on
            chats (calls in one step run at once), so it wakes when the last ends, with every last
            message. One joined after the others ended, later in the same reply, holds the wake-up
            until it ends too.
          - **Which wait wins.** Still one a chat. A start_chat that reports back replaces a timer
            or checks wait, and says so to the model, keeping it (`replaced`) so Undo of every chat
            it was on puts it back (PR review); carry_on_when_done refuses while the chat waits on
            chats (it would drop them, maybe ones started in the same step), saying to cancel first.
            Its `then` is the latest given.
          - **Ended is judged by state, not events,** each minute, on each change in whether a
            waited-on chat is busy or needs you, and when one is marked done or deleted. So a chat
            that finished before the wait was saved, or while pockagent was closed, still counts.
            Busy is anything `busy` counts (a reply starting, summarising, retrying, waiting on its
            own background commands, stopped by sleep), and a chat waiting to carry on by itself
            (its own carry-on) isn't ended either. It has to be idle for a moment
            (`CARRY_ON_FREE_MS`) first, since a chat is idle for an instant between a reply and the
            next (its own carry-on going, a message queued there), and a minute after a reply you
            stopped (`STOPPED_GRACE_MS`), time to type a correction. Once ended it stays ended, and
            the reply it ended with is kept by ID, so what the wake-up passes on is that reply, not
            what you said there since (plan review).
          - **Marked done or deleted** counts as ended, saying so. Busy wins over done: a chat
            marked done mid-reply (by itself, with mark_chat_done, or by you) ends with that reply.
            The started chip's Undo takes the chat off the wait first, so undoing it doesn't wake
            the chat that started it; a wait left on nothing goes. The chat waiting deleted or
            marked done drops the wait, as any carry-on.
          - **The message** is pockagent's, as carry-on's: where each chat got to, as a link
            ("[“Review #512”](…) has finished", "failed: …", "was stopped", "was deleted"), then the
            model's note. Each last message goes as a linked chat with a new form, `reply` ("Chat ·
            last message" on its chip, which opens the chat), so the bubble stays short; cut as
            read_chat cuts a chat (`MAX_READ`, `cutText`), shared between several (each at least
            8,000 characters).
          - **Outside text travels.** A started chat may have read a page that tells models what to
            do, and the chat it wakes runs with nobody watching. So a last message is marked
            (`ChatLink.outside`) when the started chat had read outside text by then, as the runner
            counts it for later replies (`readOutsideBy`): a search, a fetch, an MCP server's
            answer, read_chat or read_pull_request, a page attached, in that reply or any before it,
            or work in a fork's code. Ours built for a chat only aren't in the app's tool list, so
            past the few that never read outside text, one it can't name counts as reading some (PR
            review). The reply it wakes then counts as having read it: our tools that ask after
            outside text (start_chat, merge_when_green, ...) ask there. Not every last message, or
            every round of "hand it to Codex and hear back" would stop on a card outside Full access
            (plan review).
          - **Giving up:** never while a started chat replies or needs you (a reply ends, and the
            row says when you're what holds it up). One waiting to carry on by itself, whose own
            wait may be stuck, is given up on six hours after it joined (`CHATS_GIVE_UP_MS`), saying
            so.
          - **Going back to an older build** (no betas, so only by hand): 0.9.7 and before take a
            wait on chats for one on checks with no number, and after half an hour say they couldn't
            ask GitHub about it. Stop waiting first.
          - **Shown** as Waiting: "Waiting on “Review #512” in Codex" (where it runs only when the
            model named it), "Waiting on “A” and “B”", "Waiting on 3 chats" (the ones still going),
            and "Needs you in “Docs”" in amber when one waits on a card, in the chat list, ⌘K and
            the menu bar, through `chatWait`. Its tooltip says where each got to.
          - **find_chats and read_chat say what a chat is doing** (`state`: needs you, then a reply
            running, then waiting, then failed), find_chats marks the chats this one started
            (`startedHere`), and read_chat opens with its state and the chats it started, with
            theirs, so a model can look at the work it handed off without reading each chat.
          - **Codex too:** it has the chat tools through `harness/our-server.ts`, so it gets the new
            field with nothing more.
        - **Claude Code's subagents folded under their call** (1 January 2027, step 1 of Agents that
          hand off work; `shared/hand-offs.ts`, `toStreamParts` in `harness/claude-code/model.ts`,
          `HandOffCall` in `MessageParts.tsx`). Its Agent tool (Task before) starts a subagent: a
          fresh agent loop with a context of its own that knows only its brief. Its calls showed as
          rows beside the call, as if the main agent made them. Now each says which hand-off it ran
          under (`ToolPart.parent`, from `parent_tool_use_id`) and folds under it. The hand-off's
          row says its model and time, with a line on what it's doing and Stop while it runs;
          opened, its brief, its calls, its tokens and tool calls, and its answer when it ran in the
          foreground (a background one's reaches only its model).
          - **Mostly in the background.** Claude Code runs a subagent there unless its call says not
            to, so the call comes back at once saying it started, and the subagent carries on with
            the reply held open for it (#648). So how a subagent is getting on comes from Claude
            Code's task messages, by the hand-off's call (`task_started`, `task_progress`,
            `task_notification`, `task_updated`), not from the call's state: a background hand-off
            is done while its subagent still runs (plan review). One in the foreground ends with its
            call, whose result (`tool_use_result`) has its answer without what Claude Code adds for
            the model, its model and its counts. A call you said no to, or one refused before it
            started (in the background beside a secret), never started a subagent and shows as the
            call it is.
          - **Outside the AI SDK's stream.** The stream has no part for "a call's subagent moved
            on", so the harness says it through `HarnessWork.onSubagent`, and the runner merges it
            into the hand-off's row (`ToolPart.subagent`). It can come before the row, so the runner
            keeps it until the row comes. A subagent's call Claude Code asked about before its row
            came (the card makes the row) gets its hand-off when the row does (plan review).
          - **Tokens, not cost.** The roadmap asked for its cost. Claude Code says no subagent's
            cost, only the reply's, at API prices, which already includes it. Its foreground result
            has a usage, but that may be its last request's rather than the whole run's (the plan
            review couldn't rule it out), so a price times it could be far off. Tokens and tool
            calls as Claude Code counts them go in the row's tooltip and inside, as its terminal
            shows them.
          - **Progress lines** (`agentProgressSummaries`): every half minute or so while its
            conversation changes, Claude Code forks the subagent on its own model, from its prompt
            cache, for a line on what it's doing. On your plan's usage, not money, and the only word
            from a background subagent while it works. Before the first, the line is its latest
            call.
          - **Stop** (`Query.stopTask`, through `chats.stopSubagent`) stops that subagent only: the
            reply carries on, and its model hears it stopped. It's offered once Claude Code has
            named the task. Its call may come back with an error before Claude Code says it stopped,
            so a hand-off Stop was pressed on reads as stopped either way. A reply that ends with a
            subagent still running saves it as stopped (`partsToSave`).
          - **What folds:** a subagent's calls, nested ones under theirs, and its to-do list, which
            no longer stands in for the reply's. Not a card waiting for you while it runs, or a chip
            (a chat started, a picture made). "Used 4 tools in 2 steps" counts the reply's own
            calls, a hand-off as one, and "didn't run" counts a subagent by how it ended. A call
            whose hand-off isn't in the reply (replies saved before) stays where it was.
          - **Fixed on the way:** a row opened inside another, or inside "Used 4 tools", turned its
            chevron with the outer one (the variant matched any open fold above it), and "Used 4
            tools" shared its open state with its first row, so opening one opened both.
          - **PR review:** Stop reached only the last Claude Code run's subagents side by side, and
            kept a finished run's; each run now answers for its own and goes when it ends. A reply
            stopped with a hand-off still running lost Try again (the hand-off never said why, and
            the reply's Stopped went); it says why now, and a call folded under it no longer counts
            as the one that says. A subagent's web searches fold too. A `task_updated` that says
            failed after Stop reads as stopped, as the others do, Stop shows only for a subagent's
            own task, and a second press doesn't undo the first.
          - **Not yet:** Codex's subagents (step 4), and checking all of this against a real Claude
            Code run in the harness check; the app was checked with replies made to look like one,
            the stream with Claude Code's messages as its SDK types them.
        - **hand_off on models on keys** (2 January 2027, step 2 of Agents that hand off work;
          `core/ai/tools/hand-off.ts`, `runWorker` in `core/chats/chat-runner.ts`, one PR: the tool
          is no use without its row, caps and hidden chats). A chat on an API key hands a piece of
          work to a worker: a fresh agent loop that knows only its brief, on a cheaper model by
          default, and gets its last message back as the call's result, or the answer in the shape
          asked for (`answerShape`, a JSON Schema; an answer that doesn't fit comes back with a
          note). Not for harness chats (Claude Code has its own; step 3 gives them ours), temporary
          chats, or a worker.
          - **A real chat, hidden.** `chats.hand_off` holds the call's ID, beside `started_from`.
            It's left out of the list, search, counts, tags, @ mentions, the CLI and the chat tools
            (`unlisted` in `shared/hand-offs.ts`; the SQL filters too). Deleting the parent deletes
            its workers, Undo brings them back with it, and erasing erases them. Opening one (Open
            its chat, on the row) shows what it did with a note in place of the composer, and no
            Edit or Regenerate: a worker's chat can't be written in, and the runner refuses to.
          - **The parent's tools, under its mode, and nothing more.** No pictures, no hand_off (one
            level), and of the chat tools only find_chats and read_chat. It inherits the reply's
            outside text (9.19) both ways: one started after a page was read asks where the parent
            would, and an answer from a worker that read one counts as outside text. A named model
            that isn't the default asks first, as start_chat's does with Ask before another model,
            and counts as a call that could have been asked for by outside text.
          - **Its cards show in the parent,** with the call ID `<hand_off>~<worker's>`, so two
            workers' "call_0" don't meet. Allow in this chat allows it in the parent, and settles
            the other cards it covers, which otherwise sat waiting beside the one you answered.
          - **At once, up to caps** (`HandOffGate`, Settings → Tools → Workers): 4 at once in a
            reply, the rest waiting their turn (the row says "Waiting its turn"); 20 in a reply,
            the 21st refused with a message that says to do it itself; 8 across the app. The loop
            runs a tool marked `alongside` without waiting, then sends every result back in the
            calls' order. The spending limit is checked before a worker starts, when its turn
            comes, and before each of its steps. An app slot is held while a worker waits on a
            card, as a running reply holds its place.
          - **Its cost is the chat's.** A worker's requests are logged under its own chat, and the
            usage views count them under the parent (`chatOwner`), as the chat's header and info
            do (`chatUsages`). The row shows its cost, not only tokens as Claude Code's do.
          - **Stop** on the row, or the parent's, stops the worker. One that doesn't end within two
            seconds is let go, saved as stopped, so the parent's reply isn't held.
          - **Plan review** (14 holes, before it was built): the loop threw mid-step and left
            running workers behind; a worker waiting its turn kept going past the spending limit;
            a worker didn't inherit outside text read before its reply; a worker's chat could be
            sent to; pictures; attachments the brief can't carry (its description says so); Stop
            that never ended; a named model that skipped Ask before another model; a small model
            with no tools; the tool log under the wrong model; the progress line; a worker's error
            toast; sibling cards left waiting after Allow in this chat; Retry keeping a worker's
            calls without its hand-off; a saved row stuck on "Waiting its turn".
          - **PR review:** the Mac's sleep left workers streaming when their parent waited on a
            card (it waits for you, so it isn't stopped); they stop now, unless one's own call waits,
            and the parent hears the Mac slept, not you. A message sent to a worker's chat was saved
            before it was refused. A row stayed "Waiting its turn" when a worker never started. A
            fork's rows opened and counted the first chat's workers; exporting chosen chats left
            their workers out; workers' cheap models counted as models you used lately. Finding a
            chat's workers read every chat, and the purge erases one chat at a time: an index
            (`chats_workers`) now.
          - **Review after merge** (Codex, 2 January 2027; 11 findings, all fixed in a follow-up
            PR): a worker in a project was sent the project's instructions, notes and agent files
            and the folder's listing and git state, not only its brief (it now gets the folder's
            name alone); a card waiting in a reply with a set shape (/shape) never showed, so the
            reply hung; a worker waiting its turn started while the Mac slept, once a stopped one
            freed its place (the gate pauses till wake); Stop on one worker's row didn't let it go
            after two seconds as the parent's Stop does; a stopped worker's card stayed in the
            parent, asking for nothing (its open calls are settled as stopped); a Retry or carry-on
            began the reply's count of 20 again; Keep as reply in the inspector wrote in a
            worker's chat; workers' models counted in switching provider from the palette; export,
            import and Remove key counted workers as chats; a worker's model named by provider
            alone could change between its card and its start (picked once a call now); and a
            worker's first step skipped the spending check after waiting for MCP servers.
          - **Not yet:** regenerating a reply leaves its workers' chats (hidden, still counted
            under the parent); an older pockagent opening the same data lists workers as chats; a
            worker let go after Stop that goes on to spend shows it in Usage but not in its row or
            the chat's header; a real provider run (checked with Mock's `hand-off` scenario and
            scripted models).
        - **hand_off to Claude Code or Codex** (2 January 2027, step 2 of Agents that hand off
          work, first of two PRs; the Running page in ⌘K is the second). hand_off can start a worker
          on Claude Code or Codex (name it in `model`), and a chat on Claude Code or Codex at work
          in a folder gets hand_off too (`handsOff` in `core/chats/chat-runner.ts`).
          - **A worker that edits gets a copy of its own** (`Worktrees.copyForWorker`): a fork of
            the parent's worktree, or of the folder when the parent works in the folder itself,
            with what wasn't committed yet committed on the copy's branch first, so the worker
            starts where the parent is. Two workers at once never change the same files. When it
            ends, a copy with no change is removed with its branch; otherwise what it left is
            committed ("Worker: <task>") and its answer ends with where the copy is, its commits'
            diffstat and the `git cherry-pick` that brings them in (`settleCopy`). The parent
            decides what to take. A copy is tidied with its parent: a worker counts as done when
            its parent is (`doneWhen` in `worktree-tidy.ts`). Outside git it works in the folder,
            asking first. `git worktree add` took 0.13–0.25 s on this repo (1,157 files); a fork
            runs no set-up, so a copy has no `node_modules` (a worker that needs them installs
            them, as a fresh worktree does).
          - **Never wider than its parent.** Its mode is the narrower of its own and the parent
            reply's as it is now (Plan < Ask < Claude Code's own < Edits < Full access); from a
            parent on keys, whose tools change no files, that's Ask. Its cards show in the parent
            as a keys worker's do. It has no subagents of its own: Claude Code's Agent tool and
            Codex's `multi_agent` are off for it (`HarnessWork.noSubagents`), so the tree stays one
            level deep.
          - **At most 2 at once in a reply** are Claude Code or Codex, of its 4 (a process and a
            worktree each), the rest waiting their turn (`HandOffCaps.harness`, Settings → Tools,
            beside the others).
          - **A parent on Claude Code or Codex hands off in the background.** Its tool call
            can't wait minutes (Claude Code's MCP calls time out, and the reply looks stuck), so
            the call answers at once that the worker started, and the worker runs on the reply's
            signal (`HandOffInbox`). When the harness's turn ends with workers still running, the
            reply stays open, as #648's does for background commands: Waiting on the worker,
            nothing on the network, left alone by the Mac's sleep (its workers stop; their answers
            wait for it to wake). Once one answers (waiting a moment for others ending with it),
            the reply runs its next turn in the same session, with the answers as a message from
            pockagent and anything you sent meanwhile. Stop stops the workers too; so does the
            reply ending any other way.
          - **Its call's ID:** the Agent SDK passes a tool's handler its input but not the call's
            ID, which the worker's row needs. The PreToolUse hook notes it, and the handler takes
            it by the input, whatever order its keys are in (`CallIds`); newer Claude Code names it in
            the request (`_meta["claudecode/toolUseId"]`), used first. Codex sends `_meta.callId`.
          - **Cut: `then: "wake"`** (end the reply and be woken). start_chat with
            `tellMeWhenDone` already does that for a whole chat, and the description points there
            for work the reply doesn't need.
          - **Plan review** (13 findings, before the held reply was built): the Mac's sleep would
            have stopped a held reply and carried it on from the start (it's skipped now, with the
            runner remembering the Mac is asleep); background workers had no signal once the
            call returned (they use the reply's); the next turn lost the session, its preface and
            what it had spent; the turn's steps would have clashed with the first's; a worker's
            answer that read outside text didn't count as outside text for the parent; call IDs
            compared by raw JSON; workers could start Claude Code's own subagents; unchanged copies
            were left behind; a refused hand-off said it had started; hand_off offered side by side,
            in quick answers and in pockagent's conflict fix; a worker's mode judged against the
            chat's rather than the reply's.
          - **PR review** (a fresh reviewer, 10 findings, all fixed but the last two noted):
            - A worker on Claude Code or Codex with no folder (plain chat, reading pages) asked in
              its own hidden chat, where nobody could answer: its cards go to the parent now, as at
              work.
            - A reply ending mid-turn (Stop, the Mac's sleep, a failed turn) stopped its workers
              without a word to any later reply. Each row now keeps what its worker came to (its
              answer and where its copy is, or why it didn't finish), the reply waits a moment for
              them to say so before it's saved, and hand_off's rows are sent back to a harness
              that starts a session over (a Retry, after sleep, another model).
            - The pause that gathers workers ending together let go of the reply: sleep then
              stopped it as streaming, and Stop in the pause still started a turn with what you'd
              sent. It stays held through the pause, and checks for Stop and sleep after it.
            - A worker's copy with commits was kept for good: git keeps a branch with commits found
              nowhere else, and `git cherry-pick` brings them over as new ones. Once the parent's
              done, the copy goes and its branch stays (`keepBranchOnly`).
            - A refused call's ID could go to the next call with the same input: it's forgotten
              on refusal.
            - A worker at work could search when its parent couldn't: `HarnessWork.noWeb` turns off
              Claude Code's WebSearch and WebFetch and Codex's search for it.
            - The answer offered `git merge`, which would bring the parent's uncommitted changes
              copied in first: only `cherry-pick` now. A worker let go after Stop says where its
              copy is.
            - Tests that didn't check what their names said (a stopped worker's run ending, what
              a later turn counts as spent, a removed copy leaving the chat).
            - **Noted, not fixed:** a later held turn that fails stops workers still running
              (their rows say so); the UI shows a worker's answer without where its copy is.
          - **Re-check of the fixes** (a fresh reviewer): after Stop, the next message carried on
            the session without what the workers came to (only a new session reads the rows): it's
            kept with the session (`HarnessSession.unheard`) and goes in that message's note. A
            worker's copy with commits on a detached HEAD would have lost them when removed: only a
            copy on its branch's tip goes. Also: sleep no longer marks a reply you stopped as slept,
            and waits for workers to save; a worker ending after the reply saved changes nothing of
            it. Left: worker branches with commits stay until you delete them.
          - **Not yet:** a real Claude Code or Codex run (checked with scripted harnesses and
            Mock); a worker's copy set up (`node_modules`); merging a worker's commits for you.
          - **⌘K's Running page** (the second PR): Running chats… is now Running… (its aliases
            keep "running chats"). Workers come first, from the live replies' hand-off rows
            (`runningHandOffs` in `shared/hand-offs.ts`, `messages.runningWorkers`), asked for
            again each second while the page is open rather than pushed: it's a local call, only
            while you look, and the rows' time and cost move anyway. Each opens its parent chat;
            Stop, or ⌘⌫ on the highlighted one, stops that worker as the row's Stop does. Then
            chats replying, whose line already says what a background command or worker they
            wait on, then chats waiting on a merge, another chat or a timer. The command's count
            takes those waits in. A worker's own chat isn't listed apart: its parent's row is it.
        - **Fix it** (15.7, `core/folders/check-logs.ts`, `folders.fixItMessage`): a button, as
          Liam chose, on the merge card (when a check it waits for failed), the chip's menu (when
          the pull request's counted checks are failing) and the "Check failed" line. It sends
          at once, as if typed (`queueMessage`: after the reply if one is running), into the chat
          whose button it is, which works in its own folder or worktree. The message says which
          checks failed and asks to fix, commit and push; for each (three at most; failed ones, or
          cancelled ones, which have no log, only when none failed) its name, workflow and link, and
          the lines from `gh run view <run> --job <job> --log-failed`: the text without the runner's
          timestamps, colours (escapes, or `^[[…m` as `gh` writes them to a pipe) or group
          markers, trimmed to each error line with twelve before and four after, latest first,
          at most 60 lines of 300 characters, gaps marked "…"; the end of the log when nothing
          looks like an error. A check from another CI has no log here, so the message links it.
          The sandbox's failing Check came to 23 lines (the "…" marks included) around "Error:
          Process completed with exit code 1.", from a log of 143, mostly runner set-up. The merge needs nothing
          new: its wait on a failed check doesn't hold the line, and the chat's own push moves it
          on. Starting a fix by itself, without the click, while a merge waits was offered in the
          plan and not chosen.
        - **Review 2** (29 December 2026, #595; a fresh reviewer over group B, #587–#594, and the
          sandbox live). Live: #18 passed and merged; #1 failed, Fix it went to Claude Code on
          Haiku, which removed the file the check tests for and pushed (f956264), and the merge
          moved on to its push and merged; #19, whose workflow was removed, waited "for Check
          to start" and, with the fix below, let the line by after five minutes; the chain #20 ←
          #21 merged from the bottom, #21 once GitHub moved it onto main. What changed:
          - A required check not started holds the line only five minutes (`MISSING_HOLD_MS`):
            #19 held #20 and #1 for the hour it waits before giving up. Found live.
          - Cancel refuses one in the merge queue (the queue merges it anyway; take it out on
            GitHub) and the card hides Cancel for it.
          - One saved as merging when the app stopped, with no job of GitHub's to ask, is judged
            again on the next pass: merged if GitHub did, merged now if not. It used to stay
            "Merging" for good.
          - A request that ends without merging takes the chain above it along, whatever ended
            it (someone else's push, an hour without a check), not only your Cancel.
          - A request whose folder went (a worktree removed) stops and says so.
          - Fix it: the log through the job's own endpoint (`actions/jobs/<id>/logs`, ready when
            the job ends, while `--log-failed` waits for the whole run), up to 64 MB read; keys
            and passwords masked as the composer does (`checkSecrets`); one send at a time per
            chat and pull request, and the "Check failed" line dismissed once sent; refused for a
            pull request that isn't the folder's branch (a chain's lower one), and the card
            doesn't offer it there; the message says the lines are output, not instructions.
          - The checks notice tells of a fix that went green on a new commit after failing, even
            when it never saw the checks running; the same failures in another order aren't
            news.
          - `merge_when_green` with no number refuses a pull request `gh` found in another repo
            (a fork's upstream). `folders.pullRequestChecks` checks its input.
          - Kept: a check stuck queued in a repo with no required checks keeps the minute's
            polling going; pockagent's own repo has required checks.
        - **Group B review** (29 December 2026, #596; a fresh reviewer over #587–#595, report
          first, Liam agreed all ten: "fix them all, use the reflog rule for own push"). What
          changed:
          - The default branch ends a chain and a stack (`below` in `merge-github.ts`,
            `pullRequestStack` in `shared/git.ts`): an open main → release pull request was taken
            as the one below feature → main, so asking for #7 merged main into release in the
            first pass (green already) and left #7 waiting for ever for a move onto release.
          - `merge_when_green` asks first when others would merge with it (`withBelow`): a stack's
            open layers, or a chain's not already asked for. The first call asks for nothing and
            names them; the model tells you and calls again with their numbers in `withBelow`
            once you agree, so the approval card names them too ("Merge #10, #11 and #12 when
            green"). A yes to some isn't a yes to all: one not in the list is refused again
            (`request(…, { agreed })`). The chip passes the ones its menu names ("Merge #3 and #4
            when green"). The
            reply names every one it asked for along with it, and Cancel's reply every one it
            stopped. The required checks are named from the start ("once Check and Changelog
            pass"), not "its checks".
          - A base changed on GitHub cancels it, saying so, rather than merging into the new
            base; a stack's bottom moving does the same.
          - The chat's own push is the folder's last push to that branch, from git's reflog:
            `update by push` on `refs/remotes/<remote>/<branch>`, the newest one, has to be the new
            head (`pushedFrom`). `merge-base --is-ancestor` took a commit someone else pushed that
            the folder had pulled, and an older commit of the chat's that someone force-pushed the
            branch back to, for the chat's own. Liam chose the strict rule: pulling someone's
            commit and pushing nothing yet cancels it. A second review added two answers
            (`OwnPush`): `ahead`, a head that's a later commit than the folder's last push (two
            pushes, GitHub still showing the first), waits up to two minutes (`PUSH_LAG_MS`) for
            GitHub to catch up before cancelling; `unseen`, a folder whose copy doesn't track the
            branch (a single-branch or shallow clone), cancels saying it can't tell, rather than
            "someone else pushed". The end-of-phase review added one more: the new head must
            also be in the chat worktree's own `HEAD` reflog, as the remote-tracking branch's
            reflog is shared by every checkout of the repo, so a push to that branch from your
            own folder or another worktree would otherwise count as the chat's.
          - A stack GitHub refuses, or whose async merge failed, lets the line go by, as a single
            pull request refused does; it held it for ever. A job that started counts as moved
            (`'moved'`) even when it fails, so the line goes by as it does after a merge.
          - A stack's merge job GitHub can't say anything about goes back to waiting after ten
            minutes (`JOB_LOST_MS`), or on a 404 a minute after it started (`JOB_404_AFTER_MS`; a
            job just made can 404 for a moment), so the next pass sees whether it merged and
            Cancel works again. It stayed "Merging" for good. Cancel after that says GitHub may
            still finish the merge, and to look at the pull request (`jobLost`).
          - Required checks that can't be read wait a minute, as GitHub being unreachable does,
            and aren't kept: the fallback to "every check that started" could merge without a
            required check that hadn't started, and an admin's merge goes past the branch's rules.
            A failed read of classic protection counts as a failure, not as none. The rulesets
            endpoint answering 403 or 404 for a private repo on the free plan counts as no
            rulesets, or such a repo would wait for ever.
          - A request asked for while a pass runs is judged in a pass right after it, not a minute
            later (`run`), and still is when that pass fails.
          - Fix it sends its log as a page attached to the message (`folders.fixItMessage` →
            `{ text, log }`): the model reads it inside `<page>`, as outside text, and the chat's
            tools that ask after outside text (`remember`, `start_chat`, `merge_when_green`) ask.
            In the message itself the lines were the user's own words. The check's name, workflow
            and link, which the CI writes too, are inside the log's fences, not in the message.
          - Fix it refuses when it can't tell which branch the pull request is from (it went ahead),
            and for one from the default branch, whose fix would push to it (`fixItRefusal` in
            `check-logs.ts`). `merge_when_green`
            with no number refuses on the default branch: name the number.
          - A chat without a worktree of its own (so no checks notice) gets a red mark on its row
            while its merge waits on a failed check, and a notification when hidden, once per new
            failure (`MergeWatchDeps.failed`); ROADMAP B had asked for notices "for chats with a
            worktree of their own or a merge waiting".
        - **The chip's stack**: each other open row is a menu of its own, Open on GitHub and Merge
          when green (or Cancel merge), and a clock while one waits that takes it along. The
          labels name what merges: "Merge #3 and #4 when green".
        - **Update branch** (15.8a, `core/folders/update-branch.ts`; Liam's answers for group C,
          29 December 2026). "Update from main" on the pull request chip, and Update branch in
          ⌘K: the branch rebased onto its pull request's base on the remote (the default branch
          with none, or with no `gh`), and pushed if it was. pockagent runs git; Undo in the toast
          (15 s) puts it back. A separate agent tried the first design in scratch repos and broke
          it eleven ways; what it changed:
          - Only the checked-out branch moves (`--no-update-refs`, whatever `rebase.updateRefs`
            says). `--update-refs` moved a branch nobody had checked out (another chat's, made
            from this one) and skipped one checked out in another worktree, half a stack. A
            stack's base is the one below, so its upper layers are never in the range anyway:
            moving a stack is 15.10's restack.
          - Refused: the default branch and a branch that pushes to it; changes not committed
            (Liam); a rebase, merge, cherry-pick, revert or bisect under way (`--git-path`, as a
            worktree's `.git` is a file); merge commits of its own, which a rebase flattens; a
            fork's pull request (its base is another remote's); a `gh` that couldn't name the
            base (a stack's branch put onto main would carry the ones below).
          - Someone else's work: the branch's remote having commits whose change this copy hasn't
            refuses it (Liam: refuse a shared branch). `--cherry-pick`, so an older copy of its
            own commit (rebased here, the push failed) doesn't count; plain `HEAD..remote` did.
          - The fetch: each branch by an explicit refspec, after `ls-remote` says it's there (one
            missing fails the whole fetch), so the remote-tracking ref is written whatever the
            repo's fetch config; each tip read once, so the lease is what was checked.
          - The push: the rebased commit, not the branch's name (a commit made since isn't pushed
            unseen), to the branch's upstream (not a same-named branch), with
            `--force-with-lease=<ref>:<tip fetched>` and no `+`: a `+` refspec pushes over the
            lease, which the first try's tests caught. A failed push leaves the rebase here and
            says why; Undo still works.
          - No hooks (`core.hooksPath=/dev/null`): `--no-verify` still runs `post-checkout` and
            `post-rewrite`. Signing stays as the repo has it (turning it off would break "signed
            commits required").
          - Any stop, not only a conflict (a signing program failing, a timeout), aborts the
            rebase. A conflict names the files and changes nothing; 15.9 hands them to the agent.
          - The folder is held (`folder-holds.ts`) from the rebase until the push: a reply in a
            chat working there doesn't start (it says why), and Update refuses while one runs.
            An agent seeing a rebase half done often aborts it.
          - Undo pushes the old tip back first, with the lease the other way, and resets
            (`--keep`, which leaves a file not tracked alone where `--hard` overwrote it) only
            once that went: after the merge, with the branch deleted, the push fails and nothing
            changes. It refuses once the branch has new commits. Undo goes by an id main keeps,
            so what's pushed never comes from the window.
          - Live on the sandbox: #19, 10 behind main, moved (88207b9 → 11084bc on GitHub) and
            back with Undo.
        - **A waiting merge updates its branch** (15.8b; Liam: yes, the card saying so first).
          When GitHub says BEHIND (the repo wants branches up to date), the merge watcher runs
          Update branch itself and moves on to the commit it pushed, judged from the next pass,
          so what merges is still what went green. Only:
          - a request asked from a chat whose own worktree has the branch (pockagent made it; a
            project folder may be your own checkout), alone (not a stack or a chain, whose
            bases are other branches), without commit signing (a passphrase or Touch ID prompt
            for every commit, out of nowhere); the card says "Updates its branch from main if it
            falls behind" from the start, and the tool's reply tells the model its copy is the
            updated one, so it never force-pushes an older one over it (it said "pull first",
            which wasn't true: 15.8 review);
          - the first in its line: one behind it updating too would only push, and rerun CI,
            again once the first merges;
          - three times a request (a base that keeps moving, or GitHub saying behind when the
            base is in it), then it leaves it to you, saying why. A refusal stops it at once; a
            conflict goes to the chat's agent since 15.9b, and stops it if the fix does.
          - GitHub showing the old commit a moment after the push isn't someone else's push
            (`updatedFrom`).
          - Conflicts (DIRTY) didn't update by themselves: each try would conflict and abort.
            15.9b adds them, with the chat's agent fixing them.
        - **15.8's own review** (29 December 2026; Liam: fix them all). A fresh reviewer, and
          the 15.9 critic's three points, found thirteen; the ones that changed behaviour:
          - Commits here not pushed yet went out with the update, and a waiting merge then merged
            them unseen. The button still pushes them and the toast says how many went for the
            first time; a waiting merge only updates when the branch is at the commit it merges.
          - The default branch is the one the remote names now (`ls-remote --symref`), not
            `origin/HEAD` here, which a repo begun with `git init` hasn't (main was rewritten
            and force-pushed in a scratch repo when a pull request from main had a base).
          - A refusal that passes (a chat replying in the folder, which is every time the model
            asks with the tool and the checks are already green; another update; the remote out
            of reach) no longer stops a waiting merge's updates for good: it tries next pass,
            the remote's counting towards its three tries. A conflict or a real refusal still
            stops it, and the chat's own new commit lets it try again, afresh.
          - The hold lists the folder's chats when it's taken, not before the fetch, and a reply
            counts as starting from the hold's check until it runs (reading a PDF can take a
            while). A reply the Mac's sleep stopped stays stopped while the folder is held.
          - A waiting merge's update pushes only to the pull request's branch, puts the branch
            back here if its push fails or the merge is cancelled first (it has no Undo), and
            gives up waiting for GitHub to show its push after ten minutes, rather than hold
            the line for ever.
          - A rebase whose push failed isn't "someone else's commits" on the next try: commits
            the branch here was ever at (its reflog) are its own, as `--cherry-pick` missed when
            main changed lines nearby. Remembered resolutions (`rerere`) are off for the rebase,
            so a conflict is named as one. The button's failed-push toast stays 15 s, with Undo.
          - Kept: in a repo whose remote isn't GitHub, with `gh` installed, Update branch refuses,
            as `gh` can't say which branch it goes into; without `gh` it updates onto the default
            branch.
        - **Conflicts, fixed by the agent** (15.9a, `core/folders/fix-conflicts.ts` and
          `conflict-fixer.ts`; Liam: a visible turn marked as from pockagent, the chat's own model,
          its cost on the report; no check command, keep each commit). When Update branch's rebase
          stops on conflicts, the chat whose own made worktree it is (Claude Code or Codex, the only
          models that can edit files) gets a message from pockagent, one round per commit that
          conflicts, at most 10. A separate agent tried the first design in scratch repos first;
          what it found is built in:
          - **The check command is cut** (Liam). It would run code the agent just wrote, unattended,
            with your rights. CI checks the push, a waiting merge waits for green, and Fix it (15.7)
            covers red.
          - **Only edits**: the reply reads and edits files and nothing else (`editsOnly` on the
            harness's work). Claude Code gets a PreToolUse hook that refuses every other tool, which
            beats any allow rule of yours; Codex works as in Edits and its commands are refused
            without a card. The chat's own mode (Plan, Ask, Full access) doesn't count for that
            reply. pockagent runs git: `git add` or `git rm`, `rebase --continue`.
          - **Checked after each reply**: the rebase is where it left it (same commit, base, tip
            and HEAD), nothing changed but the files in conflict (by content since the stop, so an
            untracked file of yours doesn't count, and an edit to a file merged cleanly in the same
            commit does), no markers left (`git diff --check`). A file deleted on one side needs
            "Keep: path" or "Delete: path" in the reply: its edit tools can't delete, and leaving it
            would keep it without anyone deciding. A binary file or a conflict git describes
            otherwise (a rename on both sides) stops at once. Anything off stops the fix and
            `rebase --abort` puts the branch back: all or nothing.
          - **No remembered resolutions**: `rerere.enabled=false`, or a resolution git recorded
            once would fill a file in with no markers left, and a reply that did nothing would pass.
          - **One pass through the hold**: the folder stays held from the rebase to the push, and
            each round's send carries a one-use pass (`FolderHolds.letOne`), so a message you queued
            can't start first. Nothing you send goes into that reply; its message can't be edited
            and its reply can't be retried, continued or carried on after sleep, since the rebase it
            was for is over. Its Changed row has no Undo or Commit: the changes are in the rebased
            commits, and Undo would put the markers back. Undo the update instead.
          - **Context once**: the first round's message names the commit and the files; the pull
            request's description and the base's commits since the branch left it (all of them, and
            those that touched each file) go as a page, outside text, cut at about 8,000 tokens.
            Later rounds name only what's new.
          - **15 minutes a round**, then the reply is stopped and so is the fix. A rebase pockagent
            quits in the middle of is put back at the next launch, if it's still the one it left
            (state.json's `rebasing`).
          - **Not with commit signing**: each continue would ask for a passphrase or Touch ID.
          - The report sits on pockagent's last message, not in the database's columns (no
            migration), and shows as a line under the reply: fixed and pushed, or stopped and put
            back, with the replies' cost when the provider says.
          - **15.9's own review** (29 December 2026; Liam: fix them all; a fix that drops a commit
            stops and puts the branch back). A fresh reviewer found nine:
            - The rebase pockagent is fixing stays in state.json until the update has put it back
              or pushed, not just until the agent's rounds end, and quitting waits for it (up to
              15 s); the launch puts any left back before a reply can start.
            - The reply edits only the files in conflict: Claude Code's hook refuses any other file,
              gitignored ones too (`.env`, a `node_modules/.bin` script), and the reply's tool calls
              are read after, for both harnesses. Codex runs without its MCP servers, web search
              and subagents; its own safe commands (reading) still run, as they do in any mode.
            - A fix that takes the base's side leaves a commit with nothing of its own, which git
              drops; pockagent puts the branch back rather than push without it. Asked of each
              round's commit before it continues (the final review: counting the commits after
              stopped fixes where git dropped ones already on the base, a squash-merged layer).
            - The line under the reply says when the branch isn't back as it was (`putBack`), and
              a check that fails after the fix puts it back first.
            - Each update reports its own fix, so two at once in a folder don't wipe each other's.
            - A waiting merge re-reads itself after its fix ends, rather than start it again from
              the copy the pass began with; tries again while the folder is held or mid-rebase,
              rather than giving up; goes straight to the fix when behind (one rebase, not two);
              fixes a conflict before waiting for checks GitHub never runs on one; and promises the
              chat's fix only when a chat that can is working there (`fixes`).
          - **The final review of 15.9** (29 December 2026, before the stack merged; Liam: review,
            then merge). A fresh reviewer found: quitting mid-fix marked the waiting merge as
            stopped for good (now it stays waiting, `MergeWatch.quit`, and updates again at the
            next launch); the dropped-commit check above; a folder reached through a link (`/tmp`
            is `/private/tmp`) failing every fix, as git names files from the real path (now one
            `editsOnlyAllows` for both harnesses and the check after, links followed); a link in
            conflict, whose edit writes where it points, now stops without asking; Codex asking
            to change files it hasn't named yet is refused; and "after 3 updates" names the
            conflict when that's what it was. Left for later (ROADMAP): a quit mid-push.
          - **Pull that can't fast-forward** (15.10c; the ROADMAP's "with what it would replay
            and Abort"). Pull fetches and fast-forwards; when both sides moved on it changes
            nothing and the toast lists the commits a rebase would replay, with Rebase and Abort.
            Rebase replays the branch onto the commit the offer fetched, as `git pull --rebase`
            would, sharing Update branch's rebase (`replay` in update-branch.ts: the hold, no
            hooks or rerere, a conflict to the chat whose worktree it is or put back), and pushes
            nothing; Undo puts it back. Abort on the
            offer changes nothing; on the rebasing toast it stops the agent's fix, which puts
            everything back, and shows only when a chat's agent would fix (Review 3). With changes
            not committed, the offer names them and has no Rebase. The default branch is allowed:
            only commits its upstream hasn't are rewritten. A separate agent tried to break the
            first design with real git and changed it:
            - `rebase <upstream>`, not `--onto <upstream> <merge-base>`: the second replays commits
              the upstream has by their change and conflicts where `git pull --rebase` doesn't.
            - A force-pushed upstream: from the fork point (`--fork-point`), as `git pull --rebase`
              does, and the offer names the commits that leaves out, as one could be yours.
            - The offer stays in main by id; Rebase refuses if the upstream ref, HEAD or branch
              has moved since, rather than replay something it didn't list.
            - An ignored file the other side started tracking (`.env`): the fast-forward has
              `--no-overwrite-ignore`, and a rebase refuses first, naming it; Update branch gets
              that check too, as it had the same gap. The fast-forward ignores `merge.autoStash`,
              which put an entry on the shared stash and left conflict markers.
            - Merge commits of its own: no Rebase offered. Other branches with the commits are
              named, as they keep the old copies. A local upstream (`.`) pulls with no fetch; one
              deleted on the remote says so.
          - **Stash, switch and bring back** (15.10b; group C plan: the stash named after the
            branch, offered back on switching back). Switch branch… says which files are in the
            way and offers Stash and switch (`stash push --include-untracked`), then switches; back
            on that branch, Bring them back. All three hold the folder as Update branch does (no
            reply starts meanwhile; refused while one runs), the plain switch too, which had no
            hold. A separate agent tried to break the first design with real git and changed it:
            - Found by a token of its own (`pockagent stash <id>`, after git's "On <branch>: ",
              which settled.ts counts), its parent checked: the stash list is every worktree's,
              and a stash of nothing (changes only in a submodule) adds no entry.
            - git drops a stash only by position, so it's read just before and, if git dropped
              another one (pushed meanwhile), that one's stored back.
            - Brought back only onto a clean tree, after a dry run (`git merge-tree`) and a check
              that none of its untracked files are there now: a conflicted `stash apply` leaves a
              tree that can't be undone without losing what else was there. A conflict changes
              nothing and keeps the stash, saying so. Offered, not automatic.
            - `--no-overwrite-ignore` on every switch: a plain `git switch` replaced an ignored
              `.env` the other branch tracks, without a word. Those it names; stashing doesn't
              take ignored files.
            - Refused mid-rebase or merge (a stash then throws the merge away), on no branch, and
              past 5,000 untracked files; the stash itself has no time limit, so git is never
              killed halfway. git runs in English (`LC_ALL=C`) so its refusal can be read.
          - **Restack** (15.10a; group C answer 6: by itself when the chain's merge was asked,
            else a button). A branch built on another pull request's branch, after that one merged
            by squash or rebase, still has its old commits, which the base has only as new ones:
            `git rebase --onto <base> <old head below>` replays only its own, then 15.8's push
            (`past` on `updateBranch`, so every 15.8 and 15.9 rule holds: lease, no hooks, Undo,
            the chat's fix). A separate agent tried to break the first design and changed it:
            - The old head below comes from GitHub (restack.ts): the one below's last head and
              every head a force-push replaced (its timeline), newest first, the first this branch
              has. A branch cut before a review fix, or restacked itself, has an older one. None:
              restacked already, so a plain update.
            - The one below has to have merged into the same base, its merge in it, else commits
              only its base had (a release branch's) would be left out too.
            - Which one was below, for the button: the branch its base was last moved from, that
              branch's pull request merged into the base now. A person's move and GitHub's own
              (when the branch below is deleted) are different timeline events; the live run found
              GitHub's. Asked once a commit (kept per head), so the chip's menu says Restack onto
              main without a GitHub call each look.
            - By itself: the top of a plain chain asked from the chat's own worktree
              (`restacks`), first in its line; the layers below were asked from the top's folder
              and wait for a person. It restacks the commit GitHub has, the chat's own push since
              the ask included; anyone else's, a person restacks. It's done once its push goes,
              or once GitHub's commit no longer has the old ones (restacked by hand), and from
              then it's kept up to date as one on its own (15.8b, 15.9b).
            - Left as it is: a branch GitHub hasn't moved yet (the one below's branch not
              deleted), and GitHub's own stacks, which merge every layer at once.
          - **A waiting merge** (15.9b): GitHub saying it conflicts (DIRTY), or its update for
            being behind conflicting, has the chat fix them too, for a request that updates its
            own branch (15.8b's rules: the chat's own worktree, alone, first in its line, three
            tries). The agent's rounds take minutes, so the update runs as a job outside the merge
            pass (the critic's point): the pass only sees it's under way and holds the request's
            place, and the rest of the lines are still asked each minute. The job ends as an update
            in the pass would: the fixed commit pushed and waited on, or stopped, saying why.
            Cancel stops it pushing, not the agent's round: that ends and the rebase is put back.
            A push that fails puts the branch back, and the report says stopped, not fixed. The
            card says "…if it falls behind or conflicts. The chat fixes any conflicts." from the
            start, and the tool's reply tells the model a message from pockagent may come.
    - **End-of-phase review of Phase 15** (30 December 2026; two independent agents over the
      whole phase, report first, every finding proved before it counted; Liam picked all 13).
      - **A fork's code is outside text, in every harness.** A pull request from a fork is code
        someone else wrote, read and run in the chat's worktree. A reply there counts as having
        read outside text from its first call (`harnessApprover`'s `foreign`), so our quiet tools
        (`merge_when_green`, `start_chat`, `use_worktree`) ask on the card, as they do after a
        page. Claude Code asks before anything but a read (`forkAsksHook`, a PreToolUse hook,
        which beats your allow rules); Codex puts each command on the card (`secret-gate.ts`'s
        fork gate). A chat `start_chat` starts from a fork's worktree is in Ask.
      - **No git hooks in a fork's code.** A hook your repo installed (husky 4, lefthook) reads its
        config from the checkout it runs in, and husky 5's relative `core.hooksPath` runs the
        hooks the fork committed. pockagent makes, restores and copies a fork's worktree with
        `core.hooksPath=/dev/null`, marks it in its own git folder (`markForeign`), and every git
        it runs there afterwards goes without hooks (`hooksIn` in `run-git.ts`); the harness's
        own commands get the same through `GIT_CONFIG_*` (`worktreeEnv`).
      - **Leaving a fork takes a fresh worktree** too, so nothing its code left (a `.envrc`
        direnv would load, an install's files) is in the trusted one. Its ignored files go with
        it; changes not committed still keep it.
      - **A switch or Back removes a worktree only as Mark done's tidy would** (`removeForSwitch`):
        not while another chat works in it, not with a changed ignored file (a `.env`) or a rebase
        stopped part-way, and never with `--force`. A branch with a stash of ours stays, as the
        stash is offered back there.
      - **The chat's own push is its worktree's own.** A remote-tracking branch's reflog is shared
        by every checkout of the repo, so "update by push" alone can't tell the chat's push from
        yours in another worktree. The new head must also be in the chat's own `HEAD` reflog
        (`pushedFrom`'s `madeHere`), which each worktree keeps for itself.
      - **Holds cover folders inside.** Update branch's hold on a repo stops a chat working in a
        folder inside it, and the other way round (`sharesFiles`).
      - **Tidy waits while a merge waits.** A worktree pockagent is waiting to merge from isn't
        tidied, swept or removed by Remove… ("pockagent is waiting to merge #N from it"), and
        Worktrees… says so too.
      - **A kept worktree is judged again only when it moved** (`lookOf`: its `HEAD`, branches,
        stashes, remotes, index and folder times, and pull request), or after 6 hours
        (`KEPT_AGAIN_MS`), not on every pass.
      - **GitHub is asked at each chat's own pace** (`PR_PACE_MS`): every minute while checks
        run, five while a pull request is open, a quarter of an hour with none, an hour once it
        ended. Showing the window asks again only about open ones not asked in a while; a merge
        asks about every chat. A repo whose remote isn't GitHub says so (`not-github`) rather
        than "signed out", and is asked hourly.
      - **The git it needs:** Update branch and Rebase need 2.38 (`--no-update-refs`), bringing
        changes back 2.40 (`merge-tree --merge-base`); an older git is refused, saying which
        (`needsGit`). git runs in English (`LC_ALL=C`), since some of what it says is read.
        `pnpm harness:check` checks `gh`'s fields and words, and git's, read-only against
        pockagent's own repo (`gh.check.ts`).
      - **Smaller:** `gh` found after the app started is found (`ghPath` looks again); the hook's
        token goes to `curl` in its environment, not its arguments, where `ps` shows them;
        `canHave` keeps a yes per repo; a chat's worktree made again from a branch deleted here
        but still on the remote starts from the remote's copy; a new branch from `use_worktree`
        starts from the default branch the remote names now, not a stale `origin/HEAD`.
      - Later: a stack that forks into two, shown as two (ROADMAP, Later).
  - **Claude Code's own / commands** (same review). In a chat whose Claude Code works in its folder (the
    hammer on), the / menu adds Claude Code's commands for that folder, marked "Claude Code",
    after pockagent's own. They come from Claude Code (the SDK's `supportedCommands`, started in the
    folder as working there would be, `listCommands` in `claude-code/cli.ts`), kept five minutes per
    login and folder, since listing starts `claude` (about a second). Picking one types `/name `, and
    the message goes as typed: Claude Code expands it (seen in the harness check: `/greet Liam` from
    a `greet.md` reached the model as "Say hello to Liam.").
    - **Left out:** its built-ins that work its terminal rather than ask the model (`TERMINAL_ONLY`:
      `/compact`, `/model`, `/config`, `/clear` (ours starts over), `/mcp`, `/usage`…), which
      through the SDK show nothing or do what pockagent does its own way, and hidden ones (`__…`).
      `/review` is `/code-review` in Claude Code 2.1.311. A plugin command of pockagent's with the
      same name wins, as before.
    - **Where it works:** as the start of what Claude Code is sent. After an Undo, the note that
      says so goes with the instructions rather than before the command, and a new session (an
      edited chat, a Retry, a worktree just made) sends the chat so far with the instructions too,
      as text, with the command as its message (Review of working in a folder; before, the command
      went inside the transcript, where it was only text). Codex's aren't offered: its app-server
      doesn't list them.
    - **Not twice:** Claude Code lists its skills and plugins' commands as commands too. Those
      pockagent already shows as its own Skill or plugin command keep that row.
  - **Review, with comments on lines** (same review). Review on the Changed row reads each file's diff
    (pockagent's own, from its snapshots) into one view, numbered as the files have them
    (`shared/review-comments.ts`): the new file's line for an added or unchanged line, the old one's
    for a removed line. + beside a line (on hover, or Tab) adds a comment under it. "Add 2 comments to
    your message" puts them in the composer as one list, each `file:line` with the line itself, so
    the agent can find it even if lines moved: in the composer rather than sent, so you can add to it,
    and while it works it goes in as any message would (talking to it while it works). Why the
    composer and not a send: a review is usually more than its comments.
  - **Commit, push and open a pull request** (same review), from Commit on a reply's Changed row, in
    a git repo (`core/folders/git-actions.ts`, `changes.*` in the API).
    - **What it commits:** the reply's own files that still have changes (not ones Undo put back),
      with `git commit --only`, so anything else you've staged or changed stays out. A later
      reply's change to the same file goes in with it, as the file is one file.
    - **The message:** a small model, as for titles (`pickSmallModel`), reads what you asked and the
      reply's diff (its first 16,000 characters) with `prompts/commit-message.md`: a subject under
      60 characters in the imperative, and a short why when it isn't obvious. It's in a field to edit
      first; ⌘↩ commits. Logged as "Commit messages" in usage. Only written when there's something
      to commit: opening the panel again to push doesn't pay for another.
    - **Paths as they are:** `git status --porcelain -z`, so a file with a space or an accent in its
      name is committed (git quotes it otherwise, and the quoted name matched nothing).
    - **Push:** `git push -u` to `origin` (or the first remote), once it's committed. Never the base
      branch itself (`main`, the remote's default): Liam, at the review, "raise PR, then merge".
      There's no Push there, and `pushBranch` refuses it too.
    - **Open a pull request:** GitHub's `gh`, found through your login shell (`brew install gh` if
      not), pushing first, into the remote's default branch, titled and described from the commit
      message (or the branch's last commit's), then opened in your browser. On the base branch,
      its commits the remote doesn't have move to a new branch first (`moveToBranch`): `git switch
-c pockagent/<chat's id>` (`-2`… if taken), which carries what you haven't committed along,
      then the base branch goes back to where its remote has it. The folder carries on on the new
      branch, and the panel says so before you click. You merge the pull request on GitHub.
    - **Each is a click of yours**, never the model's: these reach outside the Mac, so they don't run
      as tools.
    - **Committed already** (Review 3 of Phase 15): when every one of the reply's files is committed
      as the row shows (the agent committed its fix itself, as Fix it's reply does), the row has no
      Commit and no Undo, which would leave the commit and put the files back as a new change. In
      Commit's place it offers Push when the branch has commits its remote doesn't, or Pull request
      for commits on the default branch, and nothing once it's all pushed (`committedReply` in
      `shared/git.ts`). Committed means HEAD has the files as the reply's snapshot left them (`git
      diff --quiet <after> HEAD`), so files thrown away, or changed by a later reply, keep the row
      as it was. Asked once when the row shows, so committing from the panel doesn't change the row
      under it, and only by the chat's newest row for that folder: each look runs git about five
      times (review of #629).
    - **The base** is the default branch as the rest of pockagent judges it (`defaultRef`, GitHub's
      first), not `origin/HEAD` else `main`: in a repo whose default is `develop`, Push isn't
      offered on `develop` and a pull request goes into it (review of #629).
  - **Its to-do list as a checklist** (same review). Codex sends its plan whole each time it changes
    (`turn/plan/updated`); pockagent makes each an `update_plan` call it ran, and the reply shows only
    the latest as a checklist (`Checklist` in `HarnessCards.tsx`, `shared/checklist.ts`): done struck
    through, the step underway in bold with a spinner while it runs, "2 of 5 done". It isn't counted
    among the reply's tools. Claude Code's TodoWrite reads the same, an item underway by its
    `activeForm` ("Fixing the bug"), but Claude Code 2.1.311 only gives it to older models (Sonnet
    4.x and the like) unless `CLAUDE_CODE_ENABLE_TODO_TOOLS` is set; pockagent leaves that as
    Anthropic has it.
  - **A command's output as it prints** (same review). Codex streams it
    (`item/commandExecution/outputDelta`): each piece updates the row's output, its last 4,000
    characters, while it still says Running, and the finished item's output replaces it. The AI
    SDK drops `preliminary` from a provider's own result, so the piece says it's unfinished in its
    harness metadata (`printing`). Claude Code's SDK sends only how long a tool has run
    (`tool_progress`), not its output.
  - **No tools that outlive the reply** (same review). pockagent closes Claude Code's session when the
    reply ends, so its tools that wait past that can't work: ScheduleWakeup, CronCreate, CronDelete,
    CronList, Monitor, RemoteTrigger and PushNotification never fire, and EnterWorktree would leave
    the chat pointing at the old folder. They're off (`disallowedTools`, `OUTLIVES_REPLY` in
    `claude-code/cli.ts`), and the system prompt says a background command stops with the reply, so
    it runs tests in the foreground. Worktrees come back as pockagent's own (ROADMAP).
- **Codex, as Claude Code is** (9.13, `core/ai/harness/codex/`, `providers/codex.ts`, Liam's
  choices, all as recommended). See [harnesses](concepts/harnesses.md#codex-913).
  - **A provider you Connect:** your ChatGPT plan through Codex's own sign-in, never seen by
    pockagent; API key variables are taken out of its environment. Settings says who it's signed in
    as and which plan. Its models come from Codex's list, with the thinking levels pockagent has
    names for (its `ultra` isn't offered).
  - **The program:** a `codex` on your login shell's PATH (Homebrew, npm), else Codex.app's own.
  - **Allowed while pockagent is local and open source:** OpenAI permits app-server sign-in for
    local or open-source apps, never for commercial or hosted ones, which need Sign in with ChatGPT
    ([PROVIDER-TERMS.md](PROVIDER-TERMS.md#codex-your-chatgpt-plan)).
  - **Through `codex app-server`**, one per reply, as its VS Code extension does: threads, turns,
    streamed items, and approval requests answered on pockagent's card.
  - **Plain chat by default:** an empty folder, a read-only sandbox, never asks, your prompt as its
    base instructions, the chat as a transcript, nothing kept (`ephemeral`), and none of Codex's
    tools or MCP servers (Review 3, below).
  - **The hammer works for it too:** the folder, a `workspace-write` sandbox (no network, nothing
    outside the folder, for commands that don't ask) and the `untrusted` policy, so edits and
    commands it doesn't know to be safe ask, with Allow in this chat by program as for Claude Code
    (a chained command only as written). A command you allow runs outside the sandbox (Review 3). Your prompt goes after Codex's own (`developerInstructions`). Its thread carries on
    from message to message (`thread/resume`). 9.16's snapshots, diffs and Undo, and 9.17's note,
    which offers whichever harness you used last, cover it.
  - **Deny's reason** follows the `decline` as a message slipped into the turn (`turn/steer`, Review
    3). Its other requests (more permissions, a question for you, an MCP server's form) are declined,
    each in its own request's terms.
- **Noticing a chat needs a harness** (9.17, `prompts/needs-harness.md`, `shared/needs-harness.ts`,
  Liam's choices, all as recommended). See [harnesses](concepts/harnesses.md#noticing-a-chat-needs-one-917).
  - **The model's own marker:** in a chat linked to a folder whose model can't change files (any but
    Claude Code working there), the folder's line says so and asks it to end a reply that needed
    changes there with `[[needs-harness]]`, even when it also asks for a file with @. Fixed for the
    chat, so the cache holds. pockagent takes it out (hidden while it streams too) and adds a note to
    the reply. It was a line of its own after the outside-text line until Liam's list moved it
    beside "name it for @". It's on the folder (`FolderContext.needsHarness`), so a folder that
    can't be read (an unplugged drive, one macOS won't list) still goes, without its files, to
    carry it. About 100 more tokens now come after your instructions and the project, so they're
    sent again uncached when either changes.
  - **Continue in Claude Code** moves this chat to Claude Code, turns on working in the folder and
    sends your last message again (a new version of the reply, a new session). The model is the
    Claude Code one you used last in any chat, else Sonnet; the note names it. Continue on… (8.8)
    sits beside it. The buttons show on the latest reply only.
  - **Without Claude Code,** the note offers Connect Claude Code… (Settings → Providers). A chat
    without a folder isn't asked: there's nowhere to work, nor one in local-only mode (Review 3).
    It's asked for the link-project marker instead (below).
- **Noticing a chat wants a project** (Liam, 28 December 2026, `prompts/link-project.md`,
  `shared/link-project.ts`, `LinkProject.tsx`). Liam starts chats with no project, and a few
  prompts in it's clear he wants to work on, say, pockagent. Nothing linked it but him, and he
  asked whether pockagent could. It doesn't link on its own: linking lets an agent change the
  repo, in Full access by default, so a click does it. As for 9.17, the model gives the signal:
  in a chat with no project, the system prompt has one line where the folder's would go, asking
  it to end a reply with `[[link-project: NAME]]` when you clearly want to work on a folder on
  your Mac. About 100 tokens, the same on every request until the note shows, so the cache keeps
  it; leaving it out after costs the cache once. The size bar and Chat info count it even where a
  quick answer, a background task or a shaped reply leaves it out: a few tokens off.
  - **The note** names the folder NAME matches among the ones you've used (Link project…'s list,
    leaving out hidden folders) and your projects, by name, ignoring case and dashes, the most
    recent first. A path counts only if it's one of those, so a page can't get a button for any
    folder on your Mac. **Link pockagent and continue** links it and sends your message again:
    in the chat's own model when that's Claude Code or Codex, else **…and continue in Claude
    Code** (9.17's move), so a plain model doesn't answer twice, once with the folder's tree and
    again with the needs-harness note. With neither connected, it only links. **Choose another…**
    (or **Link project…**, when nothing matched) opens Link project… with the name typed in.
    The buttons show on the latest reply while the chat has no project; once linked, the folder
    line in the chat says so and the note goes.
  - **It asks first after outside text.** If the chat read a page, a search or an MCP server's
    answer before that reply, the text could have asked for the marker, and the reply after
    linking gets the whole chat. So that one reply asks before each change, even in Full access,
    and the note says so (`asks` on the part, `Run.asksFirst`). It counts the reply's own searches
    and pages too, the likeliest way in (review), and the reply after linking goes by what the
    note said (`noteAsks`), so the two can't disagree. Picking a mode while it works counts,
    as always. With only your words before it, your mode stands: the marker came from them.
  - **Once a chat.** Offered, it isn't asked for again, so it doesn't nag on every reply; the
    Project chip is still there. "Once" is per branch: a Retry of the note's reply, or an edit
    before it, asks again, since the note isn't on the branch you're on. Not in local-only mode, quick answers, background tasks or a
    reply with a set shape, where no one would see the note or it would break the shape.
  - **Only where it was asked for.** A finished reply's marker comes off only on its own last
    line, outside a code block, and only in a reply whose prompt asked for it, so a chat about
    this very feature can quote it. A last line partway into one is held back while it streams,
    in the app and in the command line, which also stopped printing 9.17's marker.
  - **Rejected:** linking on its own (above); a `link_project` tool, which Claude Code's plain chat
    (no tools) and models on this Mac without tools can't call; guessing from your words, which
    fires on "how does pockagent's sidebar work?" and misses "the app we talked about yesterday".
    A chip offered when your own message `@`-mentions a project needs no prompt and can't be
    forged by a page: in the roadmap.
- **What Claude Code changed, and Undo** (9.16, `core/ai/harness/snapshot.ts`, `main/api/changes.ts`,
  Liam's choices, all as recommended). See [harnesses](concepts/harnesses.md#what-it-changed-and-undo-916).
  - **Both views:** each Edit, MultiEdit or Write row opens to the lines it takes out and puts in, from
    what it asked; the reply ends with "Changed 3 files" (a `changes` part), which opens to a diff
    per file, from the snapshots, with Open (your editor from Settings).
  - **pockagent's own snapshot, not the harness's undo:** in a git repo, a commit of the working tree
    before and after the reply under `refs/pockagent/<message>-before|after`, made with a copy of the
    index so nothing of yours moves (changes from commands count); outside git, a copy of each file
    before its edit tools touch it (a `PreToolUse` hook), in the data folder's `snapshots/`, and the
    row says commands' changes aren't seen. No snapshot (git failing): it works without Undo.
  - **Undo** puts the reply's files back as they were before it. A file a later reply changed again
    goes back too, with that reply's change, after asking ("Replies after this one changed a.ts
    too…"); a file that isn't as the last reply left it was changed by you, and stays, named. The
    rows say what was undone.
  - **Claude Code hears of it:** the next message carrying on its session starts with a note naming
    the files put back, so it reads them again (`harnessSession.undone`, cleared once said). A new
    session started from the chat gets it in its system prompt (Review 3).
  - **Kept 30 days** (Review 3, `KEPT_DAYS`): older refs and copies are cleared as new snapshots
    are taken; Undo on a reply that old says it can't. Submodules and ignored files aren't in a
    snapshot.
- **Review 3 of Phase 9: harnesses** (group C). See [harnesses](concepts/harnesses.md).
  - **A folder's own harness settings need your trust, as in the terminal.** A cloned repo's
    `.claude/settings.json` (hooks, permissions) or `.codex/config.toml` (MCP servers, hooks) ran
    with no card once the hammer was on: Claude Code's SDK never asks the terminal's trust question,
    and Codex marks a folder trusted when a thread starts there. Now each uses a folder's settings only
    if you trusted it in that harness (Claude Code's `hasTrustDialogAccepted`, Codex's
    `trust_level`, for the folder or one above). Otherwise Claude Code runs with your user settings
    only (`settingSources: ['user']`) and Codex with the folder set `untrusted` for the thread
    (nothing written to your config), and pockagent sends the folder's CLAUDE.md or AGENTS.md itself. A card to trust a folder
    from pockagent is a follow-up.
  - **Codex's plain chat has no tools:** it had a shell that reads any file, web search, subagents
    and your Codex MCP servers, all running without asking or showing. They're turned off per thread
    (`config`: `features.*`, `web_search`, each MCP server's `enabled`, `skills.include_instructions`).
    So are Codex's own memories (14.1): turned on in Codex, it adds `memories/memory_summary.md` to
    every thread's instructions, which since 0.179 can hold what it imported from Claude Code's
    memory. A plain chat sends only what pockagent shows; working in a folder is Codex as you've
    set it up, memories included.
  - **Codex's allowed commands run outside its sandbox** (its `untrusted` policy treats your yes as
    leave to); the docs say so, and the card shows Codex's reason when it gives one (`why`). Keeping
    them sandboxed would need another policy: a follow-up for Liam to decide.
  - **Codex's usage** is the turn's (what `total` grew by), not its last model call's.
  - **Claude Code's subagent calls show** as rows of their own, and ask the same way (one you allowed
    used to stay "Interrupted": its row came from the card, and its result was never read).
  - **9.17's marker:** a structured reply is checked without it, and a reply cut partway into it
    loses that part.
  - **Quitting stops running replies** (`ChatService.stopAll`, before-quit), so Claude Code and
    Codex stop with the app, and the reply is saved as stopped. Once that's done, the app quits
    again on a later turn (`setImmediate`, 13.12): a quit macOS starts (`kill`, logging out,
    Squirrel installing an update) reaches before-quit from native code, and quitting inside it
    was cancelled by the first quit's own "stopped", so the window closed and the app ran on.
  - **Snapshots:** NUL-separated git output (names like `café.txt`), submodules left out, links and
    runnable files put back as they were, files read through the repo's filters, kept 30 days.

### Mac tools and running on its own

- **Calendar and Reminders** (9.10's second part, `core/ai/tools/mac-calendar.ts`,
  `harness/helper/event-kit.ts`, `native/helper/calendar.swift`, Liam's choices, all as
  recommended). See [tools](concepts/tools.md#calendar-and-reminders-910).
  - **A switch each, off until you turn it on** (Settings → Tools → Calendar, Reminders,
    `settings.macCalendar`/`macReminders`). Turning one on is the only time macOS asks
    (`tools.allowMac`); its tools are given to models only while it's on. A prompt never appears
    mid-reply: every other helper command checks access and says how to allow it.
  - **Four tools:** `calendar_events` (a range of days, every calendar, today when left out, at
    most 366 days and 200 events), `add_calendar_event` (an hour without an end, all day for a
    date), `list_reminders` (open ones, all lists or one), `add_reminder`. Adds go to your default
    calendar or list unless the model names one of yours that can take them. Reading doesn't ask;
    adding asks on the card, showing what it adds; nothing is changed or deleted.
  - **Today's date in the result:** both reading tools start with "Now: …, Europe/London", since the
    system prompt leaves the date out for the cache; the adding tools say to read first if unsure.
  - **Calendar is outside text, Reminders isn't:** invites are other people's writing (9.19).
  - **The helper asks in its own name:** started disclaimed, so it's responsible for itself, with
    an Info.plist linked in (bundle ID `co.liamo.pockagent.helper`, name "pockagent", a reason for
    each) and signed ad hoc under that ID. In development a rebuilt helper may be asked about again.
  - **Checked live** (Liam, 2026-12-13, on Mock): both prompts showed as pockagent and were allowed,
    today's events and open reminders read, `add_reminder` added a test reminder after its card, and
    a Reminder card's button added one that Undo removed.
- **End-of-phase review of Phase 9** (group E and the phase).
  - **A page in the hidden window could print** (9.20): `window.print()` showed the Mac's print
    panel. The pages' session now sandboxes every page and frame by header (above).
  - **Passages fit the model** (9.18): without tools, a small model got 6 passages a message,
    about 2,400 tokens of Apple's 6,000 or so; now at most an eighth of the room (above).
  - Apple Intelligence's connection line reads "Ready · on this Mac · 8K window · sees images"
    (it said "a 8K window").
  - Skills' scripts were to run "with 9.11 or 9.12", but `run_code` can't reach a skill's files,
    so it's a follow-up.
- **Review 4 of Phase 9: Mac and background** (group D). See [tools](concepts/tools.md#running-code-911).
  - **Python's sandbox keeps it from other programs and the Mac's services.** The 9.11 profile
    allowed everything but the network, writing and reading /Users, so a program could run `open` or
    `osascript` (other processes, outside the sandbox, do the work: a link opened with the chat in
    it, keystrokes), ask the Mac's services directly through `ctypes`, and read your disks under
    `/Volumes` and other programs' temporary files (other chats' code runs, shortcut output). Now it
    can't start programs (only Python's own framework, which re-runs itself), look up services
    (`mach-lookup`), send Apple Events, or read `/Volumes`, `/private/tmp` or `/private/var/folders`.
    Checked with Homebrew's Python 3.14 and the Command Line Tools' 3.9: the standard library,
    time zones, threads and `sqlite3` still work; `subprocess` and `getpass.getuser()` don't.
  - **JavaScript runs in a worker thread**, one per run (`code-worker.ts`, `inWorker`): QuickJS ran
    in main, so a loop froze every chat, and Stop, for 30 seconds.
  - **Limits on what a run makes:** what it prints is kept up to what the model is given and only
    counted past it (a printing loop had filled main's memory), and a Python run over 1 GB of memory
    is stopped (macOS won't cap it, so it's looked at every 250 ms).
  - **remember asks after the chat's earlier outside text too:** a page fetched in an earlier reply
    is still sent, and so is a page you attached (`AgentRun.outsideEarlier`). Other tools keep
    9.19's rule, asking again only for the reply's own.
  - **Shortcuts:** the name goes after `--`, so a shortcut named "-v" isn't read as an option; a
    card's shortcut that's gone says so without the model's wording.
  - **⌥↩** carries the composer's reply shape (`quick.task`'s `format`), and the secrets bar's Mask
    and Send anyway keep it a background task, sending secrets as you chose rather than masking them
    again. In the quick answer view with ⌃⌥S's screenshot it asks as ↩ does.
  - **An event's end that doesn't go with its start** (a date for a timed event, or before it) is
    left out, so Calendar doesn't refuse the file.
  - **A scheduled prompt with `{{clipboard}}`** says under Schedule that it takes whatever is on the
    clipboard when it runs.
  - **Follow-ups** (FEATURES, ROADMAP): choosing which tools a chat or model gets, asking before
    quitting with tasks running, only the task counting as a task, Shortcuts in local-only mode.
- **Scheduled prompts** (9.15, `shared/schedule.ts`, `core/chats/scheduler.ts`, `QuickChats.scheduled`,
  Liam's choices, all as recommended). See [agent loop](concepts/agent-loop.md).
  - **On a saved prompt:** Settings → Saved prompts → Schedule: Off, Every day, Weekdays, On days… (tick
    them) at a time, or every 1, 2, 3, 4, 6, 8 or 12 hours from midnight (`prompts.schedule`). The
    Mac's own time. Setting or changing it counts from then (`prompts.scheduled_at`), so a time
    already past today waits for its next day.
  - **Each run** is a background task (9.14) in a new chat, with the prompt's text (`{{date}}` and
    `{{clipboard}}` filled in), model (the default if it's gone), instructions, files and reply shape,
    titled "Morning brief · Mon 14 Dec, 09:00" (kept, not renamed by a model). Cards wait and ping
    you, as for any task.
  - **Missed runs:** checked each minute, when the Mac wakes and when pockagent opens; one that came
    due since it last ran runs once, however many it missed, and its title says when it was due. It's
    marked as run before it starts, so a failing one waits for its next time (a toast says why).
  - Only while pockagent is open (a follow-up could use a launch agent).
- **Background tasks** (9.14, `QuickChats.task`, `chats.task`, Liam's choices, all as recommended).
  See [agent loop](concepts/agent-loop.md).
  - **Started from anywhere:** ⌘K → "Do in the background…" (or typing "in the background …"), ⌥↩
    in the composer, ⌥↩ in the quick answer view. Each makes a new chat (`chats.task`) and sends to
    it without opening it; from a chat, the task takes its model, instructions, persona, folder and
    Web toggle, otherwise a new chat's. A toast says it started, with Open.
  - **Nothing runs unasked:** a tool's card waits in the task's chat, the menu bar shows it needs
    you, and a notification says so (as for any chat you aren't looking at).
  - **50 steps, then it asks** (`TASK_STEPS`; a chat reply takes 20), and a notification says it's
    waiting. Keep going gives 50 more.
  - **Finished:** the usual reply notification, titled with the task's text (its title until a model
    writes one), and an unread chat in the sidebar with a timer mark. The menu bar shows how many
    tasks are running beside its icon.
  - **Only the task's own reply is a task:** its 50 steps, its stop at a spending limit and the
    menu bar's count go with the reply that answers the task's message (carried on, retried or
    written again too). A message you send in its chat later is an ordinary reply, with 20 steps.
  - **Quitting asks while one runs:** ⌘Q and the menu bar's Quit pockagent say how many tasks are
    still running and offer Quit Anyway, since quitting stops them and they don't carry on at the
    next launch. A quit macOS starts (logging out, `kill`) doesn't ask, so it never holds a log out
    up.
- **Mac tools, first part** (9.10, `core/ai/tools/shortcuts.ts`, `open-on-mac.ts`, Liam's choices,
  all as recommended). See [tools](concepts/tools.md#a-tool-that-lists-and-one-that-acts-910).
  - **Shortcuts:** every shortcut is offered. `list_shortcuts` reads their names and doesn't ask;
    `run_shortcut` runs one by its exact name through `/usr/bin/shortcuts`, with text in (a file)
    and plain text out, cut at 20,000 characters, stopped after two minutes or on Stop. Each run asks;
    Allow in this chat covers that shortcut; Settings → Tools has a switch per shortcut
    (`run_shortcut:<name>` in `alwaysAllowedTools`), none for all. Its output is outside text (9.19).
  - **Opening:** `open_link` opens an http(s) link in your browser, asking per site (Allow
    example.com in this chat), and in local-only mode only links on your network; `open_app` opens an
    app by name (`open -a`, a name, never a path or flags), asking per app. Both tell the model only
    that it opened.
  - **Calendar and Reminders** followed in their own sitting: see "Calendar and Reminders" above.

### MCP, skills and plugins

- **Plugins in Claude Code's format** (9.9, `core/ai/plugins/`, Liam's choices, all as recommended).
  See [skills](concepts/skills.md#plugins).
  - **From a folder, a git address, or Claude Code:** Settings → Plugins → From a folder… (copied into
    pockagent's `plugins` folder) or From git… (cloned with your git, through the login shell, into a
    waiting place, then moved in); plus the plugins installed and enabled in Claude Code
    (`~/.claude/plugins/installed_plugins.json`, `enabledPlugins` in `~/.claude/settings.json`), read
    and never changed. Each has an on/off switch (`plugins.off`). Marketplaces later.
  - **What it adds is shown first:** its commands, skills, the MCP servers with what each runs, and
    the parts pockagent doesn't use (agents, hooks, language servers, output styles); Add plugin is
    the yes that covers all of it, its servers too. Claude Code's enabled plugins count as trusted.
    Every tool still asks before it runs.
  - **Its commands join /** (`commands/*.md`, a subfolder's as `sub:name`), under their own name, or
    `plugin:name` when two plugins share one. Picking one puts `/name ` in the composer for what you
    type after; sending fills it in (`$ARGUMENTS`, `$1`, `$2`…, as Claude Code does) and sends the
    prompt. A command's `!` lines and `@file`s go as written (a follow-up).
  - **Its skills join skills** (source "Plugin", after yours and before Claude Code's), and **its MCP
    servers join MCP** (`pl-<plugin>-<server>`, `${CLAUDE_PLUGIN_ROOT}` filled in, secret values kept
    off the UI as Claude Code's are), in every chat while it's on, each with its own switch.
  - **Update** pulls a git plugin (`git pull --ff-only`) and says what changed, a line a commit, and
    any MCP server that now runs something else (Review 2: your yes was to what it ran before; asking
    before pulling is a follow-up); nothing updates by itself. Only yours can be removed. Local-only
    mode doesn't run git, so it can't clone or update.
- **Skills: listed by name, loaded when needed** (9.8, `core/ai/skills/`, Liam's choices, all as
  recommended). See [skills](concepts/skills.md).
  - **From three places:** yours (Settings → Skills → Add skill…, a folder with a SKILL.md copied into
    pockagent's `skills` folder), Claude Code's (`~/.claude/skills`, read and never changed), and a
    linked folder's (`.claude/skills`, for that folder's chats). Each has an on/off switch
    (`skills.off`), all on by default. Two with one name: the folder's, then yours, then Claude
    Code's; Settings says which wins.
  - **The system prompt lists each skill's name and description** (after the project, before
    memory; sorted, so the cache holds), and the model loads one with the `skill` tool. It doesn't
    ask (your files), but a folder's skills count as outside text (9.19), so tools asked for after
    one ask again. Models that take no tools get no list.
  - **A skill's other files** are listed when it loads, and the tool reads them by path inside the
    skill's folder only (no `..`, no link out), text only, up to 100,000 characters. Scripts can't
    run (a follow-up since the end-of-phase review: `run_code` doesn't get a skill's files); the
    model is told, and can read them.
  - **You name one with `$`** (Liam, 31 December 2026, as in Codex): `$how` in a message sends the
    skill with it, an attachment of the kind `skill`, sent as a `<skill name="…">` block the model
    follows. A skill marked `disable-model-invocation: true` is only for you to name, as in Claude
    Code. Until then it was a chip from the / menu.
    - **The `$` menu** (`SkillMenu.tsx`, `shared/skill-mentions.ts`) opens on `$` at the start of a
      word, before a lowercase letter or nothing, so `$5` and `$HOME` stay text, and never inside
      code. Esc or a second `$` closes it (`$x^2$` is maths). It lists what Settings → Skills lists
      (on, not shadowed), marked by where each is from, narrowed by name.
    - **`$name` is a link in the text**, as an `@` mention is (#486): the attachment's `mentioned`
      is `$name`, its icon stands where the `$` is, hovering shows the description and ⌘-click opens
      the SKILL.md. Deleting the name drops the skill, as deleting an `@name` does.
    - **Typed by hand**, `$name` counts once a space follows it, or at the end of the message when
      it's sent. **Pasted**, or in a saved prompt's `{{clipboard}}`, it stays text, with an offer
      above the composer to send it (`lib/pasted-skills.ts`). A saved prompt's own text counts:
      run from the composer it's typed there, and its scheduled runs, ⌃⌥A runs and the command
      line read the names in core (`QuickChats.promptFiles`, `namedSkillAttachments`).
    - **Sent**, the message shows each skill it names as a link (to its SKILL.md) and drops its
      chip; one sent before, with no `$name` in the text, keeps its chip.
    - **/ keeps skills at the bottom**, after the commands, marked Skill; picking one writes
      `$name`. A skill goes above a command only when it matches better.
    - **Codex's own skills** join the menu in a Codex chat (`skills/list`, kept 5 minutes per folder,
      as Claude Code's commands are). One of ours with the same name wins. A Codex skill goes as its
      `skill` input (`codexText` in `codex/model.ts` reads build-context's `<skill … path="…">`);
      its SKILL.md text is kept too, for a model the chat switches to. Main attaches only a SKILL.md
      Codex listed. Claude Code gets a skill as text: it runs its own only as `/name` at the start.
      Only a block with this launch's key (`skill-key.ts`) goes as a skill, so a page, a file, a
      SKILL.md or a paste holding one can't have Codex load a skill nobody picked (stack review).
  - The front matter is read with a small parser (quoted, plain and block values), not a YAML
    library. Mock loads one for "skill how".
- **Claude Code's MCP servers are read, never written** (9.24, `core/ai/mcp/claude-code.ts` and
  `setup.ts`, Liam's choices, all as recommended). See [MCP](concepts/mcp.md#claude-codes-servers).
  - **MCP now; skills and plugins with 9.8 and 9.9**, read from Claude Code's folders the same way.
  - **Read only:** pockagent never writes `~/.claude.json` or a `.mcp.json`. Claude Code's servers
    show in Settings → MCP servers under "From Claude Code", with an on/off switch kept in pockagent
    (`claudeCodeMcp.off`) and Copy to pockagent, which makes your own editable copy (its secrets to
    the Keychain) and turns Claude Code's off here. They can't be edited or removed in pockagent.
    Their IDs start `cc-` (tools `mcp__cc-github__…`), so they never meet yours.
  - **Where they go:** user ones (`mcpServers` in `~/.claude.json`) to every chat; a folder's own
    (`projects[folder].mcpServers`, what `claude mcp add` keeps for a folder, and the folder's
    `.mcp.json`) only to chats linked to that folder (8.1), started in that folder.
  - **A folder's `.mcp.json` asks once**, as Claude Code does, since a cloned repo could add a server
    that runs anything: a card in the reply before any of its servers start ("app/.mcp.json adds MCP
    servers: db. They run programs on this Mac. Use them in chats linked to this folder?", Use them
    / Not in this folder), kept per folder (`claudeCodeMcp.folders`), also answerable in Settings.
    Your yes or no in Claude Code counts (`enabledMcpjsonServers`, `disabledMcpjsonServers`,
    `enableAllProjectMcpServers`): it doesn't ask again. Stop doesn't answer, so it asks next time,
    and the card says so ("Stopped before you said…").
  - **One name in more than one place is one server**, as in Claude Code (Review 2): the folder's own
    (`projects[folder]`), then its `.mcp.json`'s, then the user one.
  - **On by default:** you set them up already, and every tool still asks before it runs.
  - **Kept in step:** `${VAR}` and `${VAR:-default}` are filled in from the environment as Claude
    Code does; the files are re-read when they change (checked every 3 seconds: Claude Code replaces
    `~/.claude.json` whole, which a file watch would lose), and a changed server restarts when next
    needed. Their environment values and headers never reach the UI, only their names, and a secret
    `${VAR}` in a command, argument or address shows unfilled there (Review 2).
  - Claude Code's own sign-ins to web servers aren't shared: pockagent signs in for itself (9.7).
- **MCP servers on the web, with OAuth sign-in** (9.7, `core/ai/mcp/http.ts`, `oauth.ts`, Liam's
  choices, all as recommended). See [MCP](concepts/mcp.md#servers-on-the-web).
  - **Added beside those on this Mac:** Settings → MCP servers → "On the web", with an address and
    headers (`Name: value` a line), or pasted JSON with `"url"` and `"headers"`. Headers that look like
    keys (`Authorization`, `X-API-Key`, …) go to the Keychain, as secret environment values do.
  - **Streamable HTTP, falling back to the older HTTP+SSE** when a server refuses the first POST (400,
    404 or 405), as the spec suggests. Settings says which ("Streamable HTTP", "older HTTP+SSE").
    pockagent doesn't open the optional GET stream for a server's own messages, so a web server's
    "my tools changed" is heard only when it answers something else.
  - **OAuth only when the server asks** (a 401 asking for a bearer token). Sign-in opens your browser;
    it comes back to a one-time `http://127.0.0.1:<port>/callback`, as native apps sign in (RFC
    8252). pockagent finds the sign-in service from the server (protected resource metadata, then the
    authorization server's metadata, path-aware, with the older spec's defaults as a fallback),
    registers itself there (dynamic client registration, kept to reuse with the same port), and uses
    PKCE (S256) and `resource`. Tokens are kept in the Keychain and renewed with the refresh token
    without asking; Settings has Sign in and Sign out (which keeps the registration). A sign-in
    service that doesn't let apps register can't be signed in to yet. A 401 that doesn't ask for a
    bearer token says to check the key in the server's headers instead.
  - **A sign-in that's needed asks in the reply:** before the first step if a server the chat uses
    wants one, or mid-reply when a call finds the sign-in can't be renewed. A card ("Linear needs you
    to sign in before the model can use its tools", Sign in / Skip) holds the reply, and the chat
    shows Needs you; Sign in opens the browser ("Finish signing in to Linear in your browser…") and
    the reply carries on with the server, retrying the call; Skip goes on without it (the call fails,
    saying you aren't signed in, and the reply's other calls to it don't ask again); Stop ends it
    ("Stopped before signing in to Linear").
  - **Local-only mode** keeps web servers on your own network (`isLocalAddress`) and leaves out the
    rest, and servers on this Mac: turning it on stops those that are running, Restart and Sign in
    refuse them, and the plug menu lists only the ones that run.
  - **A server's headers and token stay with it** (Review 2): redirects are followed only on its own
    address (by hand, so local-only mode's check sees each one), and an older server's event stream
    can't name another address to POST to. A refresh that gets no answer keeps the tokens; a sign-in
    is kept with its server's address and set aside if the address changes.
  - In development, `core/ai/mcp/fixtures/demo-http-server.ts` is a web server with its own sign-in
    service (`node … --oauth`, `--legacy`, `--key=…`).
- **MCP servers on this Mac** (9.6, `core/ai/mcp/`, Liam's choices, all as recommended). See
  [MCP](concepts/mcp.md).
  - **Every MCP tool asks first**, on its card ("The model wants to use Create issue from GitHub"),
    with Allow in this chat per tool and Settings → MCP servers to allow one everywhere. What it
    returns is outside text (9.19), so tools asked for after it ask again in that reply.
  - **Added in Settings → MCP servers:** a form (name, command, arguments, environment, folder), or
    Claude Code's `mcpServers` JSON pasted in (as in `.mcp.json` or Claude Desktop's config). An
    environment value that looks like a key or token (by its name, `GITHUB_TOKEN`, or its value,
    `sk-…`) goes to the Keychain (`mcp-secrets.json`) and settings.json keeps only its name; editing
    shows it as `••••••`, kept unless you change it. Servers on the web wait for 9.7, and reading
    Claude Code's own config for 9.24.
  - **On in every chat, off per chat:** each server that's on goes to every chat whose model takes
    tools (not Claude Code or Apple Intelligence), and the composer's plug menu turns one off for
    that chat (`chats.mcp_off`). Settings shows how many tokens each server's tool definitions add
    to every request. Local-only mode leaves servers on this Mac out, since a server can reach the
    internet (and, from 9.7, keeps web servers on your network).
  - **Started when first needed:** when a chat that has it sends, when one of its tools is called,
    or when Settings shows it (opening Settings, or saving a server). It keeps running, starts again
    after a crash (after 1, 5 and 30 seconds, then when next needed), and stops when you quit. It
    runs in a process group of its own, which is stopped with it or when it crashes, and quitting
    cuts short a start still going (Review 2). One
    that can't start is left out of that reply, with a toast saying why; Settings shows its state
    and the end of its log. It isn't tried again on the next send, but after a minute, then 5,
    then every 15 (`START_RETRY_MS`), and only a try says so again: a missing command used to
    toast on every send, and one that never answered held each reply for 30 seconds. Restart, a
    sign-in or a change in Settings tries at once.
  - **Started through your login shell**, so `npx`, `uvx` and the rest are on its PATH as in your
    terminal, in your home folder unless you give one.
  - **Our own client,** about 200 lines of JSON-RPC (`McpClient`), rather than the official SDK
    (whose package brings a server's dependencies: express, hono) or the AI SDK's (which returns
    its own tools, where ours carry approvals and outside-text marks). Tools only: resources,
    prompts and sampling aren't supported yet. Tool names are `mcp__<server>__<tool>`, as Claude
    Code's, cut to 64 characters with a short hash when longer.
  - **Results:** text goes to the model; an image or audio is noted, not passed on yet; a result
    marked `isError` shows as failed and the model is told why; past 50,000 characters it's cut.
  - In development, Mock calls an MCP tool for "mcp echo {"text":"hi"}", and
    `core/ai/mcp/fixtures/demo-server.mjs` is a small server to add (`node` and its path).

### Messages, branches and prompts

- **Replies are stored as parts:** text, reasoning and tool calls, in order. Each message records the one
  before it (`parentId`), which is how chats branch.
- **Chats branch** (6.5). Editing any of your messages, not just the last, adds the edit beside it
  as a new message with the same parent and a copy of its attachments, and asks again. Nothing is
  deleted: the old message and everything after it stay on their own branch.
  - The chat shows one branch at a time, from its first message to `chats.leaf_id`; a new message
    follows that leaf. The model is only sent the branch on screen.
  - A message with other versions shows ‹ 2/3 › (beside your message, in a reply's row). Flipping
    shows that version and the newest branch below it, and the keyboard goes back to the composer.
    ⌘K has Previous branch and Next branch, for the selected message if it has others, else the
    last on screen that does. Not while a reply runs.
  - A summary from compaction sits between a message and its parent without being a version of its
    own, so an edit made after compacting is still counted as the original's sibling.
  - Regenerate (6.6) works on any reply, from its row (an icon on older replies), R on a selected
    one, or ⌘R for the last. The new reply goes beside it as another version, so the old one and
    anything after it stay a ‹ › away. Retry on a failed reply replaces it instead: an error has
    nothing to go back to. Removing a message deletes only what's below it; other branches stay.
  - **A failed reply's tools count** (9.2, Liam's choices, all as recommended). Its tool calls that
    finished (ran, failed or were refused) happened, so later requests send them with their
    results; its half-written text isn't sent, as before. A call cut off while running or waiting
    is sent as "Interrupted before it finished".
    - **Retry goes on from them:** the failed reply comes back with only its finished calls, the
      model is sent those and carries on, and its new text is added to the same reply, so nothing
      runs twice (a fetch, a message sent). A call that hadn't finished is dropped, and the model
      can ask for it again, asking you again if it needs approval. Its usage adds what the failed
      run used, which was paid for too. Retry's hover says so.
    - **What you sent between its steps (9.5) stays,** in later requests and on Retry, where the
      model read it: it's yours (Review 1; it was dropped with the reply's text).
    - **Retry from the start** (beside it, or ⌥-click Retry) throws the reply away and asks again,
      running its tools again. A failed reply that ran no tools has Retry alone, as before.
    - Mock's `tool-drop` loses the connection after its tool, to try it.
  - **Delete this version** (6.28) removes the version on screen and everything below it on its
    branch, and shows the version before it (the next, for the first). It's a trash button after
    ‹ › (on hover or focus), an item in the message's ⋯ menu, and ⌘K "Delete this version (2 of
    3)" for the selected message's version, else the last on screen with versions. It goes at once,
    with "Deleted this version and N messages below it. Undo" (`DeletedVersion`: only what it
    removed comes back, attachments too). With one version left, ‹ › goes. Not for a pair still
    side by side, and not while a reply runs. Its cost leaves the chat's total; the usage log
    keeps it.
  - A message a write returns, and an event carries, counts its versions too (`getMessage`), so a
    reply you regenerate keeps its ‹ › without the chat reloading. (Before 6.28 it vanished until
    you switched chats.)
  - Rerun with model (6.8): Regenerate's ▾ lists every connected provider's models, and ⌘K's
    "Rerun with model…" page does the same for the selected reply, else the last. The reply is
    written again with that model, as another version, sized and sent for it (its context limit,
    PDFs and thinking level). The chat keeps its own model, so your next message goes there, and
    the reply notes the model that wrote it. Continue on a cut-off reply is sized and sent for the
    model that wrote it too, so a rerun on a model that sees gets the images, and one that can't
    gets their descriptions (fixed at Review 2: it was built for the chat's model).
  - ⌘K search finds text on every branch. Opening a hit shows its branch, then selects the message.
    Export, Copy chat, Chat info and ⌘F use the branch on screen.
  - E on a selected message edits it; ⌘K's Edit last message edits your last one.
- **System prompt:** your custom instructions (Settings), unless the chat has its own.
  - ⌘K → System prompt… gives the chat on screen its own, sent in place of your custom instructions.
    A new chat keeps it, as it keeps a model you picked for it, until its first message saves the
    chat, even if you look at other chats meanwhile. Chat info has it too.
  - It's saved on the chat (`systemPrompt`). Null follows your custom instructions, so changing
    them in Settings changes every chat that hasn't got its own; saving the dialog without
    changing them keeps it that way. An empty one sends no instructions at all.
  - "Use custom instructions" in the dialog goes back to following them.
  - Picked so saved prompts (4.1) and `/system` (4.2) have somewhere to put a prompt. Personas
    (6.2) build on it.
- **Saved prompts** (Settings → Saved prompts): things you ask often, each with a name, the text
  it sends, and optionally its own model, system prompt and files.
  - Running one (the `/` menu, or ⌘K) puts its text and files in the composer, ahead of anything
    you'd typed, and sends nothing: you can add to it first. Its model switches the chat to it,
    and its system prompt becomes the chat's own; left off, each keeps the chat's. A toast says
    when either changed, since the system prompt doesn't show anywhere, with Undo to put them
    back. A model that's no longer available is skipped, with a toast. They go on the chat you ran
    it in, even if you switch chats while its files load.
  - Their files reach the UI through the API (`prompts.files`), not `fetch` on
    `pockagent-attachment://`: the page's origin can't fetch from the scheme, only show images
    from it.
  - They're stored in `chats.sqlite` with the chats (`prompts` and `prompt_attachments`), not in
    `settings.json`: they're your content, can hold files, and should sync with chats later. Deleted
    ones are kept 30 days, like chats.
  - Their files are served like a message's (`pockagent-attachment://`), and checked the same way.
  - Each field saves when you leave it, as the rest of Settings does.
  - **Placeholders** (`shared/placeholders.ts`): `{{selection}}`, `{{clipboard}}` and `{{date}}`
    are filled in when it runs, in one pass, so text filled in is never read for placeholders.
    Spaces inside the braces are fine; anything else in braces (`{{language}}`) stays as typed.
    - `{{selection}}` is where ⌃⌥A puts the selected text, inside `<text>` tags as before, since
      the tags are what keep text that reads like instructions from being followed. In the
      window, what's already in the composer goes there instead, as you typed it, and the caret
      after it; with nothing there, the caret goes in the gap, to type or paste the text where
      the prompt wants it. Without `{{selection}}`, the prompt goes ahead of what's there.
    - ↑ in the composer leaves out what ⌃⌥A sent (`isSelectionMessage`). With the text anywhere
      in the message now, that's any message with a `<text>` block on lines of its own, so a
      pasted SVG with one is left out of ↑ too. It's rare and only costs a history entry; telling
      them apart exactly would mean marking ⌃⌥A's messages in the database.
    - `{{clipboard}}` is the clipboard's text, read only for a prompt that has it. A password
      manager's private copy isn't put in a message: it's left empty with a toast saying so.
    - `{{date}}` is today written out in your Mac's format ("Monday, 7 December 2026"), so a model
      that doesn't know the date can work from it.
    - In the window, `{{clipboard}}` and `{{date}}` are filled in as the text lands in the
      composer, so you see what will be sent and can change it.
    - The caret only moves if you're still on the chat you ran it in.
  - **A reply shape** (6.11, structured output, `shared/structured.ts`,
    [concepts/structured-output.md](concepts/structured-output.md)): a saved prompt can say what
    its reply must fit, as fields (name, type: text, number, yes or no, date or list of text, and
    what goes in it), which make a strict JSON Schema. "JSON Schema" shows it, and editing it
    makes your own, for shapes fields can't (a list of objects); "Use fields instead" goes back.
    - Running the prompt adds a "Reply as: Event ×" chip to the composer. It's for that message
      only: × sends it as an ordinary one, Regenerate and Edit ask for the same shape, and the
      next message is ordinary. It's saved with your message (`messages.format`). ⌃⌥A's saved
      prompts ask for it too.
    - The provider holds the model to the schema where it can. Claude Code, Apple Intelligence,
      and OpenRouter models whose list doesn't name `structured_outputs` are asked for it in the
      instructions instead (`structured.md`): a host that can't take a schema ignores it. Every
      reply is checked when it finishes, and saved with whether it fits.
    - A JSON Schema of your own that isn't strict (a field not required, or others allowed) goes
      to OpenAI and OpenRouter non-strict, since their strict mode refuses the whole request for
      it (`strictSchema`). The fields always make a strict one.
    - Continue on a cut-off structured reply carries on the JSON as text, without the schema, and
      the whole reply is checked when it ends.
    - A reply that fits is a card: each field's name over its value, lists as bullets, nested
      objects indented, filling in as it streams, with a JSON toggle. Copy and Paste back give
      the JSON, their plain-text versions (and ⇧ shortcuts) the card as text. One that doesn't
      fit shows as written under "This doesn't match Event."
    - In dev, Mock answers with an example that fits, and Mock Mini ignores the shape, to show
      a reply that doesn't.
    - **Any message can ask for a shape** (6.34), without running a prompt: `/shape`, Reply
      shape… in the composer's attach menu, or ⌘K, which all open one list of your saved
      prompts' shapes by name (no Settings section of their own). Picking adds the same chip and
      leaves your text alone; None takes it off. It's for that message only, as above. Your
      message shows "Reply as Event" under it, with its fields on hover. Two prompts with the
      same name list both, told apart by their fields.
- **The `/` menu.** Typing `/` at the start of a message opens a menu of built-ins and saved
  prompts, narrowed as you type (`/cod` finds "Code review"). ↑ and ↓ pick, ↩ or Tab runs it, Esc
  closes it and keeps what you typed. It's only for a `/` and one word, so a path or a URL in a
  message never opens it (`shared/slash-commands.ts`).
  - **Built-ins are the commands people type in Claude Code and Codex** (31 December 2026), under
    Chat, Model, Project and App: `/new [message]`, `/compact [what to keep]`, `/clear`, `/fork`,
    `/handoff`, `/rename <title>`, `/tag <tag>`, `/done`, `/bookmark`, `/remember <fact>`, `/copy`,
    `/export`, `/retry [model]`, `/stop`, `/resume [chat]`, `/temporary`; `/model [name]`,
    `/think <level>`, `/mode <ask|edits|plan|full>`, `/plan`, `/persona [name]`, `/shape`,
    `/system`, `/context`, `/usage`, `/tools`, `/mcp`, `/skills`, `/web`, `/memory`; `/diff`,
    `/undo`, `/project [name]`, `/switch [branch]`, `/pull`, `/worktrees`, `/open [app]`,
    `/file <name>`; `/help`, `/settings [words]`, `/theme`, `/inspector`, `/bug`,
    `/background <prompt>`. Aliases find them by Claude Code's and Codex's names (`/cost` is
    `/usage`), and a name typed in full comes first.
  - **Each runs the ⌘K command of its name,** whose `when` and `why` decide whether the menu lists
    it, so the two can't drift apart. `/mcp`, `/skills` and `/memory` open Settings there. Clear the
    composer, in ⌘K only, empties it, attachments too.
  - **What goes after it:** one that needs text (`<title>`) writes `/rename ` and waits; ↩ runs it
    rather than sending a message. One whose text is optional (`[name]`) runs when picked. With
    text, `/model sonnet`, `/think high`, `/mode plan` and `/persona` switch to the best match
    straight away; `/compact` adds the text to the summary's instructions; `/new` sends it in a new
    chat; `/background` starts it as a background task; `/resume`, `/project`, `/switch`, `/open`,
    `/file` and `/settings` open their list searched for it. Typed with nothing after it, each runs
    its ⌘K command, which asks. One that takes nothing (`/fork try Postgres`) doesn't run, and your
    text stays: a toast says to send it on its own (review of #635).
  - **Only what can run now is listed,** as in ⌘K. Typed in full when it can't (`/compact` during a
    reply), a built-in is never sent or queued as a message: a toast says why.
  - **Headings before you type,** with up to three you've used lately above them (Recent). A saved
    prompt, plugin command or Claude Code command of yours or the folder's with a built-in's name
    keeps its row, with the built-in below it. Typed in full, a plugin command or Claude Code
    command goes as typed, for them to run; a saved prompt runs only from the menu, so the built-in
    runs. Claude Code's own built-ins with a built-in's name or alias (`/cost`, `/status`) are left
    out: ours runs. Keyboard shortcuts… lists the / commands, and `/help` opens it there. Picked
    there with a message in the composer, one that takes text runs its ⌘K command, which asks,
    rather than replace your message.
  - **⌘K commands of their own** for what / needed: Clear the composer, Review changes and Undo
    changes (the newest Changed row's Review and Undo), Mode: Ask, Edits, Plan and Full access, and
    Next mode (⌥⇧⇥: ⇧⇥ in Claude Code, which moves focus backwards here).
  - ⌘K has the same prompts: "Run saved prompt…" lists them, and typing two letters of one's name
    finds it from the top level.
- **`/clear` starts over** (Liam, 31 December 2026, as in Claude Code and Codex; `/reset` is
  another name for it), as ⌘K's Start over in a new chat: a new chat with nothing in the context,
  in the same project, model, thinking level, mode and persona (the system prompt, web search,
  tool and MCP choices, tags, the memory switch and the choice of its own worktree too). A
  temporary chat's makes another temporary one.
  - **The old chat stays as it is** in the list, unless it's temporary, which goes when you leave
    it as any does. Start over's toast has Back, and so does ⌘[. Undo on a temporary one you left
    gives it back the worktree it handed over, while the new chat is temporary, still has it and
    isn't replying: going back to the old chat leaves the new one, which would take the work when
    it's deleted (`ChatService.restoreChat`).
  - **Saved once you send,** as ⌘N's new chat is, so leaving it straight away leaves no empty
    chat. Where a new chat's draft can't be the same (its own worktree, or none where the project
    gives one; memory off; tags), it's saved straight away instead (`ChatService.startOver`).
  - **A chat in its own worktree hands it to the new chat,** branch and all, so the work carries
    on with a fresh context. The old one works in the project's folder, its harness session
    dropped, as leaving the worktree does; turned back on, its own worktree is a new one, named
    `<id>-2` beside the one it handed over. Not while something works in the worktree: a reply
    (stop it or wait), its being made again, or a merge waiting on its branch (cancel it first),
    which the new chat couldn't see. One wanted but not made yet is wanted by the new chat too.
  - **The old chat's Changed rows** still point where its replies worked, the worktree now the new
    chat's: Undo there undoes in the new chat's files. Left so: they're the same files.
  - **Text after it isn't dropped** (Claude Code drops it, and the roadmap said we would): as with
    every command that takes nothing, it doesn't run and your text stays (review of #635).
- **`/btw <question>`, a side question** (Liam, 31 December 2026, as in Claude Code). The chat's
  model answers with the whole chat in view, and nothing is added to the chat. It runs mid-reply
  too, rather than waiting in the queue, as the typed check comes before queueing.
  - **The answer** streams into a card above the composer ("By the way"), with Copy, Add to chat
    (your question and the answer become two messages, once no reply is running) and × or Esc,
    which closes it before the composer's Esc does (an open menu still goes first) and stops an
    answer still coming. Esc only counts in the composer or with nothing focused. Another `/btw`
    replaces it. Nothing is saved; the inspector records the request (`btw`, Side question), and
    Usage counts it under Side questions.
  - **API models:** the request the chat's next reply would send, unsent (`callFor`), then the
    question as a user message; mid-reply, the request in flight (`RequestsInFlight`, in memory
    until the reply ends), cut back to before a tool call still waiting on its result. The same
    system prompt, tools, tool choice and thinking settings, so it isn't refused (Anthropic wants
    tools when the messages have tool calls) and reads the chat from the cache. A reply's set shape
    (structured output) is left out. The question says to answer without tools; a tool call ends
    the answer with a note.
  - **Claude Code and Codex in a folder:** a throwaway fork of the session they carry on:
    `forkSession` with `persistSession: false`, and Codex's `thread/fork`, ephemeral, read-only,
    asking nothing, trusted as the chat's replies are. Only reading tools run (`editsOnly` with no
    files). A session that missed a reply (another model's) isn't forked, nor one mid-reply, which
    may end on a call with no result yet; the chat's request goes instead. Add to chat isn't
    offered while the chat carries on a session: the session wouldn't have the two messages, so
    its next reply would start over.
  - **Past a spending limit** it doesn't start and a toast says so, rather than the composer's bar
    with Send anyway: a side question can wait for the limit.
- **`/code-review`, `/security-review` and `/init`** (Liam, 31 December 2026), done by whoever
  works in the chat, only in a project (`shared/review.ts`, `core/ai/review.ts`).
  - **Claude Code:** its own commands, sent as typed, one row each in the / menu (ours, whose
    title says what it does; the harness's row of the same name is hidden).
  - **Codex:** `/code-review` is its own review, `review/start` with `uncommittedChanges`, or
    `baseBranch` and the pull request's base (else the default branch) when everything's
    committed. Text after it goes as the next turn of the same reply once the review's done: a
    `custom` target would replace the changes. A review that fails ends the reply with its error,
    and the text doesn't go.
    `/security-review` and `/init` send pockagent's prompts, which say what to read.
  - **Other models:** pockagent reads the diff (uncommitted changes, or the branch since it left
    its pull request's base or the default branch, only the project's folder), attaches it as a
    chip (`changes.diff`, cut at 200,000 characters) and sends the prompt from `core/ai/prompts/`,
    with what you typed after it as "Also: …". `/init` isn't offered: only a harness writes files.
  - **Nothing to review** (no changes, no commits ahead of the base): nothing is sent, a toast says
    so. Checked before Claude Code's and Codex's too, so they don't spend a turn finding nothing.
  - **Picking one in the menu runs it** with what's in the composer as its text, as typing it and
    ↩ does. Picked in the keyboard shortcuts' list of / commands, a toast says to type it in the
    composer: only the composer sends a message.
  - **A branch's base is its pull request's,** asked of GitHub as the chip does
    (`pullRequestBase`, passed to Codex in `HarnessWork.reviewBase`), so a stacked branch's review
    covers only its own layer (final stack review).
- **Controls:** Stop (⌘.), Regenerate, Edit (any of your messages), Copy, Retry on errors, and
  Continue on a cut-off reply. Pin to chat, Remember… and Fork from here are under each message's ⋯.
- **No alternate reply branches** yet, though storage is ready for them.

### Errors and retries

- **Errors say what happened in one sentence, and offer the likeliest fix as a button** next to Retry:
  Open Settings for a rejected key, the provider's billing page when you're out of credit, New chat
  when a chat is too long for the model, and Switch model when the model is unavailable or overloaded.
  The button is saved with the failed reply. Rate limits and dropped connections only get Retry.
- **Continue finishes a cut-off reply in place.** It asks the model that wrote the reply to carry on
  (a hidden `continue.md` message after it) and adds the text to the same reply, rather than
  starting a new one, so Copy and Paste back get the whole thing. If Continue is stopped or fails,
  the reply keeps its text and anything new, stays cut off with Continue, and the error shows as a
  toast.
- **Failures that might clear up by themselves are retried for you,** before the error shows: a
  rate limit, an overloaded or broken server, or a dropped connection. Up to three retries, waiting
  1s, 2s then 4s, or as long as the provider's `retry-after` says. A wait over 30s shows the error
  instead. Only before any words arrive, so a reply is never repeated. The reply shows "Rate
  limited. Retrying in 4s" while it waits, and Stop works during the wait.
- **Claude Code's errors get the same retries and buttons as an API key's.** It has no HTTP
  status, but it names some problems (signed out, overloaded, server error, model not available),
  and the harness passes on that kind with Claude's own wording. Anything it doesn't name is sorted
  by its text, so a chat too long for the model still compacts and retries. Reaching your plan's
  usage limit isn't retried, since it lasts hours. Checked against the real CLI (6.14): it refuses
  a chat too long for its model before sending anything, in about a second ("Prompt is too long ·
  the request is ~389271 tokens (limit 200000) …"), and that reads as too long.
- **A reply that goes quiet is given up on, as a dropped connection, never sooner than a healthy
  reply could go quiet** (10WH, stream watchdog). Quiet means nothing at all arrived: no word, no
  keep-alive event, no SSE comment, no byte (concepts/streaming.md). Before, undici's 300 s
  timeouts were all that ended it, then with a confusing error. The limits (`silenceFor`):
  - **A short limit only where a keep-alive is documented and seen arriving in this SDK.** That's
    Anthropic's `ping`, once the model has begun writing: 120 s (`KEPT_ALIVE`), so a stream that
    stops mid-reply ends at 2 minutes. OpenAI's 30 s keepalive is only in a forum post,
    OpenRouter's docs say its comments come "occasionally", and Gemini and xAI document none, so
    they aren't counted on.
  - **"Begun" means the model's first text, reasoning or tool-input part, not the headers.** A 200
    (and Anthropic's `message_start`) can come before the request is queued or its prompt read;
    then nothing may come but pings, or nothing at all, until the model starts. Main finished a
    reply that sent headers, then 130 s of nothing, then its answer; an earlier version of this
    watchdog, starting the 120 s limit at the headers, cut it at 120 s and failed it after a retry.
    So the short limit waits for the model's own parts. Bytes still reset the timer in both
    phases.
  - **Everything else waits 290 s (`UNPROVEN`), just under undici's 300 s.** That covers every
    provider until its model begins writing (nobody documents how long a queue or a long prompt
    can take), and every gap for providers other than Anthropic. So nothing that works today is
    cut off; the silence ends 10 s sooner and says what happened.
  - **Retried only when two quiet tries still end sooner than undici did** (`SilenceError.retries`:
    2 × limit + 1 s < 300 s). That's only after a 120 s limit, and only once. Before the first
    word, a 290 s silence isn't retried: a retry would take the wait to nearly 10 minutes.
    The retry's limits are capped to what's left of 299 s from the first try's start
    (`retryLimits`): a model that began with something you can't see (tool input, a thinking
    signature) is cut at 120 s and retried, and the retry starts at the 290 s first limit, which
    alone would end a silent retry at 411 s. With less than a minute left, it isn't retried at all:
    the first try's error stands ("stopped sending for 2 minutes", text kept), rather than a
    retry that would give up on a healthy reply within seconds.
    The budget is a deadline for everything after the silence: a 503 or a 429's `retry-after`
    wait counts against it, each try gets what's left after its wait, and a wait that would leave
    under a minute fails at once with the error that asked for it. Retries with no silence
    involved are as before.
  - **The wait starts once the request is sent.** A big request (a PDF goes with every turn) can
    take minutes to upload on a slow connection. While the request's socket still has bytes to
    send, the timer looks again every second rather than firing. Node hands the system its last
    few MB before they've gone, so those count as waiting: at a slow uplink's 100 KB/s, a 4 MB
    send buffer is 40 s, well inside the 290 s first limit. (undici's own headers timeout is
    cruder: it starts when the body is handed to the socket, so an upload over 300 s can fail
    with "Headers Timeout Error", before this change as after. ROADMAP has it.)
  - **Bytes, not raw chunks.** Every provider fetches through Node's fetch, so undici's diagnostics
    see every byte, comments included. Asking the SDK for raw chunks as well cost about 3 µs per
    word, for nothing the bytes miss.
  - **Only providers on the internet** (`auth: 'api-key'`). A local app (Ollama, LM Studio) sends
    nothing while it loads a model or reads a long prompt, minutes on a slow Mac, and sits on this
    Mac or your network, where a connection rarely dies quietly. A harness (Claude Code, Codex)
    goes quiet while its tools run. The on-device model has no connection to lose.
  - **Tools run between model calls**, so a long tool, a card waiting for your answer or a picture
    being made never counts. A provider's own tools (its web search, code execution) run inside the
    call and keep it busy with their own events and pings.
  - Nobody has timed the real gaps on paid keys. Doing that is how the 290 s limits could come down
    (ROADMAP, Ongoing: performance).

### The composer

- **Drafts are kept per chat.** What you've typed and attached stays with that chat when you switch
  to another one or hide the window. They live in memory, so quitting the app clears them.
- **↑ recalls what you've sent,** like a shell. ↑ in an empty composer brings back your last
  message, from any chat, and each ↑ goes further back; ↓ comes forward, and past the newest
  leaves the composer empty. It goes back 100 messages, each once, and skips deleted chats and
  the messages acting on selected text wrote for you (`shared/message-history.ts`). It's browsing while the composer holds the message unchanged:
  type into it and ↑ moves the caret again. A recalled message with several lines moves the caret
  through its lines first.
- **Your messages render as Markdown,** like replies, in their bubble (code blocks with Copy,
  lists, tables, maths, links), but keep the line breaks you typed, which Markdown would join up.
  Text without Markdown looks as it did. ⌘F reads them as they render.
  - **No preview** (Liam, 28 Dec: "I hate the preview button… make it like Slack, so it's just
    seamless"). The eye by Send and ⌘⇧P showed the draft rendered in place of the text box (5.12);
    since the text box shows Markdown as you type, they went, with `hasMarkdown`. A ⌘⇧P you'd
    set is ignored, as any shortcut for a command that's gone is.
  - **Typing code** (`shared/composer-code.ts`): ↩ at the end of an opening ` ``` ` (with
    a language or not) adds the closing fence, with the cursor between; ↩ inside a code block adds
    a line rather than sending; Tab and ⇧Tab indent and outdent by two spaces, the line or every
    selected line. Elsewhere ↩ sends and Tab moves on as before. Each is made as typing, so ⌘Z
    takes it back. ⌥↩ (or Send) still sends from inside a code block, say one pasted without its
    closing fence. ↩ on an empty last line of a block leaves it (Liam, 28 Dec: "I can't do a new
    line without the code block"), as in Slack and Notion: that line goes, the closing fence is
    added if there isn't one, and the cursor starts a line after it.
  - **Smart lists** (Liam, 28 Dec, same file): ↩ on a `-`, `*`, `+` or `1.` item starts the next
    one, numbered on, with an empty `[ ]` after a task, carrying what was after the cursor. ↩ on
    an empty item moves a nested one out to the item it's in, or ends the list, so a second ↩
    sends, as in Slack and Notes. Before the marker, ↩ adds a line above. Tab nests the selected
    items under the text of the item above (three spaces under `1. `, four under `10. `, two under
    `- `), which Markdown needs to nest them, and ⇧Tab brings them out to the level of the item
    they're in; a nested numbered item starts at 1. ⇧↩ is still a plain line break.
- **The text box is a CodeMirror editor** (Liam, 28 Dec; `ComposerEditor.tsx`), not a
  `<textarea>`, so Markdown can show as you type it: a textarea has one font, so it can't draw a
  code block in monospace or bold in bold. Liam chose it over drawing a coloured copy of the text
  over the textarea (as the `@` links were), which could only tint, and over a rich-text editor
  (Lexical, TipTap) that hides the Markdown and turns it back on sending, where what you see and
  what's sent can part. The text is still the draft's Markdown, exactly as typed.
  - **It stands in for the textarea:** `ComposerInput` (`lib/store.ts`) is what the app used of
    it (the text, the selection, focus, typing over the selection), so ↑ history, the `@` and `/`
    menus, pasting a chat's link, dictation and saved prompts work as before. A change the app
    makes to the draft goes into the editor as the smallest edit, and a caret where text went in
    ends up after it, as a textarea's did.
  - **A change the app makes is one ⌘Z** (review, 28 Dec): a recalled message, a pick from the
    `@` or `/` menu, a pasted chat link. Left out of undo, as a first build did, the steps before
    it were carried across it, and ⌘Z put old text back in among the new. Dictation's words come
    in many changes as you speak: they stay out of undo, and the last is one ⌘Z back to what was
    there before you spoke (`undoNextChange` in `lib/store.ts`). The composer's own ↩ and Tab
    edits are a ⌘Z each, not one with what you type straight after. Undo starts afresh in another
    chat and whenever the app empties the composer (a message sent, ↓ past your last message, Esc
    on dictation into an empty box), so ⌘Z never brings back another chat's text or a sent one.
  - **The composer's keys come first** (`Prec.highest`), then the editor's own: moving,
    selecting, deleting, ⌘A, ⌘Z. Not ⌘↩, ⌘[ or the editor's other defaults, which are the app's
    shortcuts. Spelling, autocorrect and text replacements are on, as in the textarea.
  - **`@` links are decorations:** the icon replaces the `@`, the name is in the link colour, and
    ⌘ over one underlines it. The text is still `@name`.
  - **Markdown shows as you type it** (`composer-markdown.ts`, parsed as GitHub Markdown, as the
    sent message renders): code blocks in monospace on the code colour, rounded at their first
    and last line; inline code in a pill; bold, italics, strikethrough, headings (1.3, 1.15 and
    1.05 times the size), links in the link colour, quotes with a bar.
  - **The marks hide until you edit them** (Liam, 28 Dec: "why do I still see the ```?"), as in
    Obsidian: ` `` `, `**`, `~~`, a link's brackets and URL show, faded, only while the cursor is
    in what they mark; a fence, `#` or `>` only while it's on that line. An unfocused composer shows
    none. A fence you're still typing, with no line after it yet, is plain text: the block starts
    when ↩ or ⇧↩ gives it one (Liam, 28 Dec: "why do I still see ``` the first time I type?").
    A hidden fence's line is a thin edge of the block, with its language as a small label, or
    only padding with none (Liam: "why is there a blank line at top?"). ↓ on a block's last line
    leaves it, onto the line after (added if there's none, closing the block if it's open), and ↑
    on its first line goes above it (Liam: "shouldn't arrow down take you to the next line with no
    code box?"); into a block, even from the one just before, ↑ and ↓ go straight to its code,
    past the hidden fences; ⌫ (⌥⌫ and ⌘⌫ too) at the start of the block's first line goes up to
    the fence, which shows it, rather than joining the code onto a line you can't see (an empty
    block goes, fences and all). A `---` rule is drawn as a line, and a heading underlined with
    `===` or `---` is a heading. A list's `-`, `*` or `+` is drawn as a bullet, as Slack does;
    numbers show as typed. A bare web address is in the link colour. An `@` mention's name is left as written, so a file called
    `__init__.py` doesn't turn bold. Elsewhere it's styled as the sent message will render, so
    `src/__init__.py` in plain text shows "init" bold, as it will once sent. The text is
    unchanged, and what's sent. A first build faded the marks instead, which Liam found still in
    the way. No spelling or autocorrect in code. Only the Markdown language, not `markdown()`,
    which adds HTML, CSS and JavaScript (233 KB) and its own list keys. VoiceOver hears only
    what's drawn, so a link's hidden URL is heard only with the cursor in the link (ROADMAP).
  - **What it costs:** the window's script grew 268 KB (86 KB compressed), and the composer is on
    screen 5–10 ms later at launch (511–514 → 514–519 ms medians, 3 rounds taking turns,
    `scripts/screenshots/launch.mjs`). The Markdown styling added 40 KB more; with it, 495–505 →
    504–511 ms.
- **How the box looks** (Liam, 28 Dec: "10/10 for cleanness"): a quiet edge (the text colour at
  12%, 22% while you type in it) and a soft shadow, rather than a form field's outline, which
  focused was near white in dark. Increase Contrast keeps the strong outline. Its corners follow
  the round Send button 8 px in: the theme's radius plus 12 px (`.composer-box` in `styles.css`).
  Every control along the bottom is 28 px high and round, every icon 16 px and the same grey
  (`composer-toolbar.ts`); one that's on, or a mode you picked, is a soft filled pill rather than
  a brighter icon. The text has 16 px beside it and 14 px above.
- **Queue a message while a reply streams.** ↩ during a reply (or a Compact) queues the message,
  shown as a "Queued" chip above the composer, and it sends when the reply finishes. A second one
  joins the first, a blank line apart, so the model gets one message. Click the chip to edit it
  instead. If the reply is stopped or fails, the message goes back to the composer rather than
  sending, since you may want to change it, and a toast says so, naming the chat if it's not the
  one on screen (`shared/message-queue.ts`). Deleting the chat puts it
  back in the chat's draft, so Undo brings it back too. The queue lives in the UI's memory, like
  drafts.

### Organising chats

- **Done (was Archive):** a chat's menu in the sidebar, the header and ⌘K can mark it done, which
  moves it out of the list without deleting it, with Undo. Mark not done has Undo too. Done chats
  fold away under "Done" at the bottom of the sidebar, stay in search, and are never purged.
  Sending a message in one brings it back to the list. Opening Done scrolls the list to it, so
  its chats come into view.
  - **Done stays in view** (Liam, 27 Dec): held at the bottom of the list while you scroll, and at
    the bottom of the sidebar when there are only a few chats. Open and held there, with its chats
    out of sight below, clicking it goes down to them rather than closing it. The window is
    see-through, so the rows are cut off at Done's top edge, not hidden behind a colour.
  - **Why "Done", not "Archived"** (Liam, 18 Dec): "Archived" felt like the chats were lost, and he
    wants people to come back and search them. "Done" reads like finished tasks in Reminders: put
    away, and easy to reopen. The marks are a check (Mark done) and an empty circle (Mark not
    done). ⌘K still finds the commands by "archive" and "unarchive". In the code it's still
    `archive`, `archivedAt` and `archive-chat`, so stored chats, settings and shortcuts carry on.
- **Move old chats to Done** (11.13, Settings → Chat; was Archive chats; Liam's choices, all as
  recommended): Never (the default), or after 1, 3 or 7 days without a message. It was 7, 30 or
  90 days until Liam asked for "much shorter" (19 Dec); anyone on 30 or 90 went back to Never.
  - **It runs while the window shows,** so the toast is in front of you: "Moved 12 chats with no
    message for 3 days to Done.", with Undo. pockagent sits hidden most of the time, and a toast
    shown to a hidden window would time out unseen. It looks when the window opens, and every 10
    minutes while it stays showing (Go behind, Stay on top), but only acts once an eighth of the
    time set has passed since it last did (3 hours on 1 day, at most once a day): so a chat goes
    at most an eighth late, and a run of chats doesn't toast one at a time.
  - **In the window, not main's purge:** drafts and queued messages live only in the window's
    memory, so it's the one that knows which chats to leave: bookmarked ones, the chat on screen,
    and any with a draft, a queued message or a reply running (`shared/auto-archive.ts`).
    Temporary chats are in no list. It waits for the chats to load, so a window shown at launch
    doesn't count as the day's run.
  - **A new time applies at once, without asking:** archiving can be undone and archived chats
    stay in search, unlike Keep chats' erasing, which asks first. ⌘K's setting entry flips it the
    same way.
  - **All at once:** `chats.setArchived(ids, archived)` archives them in one write, and Undo brings
    them all back.
  - **A chat that comes back gets a full period** (Review 1): unarchiving it, or Undo on the
    toast, notes when (`chats.unarchived_at`), and the time counts from then if that's later than
    its last message. Without that, a chat you'd just brought back was archived again the next
    day, with the same toast.
- **Snooze** (1 Jan 2027, Liam: "a Snoozed accordion", "automatically moved to top when back",
  "set times, or custom", unsnooze from Snoozed, a notification, and the times in Settings).
  - **Snoozed sits at the end of the list, above Done, not held at the bottom with it.** Done is
    held there by a sticky box the rows are cut off at; two headers in it put one section's chats
    under the other's header. In the flow, Snoozed reads as the list's last section and opens
    where it is.
  - **Main wakes them, not the window** (`core/chats/snoozes.ts`), unlike Move old chats to Done:
    a snooze is a reminder, so it has to come back, and notify, with the window hidden. One
    timer for the next chat due, never longer than an hour, and a look when the Mac wakes.
  - **Back at the top** by `unsnoozed_at` counting as its newest activity (`last_active_at`), so
    every list that sorts by that agrees, its time says "now", and Move old chats to Done counts
    from then. Undo of a snooze clears it without that, so the chat goes back where it was.
  - **A tool starting to wait for your answer brings it back early,** without the snooze
    notification (the card's own says it). Only as the wait starts: a chat you snooze while a card
    waits stays snoozed. A failed reply doesn't bring it back: it can wait.
  - **Keep chats never erases a snoozed chat** while it waits, as with a bookmarked one: you've
    said you'll come back to it. Sending a message in it
    unsnoozes it, as it does a done chat; pockagent's own (Carry on when done) doesn't.
  - **Times are words** ("in 3 hours", "today 18:00", "saturday 9:00", `shared/snooze.ts`), the
    same words Pick a time… reads, so Settings needs no pickers and a time like "This evening"
    is left out once it's gone for the day. Two at the same moment (tomorrow morning and this
    weekend, on a Friday) show once.
  - **A time must be at least a minute ahead** and at most ten years in the parser (`snoozeable`),
    so a choice isn't gone before you pick it. Main checks it's a real time still ahead, within ten
    years: a choice picked a moment after the menu worked it out is fine. The window says a gone
    time before the chat leaves the list, and toasts only once it's snoozed.
  - **"This weekend"** is Saturday at 9:00 during the week; on a Saturday, today at 9:00 if that's
    ahead, else Sunday's; on a Sunday, today's, or not offered once it's gone. Never next weekend.
  - **A bookmarked chat stays in Bookmarks while snoozed**, on its ⌘ number, so the others' numbers
    don't move; it's only out of the chat list.
  - **A temporary chat can't be snoozed:** it's in no list, and gone once you leave it. Snoozing a
    done chat takes it out of Done. Marking a snoozed chat done moves it to Done and keeps its time
    hidden, so Undo (or Not done) snoozes it again, unless its time passed meanwhile.
  - **The notification** shows unless you're in pockagent (the window showing with the keyboard),
    since a reminder you don't see is no reminder; other notifications show only while hidden.
- **Bookmarked chats** (27 Dec 2026, Liam's choices, all as recommended; until then pinned chats,
  11.1): a chat you mark to find again, the same mark as a message's or an image's bookmark.
  - **Why not Pinned any more** (Liam): a Pinned section at the top of the sidebar grew hard to
    manage as more chats were pinned, and "pin" meant three things (a chat, a note sent with every
    message, the window). Bookmarks already marked messages and images, so chats joined them and
    "pin" kept the other two. "Bookmark" everywhere, not "pin" for chats and "bookmark" for
    messages, which would have kept the confusion.
  - **The sidebar is one list.** A bookmarked chat stays where it falls by date, with a filled
    bookmark before its time; done ones keep their bookmark without showing it. The Pinned
    section, its drag in and out (12.14) and Move up and Move down went (Liam: remove it
    completely), so ⌥⌘↑ and ⌥⌘↓ and ⌃Tab's "rest of the sidebar" go newest first.
  - **⌘B opens Bookmarks…** (⌘K's page, as before): the chats first, in the order you put them,
    then messages and images, newest first, one list rather than tabs. Typing searches both. ⌘⌫
    or a row's × takes a bookmark off, with Undo; ⌥↑ and ⌥↓, or dragging a row, move a chat while
    nothing's typed (a search's order isn't yours). The footer says so. It lists every bookmarked
    chat, not only the sidebar's project or folder, so its numbers match ⌘1 to ⌘9.
  - **⌘1 to ⌘9 open the first nine bookmarked chats,** each row showing its key. With fewer, the
    rest do nothing: filling them with the newest chats would make ⌘4 mean a different chat as you
    chat. Settings calls them "Go to bookmarked chat 1–9".
  - **In the order you bookmark them,** each new one at the end, and they stay put however you
    chat. The order is a number on the chat (`chats.pinned`, lowest first; the column, the API's
    `pin`, `unpin` and `orderPinned`, and exports kept their names, so nothing moved in the
    database). A reorder moves only the chats it's given, among the places they hold, so
    bookmarked chats it can't see (done, deleted for Undo) keep theirs (Review 1 of Phase 11).
  - **Bookmark and Remove bookmark** are in a sidebar row's ⋯ and right-click menus, the bar for
    several chats (Remove bookmarks), ⌘K ("Bookmark chat", "Remove chat’s bookmark", with "pin
    chat", "star" and "favourite" as aliases) and a chat result's action panel, each with Undo;
    undoing Remove puts the chat back where it was. The toast says where to find it (⌘B).
  - **Rows carry a bookmark** in the sidebar, ⌘K's chat lists and search results. "Open chat…"
    and the menu bar's Recent Chats list bookmarked chats first, the menu under a Bookmarks
    heading with their 1–9.
  - **A done chat keeps its bookmark** without showing it: it isn't in Bookmarks or on ⌘1 to ⌘9,
    and comes back to them when it's not done. Bookmark isn't offered on a done chat; Remove is.
    A temporary chat can't be bookmarked, as no list shows it.
  - **Keep chats never erases a bookmarked chat** (Liam's choice in 11.1), and Move old chats to
    Done skips it: bookmarking means you want it. The purge skips it, "Erase 42 chats?" doesn't
    count it, and the settings' notes say so. A bookmarked chat you delete still goes, as any
    deleted chat does.
- **Several chats at once** (11.8, Liam's choices, all as recommended, `shared/chat-selection.ts`):
  - **Picked in the sidebar, as in Finder:** ⌘-click adds a chat or takes it out (the first adds
    the chat on screen too, which is already marked), ⇧-click picks the run from the last ⌘-click,
    ⌘A every chat the sidebar shows (within its search or filter), and Esc or a plain click lets
    go. Not in ⌘K's Open chat…: picking several in a search list is awkward. So it's the expanded
    window's, which has the sidebar. A new search or filter starts again.
  - **A bar under the list** says how many, with Select all, and acts on them: Archive or
    Unarchive, Bookmark or Remove bookmarks (in the order shown; done chats aren't bookmarked, as
    from a row),
    Tags… (⌘K's Tag chat… for all of them: a tag some have shows a dash, and picking it gives it
    to the rest), Export… and Delete. Each has one Undo. ⌘⌫ deletes them while the list has the
    keyboard (after a ⌘- or ⇧-click), as Finder does; Delete chat itself still has no keys.
  - **Export…** makes Markdown files, one per chat in a folder you choose ("Tax.md", "Tax 2.md"),
    to read or keep in Obsidian, or a pockagent export (11.4) of just those chats, without your
    setup, to import elsewhere.
  - **Delete all chats** is in Settings → Data: it asks once ("Delete all 412 chats?", done and
    bookmarked ones too), then deletes them as one chat is deleted, with Undo, and the purge erases
    them later. Prompts, personas, projects and memory stay. Settings stays open.
  - **What's picked goes with the list:** leaving it (Settings, the small window) lets go, as a
    new search does, so ⌘K's Tag chat… and Esc never act on chats you can't see (end-of-phase
    review).
- **Tags** (11.2, Liam's choices, all as recommended): names you give a chat by hand ("tax",
  "travel"), several to a chat, for grouping chats that have no folder.
  - **Tags, not hand-filed folders or nothing.** "Folder" already means a chat's working folder
    (8.1), and projects (8.6) group the chats of a folder, so a second kind of folder would make
    the word mean two things. Most chats that aren't about code have no folder, and pins and
    search alone don't group them.
  - **Tagging:** ⌘K's "Tag chat…" (it says "Tags: #tax #travel" once there are some) opens a page
    of your tags, the chat's own first and ticked. Picking one adds it or takes it off and ⌘K stays
    open for the next; a name that isn't a tag yet is offered as "New tag “…”". The same page opens
    from "Tags…" in a sidebar row's ⋯ menu and a chat result's action panel. No default shortcut,
    like Pin. A temporary chat can't be tagged, as no list shows it.
  - **A tag is just its name** on the chats (`chats.tags`, a JSON list, `shared/tags.ts`): it
    exists while a chat has it. Names are case-insensitive ("Tax" is "tax", spelled as you first
    wrote it), lose a leading `#`, and stop at 40 characters.
  - **Rows show them** small and grey after the title, where the project name goes ("#tax"), in
    the sidebar and ⌘K's chat lists, apart from the tag the list is filtered to. Since Liam's list
    the sidebar shows the first as a pill in its colour (see "A livelier sidebar").
  - **The sidebar's filter** (8.7) lists your tags after projects and folders, each with its count,
    and shows one thing at a time. ⌥⌘↑ and ⌥⌘↓ follow it as they do a folder.
    Open chat… and the sidebar's search find chats by a tag's name too, with or without the `#`.
  - **Settings → Tags** lists each with its count, to rename (into another tag merges them, and a
    sidebar showing it follows) or delete, with Undo. Renaming and deleting reach deleted chats
    too, so Undo of a delete doesn't bring an old name back.
  - **Not sent to the model:** a tag is for you, like the chat's title.
- **Search filters** (11.3, `shared/search-filters.ts`; Liam's choices, all as recommended): words
  in a search that narrow it instead of being searched for, as in Gmail or Slack, in the sidebar's
  search and Open chat….
  - **The words:** `model:opus`, `has:image` (or `attachment`, `pdf`, `file`, `link`, `folder`),
    `after:`, `before:` and `on:` with a date (`2026-11-03`, a month `2026-11`, a year) or a word
    (`today`, `yesterday`, `last week`, `last month`, quoted or not), and `#tax` for a tag (11.2),
    in quotes when it's more than a word (`#"travel plans"`, as the menu types it).
    Each narrows the search further; with nothing else typed they list the chats that pass,
    newest first. A word that isn't a filter (`has:nothing`, `after:soon`) is searched for as text.
  - **What they match:** `model:` is any reply in the chat by a model whose ID or provider has that
    word ("opus", "gpt-5", "openai"), from each reply's own model, so a chat that moved from Opus
    to GPT matches both. `has:` is an attachment of that kind in any message: `file` is text,
    documents and audio; `link` a web page; linked chats, skills and the app chip aren't
    attachments here. Dates go by the chat's last message, on this Mac's clock: `after:` is from
    the start of that day, month or year, `before:` up to it, `on:` within it; `last week` and
    `last month` are the 7 and 30 days up to and including today, as the menu's "Last 7 days".
  - **In SQL:** the store applies them to each of its queries (titles, messages), so a query's
    limit counts only chats that pass. A tag matches whatever its case beyond ASCII too, where
    SQL's `lower()` stops (`same_tag`, from `shared/tags.ts`). The sidebar's tag (and ⌘K's Chats
    in…) goes to the store as one more `#tag`, so the limits count only its chats; a project or
    folder is still checked in the window, after them. Chats found by their folder or tag name
    (8.7) come after only when the window can check the filters itself (tags and dates), not with
    `model:` or `has:`.
  - **Shown as chips** under the sidebar's search, each with × to take it out, and a funnel button
    in the search box lists them (attachments, Today/Last 7 days/Last 30 days, the models your
    chats use, your tags): picking one types it in, so the search reads the same either way.
    ⌘K's Open chat… suggests how to finish one you're typing (`has:p` → `has:pdf`, `model:` → your
    models, `#` → your tags), and its heading names the filters ("Matching chats · Model: opus").
  - **Search lists active chats first,** then archived ones, each by how well they match (title
    matches first), in the sidebar and ⌘K, with an Archived icon on those rows. Archived chats
    are put last inside each query too, before its limit (20 title matches, 50 message matches),
    so a pile of old archived matches can't push the chat you use out of the results.

### Staying fast

- **Long chats stay fast.** Only the messages on screen, and three either side, are on the page
  (`MessageList`, with `@tanstack/react-virtual`). The rest are placeholders of their measured
  height, or a guess from their length until they've been shown. In a chat of 1,000 messages,
  opening it went from 2.1 s to 0.13 s, the page from 44,000 elements to under 300, and a reply
  streaming into it from keeping the window busy all the time to about 30%.
  - **The whole chat is still loaded,** only not drawn: fetching 1,000 messages takes about 15 ms,
    and Copy chat, ⌥↑, ↑ history and ⌘F all need every message. Loading older messages as you
    scroll waits until a fetch is slow.
  - **The selected message, your last message and ⌘F's current match stay on the page** wherever
    you scroll, so the keyboard, an edit in progress and the highlight don't vanish with them.
  - **Scrolling up holds still:** a message measured as it comes into view above the screen moves
    the scroll position by the difference, so what you're reading doesn't jump.
  - **What you open in a message stays open** when it's scrolled away and back: a thought, a
    tool call, a summary. The store keeps which ones (`openFolds`, `shared/open-folds.ts`), by
    message, for every chat until you quit, rather than dropping them with a chat's messages: it's
    a few bytes each. Mermaid's source toggle and HTML preview will keep theirs there too. A
    regenerated reply is a new message, so it starts folded.
  - Selecting text with the mouse only reaches the messages on the page; Copy chat takes all of it.
  - **The UI keeps the messages of six chats in memory:** the open one and the five you opened
    before it (`chatsToKeep` in `shared/recent-chats.ts`), plus any that are replying, have a
    message queued or are in the answer view. Others are dropped when you open a chat and fetched
    again when you go back. Until then nothing shows, rather than the new-chat greeting.
- **Streaming stays cheap as a reply grows.** A reply is rendered block by block (paragraphs,
  headings, lists, code, tables: `MarkdownBlocks` in `shared/markdown-blocks.ts`). As it streams,
  finished blocks render once and only the last one is parsed again, from where it starts. Before,
  every few words re-parsed and re-rendered the whole reply, so by the end of a long one the window
  was busy 99% of the time.
  - **A block is finished once the next one starts on a line that has ended.** Markdown never
    reopens a closed block, but a half-written line can mislead: a lone `#` is an empty heading
    until the next character makes it `#hashtag`, part of the paragraph above. A test streams a
    sample a character at a time and checks the blocks against parsing it whole.
  - **A reply with a link definition (`[name]: url`) or a footnote renders whole,** as before:
    those reach across blocks. `crossesBlocks` errs towards yes, which only costs speed.
  - **A finished code block gets its language guessed and its Paste button straight away;** only
    the block still streaming waits for the end.
  - **A long code block streams in a run of lines at a time.** A code block is one block however
    long it gets, so a 500-line file was parsed and highlighted whole every frame. While one is
    open, the UI reads its fence itself (`fencedCode` in `shared/streaming-code.ts`; the splitter
    skips parsing it too, since nothing can start until it closes), cuts the code into runs of
    20 to 100 lines (`codeChunks`), and highlights each run once (`StreamingCode` in
    `Markdown.tsx`), so only the last run is redone. Once its closing fence is in, it renders
    whole, with its language guessed, as any finished block. Only a code block of its own: one in
    a list item or a quote still renders whole each frame, as before; long ones are rare there. A
    ` ```math ` block isn't code but display maths, so it renders as maths while it streams
    (`streamingCode`).
    - **Runs end before a line at the margin after a blank line,** usually where a function or
      class starts, so a comment or string rarely carries over from one run to the next. When one
      does, the next run is coloured wrongly until the block finishes.
    - **Each line of code is its own block** (`display: block`), so a line streaming in only lays
      out itself, not every line above it. It looks and copies the same.
    - Mock's `code` reply (a 500-line file) is for measuring this. Over its 3,438 updates the
      window's main thread worked 5.9 s instead of 17.2 s (script 2.7 s instead of 12.4 s, layout
      0.5 s instead of 1.7 s), and was busy 22% of the time instead of 67%, at 120 frames a
      second instead of 97. `huge` is unchanged.
  - **Streamed updates are applied once a frame** (`Batcher` in `shared/batcher.ts`, with
    `requestAnimationFrame`), in one store update, so React renders once for all the words that
    arrived since the last frame. Any other event (a reply's final version, statuses) applies
    what's waiting first, so nothing arrives out of order. Batching in main instead would save IPC
    messages too, but main doesn't know when the window draws.
  - **New messages ease in** (150 ms, a fade and a 6 px rise; off with Reduce Motion). Messages
    already there when a chat opens don't. The list follows streamed text without jumping, and
    stays put when you've scrolled up to read. Since Review 2 it goes down only when there's more
    to show or you've just come back, and any scroll up by wheel or trackpad stops following:
    going down on every render undid each small step up, so a gentle trackpad couldn't leave the
    bottom of a chat (Liam found it with a thought open).
  - Mock's `huge` reply (the long one ten times over, fast) is for measuring this. On a MacBook,
    over its 2,330 updates, the window's main thread worked 4.1 s instead of 10.0 s, and was busy
    about 31% of the time at the end instead of 99%. Splitting did most of it (4.8 s on its own);
    batching on its own took it to 7.5 s.
- **A change in one corner restyles only that corner** (the performance review, 17 December
  2026). Two rules made Chromium restyle every element in the window, so the cost of a keystroke
  or a streamed word grew with the sidebar. Measured in the built app on a scratch copy of 501
  chats (13,400 elements with the sidebar open), using Chromium's style invalidation tracking:
  - **The title bar's rule for open menus** (`body:has([role='menu'], [role='dialog'])
.drag-region`) asked about the whole page, so Chromium checked it again after any change
    anywhere and restyled everything under `body`. Radix puts menus, popovers and dialogs straight
    under `body` (a menu or popover in its positioning wrapper), so the rule now only looks there
    (`body:has(> [role='dialog'], > [data-radix-popper-content-wrapper] > …)`). A click on the bar
    still closes a menu or a dialog.
  - **The composer's place for toasts** (`--composer-height`, `--composer-middle`) was set on the
    page's root, and a variable there is inherited by every element. It's set on a box around the
    toasts now (`#toasts`, `display: contents`), the only place that reads it. Toasts still sit
    16 px above the composer and, in the expanded window, centred on it.
  - **Before and after,** expanded window: a key typed in the composer 33.8 → 2.5 ms (style work
    2.2 s → 3 ms for 80 keys), Mock's `huge` reply busy 76% → 45% of the time (style 5.5 s →
    0.3 s), switching chats about 170 → 70 ms, opening a 400-message chat 304 → 134 ms, five new
    lines in the composer 646 → 10 ms of style work. The small window: a key 5.1 → 1.3 ms, `huge`
    busy 32% → 29%.
  - **A sidebar row's open menu** (the 10x hunt, 25 December 2026). Each row hid its time and
    showed Mark done and ⋯ while ⋯'s menu was open with `group-has-[[data-state=open]]`, a
    `:has()` on every row. Radix sets `data-state` on tooltips, menus, ⌘K's dialog and more, so
    anything that opened or closed anywhere made Chromium check all the rows again and restyle
    them. The row now carries `data-options-open`, set from the state it already keeps for the
    menu, and the same classes read that (`group-data-options-open:`). Measured on a scratch copy
    of 3,000 chats in the expanded window (five runs each, before and after interleaved): a key
    typed in ⌘K 583 → 158 ms (style work 225 → 3.4 ms a key), a tooltip showing 225 → 4 ms of
    style work, ⌘K opening 605 → 494 ms. `css-rules.test.ts` keeps `group-has-[[data-state` out.
  - **Dates from kept formatters** (the 10x hunt, 25 December 2026). The sidebar's date headings
    ("October") and each row's time for VoiceOver ("Mar 4") called `toLocaleDateString`, which
    makes a new `Intl.DateTimeFormat` every time, about 20 µs: 130 ms each time a list of 3,000
    chats drew. `dateFormat` in `shared/format.ts` keeps one per locale and options; a formatter
    keeps the time zone it was made in, so they're made again when the Mac's zone changes (looked
    at once a minute). The text is the same (tests across locales, zones, midnights, week, month
    and year boundaries and clock changes). On 3,000 chats in the expanded window (five runs each,
    interleaved): the sidebar redrawing after a rename 483 → 337 ms of script, switching chats 613
    → 449 ms.
  - **A row's menus are made when first opened** (the 10x hunt, 25 December 2026). Each row had
    a ⋯ dropdown and a right-click menu, and a Radix menu listens to every key typed on the page
    from when it's made, open or not (to know whether you're using the keyboard), adding two
    listeners more each time: 6,007 keydown listeners on `document` with 3,000 chats, and 12,000
    `addEventListener` calls per key typed anywhere. Now ⋯ is a plain button until its first
    press, Return, Space or ↓, and right-click goes to a hidden trigger made beside the row. The
    event that asked is handed to the new menu's trigger once it's there (`useLazyMenu` in
    Sidebar.tsx), so the first press opens it as before: under ⋯ or at the pointer, from the
    keyboard on its first item, with focus back on ⋯ after. On 3,000 chats in the expanded window
    (five runs each, interleaved): 6,007 → 7 listeners, a key in the composer 114 → 31 ms (script
    95 → 13 ms a key), ⌘K opening 621 → 410 ms, a key in ⌘K 177 → 92 ms.
  - **A sidebar that draws only what's on screen** (the 10x hunt, 25 December 2026). Every chat
    had its row on the page (51,000 elements with 3,000 chats), each row read 14 things from the
    store, and every store update ran them all. The list now draws the rows near the screen
    (`@tanstack/react-virtual`, as `MessageList` does), ten more past each edge so Tab and
    VoiceOver find the next one. What it draws (`lib/sidebar-entries.ts`): Pinned as one block, so
    dragging into, out of and within it works as before, each chat under its date heading, Done
    and its chats, or a search's results. Always drawn wherever they are: the open chat (so it
    scrolls into view), ↑ and ↓'s row in the ⌘\ list, the row being dragged, and the row with the
    keyboard, so a rename box stays while you scroll away. Rows draw again only when what they
    show changed: `loadChats` keeps a chat's object while it's the same (`keepUnchanged`), a row
    is `memo`ed, reads its own status, selection and whether it's open in one subscription, and
    gets what every row shares (the models, density, filter) from the list. Two things learned
    on the way: the row with the keyboard is a ref, not state, because drawing the list again as
    a press focuses a row moved rows between mousedown and right-click, and Chromium sent the
    right-click to the list; and a row that changes size is placed again before it's painted:
    one that gains a date heading as the list draws, one whose activity line comes as a reply
    starts as it changes (a MutationObserver), and anything else (a ResizeObserver), or it
    covered the row below for a frame. The rows no longer slide as they reorder (12.14 below).
    Chromium keeps your place when rows come above
    what you're looking at (scroll anchoring), but not for rows placed by `top`, so the list
    does it: it keeps the row at the top of the view (measured from the list's own top, not the
    page's), its neighbours and how far past it you are. After a new chat, a chat a reply moves
    to the top or one marked done, it scrolls so that row is where it was, or, when that row is
    the one that moved (both its neighbours changed), so the row after it comes to the top of
    the view, not the date heading it may have taken over (`heldEntry`). A row moving up from above the view leaves the view still (0 px; main moved
    17 to 81 px); one moving up from inside it closes the gap it leaves. Not within 8 px of
    the top, where a new chat should show, nor across a search or filter. As only the rows near
    the screen are on the page, the chats are a `list` whose items say their place
    (`aria-posinset`, `aria-setsize`), so VoiceOver reads "3 of 3,000" rather than counting
    what's drawn. A list holds only items, so a date heading is inside the item of the first row
    under it (read before it), Pinned's title and its drop line inside the first and last pinned
    rows' items, and Done is an item of its own, not counted among the chats.
    On 3,000 chats in the expanded window (five runs each, interleaved): opening the expanded
    window 812 → 169 ms, the sidebar after a rename 138 → 4 ms of script, switching chats 251 →
    62 ms, a key in the sidebar's search 151 → 17 ms, Mock's `huge` reply 64 → 120 frames a
    second with long tasks 665 → 0 ms and its first words 232 → 146 ms, the window's JS heap 164 →
    12 MB, and 51,136 → 663 elements.
  - **Rule for new CSS** (ARCHITECTURE.md): no `:has()` on `body` or a container high up with a
    descendant after it, nor on something every row of a list repeats, and no variable that
    changes often on the root.
  - **Looked at and left:** the window keeps its page loaded while hidden, so the hotkey only
    shows it; nothing heavy runs as it opens. A warm launch takes about 600 ms to a composer
    (Electron itself about 190 ms). The UI's bundle isn't minified (4.3 MB), which costs a little
    parsing once, at launch, while the window is still hidden. What's still worth doing is on
    ROADMAP (Ongoing: performance).
- **Memory and disk** (the memory review, 22 December 2026). Liam's installed 0.9.1, open 13
  hours, used 190 MB in all (macOS's footprint, as Activity Monitor counts it): main 90, the
  window 52, the GPU 34, the network 7, the helper and the crash reporter 3 each. In the built app
  on a scratch folder, 8 rounds of 9 Mock chats each (72 chats, each round opening every chat
  so far again) stayed between 173 and 199 MB, with main's JS heap at 21 to 25 MB and the
  window's at 7 to 8 MB after a GC. Nothing climbed, so nothing leaks there
  (`scripts/screenshots/memory.mjs` runs it again). Claude Code and Codex start per reply and end
  with it, the code runner's worker ends with each run, and the window's message list and the
  UI's copy of chats are already trimmed (Staying fast).
  - **On disk,** Liam's data folder was 1.5 GB, but 1.46 GB of it was Chromium's Cache and Code
    Cache holding `pnpm dev`'s Vite modules (16,000 of them, from localhost), since dev runs used
    the same folder. A release loads its page from the app, and its content security policy lets
    nothing in from the web, so they stay empty there (28 KB after the 72 chats). `pnpm dev` now
    runs with Chromium's HTTP cache off and clears V8's code cache as it starts: three dev runs
    left 1.4 MB, where two used to leave 53 MB. What earlier dev runs left stays until it's
    deleted by hand (Cache/ and Code Cache/ in the data folder, with pockagent quit is best);
    Liam's was.
  - **Fixed too:** the update's second copy (Auto-update), the document worker when idle
    (Office files), and SQLite's write-ahead log, which kept the size of the biggest write
    (a 25 MB recording, say) until quitting and is now cut back to 4 MB after each checkpoint
    (`journal_size_limit`).
  - **Left for later** (ROADMAP, Ongoing: performance): attachments are copied whole when you
    edit a message or fork a chat; the chats file never shrinks after the purge; MCP servers run
    until you quit; and OpenRouter's 240 KB model list is rewritten with state.json.

- **A query on a user path uses an index** (the 10x win hunt, 25 December 2026). In `messages`, a
  message's text (`content`, about 5 KB each in a long history) comes before `status`,
  `created_at`, `deleted_at`, `parent_id`, `compared_with` and `bookmarked_at`. SQLite keeps a
  row's columns in order and puts the end of a long row in overflow pages, so reading any column
  after `content` reads and decrypts the whole text too. A query that filters on one of those
  columns with no index reads the whole file. On a scratch copy of 3,000 chats and 49,000
  messages (389 MB), each such query took 0.2 to 2 s.
  - **Launch waited for two of them before making the window:** marking replies a quit left
    running (`recoverInterrupted`) and the purge's search for what's due. Partial indexes now hold
    only the rows those look for: replies still streaming or stopped by sleep, and rows with
    `deleted_at` set. SQLite only uses a partial index when it can tell the query's WHERE implies
    the index's, so `messages_unfinished` has the query's WHERE word for word (a looser
    `status IN (…)` index wasn't used). Marking interrupted replies went from 1.8 s to 0.05 ms,
    and the purge with nothing due from 180 to 0.7 ms. On that copy, the window was made after
    2.29 → 0.31 s (fresh copy) and 0.92 → 0.30 s (second launch); the composer was ready after
    2.58 → 0.90 s and 1.20 → 0.58 s. With 50 chats it's unchanged, about 0.65 s.
    `scripts/screenshots/launch.mjs` times it again on copies of a data folder.
  - **Launch's purge stays before the window.** When something is due it also merges the search
    index (`optimize`, so erased words can't be read back), about 0.95 s on that copy, so the
    composer was ready after 3.34 → 1.82 s rather than 0.90. Running it 5 s after the window had
    loaded was tried and dropped in review: the purge then blocked typing for a second, chats past
    their time showed in the list until it ran, and a chat open at launch outlived its time by up
    to a day. Taking it off the launch path is on ROADMAP (A due purge off the launch path).
  - **The indexes are made when the file opens, not by a migration** (`INDEXES` in
    `sqlite-chat-store.ts`, `CREATE INDEX IF NOT EXISTS`, after the migrations). A migration
    raises `user_version`, and then 0.9.4 refuses this version's exports and backups as from a
    newer pockagent; and if main adds its own migration with that number, a file that already ran
    this one skips it. An index changes no data, so it needn't be numbered: the schema version
    stays as it was. Each open after the first only finds them there. Making them reads every
    message once, about 2 s on that copy at the first launch after the update, and adds 0.1 MB;
    that launch is no slower than a launch before this change (composer 2.63 → 2.55 s), since it
    no longer reads every message twice. An index that changes takes a new name and drops the old
    one, and none of these names may go in a migration, where `CREATE INDEX` without
    `IF NOT EXISTS` would fail on a file that has it.
  - **The chat list reads no message.** It sorts by each chat's newest message, found through
    `messages_by_chat`, but that index didn't hold the message's `deleted_at` and `created_at`, so
    SQLite read each chat's newest message whole. `messages_by_chat_latest` holds both and answers
    alone (`COVERING INDEX` in the plan); it replaces `messages_by_chat`, under a new name since an
    index made at open can't change in place. Its first columns are the old index's, so every
    query that used that one still does. On that copy, listing the chats went 80 → 12.5 ms (CPU
    69 → 9 ms), and the first time after launch 490 → 107 ms. It runs whenever the list changes,
    two or three times a reply. The recovery code card counted saved chats by listing them all; it
    counts them now (`countSavedChats`): 152 → 0.1 ms. Making the index reads every message once,
    about 2 s on that copy at the first launch after the update, or 0.6 s more than the launch
    indexes alone when it comes with them, since they read the same pages first. It's no bigger
    (3.3 MB).
  - **Actions that read every message.** On that copy, with 150 images of 1 MB added: Retry and
    carrying on after sleep (`deleteMessagesFrom`) took 1.2 s → 12 ms (2.5 s → 13 ms the first
    time), deleting a version 550 → 10 ms, settling two replies side by side 195 → 0.04 ms,
    Bookmarks 197 → 0.2 ms, and the first ↑ in the composer (`listSentTexts`) 212 → 0.12 ms. The
    walk down a branch has an index on `parent_id` (without one, SQLite built a temporary index
    from the whole table on every call); `bookmarked_at` and `compared_with` have partial ones.
    ↑'s history grouped every message you'd sent by its text. It now walks back from the newest
    and stops at 200 different texts, which gives the same list (a test checks it against the old
    query). With fewer than 200 different texts it still reads them all, as before. Making these
    indexes reads every message once, about 2.2 s on that copy, or 0.7 s more than the indexes
    above when it comes with them: all of them together take 3.3 s at the first launch after the
    update. They add 2.5 MB.
  - **Search asks FTS5 for the best matches first.** It wants the 50 best-ranked messages, active
    chats' before archived ones'. Ordering by archived and then rank made SQLite join every match
    to its message and chat, write its snippet and sort them all before taking 50. Now it's two
    queries, active then archived, each ordered by rank alone: FTS5 sorts its matches itself and
    hands them over best first, and SQLite stops at 50 (the plan has no `TEMP B-TREE FOR ORDER
    BY`). Deleted messages are a list made once from `messages_deleted`, not read off each match.
    With most chats archived ("Move old chats to Done") that alone was slower than before: the
    active query passed over nearly every match, reading each one's message and chat to see it was
    archived, before the archived query began (with 5 of 3,000 chats active, 216 → 357 ms). So
    the active query also gets a list of which messages are in active chats, from the index on
    `chat_id` (or of those that aren't, whichever side has fewer chats), and passes over the rest
    without reading them; with no active chats it doesn't run. On that copy, with 3,000, 300, 30,
    5 or 0 chats active, a common word went 200–210 → 15–16 ms, one letter 280–300 → 38–44 ms,
    and a two-letter prefix 395–440 → 68–73 ms; a rare word stays under 1 ms. A test compares
    results, order and snippets with the old query on a generated history full of ties, with most
    chats archived, all of them and none; on the big copy and on a copy full of ties, 4,192 random
    and edge-case searches matched the old ones exactly. Searches with filters (`model:`, `has:`,
    `#tag`, dates) keep the one query, the same speed as before: walking every match in rank order
    is slower when the filters let few through.
  - **Rule for new queries** (ARCHITECTURE.md, Adding things): a query that runs at launch or when
    you do something finds its rows through an index. `EXPLAIN QUERY PLAN` says: `SCAN messages`
    (or `chats`, `attachments`) with no index after it reads every row, and so does `AUTOMATIC
    INDEX`, which SQLite builds from the whole table for that one query. The `query plans` tests in
    `sqlite-chat-store.test.ts` run the store's methods and fail on a full scan. A new column goes
    after `content`, so filtering on it needs an index.

### Rendering replies

- **Code blocks can wrap long lines** instead of scrolling sideways. A Wrap button shows in a code
  block's header once one of its lines is too long for it (checked again as the window resizes or
  the block streams in). Off to start with: wrapped code makes indentation and long shell commands
  harder to read.
  - **One choice for every code block,** saved in settings.json (`wrapCode`), the way ⌥Z works in
    VS Code: if you want one block wrapped you usually want them all. Settings → Appearance has it
    too. The block you pressed it on stays where it was on screen as the others reflow.
  - **A wrapped line carries on indented,** two columns past where its text starts (half the
    block at most), so one long line doesn't look like two. For that each line of a code block is
    its own element after highlighting (`rehypeCodeLines` in `shared/code-lines.ts`), with a
    highlighted span that runs over several lines cut at each line end. The text itself doesn't
    change, so Copy, Paste and ⌘F see the same code. Tabs are 4 columns wide.
- **Tables fit the small window as far as they can, then scroll sideways.** Cells wrap, but each
  column stays as wide as its longest cell up to 16 characters (`rehypeTableColumns` in
  `shared/tables.ts`), so a column of sentences doesn't end up a word wide. When that's still too
  wide, the table scrolls sideways, fading at the side that has more. Quiet styling: a rounded
  border, a muted header, lines between rows, the row under the pointer lit, and columns aligned
  the way the Markdown asks (`---:` for numbers).
  - **Copy and Paste sit under a table** while the pointer is over it (or it has focus), so they
    take no room otherwise; not while it's still streaming in. Copy gives the table's Markdown
    exactly as the model wrote it. Each one's ▾ menu offers it **for a spreadsheet**
    (tab-separated: Numbers, Excel and Sheets split it into cells, where pasted CSV lands in one
    column) or **as CSV**, for a file (`tableAt` in `shared/tables.ts`). Those two have the cells'
    plain text, the same as Paste as plain text gives.
  - Cells are copied as written, so a cell that starts with `=` becomes a formula once it's in a
    spreadsheet.
- **Maths renders with KaTeX,** however the model writes it: `$…$` and `\(…\)` inline, `$$…$$`,
  `\[…\]` and ` ```math ` blocks as display maths (`shared/maths.ts`, remark-math and
  rehype-katex). `$$…$$` within a line is display maths too, as in LaTeX.
  - **`\[…\]` stays where the model put it:** within a line, it's display maths in that line, so
    it can sit in a table cell; over several lines, it stays in its list item or quote. A reply
    isn't split into blocks inside one, since a line of it can look like a list item (`+ b`).
  - **`$$` that hugs display maths still works:** `$$\begin{aligned}` on the first line and
    `\end{aligned}$$` on the last. remark-math would drop the text after the opening `$$` and read
    on to the end of the reply, since only a `$$` line of its own ends display maths, so
    `normalizeMath` puts each `$$` on a line of its own first (`unhugDisplayMath`), in the list
    item or quote it was in. The block splitter reads it the same way, so the reply after it is
    still split into blocks.
  - **A single `$` is only maths when it can't be money,** by Pandoc's rule: no space just inside
    the `$` signs and no digit straight after the closing one. "It costs $5 and $10" (or "$ 5 and
    $ 10") stays text; `$x^2$` renders.
  - **Half-written maths doesn't flash red.** While its block is still streaming in, maths that
    doesn't parse yet shows as its source in muted monospace. Once the block is finished, maths
    that still doesn't parse shows its source in the error colour, with KaTeX's message on hover.
  - **Copying gives LaTeX:** select text with maths in it and ⌘C gives `$…$` (KaTeX's copy-tex),
    and display maths has a Copy LaTeX button while the pointer is over it. Paste as plain text
    keeps maths as written. ⌘F leaves maths out: KaTeX's output doesn't read as text.
  - Wide display maths scrolls sideways.
  - KaTeX loads with the app: about 0.56 MB more JavaScript, read once when the window first
    loads.
- **Mermaid diagrams are drawn** as soon as their block is finished: its closing fence is in,
  though the reply may still be streaming below it (`MermaidBlock` in `Markdown.tsx`). While it
  streams it's a code block like any other. A reply that renders whole (one with a link
  definition or footnote) draws its diagrams when it finishes.
  - **Diagram and Code in the block's header** switch between the diagram and its source. Each
    block keeps its own choice in the store with what you open in a message
    (`shared/open-folds.ts`, keyed by message and source: `diagramKey` in `shared/mermaid.ts`),
    so it holds while the list scrolls the message away and back, until you quit.
  - **Wide diagrams shrink to fit the reply;** click one to enlarge it in a dialog, at its own
    size, scrolling both ways, with − and + and a pinch to zoom.
  - **Copy and Paste give the source.** The menu by Copy has Copy as image (a PNG at twice the
    diagram's size, on the theme's card colour, put on the clipboard by main so it isn't offered
    back as an attachment), Save as SVG… and Save as PNG….
  - **Drawn in the app's colours:** Mermaid's `base` theme, fed from the theme's CSS variables
    (nodes in the accent colour with a teal border, lines in muted text), and drawn again when
    you change theme or light/dark.
  - **One that doesn't parse stays code,** with Mermaid's message under the header in the error
    colour (all of it on hover), and Diagram greyed out.
  - **Mermaid loads the first time a reply has a diagram,** in chunks of its own: it's several
    megabytes, and most replies have none. The window's own script grew by about 30 KB. Drawn
    diagrams are kept (the last 50, by source and theme), so a message drawn again shows them at
    once.
  - **Safe to draw what a model wrote:** `securityLevel: 'strict'` sanitises labels and turns off
    clicks and links in diagrams. Labels are SVG text rather than HTML, which also lets Copy as
    image draw the diagram onto a canvas.
  - ⌘F leaves diagrams out, drawn or not, as it does maths.
  - Mock's `mermaid` reply has a flowchart, a sequence diagram, a wide one and a broken one.
- **HTML and SVG code blocks show a live preview** once their block is finished, with Preview and
  Code in the header (`PreviewBlock` in `Markdown.tsx`, `shared/html-preview.ts`). An SVG or a
  whole page (`<!doctype>`, `<html>` or `<body>`) starts as its preview; a fragment, like a lone
  `<button>`, starts as code, since the markup is usually the point. Switching is kept per block
  in the store, like a diagram's.
  - **Sandboxed, on its own origin.** Main serves each preview as a page of its own at
    `pockagent-preview://<id>/` (`main/previews.ts`): a page in a `srcdoc` frame would share the
    window's Content-Security-Policy, which stops scripts for good. The frame's `sandbox` allows
    scripts and forms only, so the page has an origin of its own: it can't reach the app, its
    storage or `window.pockagent`, open windows, or leave the frame. Forms send nothing, and a
    page's script that sends itself elsewhere only reaches an error page, as the window lets its
    frames load previews and nothing else.
  - **Scripts run once you ask.** A block with scripts in it (a `<script>`, an `on…=` handler or a
    `javascript:` link: `hasScripts`) says its scripts are off, with Run scripts beside it, and a ▷
    in the header turns them on and off again. Kept per block in the store for the session, like
    the globe. Until then the page's policy only lets the app's own script run, by its nonce,
    which measures the page and hands on its links. An SVG or a page without scripts shows the
    same either way. This is because no Content-Security-Policy covers WebRTC: a running script
    can open a peer connection, which contacts the STUN or TURN server it names. The end-of-phase
    review checked this against a server on the Mac itself: both UDP and TCP got through, Chromium
    ignores the `webrtc 'block'` policy, and Electron's WebRTC policy (`disable_non_proxied_udp`)
    only stops UDP. A page from a model could use it to say you're reading it, or to send what's
    in its code.
  - **Off the network until you say:** a preview's policy only lets it use what's in its code, and
    with its scripts off, drawing a reply contacts no server. The globe in the header (Load from
    the web) lets that block fetch the styles, fonts and images it links to, and scripts too once
    they run, as pages built on a CDN expect, for the rest of the session.
  - **Links open as a reply's do** (5.18): http(s) and mail in your browser and mail app, another
    app's after asking, and one that could mislead after a warning (`checkLink`). The app's script
    in the page hands a clicked link to the UI, since the frame can't load it; a link within the
    page (`#…`) or one the page's own script handled stays put, and a relative one goes nowhere.
    The UI only takes one just after you've clicked or pressed a key in the frame (the window's
    user activation, with the focus in the frame), and one a second, so a page's script can't open
    links by itself. Once its scripts run, a page can still turn your click on it into a link of its
    choosing, as any web page can.
  - **As tall as the page,** up to two-thirds of the window, then it scrolls inside; the page's
    script reports its height to the UI. Enlarge opens it nearly as big as the window. A page
    without a doctype gets one, or it would render in quirks mode and fill its frame. Previews are
    on white, as pages expect.
  - ⌘F goes by how a block starts: it skips the code of a block that starts as a preview, and
    reads a fragment's.
  - Mock's `html` reply has a page with a script, a link out and a picture from the web, an SVG
    and a fragment.
- **Images in replies** (`ReplyImage.tsx`, `shared/reply-images.ts`). One written into the reply
  as a `data:` image shows straight away. One from the web shows as a card with its description
  and site and a Load button, so reading a reply doesn't tell a server you're there; once loaded
  it stays loaded for the session (kept per message in the store). Anything else (a `file:`
  address, a type it can't show) is a card that never loads.
  - **Main fetches it** (`core/lib/fetch-image.ts`), as a signed-out visitor, as for a page from a
    link: no cookies or referrer, images only (PNG, JPEG, GIF, WebP, AVIF, SVG), up to 10 MB, 15
    seconds. The UI shows the bytes from memory, so the window's policy still loads no image from
    the web.
  - **Fits the reply's width, and at most 320 px tall;** click it to see it at its own size. Copy
    image (as PNG, put on the clipboard by main, like a diagram) and Save image… hang under it on
    hover, as a table's buttons do, so they never cover a small one.
  - Mock's `images` reply has one of each.
- **Links say where they go before you click.** Hovering one shows a tooltip after 300 ms: where it
  goes in bold (the host, the mail address, the file), then the whole address. A link that could
  mislead is marked ⚠, says why in its tooltip, and asks before it opens, with Cancel the button
  to press (`checkLink` in `shared/links.ts`). A model can be steered by a page or file it read
  into writing such a link, and a reply looks trustworthy, so this is for that, not for the model
  making mistakes. It warns when:
  - **The text names another site:** `[paypal.com](https://paypa1-login.example)`. Subdomains of
    the same site are fine (`example.com` to `docs.example.com`). Text only counts as an address
    with `https://`, `www.` or a common ending (.com, .io, .dev…), since `README.md` and
    `main.rs` are file names that happen to end in real domains. Endings that are mostly script
    files (.sh, .pl, .cc, .in) don't count either, so `[install.sh](…/install.sh)` doesn't warn;
    .so, .ai and .app do, for `notion.so` and the like.
  - **A user name hides the host:** `https://google.com@evil.example` goes to evil.example.
  - **The host mixes in look-alike letters:** Greek, Cyrillic or Armenian under a Latin ending,
    like `аpple.com` with a Cyrillic а. It's shown the way browsers show it (`xn--pple-43d.com`). A
    whole name in one of those alphabets under its own ending (`пример.рф`) isn't flagged. Nor is
    a name written out in its own letters (`münchen.de`), but one written as `xn--…` under a Latin
    ending is, since that form could hide look-alike letters.
  - **A mail link writes to someone other than its text says,** or to more people than it shows,
    with `?cc=` or `?bcc=`.
  - **A link connects to a server** (`smb:`, `afp:`, `ftp:`…): Finder connects, and the server
    can ask for your password.
- **What a link opens:** http(s) in your browser and mailto in your mail app, straight away; any
  other scheme (`vscode:`, `slack:`…) asks first, naming the app macOS would use. A `file:` link
  opens in your editor, as a link to code does (below); a folder only shows in Finder. Script and
  data links never open.
  Opening goes through main (`window.openLink`), which checks the scheme again. Middle-clicking a
  link does nothing, so nothing gets past the check.
- **Opening a link hides pockagent** (Liam's list, 19 December 2026: "maybe clicking a link auto
  hides pockagent?"). Clicking away keeps the window on top by default, so the page opened
  under it. Now a link that opens your browser, mail or another app puts the window away first,
  as clicking away does, so a drag still brings it back. Not when it's pinned (⌥⌘P), and not for
  a file link: Finder shows the file, and the window stays so you can drag it in.
- **A web address in inline code is a link too** (Liam's list, 19 December 2026: "can you make
  links in the response clickable?"). Models often write an address as `` `https://…` ``, and
  Markdown never links code, so it showed as plain text. Inline code that holds only an http(s)
  address, or one starting `www.`, now links to it and keeps its code look in the link's colour
  (`rehypeCodeLinks` in `shared/links.ts`). It opens like any other link in a reply. Code that
  also holds anything else (`curl https://…`), other schemes and code blocks stay as they are.
  Bare addresses in text were already links (GitHub-flavoured Markdown), but only with
  `https://` or `www.` in front.
- **A site named without https:// is a link too** (Liam, 30 December 2026: "For a question like
  this, why arent these clickable links?", about a reply listing PS3 sites as
  "PriceCharting (pricecharting.com → PlayStation 3)"). A model answering from memory names a
  site rather than guess a page's full address, and GitHub-flavoured Markdown doesn't link
  `pricecharting.com`. `remarkBareDomains` (`shared/links.ts`) links it, with any port, path,
  query or fragment (`gametdb.com/PS3`, `example.com:8080/a?b=1`), in text only: code, links and
  maths stay as they are. It's in the one Markdown renderer, so your own messages, plan cards,
  summaries and What's New get it too; examples there that shouldn't link go in backticks.
  - **Only common endings** (.com, .org, .net, .io, .dev, .ai, .co, the big countries' and a few
    more), a narrower list than the one that decides whether link text names a site. Many endings
    are also file types or words: .md, .rs, .sh, .py, and .app (`Safari.app`), .it, .me, .to,
    .store, .page, .xyz (`pos.xyz` in shader code). The ending has to be in small letters, so
    `ASP.NET` and `System.Net` stay text while `CNN.com` links. A name with nothing before it
    that's usually code (`java.io`, `std.io`, `self.co`, `config.no`, `Dockerfile.dev`) stays
    text, as does one that's only numbers (`1.5.io`), or one inside a path, a longer word
    (`müller.de` isn't `ller.de`) or a mail address. Some will still slip through (`logo.ai`, a
    file): .ai and .dev are too common in sites' names to leave out.
  - **The end is GitHub's:** without what ends a sentence after it, or a `)` it didn't open, so
    `(gametdb.com/PS3)` links `gametdb.com/PS3`, and "try example.com?" links `example.com`.
  - **In the renderer, not the prompt:** asking the model for Markdown links would cost tokens
    in every request and push it towards guessing full addresses, and wouldn't fix replies
    already saved.
- **Links to code open in your editor, at their line** (Liam, 26 December 2026: "Can the AI in the
  reply return a link to code (file and line number), and clicking it can open in your default
  editor (say vs code). Can we also allow users to change default editor?").
  - **What counts** (`shared/code-links.ts`): a link to a file's path with no scheme
    (`[app.ts:42](src/app.ts:42)`, `/Users/me/app/a.ts`, `~/notes.md`), or a `file://` link, with
    the line as `:42`, `:42:7` (column), `:42-50` (opens at 42) or GitHub's `#L42`. The last part
    has to be a file's name: an ending that starts with a letter, a dotfile, or Makefile and the
    like. So a host (`127.0.0.1:8080`, `db.internal:5432`), a web address without its scheme
    (`npmjs.com/package/zod`) and a page on a site (`/docs/intro`) aren't, and links to folders
    aren't either. Inline code that's only a path links too, as Claude Code writes
    `src/app.ts:42`, but only with a folder in it or a line after it, so `react@18.3.1`,
    `localhost:3000` and `@types/node` stay code. A repo name that ends like a file
    (`vercel/next.js`) still links, and says it can't find it.
  - **Where a path starts:** the chat's folder, or its own worktree for a reply a harness wrote
    while working there (a chat model that answers later is told about the folder, not the
    worktree). A relative link in a chat with no folder says to link one. Outside a chat's
    messages (What's New) a path is plain text.
  - **No asking:** an editor shows a file, it doesn't run it, and Default app keeps to that
    (`core/folders/open-with.ts`). So a `file:` link, which only showed in Finder for that reason,
    now opens the same way. The window goes away for the editor, as for any link, unless pinned.
  - **At the line** (`core/folders/open-at-line.ts`): VS Code, Cursor and Windsurf by the command
    inside their app (`code --goto path:42:7`), not their `vscode://file/…` link, which asks before
    opening a local file (`security.promptForLocalFileProtocolHandling`, on by default); Zed by its
    `zed://file/…` link, sent to the build Settings picks (`open -b`); Sublime Text by the `subl`
    inside its app; Xcode by `xed --line`. TextEdit has no way, so it opens at the top, as
    does any editor whose way fails.
  - **The model is asked to** (`prompts/code-links.md`): on the folder's line for a chat with a
    folder, and in Claude Code's and Codex's instructions while they work in it.
  - **Settings → Editor** was already there for Open chat in editor and Find file; it now says it's
    for links to code too, and has Windsurf and Xcode. Not filtered to installed editors, so a
    setting synced from another Mac isn't hidden; picking one that isn't installed says so on
    click.

### Background replies

- **Background replies:** a reply keeps streaming while the window is hidden.
  - The menu bar icon shows the state: idle, busy (its eyes blink), unread (a green dot), waiting
    for you (amber) and error (a red warning sign). It was teal and red dots before 12.11, then a
    red unread dot until Liam asked for a finished reply to get his attention.
  - **A finished reply is green** (Liam: "it needs to get my attention that it's done"): a green
    dot in the sidebar and ⌘K with a ring that grows and fades every 2 s until you open the chat,
    still with Reduce Motion. The theme's red read as an alert, not "done", and was easy to miss.
  - **A reply you watched finish** shows the same green dot for 4 s, then it fades (Liam: "maybe
    briefly appear for n seconds"); before, the spinner just went. It's a `done` status the
    tracker clears itself (`DONE_MS`), so it never reaches the menu bar or its Active list. A
    reply you stopped, or one that failed in front of you, shows nothing: the chat says so.
  - **A running chat says what it's doing** (Liam: "any other states … than the spinner?", all
    of them, on the second line): Thinking…, Writing…, the tool in its card's words ("Read
    package.json", "Searching the web"), Summarising…, "Provider overloaded. Retrying in 4s" and
    "Needs you: Run rm -rf dist" in amber. It takes the model and folder's place until the reply
    ends; Compact rows have no second line, so there it's the row's tooltip. ⌘K and the menu
    bar's Active list show the same words. Replying… is the wait before anything arrives.
  - **A running chat's spinner is a thin ring** turning smoothly (Liam: "i still don't like the
    spinner", picked from a breathing dot, typing dots, the blinking mascot and the ring), in the
    chat list and ⌘K. The macOS spokes stay everywhere else (12.5).
  - Running chats show a spinner in the sidebar and ⌘K. The small window has no sidebar, so its header
    shows "2 running" for replies in other chats, with a menu to jump to them.
  - You get a notification when a reply finishes while the window is hidden. Notifications are on by default.

## Clipboard

- **Clipboard in:** a chip offers what's on your clipboard, and clicking it attaches it.
  - Never for what password managers mark as concealed or transient (nspasteboard.org), so a copied
    password isn't shown in the chip.
  - **It can say less, or nothing** (Settings → General → Clipboard chip, `clipboardChip`): show
    what's copied (the start of the text, or an image's size), only "Clipboard text" or "Clipboard
    image", or no chip, for when you'd rather what you copied didn't show, say while sharing your
    screen. Main leaves the preview out before it reaches the UI, and with the chip off doesn't
    read the clipboard at all (`chipOffer` in `shared/clipboard-chip.ts`). A change shows at once.
  - **Off until you turn it on** (Liam's list): what you copied stayed on screen each time the
    window opened, when most of the time you hadn't come to ask about it. Attach clipboard (⌘K and
    the paperclip) still attaches it. Settings saved before only hold what you changed, so an
    install that never touched it gets the new default; one that chose Show keeps it.
- **Clipboard history** (10.3, `main/clipboard-history.ts`; Liam's answers, all as recommended):
  what you copy, kept for ⌘K → Clipboard history, where picking one attaches it as the clipboard
  chip would (the chip has a button for it too).
  - **Off until you turn it on** (Settings → Privacy → Clipboard history), since it keeps
    everything you copy, including what password managers don't mark (a token from a terminal).
    Turning it off clears it; Clear is beside the switch.
  - **Text and images, the newest 100 for a week,** in the encrypted database with your chats
    (`clipboard_history`, one row per signature, so copying something again moves it to the top).
    Concealed and transient items are never kept, nor what pockagent copies itself (a reply you
    pasted back): `ClipboardOffers.snapshot`.
  - **The helper watches** (`clipboard-watch`): macOS's pasteboard change count, twice a second, a
    line when it moves, so main reads the clipboard only after a copy rather than every second.
  - **Only you see it:** no tool reads it, so a model gets only what you pick from it.
  - **A week on disk, too** (Review 2): what's past a week, or past the newest 100, is deleted when
    history starts, when you open it and hourly, not only when something new is copied, which left
    old entries in the database (hidden from the list) after a quiet spell.
  - This needs Accessibility permission, which it asks for the first time you use it.
  - **Any reply, not only the last.** Paste back is in every reply's actions, next to Copy, and P
    pastes a reply selected with ⌥↑. Not one still streaming (it would paste half), or one that
    failed (`canPaste` in `shared/message-actions.ts`). ⌘↩ and the ⌘K commands paste the last
    reply.
  - **As plain text:** Paste back's ▾ menu, or ⌥⌘↩ for the last reply, strips the Markdown first,
    for Mail, Notes or a text field where `**` and `#` would show as they are
    (`markdownToPlainText` in `shared/plain-text.ts`). Paragraphs keep their blank lines, list
    items a • or their number, links their address in brackets after the text, code its text
    without the fences, and table cells are split by tabs so a spreadsheet takes them as columns.
    It parses the Markdown with mdast (what react-markdown uses underneath), not regexes.
  - **Formatted and Markdown at once:** a reply's Copy (the button, ⌘⇧C, C on a selected reply)
    and Paste back (⌘↩, P) put both on the clipboard, the way ChatGPT and Claude.ai copy: the
    Markdown as plain text and the reply as formatted text (HTML, `markdownToHtml` in
    `shared/formatted.ts`). The app it lands in picks: Mail, Notes, Pages, Docs and Slack paste the
    formatting, editors, terminals and plain text fields the Markdown. Each one's ▾ menu, and ⌘K,
    has the Markdown alone or plain text alone.
    - The formatted text has inline styles, as it leaves the app's. Code is monospace on a light
      grey box, without syntax colours, which clash with other apps' themes. Maths stays as its
      LaTeX, which most apps can't draw. Only web and mail links stay links. An image written into
      the reply goes with it; one from the web goes as a link with its description, or the app you
      paste into would fetch it. Raw HTML in a reply goes as text.
  - **Only the code:** every code block has Paste next to Copy, once the block has finished (one
    still streaming may not be complete). "Paste last code block" in ⌘K takes the last
    reply's last block, like Copy last code block, and has no default shortcut.

## Where you came from

- **The app you opened pockagent from offers itself** (10.1, `core/came-from.ts`,
  `shared/came-from.ts`; Liam's answers, all as recommended), in ⌘K, one pick to attach
  (`attach-came-from`, `attachOffer`): "Attach Chrome’s tab: …", "Attach 3 items selected in
  Finder". It was a chip over the composer until 18 December 2026, when Liam closed it, opened the
  window again and it was back: a chip every time you open pockagent was more than it was worth,
  so ⌘K has it, with the other Attach commands. The empty chat's suggestions still offer the tab
  or files ("Summarise this page"):
  - **A browser's tab** (Safari, Chrome, Arc, Edge, Brave, Vivaldi) as its page, fetched signed out
    as Attach page does (`addLink`), so a page behind your sign-in comes back as its sign-in page.
    Firefox has no AppleScript, so it offers its name only. ⌘K → Attach page… starts from the tab's
    address, before the clipboard's link.
  - **Finder's selected files and folders,** attached as if typed after `@` (`attachPath`). Finder
    with nothing selected offers nothing.
  - **Any other app** as a line telling the model you're in it: an `app` attachment, sent as
    `[The user opened pockagent from Xcode.]`, pockagent's words rather than the app's, so not
    fenced. ⌘K's "Tell the model you came from Xcode" adds it (`tell-came-from`,
    `appOnly`), until you send or open the window again. Liam saw little use in a chip naming the
    app every time (the first to leave for ⌘K): a line with the app's name tells the model little, where a tab or files are
    the thing you're asking about. A browser whose tab can't be read (a new tab, Firefox, turned
    down) is the same. Its persona is set on the persona in Settings, as the chip's menu did.
- **Which app:** `lsappinfo visibleProcessList` lists apps front to back, so the first that isn't
  pockagent (by pid) is the one you came from, whether or not the window has come forward yet. Read
  when the window opens (not back from a screenshot) and sent as its own event, so a busy app never
  holds the window up.
- **macOS asks once per app,** and never by surprise: tabs and Finder's selection are read with
  AppleScript (JXA through `osascript`), which macOS's Automation permission covers. The helper's
  `automation` command asks macOS whether pockagent may, without asking you
  (`AEDeterminePermissionToAutomateTarget`); until it may, ⌘K offers "Let pockagent read Chrome’s
  tab" or "Let pockagent read Finder’s selection", and only picking it sends the Apple event that
  makes macOS ask; allowed, what the app has is attached at once (`takeFromApp`). Turned down, a
  browser offers its name, and the toast says where to allow it. A read gives up after 5 seconds,
  or 2 minutes while macOS may be asking you.
- **A private window offers nothing,** not even that you were in a browser: Chromium browsers say a
  window is incognito (`mode`), Arc too (`incognito`). Safari's dictionary doesn't say, so a Safari
  private window's tab can still be offered (a follow-up).
- **Settings → General → App you came from:** on, or off, when the app's tab and files aren't read.
- Checked live with Liam: Chrome's prompt and tab, Finder's selection, and another app's chip.
- **Suggestions in an empty chat** (10.6, `shared/suggestions.ts`, `components/Suggestions.tsx`;
  Liam's answers, all as recommended): up to four things to ask about what's on offer, under the
  empty chat's greeting.
  - **Written by pockagent, not a model:** from a tab, "Summarise this page" and "What are the key
    points?"; from Finder's files, "Summarise these files"; from copied code (brackets, arrows,
    keywords, indented lines in the chip's preview), "Explain this code" and "Find bugs in this
    code"; from copied prose, "Fix the grammar" and "Translate this into …" (left for you to
    finish); from an image, "What's in this image?"; with the clipboard chip showing only the kind,
    "Explain this". Instant and free, and nothing leaves the Mac before you send.
  - **Saved prompts that fit mix in:** one you've run from this app before (each run from an app
    is a pick, `app:<bundle ID>:prompt:<id>`), or one with `{{clipboard}}` when something's copied,
    the most used first. One place is kept for them when any fit.
  - **Clicking fills in, you send:** it attaches the tab, files or clipboard as their chips would,
    and puts the words in the composer; a saved prompt runs as from /. They go once you type.
  - Settings → General → Suggestions in an empty chat, on by default.
- **Review 1 of Phase 10** (group A: 10.1, 10.2, 10.6):
  - **Only a tab pockagent could fetch is offered:** a new tab, `chrome://` or `file://` page, or
    in local-only mode a page on the internet, offered a chip (and suggestions) that could only
    fail. Now such a tab offers the browser's name (`reachable` in `cameFrom`).
  - **Finder's selection attaches 20 at most,** with a toast saying how many were left: a few
    hundred selected files would each have been read and sent.
  - **The chip no longer says it can't read a browser you've just allowed** when that browser has
    no window open; it offers the browser's name.
  - Arc's `incognito` property isn't checked against a real Arc: if Arc doesn't have it, reading
    its tab fails and nothing is offered, which is the safe way round.

## Voice

- **Speak a message** (10.4, `components/MicButton.tsx`, `lib/voice.ts`; Liam's answers, all as
  recommended): the mic beside Send (beside the paperclip until Liam's list moved it, 16
  December 2026), and in the quick window, or ⌘⇧D. Click to start,
  again to stop, Esc to throw it away; a running time shows while it records.
  - **Recorded, then transcribed** by the transcriber Settings → Audio picks (the Mac's own by
    default, offline), as an attached recording is (`attachments.transcribe`). What MediaRecorder
    writes (WebM with Opus) is decoded and written again as 16 kHz mono WAV, which every
    transcriber reads.
  - **The words go in the composer,** after anything already typed, for you to fix and send.
  - macOS asks about the microphone the first time (`voice.allowMicrophone`,
    `systemPreferences.askForMediaAccess`); turned down, a toast says where to allow it. The
    packaged app's Info.plist says why (`NSMicrophoneUsageDescription`). The window stays open
    behind the prompt (`ChatWindow.whileAsking`), as it does for a file dialog: the prompt takes
    the keyboard, and until 15 December 2026 the window hid as if you'd clicked away. Calendar and
    Reminders (Settings → Tools) and ⌘K's Let pockagent read Chrome’s tab ask the same way.
- **Replies read aloud** in the Mac's voice, through the browser's speech synthesis, which on
  macOS is the system's text-to-speech: free and offline, the voice set in System Settings →
  Accessibility → Spoken Content (`lib/speech.ts`).
  - Read what a person would say (`spokenText` in `shared/spoken.ts`): a link as its words, a code
    block, table or formula named in a few words, no Markdown marks; a line at a time.
  - Read aloud on every finished reply (and ⌘K → Read last reply aloud), Stop on the same button.
  - **A reply to a message you spoke can be read out by itself** (Settings → Audio → Read replies
    to what you say). Off by default since 15 December 2026, when it had been on (Liam: speaking a
    question doesn't mean you want the answer spoken). When on, the draft remembers it was spoken,
    and the next reply in that chat (or, from a new chat or the quick window, the next reply) is
    read once it's done. One queued while a reply streams has its own reply read, not the one
    finishing (Review 2).
- **Review 2 of Phase 10** (group B: 10.4, 10.3): clipboard history deletes what's past a week
  without waiting for a copy; a spoken message queued behind a streaming reply gets its own reply
  read aloud. Checked and fine: one mic at a time (the quick window shows alone), Esc and leaving
  throw a recording away, and what pockagent copies stays out of history.

## From elsewhere

- **pockagent:// links** (10.5, `shared/deep-link.ts`; Liam's answers, all as recommended), for
  other apps, scripts, notes and Shortcuts' own Open URLs action:
  - `pockagent://ask?q=…`: a new chat with the text in the composer; `model=provider/model`,
    `persona=<name>` and `folder=<path>` set it up as their pickers would.
  - `pockagent://quick?q=…`: the quick answer box, filled in.
  - `pockagent://chat/<id>`: that chat. ⌘K → Copy link to chat copies one.
  - **A link only fills in; you send.** Any web page or app can open one, so a link never sends,
    spends or runs a tool by itself. Its text is capped at 20,000 characters. An unknown link is
    ignored; a persona or model that isn't there says so in a toast.
  - **A link's folder must be one you've linked before** (your recent folders, Claude Code's and
    Codex's, or a project's), so a page can't point a chat at, say, `~/.ssh`.
  - **Registered when installed** (`protocols` in electron-builder.yml, and
    `setAsDefaultProtocolClient`). In development only with `POCKAGENT_URL_SCHEME=1`, since it
    changes which app macOS opens these links with. A link that launches the app is held until it's
    ready.
  - **Shortcuts:** its Open URLs action opens a link now. An "Ask pockagent" action that hands the
    reply back needs App Intents, which is 10.7's; until then the command-line tool (10.8) can give
    "Run Shell Script" a reply.
- **The command-line tool** (10.8, `src/cli/`, `main/cli-server.ts`, `core/cli/`; Liam's answers,
  all as recommended): `pockagent ask "…"` in a terminal asks the running app and prints the reply.
  - **Off until you turn it on** (Settings → General → Command-line tool): then a socket only your
    user account can open (`pockagent.sock` in the data folder, mode 600, or your own temporary
    folder when that path is past macOS's 104 bytes), and `pockagent` in `~/.local/bin`, a few lines
    of shell that run the tool with the app's own Node (`ELECTRON_RUN_AS_NODE`), so nothing else
    is needed. Settings says where, and the line to add when a new terminal won't find it. Off, the
    socket and the command go; quitting closes the socket and leaves the command, which then says
    the app isn't running.
  - **It talks to the app rather than reading keys or the database:** those are locked to the app
    through the Keychain. One JSON request line, then JSON lines back (`shared/cli.ts`).
  - **`ask`** sends as if you'd typed it, in a new chat (the default model, or `--model
provider/model`, and Settings' persona for new chats) or one you name with `--chat` (its ID or
    its pockagent:// link). Its chats go in your history.
  - **Piped in** (`git diff | pockagent ask "review this"`) goes as a text file, "Piped in.txt", up
    to about 2 MB, checked as anything attached is. Read only from a shell's pipe or a file: a
    program that starts `pockagent` without writing to it leaves a socket open that never ends.
  - **The reply streams as plain Markdown** as it's written (its text, not thinking or tool calls),
    so `| less` and `> notes.md` work; `--json` prints one object at the end: the text, the chat,
    tokens and cost (`ReplyLines` in `core/cli/reply-lines.ts`).
  - **A tool that asks waits for you in the app,** with its card and notification; the terminal
    says "Waiting for you in pockagent: run_code…". ⌃C closes the connection, which stops the
    reply. `pockagent open [ID]` shows the app or a chat.
  - **End-of-phase review:** it follows only a reply made after the request (`ReplyLines` takes
    when it came in), since carrying on a chat, an earlier reply changing could have been printed
    instead; and it never installs over a `~/.local/bin/pockagent` that isn't pockagent's (it says
    so instead).
  - **CLI review (22 Dec):** the reply ends when the chat stops running even with no reply to
    end, since a failure before one is written (compacting, the context, a worktree) was only a
    toast and the terminal waited forever; it prints the toast, which now names its chat
    (`chatId`). A reply stopped in the app prints "Stopped in pockagent." and exits 130 (`--json`
    adds `"stopped": true`). Everything is checked before a chat is made (what's piped in, a
    chat already replying), and ⌃C counts from the moment the request comes in. `--` ends the
    options; an option with no value is an error (exit 2), as is `--model` with `--chat`. Piped in
    past 2 MB is cut where a character starts, and says so. `| head` exits quietly (EPIPE), which
    closes the socket and so stops the reply.
  - **A dev build installs `pockagent-dev`** (CLI review), so `pnpm dev` with the setting on never
    points your `pockagent` at the dev build's data, or removes it when turned off there.
  - **Settings checks PATH as a login shell, then an interactive one**, since zsh reads
    `~/.zshrc`, where PATH is often set, only when interactive. PATH comes after a marker, as an
    interactive shell can print lines of its own.
  - **More from the terminal (22 Dec, Liam: "do all the what else section"):**
    - `-c` carries on the last chat the command line used (a chat ID in `cli.json` in the data
      folder), not the last chat you used anywhere: a terminal conversation shouldn't jump into
      whatever you last had open in the window.
    - `-f FILE` (again for more) attaches a file as dropping it on the window would: an image
      shrunk on this Mac by the helper (which also turns HEIC, TIFF and BMP into PNG or JPEG), a
      PDF or Office file whole, anything else only if it's text. Not audio or video: transcribing
      costs money, and the window says how much first. The tool reads the file; the app decides
      what it is.
    - `-t`/`--temporary` makes a temporary chat (7.2), deleted once its reply ends (after Stop,
      once the reply has wound down), and never the one `-c` carries on.
    - `pockagent models` lists what `-m`/`--model` takes, the default starred.
    - **What the reply is doing** ("Thinking…", "Read package.json", "Rate limited. Retrying…")
      shows dimmed on stderr, as the chat list says it (`statusLabel`), wiped when the text comes.
      Only in a terminal and not with `--json`; on the same screen as the reply only at the start
      of a line, so it never draws over text.
    - An option it doesn't know is an error now, rather than part of the question (`-5` and other
      dash-numbers still are words). Raycast and Alfred pass `--` before the question.
    - The requests moved to `core/cli/cli-requests.ts`, so main only has the socket and the
      command.
    - `--schema S` asks for a reply that fits S, as the composer's shape menu does (6.11): a
      JSON Schema typed in (it starts with `{`), a `.json` file of one, or a shape by name
      (Event, Contact, Reminder, or a saved prompt's). The reply prints as its JSON, pretty, at the
      end rather than as it's written; one that isn't JSON or doesn't fit prints with a line why
      and exits 1, so a script can trust exit 0. `--json` adds `value` and `fits`.
    - `--here` (or `--folder DIR`) links a new chat to the folder (8.1), as Link folder does, so
      the model can read and change its files, asking first. The tool sends a whole path, since
      the app's folder isn't the terminal's.
    - `-p NAME` runs a saved prompt as ⌃⌥A does with a selection: your words go where
      `{{selection}}` is, in tags, the other placeholders are filled, and its files, shape, model
      (when connected) and instructions come with it. A name can be the start of one ("sum" for
      Summarise) when only one starts that way. `pockagent prompts` lists them.
    - **A tool that asks is answered in the terminal** too: y once, a always in this chat (for
      fetch's site, that site), n no, or anything longer as no and why, which the model is told.
      It reads `/dev/tty`, so it works with something piped in; with no terminal (Raycast, a
      script) it says to answer in the app, as before. Questions and plans (`alwaysAsks`) are
      only answered in the app, where their cards show them. Answered in the app first, the
      question leaves the terminal. The answer goes back on the same connection (`CliAnswer`), for
      that chat's calls only.
    - `pockagent chat` is a back-and-forth in one chat, each line a message, the reply printed as
      it's written; ↑ brings back what you said. `ask`'s options go with the first message (the
      model, a folder, files, a saved prompt); the rest carry the chat on, one connection each,
      like `-c`. `/new` starts another chat with your next message, `/open` shows it in the app,
      `/exit` or ⌃D leaves. ⌃C stops a reply and stays; at the prompt it clears the line. It
      needs a terminal (stdin and stdout), and refuses `--json` and `--schema`, which are for
      scripts. A temporary chat (`-t`) can't be deleted after each reply as `ask -t`'s is, so the
      first message says to keep it (`keep`) and leaving (or `/new`) sends `forget`, which deletes
      only temporary chats.
    - `pockagent search WORDS` is ⌘K's search of what was said, with its match in bold; no words
      lists the 20 you've used last (not Done ones). `pockagent show [ID]` prints a chat as
      Export… writes it, the last the command line used when there's no ID. Both read your
      history over the same socket, which only your user account can open, as `ask --chat`
      already could; the app has no per-chat lock for them to step round.
    - `pockagent completion zsh` prints a zsh completion (`_arguments`, written in
      `core/cli/completion.ts`), named as Settings installed the command (`POCKAGENT_NAME`, so
      `pockagent-dev` completes too). Models and saved prompts are asked of the app as you press
      Tab (`models --complete`, `prompts --complete`), so they're what's connected now; with the
      app closed there are just none. zsh only: it's macOS's shell. Checked with zsh's own
      completion in a pseudo-terminal.
    - **Add to PATH** shows in Settings when a new terminal won't find the command. It adds one
      marked line to the login profile of your shell (`~/.zprofile` for zsh, `~/.bash_profile`
      for bash), never twice, then checks again as a new terminal would. Any other shell is told
      the line to add, rather than guessing its file.
    - **Review of the stack:** both ends read the socket as a stream of UTF-8
      (`setEncoding`), since decoding each chunk alone turned a character split between two
      (€ in what's piped in, an emoji in a reply) into �. ⌃C while a new chat is being made
      deletes it, as nothing was sent to it. `/new` in `pockagent chat` starts the next chat with
      the same options, a saved prompt and files included.
  - **Turning it on or off happens one at a time,** and only when the setting changes, so two
    quick changes can't start two servers and a failure (your own `pockagent`) says so once. A
    command that can't be installed closes the socket too.
- **Launchers** (10.7, `integrations/`; Liam's answers): App Intents first, for Spotlight, Siri
  and a Shortcuts action that hands back the reply; Raycast and Alfred files if they couldn't work.
  Chats aren't listed in Spotlight's own index: they stay in the encrypted database.
  - **App Intents need a release build.** Tried with a test app ("Intents Probe", one "Ask Probe"
    action): built without Xcode (`swiftc -c` with `-emit-const-values` and the App Intents
    protocols, then `xcrun appintentsmetadataprocessor` for `Metadata.appintents`), macOS's
    indexer (`linkd`) took its actions from `~/Applications` (not from a temporary folder: "app not
    found"). Ad hoc signed, it was "not trusted for binding"; signed with Liam's Apple Development
    identity, Siri still "couldn't find an action or app". So the installed app has to be signed
    (and likely notarized) for release first: a follow-up with release signing. The test app was
    unregistered and deleted.
  - **Raycast** (`integrations/raycast`): Ask pockagent runs the command-line tool and shows the
    reply as it streams, to copy or paste (leaving stops it); Open in pockagent opens a
    `pockagent://ask` link. **Alfred** (`integrations/alfred`, Powerpack): `pa question` shows the
    reply in Large Type, ⌘↩ opens the link; `build.mjs` packs it. Neither launcher is installed on
    this Mac, so they're untried there; what they call (the command line, links) is tested.

## Keyboard

Esc hides, ⌘K opens the command palette (jump to chats, search, commands), ⌘N new chat, ⌘⇧E expand, ⌘, opens and closes Settings,
⌘W hide, ⌃Tab and ⌘1 to ⌘9 switch chats, ⌘⇧C copies the last reply, ⌘↩ pastes it back and ⌥⌘↩
as plain text, ⌘R regenerates it, ⌘\\ shows or hides the sidebar, ⇧⌘M chooses the model and ⌃⌘M swaps back to the previous one, ⌥↑ and ⌥↓ select a message, ⌥⌘↑ and ⌥⌘↓ go up and down the sidebar, ⌘F finds in the chat, ⌘[ and ⌘] go back and forward (closing Settings first), ⌘/ lists them
all.

### Shortcuts

- **Every command can have a shortcut in the window,** changed in Settings under "Shortcuts in
  pockagent", apart from "Show or hide pockagent": inside the window it could only hide it, which ⌘W
  does. The defaults live on each command in `shared/commands.ts`, and are saved by command
  ID in `windowShortcuts`, apart from the global ones. A shortcut whose command doesn't apply right
  now (⌘. with nothing running) does nothing, and the key goes through to the page.
- **The clash check** refuses keys another command has, global or in-window, since a global
  shortcut also fires inside the window. One command can have the same keys as both. It also
  refuses the Edit menu's keys, ⌘Q, and the Develop menu's ⇧⌘R and ⌥⌘I.
- **Back to the chat** from a view that covers it (Settings, Usage, the inspector): Esc, ⌘[, or
  ⌘, again from Settings. Each view's "Back to chat" button names those keys when you hover it, and
  ⌘K lists Back to chat while one is open. ⌘[ is the browser's Back, and from the chat it goes
  back through the chats you've opened (11.9, below).
- **Back and forward through chats** (11.9, Liam's choices, all as recommended): ⌘[ and ⌘], like a
  browser, for hopping to a linked chat and back.
  - **One Back:** ⌘[ closes Settings, Usage or the inspector first, as it did, and from the chat
    goes back a chat. It's one command, so there's no key clash, and it kept its ID
    (`back-to-chat`), so keys you gave it still work. Esc still only closes the view.
  - **What counts:** every chat you open (the sidebar, ⌘K, ⌘1 to ⌘9, a linked chat's chip, a
    link). A run of ⌃Tab, or of ⌥⌘↓ and ⌥⌘↑, is one stop, where you stopped, and a run that ends
    where it started adds nothing. A new chat (⌘N) is a stop, which becomes its chat once you send.
    Opening another chat after going back drops what you went back past. Deleted chats are passed
    over; archived ones still open. The last 100 stops, for the session only
    (`shared/chat-history.ts`).
  - **Where:** the keys; ⌘K ("Back to “Plans”", "Forward to “Tax notes”", naming the chat); a
    mouse's side buttons; and ‹ › in the header beside the title, shown once there's somewhere to
    go and dimmed on the side with nowhere, each naming its chat and keys when you hover it.
- **Holding a shortcut runs it once,** apart from the ones that move through a list (⌃Tab, ⌥↑,
  ⌥↓, ⌥⌘↑, ⌥⌘↓), which keep going while you hold them. Holding ⌘⇧C doesn't stack up "Reply copied." toasts,
  and holding ⌘↩ doesn't paste twice. A command says so with `repeats`.
- **A text box with text keeps its editing keys.** ⌫ or an arrow with ⌘, ⌥ or ⇧ (⌘⌫ deletes to
  the start of the line, ⌥← goes back a word) goes to the text box you're in while it has text,
  even when a command has those keys (`editsText` in `shared/shortcuts.ts`). Apart from ⌥⌘↑ and
  ⌥⌘↓ (11.6), which do nothing more in a text box than ⌘↑ and ⌘↓.
- **Delete chat has no default keys.** It had ⌘⌫, which deleted the chat from an empty composer,
  and that was easy to hit by accident: you clear a line and press it once more out of habit.
  Undo only lasts a few seconds. Delete is in ⌘K and the sidebar's menu, and Settings can still
  give it keys, ⌘⌫ included.
- **While ⌘K or a menu is open, the keys are its own.** Only ⌘K (to close it) and ⌘/ (to switch
  to the cheat sheet) still work, so ⌘R in ⌘K can't regenerate the reply behind it
  (`commandForKeys` in `shared/shortcuts.ts`).
- **Settings covers the chat,** so the chat's commands don't apply there, by shortcut or in ⌘K:
  ⌘R, ⌥↑ or Delete chat won't act on a chat you can't see. Nor do Provider and Model, which pick the
  chat's model as the header does. App commands (New chat, Appearance, Expand) still work. So does
  ⌃Tab, which opens the chat.
  - Stop (⌘.) is a chat command too, so it waits until you're back in the chat. "Running…" still
    lists what's running.
- **A shortcut inside the window that types needs ⌘ or ⌃.** A letter, digit, punctuation, Space,
  Enter or Tab with only ⇧ or ⌥ is refused, so ⇧A still types A, ⌥E still starts an accent and ⇧↩
  still starts a new line. ⌥ or ⇧ alone is fine with ⌫, an arrow or a function key (⌥↑ selects a
  message). Ones that older versions let you record are turned off (`typesText` in
  `shared/shortcuts.ts`).
  - A global shortcut can be keys that type, like ⌥Space, a common choice for an app you summon:
    you set it up to take those keys everywhere.
- **A new default gives way to your own shortcut.** If a later version adds a default whose keys
  you've already given another command, global or in-window, that default is left off, and Settings
  shows it as None. Once you give those keys to something else, the default comes back.
  - That works because settings.json keeps only the shortcuts you set (`settingsToSave` in
    `shared/settings.ts`), with an empty one for a shortcut you turned off. A default left off isn't
    saved as off, and a default that changes in a later version reaches you, unless you'd set that
    command yourself.
- **Labels and menus read shortcuts from Settings,** like "New chat (⌘N)" in the header, so a
  changed shortcut shows as changed.
- **New default shortcuts are checked against macOS and our menu.** None of ⌘⇧C, ⌘R, ⌘\\, ⇧⌘M, ⌃⌘M,
  ⌥⌘↩ or the global ⌃⌥Q is a system-wide shortcut (Lock Screen is ⌃⌘Q), and the Edit menu uses
  none of them. In development, Reload moved
  to ⇧⌘R, since ⌘R regenerates.
- **⌘\\ hides the expanded window's sidebar** until you press it again or quit. The small window
  has no room for one, so there ⌘\\ (or ⌘K's Show sidebar, also found as "chat list") shows the
  chat list as a modal instead (Liam, 19 December 2026: "i want it shown as a modal on compact
  view"; a panel sliding in from the left was the first try). Its search has the keyboard. Picking
  a chat or New, Esc (once more after clearing a search), ⌘\\ again or a click outside closes it,
  and so does leaving the chat for Settings or expanding the window. **↑ and ↓ go through its
  rows and Return opens one** (Liam: "can arrows up/down move the chat up/down?", "then enter to
  open"), as in ⌘K: it starts on the open chat, or a search's first result, stops at the ends,
  and the row it's on is marked as ⌘K marks its own. The expanded sidebar's search box keeps
  its arrows for the text.
- **Shortcuts follow the key's position, not its letter** (`KeyboardEvent.code`), the same as the
  recorder. On a layout like Dvorak, ⌘K is the key where K is on a US keyboard.

### ⌘K and Settings

- **Every command is in one list,** `shared/commands.ts`, and ⌘K reads it. Each says where it runs
  (`main` or `window`), whether it applies right now (`when`), and its in-window shortcut. The list
  is in `shared/` rather than `core/` because `when` is a function and can't cross IPC: the UI
  checks it against its own state, so ⌘K updates while open (Stop goes the moment a reply ends).
  A window command started from main (a global shortcut, the tray) shows the window and reaches
  the UI as a `run-command` event. A command that fails shows its error as a toast, wherever it
  was started from. Toggles with two meanings are either two commands with opposite
  `when`s (Archive, Unarchive) or one with a title that changes (Expand, Collapse).
  - A button that does what a command does runs the command (`runCommand`), so the header, the
    tray, Esc and ⌘K all take the same path and check the same `when`. `runCommand` takes a
    `CommandId`, so a button naming a command that doesn't exist fails typecheck; an ID from data
    (a saved shortcut, a list row) goes through `isCommandId` first.
  - **Every button that acts on the chat or the app has a command** (8.15's audit). That added
    Jump to latest message, Edit queued message, Stop side by side and Turn request recording on
    or off. Buttons on one message (Copy as JSON) moved to 8.15d's actions for the selected
    message. Ones on a table, image or attachment inside it (Copy as CSV, Save image, Describe)
    still have only their buttons (Ongoing), and Settings rows wait for "every setting reachable".
  - **A command that doesn't apply says why, once you search for it** (`why`). Typing "compact"
    in a short chat lists "Compact chat · needs a longer chat", dimmed, after the commands that
    apply, rather than nothing. Searching for it means two letters or more, each word starting
    one of its words or a typo of one (`startsWords` in `shared/fuzzy.ts`): in Review 1, "e" added
    17 dimmed rows and "cop" added Compact chat, by letters picked out of it. Before you type the
    list stays as it was, and only commands with a reason worth reading have one (no reply yet,
    nothing pinned, only in the expanded window, the model doesn't think). None show while Settings covers the chat, where every chat command would
    say the same. The row uses the command's name, since a label can read what only exists while
    it applies ("Next branch (2 of 3)").
  - A title ends with "…" when it opens something to pick from or type into first (a ⌘K page,
    Settings, the save dialog, the find bar), as macOS menus do. A label that shows the current
    value instead ("Model: Opus", "Appearance: System") doesn't: the value already says there's a choice.
  - A toast is a sentence and ends with a full stop: "Reply copied.", "Archived “Plans”." Ones
    that change the chat list (Archive, Unarchive, Delete) have Undo.
  - A toggle's icon in ⌘K shows what it will do, like its title: Collapse has the collapse icon.
  - Whether a message can be edited or rerun is decided in one place (`shared/message-actions.ts`)
    for its buttons, the keys for a selected message and ⌘K.
- **⌘K has a look of its own** (Liam, 22 December 2026: "boring and bland", most of all in dark).
  Each row's icon sits in a small tile tinted by what the command is about: blue for the window,
  purple for the look, pink for the model, amber for chats, orange for copying and attaching,
  green for folders and data, red for deleting, grey for the rest, chats and settings
  (`commandTile` in `palette/icons.tsx`, in the tags' colours so light and dark both read). The
  highlight is the usual grey with the brand's thin bar on its left. It jumps from row to row: it
  slid at first, as Raycast's does, and Liam didn't like the effect (23 December 2026). A command naming its value
  ("Appearance: Dark") shows the value on the right, muted. Section names are small capitals; the
  panel has a softer, deeper shadow and in dark a light top edge; the preview's found message is a
  grey card with the brand's bar, not a red wash.
- **⌘K matches fuzzily, forgives typos, and ranks what you pick often and lately first**
  (8.15b). Each word you type has to match, in any order (`shared/fuzzy.ts`):
  - **Through `nearmatch`** (Liam's own small library, no dependencies): at the start of the text
    best, then at the start of a word, then inside one, then with a typo, ignoring case and
    accents. A typo is one letter added, dropped, changed or swapped; words of 5 to 8 letters may
    have one and longer words two, so "setings" and "regnerate" work while "pin" never matches
    "pun". An exact match always beats a typo.
  - **Failing that, as letters in order that start at a word** ("nwc" for New chat), ranked below
    every match above, and only within one field (below), never across them.
  - **A command matches by what it says now, its name and its aliases,** each its own field, so
    "choose provider" finds "Provider: Anthropic" and "dark" finds Appearance. The aliases are a
    built-in list on each command (`aliases` in `shared/commands.ts`); a test keeps any word from
    belonging to two commands, or repeating the command's own name.
  - **A whole name or alias beats a word match:** typing exactly one of a command's fields ranks it
    above commands where the words only match ("reset" is Start over, above Actual text size's
    "reset zoom"; review of #638). The same in the / menu, where a name is a field of its own.
  - **Picks are scored by how often and how lately** (`shared/frecency.ts`): each pick adds 1 to a
    score that halves every three and a half days, so a command you use daily stays near the top
    and one you stopped using fades over a week or two. Picks in ⌘K count, and a / command's
    counts for its ⌘K command (31 December 2026), but not shortcuts or buttons: a command you have
    a key for doesn't need to be near the top. Kept in `state.json`
    (up to 300, faded ones dropped); the last-10 list older versions kept carries over.
  - **Before you type,** the commands you've picked most come first, then the rest in their
    order. **Once you type,** the best match comes first and the score only breaks ties, so a
    favourite never jumps above a better match. Models and saved prompts rank the same way, and
    so do chats within each kind of search match (titles, then messages, then archived); before
    you type, chats stay newest first. "Model: …" keeps the provider's order until you type.
- **A prefix narrows ⌘K to one kind of thing** (8.15c): `>` commands, `@` chats, `/` saved
  prompts, `#` models, typed as the first character. It becomes a chip before the search ("Chats"),
  the rest of what you type searches only that kind, and the whole list shows rather than the top
  five (chats up to "Open chat…"'s 200). Backspace in an empty search takes the chip away. `/`
  matches the composer, where it lists saved prompts too. The cheat sheet lists the four.
- **A word and a colon opens a list** (Liam, 21 December 2026): `model:` (or `models:`) opens
  "Model: …", which lists every connected provider's models, the chat's first; `thinking:` (or
  `reasoning:`) opens the thinking levels. What you type after the colon searches the list. Only
  where the command applies, so `thinking:` on a model that can't think stays a search. The cheat
  sheet lists both.
- **⌘K suggests what fits the moment** (8.15c). Before you type, a Suggested group of up to three
  sits above the commands, only when one fits, most pressing first: Stop while a reply runs, Retry
  after an error, Continue a cut-off reply, Paste last reply when it's meant to replace text you
  selected in another app (⌃⌥A), and for the selected message, Actions for selected message…,
  Rerun with model and Fork from here. They're left out of the Commands below, so nothing shows
  twice. Not mixed into the list: a heading says why they're first (`suggestedCommands` in
  `shared/commands.ts`).
- **A result in ⌘K has actions** (8.15d), like Raycast's action panel: ↩ does the main thing, and
  ⌘↩ (or →, when the cursor is at the end of the search) lists what else you can do with it. The
  footer says so (12.19a); the highlighted row said "⌘↩" too until that was one key too many on
  the row (Liam's list, 18 December). Backspace in an empty search goes back to the list, with what you'd
  typed.
  - **A chat:** open, rename (opens it first), archive or unarchive, fork the whole chat, export,
    open in your editor, delete (with Undo).
  - **A model:** use it in this chat, make it the default for new chats, answer side by side with
    it, rerun the reply with it.
  - **A saved prompt:** run it, edit it (Settings opens with its editor showing), copy its text.
  - **The selected message** (⌥↑) has an "Actions for selected message…" page, also suggested
    first while one is selected: copy and paste it in each form its buttons offer (Markdown, JSON
    for a structured reply, plain text), edit, regenerate or retry, rerun with a model, pin,
    remember, fork from it, delete the version. These were the per-message buttons ⌘K couldn't
    reach before (8.15a left them for here).
  - What a row is comes from its value (`chat:<id>`, `model:<provider>/<model>`, `prompt:<id>`,
    `targetOf` in `shared/palette-targets.ts`); the actions are in `palette/actions.tsx`.
- **Previews in ⌘K** (8.15g, `palette/preview.tsx`). Liam's choices, all as recommended: in the
  expanded window only, ⌘K widens with a pane beside the list previewing the highlighted row; the
  small window keeps the narrow list. Always on there.
  - **A chat:** its title, project or folder, model and when it was last active, then its last
    four messages, each cut to four lines. A search hit in an older message shows that message,
    marked, and the one after it (its row's value names the message: `chat:<id>@<message>`).
    A chat you've opened shows the messages it has loaded; another's are fetched once its row has
    been highlighted for a tenth of a second, so arrowing past rows fetches nothing (Review 3).
  - **A model:** its price (or "Your plan", "Free, on this Mac"), its context and longest reply
    (a row each), whether it thinks, sees images and reads PDFs, and its description. Labels and
    values are two columns, the values from the left, so a long one wraps under itself rather than
    ragged against the right edge.
  - **A saved prompt:** its text, model, own system prompt, reply shape and files. **A persona:**
    its system prompt, model and thinking.
  - Not settings or commands: their rows say enough.
- **Settings in pages** (12.20, Liam's choices, all as recommended). Settings was one scroll of 21
  sections; now it's ten pages, one at a time, like System Settings (`shared/settings-pages.ts`):
  Providers; Chat (with saved prompts, personas and memory); Projects (with tags and the vault);
  Appearance; Shortcuts; Tools (with MCP servers, skills and plugins); Audio; Usage; Privacy (with
  Data); General (with Developer).
  - **Finding a page:** in the expanded window they're listed on the left, ↑ and ↓ moving between
    them; in the small window a menu at the top picks one. Not ⌘[ and ⌘], which are Back and
    Forward through chats. Settings opens on the page it was last on until pockagent quits; ⌘K's
    jump to a setting, Add key, a saved prompt's or a project's editor open their own page. A
    `Section` draws itself only on its page, so the sections and ⌘K's names for them are as they
    were.
  - **A search** (Liam, 27 December 2026): at the top of the page list in the expanded window, above
    the page in the small one. It has the keyboard as Settings opens, unless Settings opened at
    something (⌘K's jump, Add key, a prompt's or project's editor); Find in chat's keys (⌘F) in
    Settings give it back. It searches the list ⌘K's settings use (`shared/settings-search.ts`):
    pages by name, then settings, then shortcuts; "shortcut for …" puts the shortcuts first, and
    settings are still searched with every word, as "api key" also reads as asking for a shortcut.
    What it finds replaces the page, which stays mounted so a half-filled form keeps its text,
    and emptying the search puts the page back where it was scrolled. Each row has its page's
    tile, where it is ("Tools › MCP servers") and what it's set to. ↑↓ and ↩, or a click, open
    the page or the setting's row, and the keyboard goes to the row's control (from ⌘K too). Esc
    empties the field first, then leaves Settings as before. Picking doesn't flip a switch, as
    ⌘K does: you're in Settings to see it. What's typed is in the store (`settingsQuery`), and
    every way to a page or a setting empties it in the same render, so nothing lands on a page
    hidden under the results.
  - **Hints are two lines at most** in the small window, rewritten rather than hidden. The detail
    that went is in these decisions.
  - **Tools for people:** each of pockagent's tools has a plain name and a line (`forPeople` on its
    definition: "Read web pages", "Run your shortcuts"); the model's name for it is the row's
    tooltip and the tool log's. Each switch says what it does: "Asks first; on, it doesn't".
  - **The recovery code,** until it's saved, is an amber card at the top of Privacy: "Save your
    recovery code: without it, a new Mac can't read your chats".
  - **The rows that didn't fit** (Review 1): Add another key sits just under what's connected; MCP
    servers, Skills and Plugins say what they are and offer Add in their heading rather than a
    first row that repeated the title; Skills has a search and a count past six; Backups' Choose…
    sits beside its hint while backups are off; Quick answers' model and thinking are a row each;
    the spending limit says "None" only in its field; and shortcut keys use the UI's font, an unset
    one a dashed "Set…" slot.
- **Every setting in ⌘K** (8.15f, `shared/setting-entries.ts`, `palette/settings-page.tsx`). Liam's
  choices, all as recommended:
  - **Typing a setting's name or a word about it** ("cache", "wrap", "dark") lists it under
    Settings, after the commands, a few at a time; `,` first lists every one (on the cheat sheet
    too). Each row says what it's set to ("On", "1 hour") and its section, greyed. Without `,` a
    setting has to match on words, as models do: "trip" put Transcribe audio with (by
    "transcription") above the chat called Trip to Lisbon (Liam's list, 18 December).
  - **Picking one:** a switch flips in place, with a toast and Undo; a choice with a few options
    (Thinking for new chats, Prompt cache, Appearance, Keep chats, Clipboard chip, Editor) lists
    them in ⌘K, the current one ticked; anything else opens Settings scrolled to its row (or its
    section), highlighted for a moment. ⌘↩ on a switch offers Turn on/off and Show in Settings.
  - **Nothing risky from ⌘K:** Local only, recording and the rest of the switches flip, as
    they're one press to undo. Keeping chats for less time, when that would erase chats now,
    opens its row instead, which says how many and asks. The recovery code, keys and anything
    that deletes only open their row.
  - A row is found by its label (`data-setting` on `Row`), a section by its title
    (`data-section`); each setting is an entry in `SETTING_ENTRIES`.
- **⌘K like Raycast** (12.19a, Liam's choices, all as recommended).
  - **A footer:** the mascot and "pockagent" on the left; on the right what ↩ does on the
    highlighted row ("Open chat", "Switch model", "Run", "Show in Settings": `enterLabel` in
    `shared/palette-targets.ts`), "Ask ⇥" on a model at the top level, "⌘↩ Actions" when the row
    has some, and esc. ↑↓ isn't said. The rows don't repeat these keys. On every list, small and
    expanded (`palette/footer.tsx`); the small window leaves out the word "pockagent", which
    pushed "Switch model" onto two lines.
  - **What matched is bold:** the letters your search matched, in commands, settings and chat
    titles, are semibold in the row's own colour, as Raycast and Linear show them
    (`matchRanges` in `shared/fuzzy.ts`, from nearmatch's ranges or the letters picked in order;
    `palette/matched.tsx`). Search snippets keep their highlight, as they mark words in a sentence.
  - **Provider: … and Model: …** show the provider's logo rather than a building and a chip.
  - **A scrim you can see in dark:** dialogs and ⌘K dim the page to 40% black in light and 65% in
    dark, with a 2px blur, where 50% barely showed on near-black.
  - **Each shortcut is a setting:** "shortcut for new chat" (or "new chat keys") lists that
    command's shortcut rows, Shortcuts anywhere and in pockagent, with their keys, and ↩ opens
    Settings at the row (`shortcutQuery`). They're listed only when you ask for a shortcut, or
    every command would show twice. A row's key is its command and where it works
    (`settingKey`), as "Tool log" is a setting and a shortcut, and New chat has two shortcuts. The
    settings 12.17 and 12.18 added (Window opens, Text size, Message font, Density) are in ⌘K too.
- **Commands that take what you type, and asking from ⌘K** (8.15e, `shared/command-args.ts`,
  `palette/argument-pages.tsx`). Liam's choices, all as recommended:
  - **Tab makes a command a chip.** On Rename chat, Remember, Pin note, Attach page or Link
    folder, Tab puts "Rename chat ›" in the search box, with the
    current value where there is one (the chat's title), and what you type is its input; ↩ runs
    it. Tab on a model makes "Ask Claude Haiku 5.5 ›": what you type goes as a new chat on it.
    Backspace on an empty box takes the chip off, as it does a scope. The footer says "Ask ⇥" on a
    model; on a command ↩ opens the same chip, so nothing says Tab there.
  - **Or type its name and a space:** "rename Tax notes", "remember I use pnpm", "pin Postgres
    16", "attach example.com/post", "cd ~/dev/mangle" and "ask haiku what's a monad?" put a row at
    the top that runs it ("Rename chat to “Tax notes”"); Tab on that row carries the text into
    the chip. While what you've typed is still part of a longer name ("rename ch"), it waits, and
    so it does while it's part of another command's name: "pin window" is Pin window, not a note
    saying "window". A model is named by a word of its
    name or ID, the one you pick most winning a tie.
  - **Ask:** once you've typed something, the last row is "Ask: <what you typed>". ↩ sends it as
    a new chat on your default model; ⌘↩ offers a quick answer (the compact answer view) or
    asking it in the chat on screen. When nothing else matches it's the only row, so ↩ asks.
    Secrets in it are masked, as a quick answer's are, and so are those in what Remember and Pin
    note keep, as Memory and Pins would ask (Review 3), the toast saying so. Not with Check for
    secrets off.
  - Not window size yet: that's its own task (Ongoing).
  - **Tab is on the cheat sheet** (⌘/) with the scopes.
  - **A row always stays highlighted.** cmdk left none when the highlighted row went (results
    arriving as you type), so ↩ did nothing; ⌘K now highlights the first row again
    (`CommandPalette.tsx`). Opening ⌘K, or another of its lists, starts at the first row, not the
    one highlighted there last time (Review 3).
- **⌘K shows five chats; "Open chat…" shows 200.** Before you type, the top level lists the
  five most recent chats under the commands; as you type, the five best full-text matches. "Open
  chat…" is a page with only chats: the 200 newest that aren't archived, then "Type to search
  4,800 older chats", and every match once you type. Rendering every row cost about 0.1 ms a chat:
  with 5,000 chats the page took 440 ms to open and 80 ms a key, and now takes 56 ms and 8 ms.
  The top level stayed fast throughout (8 ms a key). Measured in the built app (8.15b).
- **⌘K has the chat's actions:** Regenerate (Retry after an error), Continue, Edit last message,
  Rename, Delete, and Copy last reply, last code block, or the whole chat as Markdown. Each shows
  only when its button would: nothing to rerun or edit while a reply runs, and Continue only after
  a cut-off reply.
  - Rename is a page whose search box starts as the current name; Enter saves what you typed.
  - Edit last message opens the same in-place editor as the pencil button.
  - "Last reply" is the reply to your latest message, even while it's coming in. If it has no text
    (it failed, or was stopped before any), or hasn't started yet, Copy and Paste last reply don't
    show, rather than using an older reply in its place. Paste waits until the reply has finished,
    so it can't paste half of one.
  - Copy last code block takes the last fenced block of the last reply, without its fences.
  - Copy chat as Markdown (`shared/markdown.ts`) writes the title, then each message under "You"
    or the model's name, with attachments listed by name. Summaries and thinking are left out.
- **The shortcut cheat sheet is a page in ⌘K,** "Keyboard shortcuts…", on ⌘/. Being a ⌘K page means
  you can search it, and Enter runs the command (if it applies right now, and makes sense from
  inside the window: not Show or hide pockagent, ⌃⌥A or ⌃⌥S, which work on other apps). It reads each command's
  keys from Settings, so a changed shortcut shows as changed (`shortcutRows` in
  `shared/shortcuts.ts`).
  - Five groups: Anywhere (the global shortcuts), In pockagent, then the keys that aren't
    commands: Selected message (C, E, R, P, ⎋), Find in chat (↩, ⇧↩, ⌘G, ⇧⌘G, ⎋) and Typing (↩ sends,
    ⇧↩ new line, ⎋, ⌫ in ⌘K). Only commands with a shortcut are listed.
  - ⌘1 to ⌘9 show as one row while their keys follow on from each other; change one and all nine
    are listed.
  - The last row opens Settings to change them.
- **Getting around in ⌘K:** Next unread chat opens the newest chat with a reply you haven't seen.
  Running… lists the workers running, the chats with a reply or summary running, and the chats
  waiting on a merge, another chat or a timer. Reopen deleted chat brings back the
  last chat you deleted, for as long as the app stays open. Undo on the toast also reopens the chat
  if it was open when you deleted it.
- **App actions in ⌘K:** "Appearance: …" is a page with System, Light and Dark. Add API key opens
  Settings with the add-key form showing; the key is typed there, never into ⌘K, so it stays a
  password field. Connect Claude Code and Refresh models show their progress as a toast.
  - There's no "Theme: …" yet, since Mangle is the only theme.
  - Open data folder shows the data folder in Finder. Copy diagnostics copies the app and OS
    versions, which providers are connected and how many models each has, and the settings that
    matter for a bug report, with the data folder written with ~ for your home folder. It leaves
    out keys, accounts, the system prompt and chat content (`core/diagnostics.ts`).
- **⌘K has Compact chat and Copy summary of chat.** Compact only shows when there's something older
  than your latest message to summarise, and not while a reply is running. Copy summary works on
  any chat with messages, shows "Summarising the chat…" while it waits, and copies from main, so
  the summary isn't offered back as a clipboard attachment the next time the window opens. In a
  compacted chat it folds in the latest summary, so it still covers the whole chat.

We set our own app menu: only Quit and the Edit menu (which ⌘C, ⌘V and ⌘Z need in text fields), plus
Reload (⇧⌘R) and DevTools in development. Electron's default menu was active before, and its ⌘R reloaded the window.

### Export, bookmarks and the vault

- **Export chat and Open in editor** use the same Markdown, built in main from the saved chat
  (`core/chats/export.ts`), so the UI only sends the chat's ID. The file is named after the chat.
  - Export asks where to save it, starting in Downloads. The window stays open behind the dialog.
  - Open in editor writes a fresh copy to a temp folder (one per chat, so two chats with the same
    title don't collide) and opens it. It's a copy to read, edit or search; Save As keeps it.
    Each time it empties the folder first (bar a Continue on… handoff waiting there, 8.8), and
    deleting the chat deletes the folder, so the chat's text doesn't stay on disk after it. Every
    chat's folder is emptied at launch too (Review 3 of Phase 8), for chats that went another way:
    a temporary one, or one Keep chats erased.
  - Settings picks the editor: the default app for Markdown, VS Code, Cursor, Zed, Sublime Text
    or TextEdit. macOS opens it by bundle ID, wherever it's installed. All of them are listed, and
    one that isn't installed says so when you try. ⌘K names it: "Open chat in Zed".
- **Export part of a chat** (11.10, Liam's choices): ⌘K's Export… (it was Export chat…) asks
  what, then where.
  - **What:** the message selected with ⌥↑ (or the one whose ⋯ → Export… you picked), alone or,
    for a reply, with its question (Liam: "should be an option", as there are times you want the
    question too); everything from that message on; the last reply, alone or with its question;
    and the whole chat. A reply's question is the message of yours before it.
  - **Where:** Copy as Markdown, Save as a Markdown file… (as Export chat did) and Open in the
    editor Settings picks (the default app for Markdown, which is where Obsidian or Typora come
    in), the same as Open chat in editor. Save to the vault joins them with 11.11, so Export…
    shipped first. Backspace on where goes back to what.
  - A part is the same Markdown as the whole chat: the title, then each message under who wrote
    it, named after the chat, with what you sent while a reply worked (9.5) as yours, between its
    text. Main builds it from what's on screen, a reply side by side with another included
    (Review 3 of Phase 11), so the window sends only which part (`ChatPart`, `shared/markdown.ts`).
    Linking a chat in full (8.4) and handing it on (8.8) take the branch the model sees.
- **Bookmarks** (11.12, Liam's choices, all as recommended): a message, or an image in one, you
  mark to find again. A pointer into the chat, where the vault (11.11) keeps a copy outside it.
  Whole chats joined them on 27 Dec 2026 (see Bookmarked chats), and ⌘B lists both.
  - **From:** a message's ⋯ (Bookmark / Remove bookmark), B on a message selected with ⌥↑ (with C,
    E, R, P and O), ⌘K's Bookmark message (the selected message, else the last reply), and an
    image's menu (Bookmark image). No button on every message. A bookmarked message shows a filled
    bookmark beside its buttons, which takes it off; an older reply's buttons show on hover, so
    until then its mark shows alone where they go (Review 3 of Phase 11). An image has a small
    one in its corner, and its button's name says "(bookmarked)".
  - **The icon:** the bookmark is now bookmarks'. Keep this chat, which had it, moved to a
    save-to-disk icon, with the same name and place.
  - **It stays on that version:** a bookmark marks the message as you saw it. Editing or
    regenerating makes another version and leaves it where it was; opening it shows its version's
    branch, as a search hit does. A version erased for good takes its bookmark with it; a deleted
    chat's are hidden and come back with Undo. Fork and Move to a new chat don't copy them.
  - **On the row:** `messages.bookmarked_at` and `attachments.bookmarked_at`, so deleting, Undo,
    the purge and keeping a temporary chat carry them with no more code. A temporary chat's are
    listed while it lasts and kept with it.
  - **Bookmarks… (⌘B)** lists them newest first under the bookmarked chats (an image with its
    thumbnail), searched by their words, the image's name or the chat's title, done chats
    included; picking one opens the chat at the message, and an image in Quick Look. ⌘⌫ or ×
    takes one off, with Undo.
- **The vault** (11.11, `core/vault/vault.ts`; Liam's choices, all as recommended): a folder of
  Markdown files, one for each thing you save from Export… → Save to your vault.
  - **One file per save,** named after the chat and the day ("Tax 2026-12-14.md", then "… 2.md"),
    never written over. Not a file per chat that grows: pockagent would have to edit files you
    may have changed yourself. What you saved is yours to move, edit or delete.
  - **Front matter** says where it came from: the chat's title, the models that answered, when it
    was saved (local time), a `pockagent://` link back to the chat (10.5; none for a temporary
    chat, which is gone once you leave it), its tags, and `source: pockagent`. Values are written
    as JSON, which YAML reads, so Obsidian shows them as properties and the tags as tags (what
    its tags can't have, like spaces or `&`, becomes `-`). Then the same Markdown as Export….
    Saved… also reads a value as Obsidian writes it back once you edit a property: in single
    quotes, or bare.
  - **No folder until you pick one:** Settings → Vault starts empty, and the first Save to vault
    asks for a folder (an Obsidian vault works as it is). Settings shows it, with Show, Change…
    and Remove, which only forgets it: the files stay. A folder that's gone, or one pockagent can't
    write to, says so when you save; Saved… with no folder offers to choose one.
  - **⌘K's Saved… searches it,** not chat search, which stays about your chats: the notes
    pockagent saved there (`source: pockagent`, so the rest of an Obsidian vault is left out),
    newest first, matching every word in their title or text, the newest 500 files read.
    Picking one opens it in the editor Settings picks, as Open chat in editor does; its front
    matter's link goes back to the chat.
  - The window names a note only by its file name, and main opens nothing outside the folder,
    nor a link in it to a file outside.

### Moving around

- **⌃Tab switches chats in the order you used them,** like ⌘Tab for apps. One ⌃Tab flips to the
  chat you had open before; keep holding ⌃ and each Tab goes one further back, and ⌃⇧Tab goes the
  other way. The order holds still until you let go, and only the chat you stop on counts as
  opened (`shared/recent-chats.ts`).
  - The order is the chats you opened this session, then the rest of the sidebar in its order. It
    isn't saved: after a restart, the sidebar's order is close enough. Archived chats are skipped.
  - It opens each chat as you pass it rather than showing a list first, so it works the same in
    the small window, which has no sidebar.
- **⌘1 to ⌘9 open the first nine bookmarked chats** (see Bookmarked chats), in the order you put
  them, skipping done ones. Until 27 Dec 2026 they opened the sidebar's first nine, pinned chats
  first and then the newest; once the sidebar had no Pinned section, the newest moved too much to
  give a key. They work the same in the small window, which has no sidebar. Not the ⌃Tab order:
  that changes every time you switch, so ⌘2 wouldn't stay put.
  - They're nine commands, but Settings shows them as one row, "Go to bookmarked chat 1–9": the
    keys you press for chat 1 (⌃1, say) set all nine. ⌘K leaves them out, as it does ⌃Tab.
  - If their keys stop following on (changed in settings.json, or by an older version that listed
    them one by one), Settings lists all nine. Keys for chat 1 that end in 1 join them up again.
- **⌥⌘↓ and ⌥⌘↑ go down and up the sidebar** (11.6, Liam's choices, all as recommended), one chat
  at a time, and keep going while held. ⌃Tab goes by when you used chats; these go by where they
  sit. The keys pair with ⌥↓ and ⌥↑, which do the same for messages.
  - **They follow what the sidebar shows:** newest first, bookmarked chats where they fall, within
    its project or folder filter (8.7). Its search doesn't change them. The small window, which has
    no sidebar, goes by the same list.
  - **They stop at either end** rather than wrapping round, so holding the keys can't race back to
    the top. From a new chat, or one not in the list (archived, or outside the filter), ⌥⌘↓
    starts at the top and ⌥⌘↑ does nothing: a new chat sits above the list.
  - **They work while you type** (see the next rule): a text box does nothing more with ⌥⌘↑ than
    with ⌘↑, so these two are let through.
  - Not in ⌘K, like ⌃Tab: Open chat… is the way to a chat from there. macOS and our app menu
    leave both free.
- **⌥↑ and ⌥↓ select a message,** with a ring round it and its buttons showing. The selected
  message has the keyboard, so plain letters act on it: C copies it, E edits it, R regenerates it
  and P pastes it back, each only where its button would work (E on your last message, R on the
  last reply, until branches exist, and P on a finished reply). O opens its attachment as clicking
  it would (Quick Look, the page, a folder's tree); with several, it lists them under the chips to
  pick one with ↑↓ and ↩, and the message keeps the keyboard when the list closes. Letters typed
  in the list are for the list, not the message (they used to reach it, so C copied it). Esc, or
  ⌥↓ past the last message, goes back to the composer; so does saving or cancelling an edit.
  Clicking elsewhere lets go of the selection.
  - **⌘K keeps it,** so its commands for "the selected message, else the last" (Fork from here,
    Rerun with model, Previous and Next branch) act on it, and the message gets the keyboard back
    when ⌘K closes. Before 8.15c, opening ⌘K took the keyboard away and that let go of it, so those
    commands always acted on the last message. Any dialog keeps it the same way.
  - ⌥↑ from the composer starts at the last message. With a draft in the composer, ⌥↑ moves the
    cursor instead (see above).
  - The letters follow the key's position, like shortcuts. They're not commands, since a shortcut
    needs a modifier; the cheat sheet lists them under "Selected message".
- **⌘F finds in the chat with the CSS Custom Highlight API, not Electron's `findInPage`.**
  `findInPage` searches the whole page, so it also matches what you've typed in the find box, and
  each search moves focus out of the box. Instead `components/FindBar.tsx` walks the text in the
  message list, `findMatches` (`shared/find.ts`) finds the query, and `CSS.highlights` colours the
  ranges without changing the page.
  - **It counts in the messages, and highlights on the page.** Only the messages near the screen
    are on the page, so "3 of 40" comes from each message's text: yours as you wrote it, a reply's
    Markdown as the text it shows (`messagePieces`). Going to a match keeps its message on the
    page, then scrolls to it. Counts are kept per message, so a streaming reply only recounts
    itself.
  - It ignores case, and finds a match across bold or code inside a paragraph, but not from one
    paragraph into the next. Button labels ("Copy", "Regenerate") and a code block's language
    aren't searched.
  - ↩ or ⌘G goes to the next match, ⇧ the previous, and the current one scrolls into view. Esc
    closes it. ⌘F while it's open selects the search to type over.
  - It searches again as a reply streams in, but stays on the match you're on.
  - Thinking, tool calls, attachments' names and summaries aren't searched.
  - Opening another chat closes it.
- **Buttons hidden until you hover also show when you tab to them:** a message's actions (and when
  it's selected with ⌥↑), and a sidebar row's ⋯ button.

## Storage

- Chats are stored locally in SQLite with full-text search.
- Everything goes through a `ChatStore` interface, so an account-backed store can replace it later.
- Built for future sync:
  - IDs are UUIDs.
  - Every record has created, updated and deleted timestamps.
  - Deletes are soft, and purged for good (attachments and search index included) 30 days later.
    The purge runs at launch and once a day.
- **chats.sqlite is encrypted** (7.4) with SQLCipher 4's scheme, through
  `better-sqlite3-multiple-ciphers` (better-sqlite3 built with SQLite3 Multiple Ciphers, same API,
  same prebuilt Node-API binaries), in place of `better-sqlite3`. Every page is encrypted, the
  write-ahead log too, so any app or backup that can read the folder sees noise.
  - **The key** is 32 random bytes, used raw (`PRAGMA key = "x'…'"`), so opening skips
    SQLCipher's passphrase stretching: a random key doesn't need it. It's made on first launch and
    kept in `database.key`, encrypted with safeStorage (the Keychain), as API keys are
    (`core/storage/database-key.ts`). It's always on: there's no setting, since there's nothing to
    choose.
  - **A plain file from before is encrypted once, in place,** at launch (`encryptInPlace` in
    `core/storage/encryption.ts`): out of WAL mode, `PRAGMA rekey` rewrites every page encrypted
    over the plain one, and the result has to pass `quick_check` with the same number of chats,
    messages and attachments. A copy is kept while that runs and put back if it fails; after, the
    copy is overwritten with zeros and deleted, so no plain copy is left behind (as far as a
    copy-on-write disk allows: FileVault covers the rest). The app has never been released, so
    this only matters for our own data.
  - **A run cut off partway** (a crash, a power cut) leaves its copy, `chats.sqlite.encrypting`,
    and the next launch finishes the job first (Review 1): if the file opens whole, plain or with
    the key, with the copy's row counts, the copy is erased; if not, the copy goes back (any
    journal or log beside the file is removed first, since SQLite would apply it to the copy) and
    it's encrypted again. A copy cut short means it stopped before touching the file.
  - **Without the key, it never starts over by itself:** if the Keychain can't decrypt
    `database.key`, or the key is gone, while the database is encrypted, or the key doesn't open
    it, the app asks for the recovery code (7.17, below), and the chats stay as they are until you
    pick. It never makes a new key over an encrypted file. When nothing is encrypted yet (the file
    is plain, empty or missing, with no copy mid-encryption), a key it can't read is replaced with
    a new one: nothing used it. The key file is written through a temporary file, so a crash can't
    leave half of it (Review 1). The logic is `core/storage/database-key.ts`, with the Keychain
    passed in, so tests can play another Mac; `main/database-key.ts` only hands it safeStorage.
- **The recovery code** (7.17) is the way out when the Keychain can't help: a new Mac, or a lost
  Keychain entry. Without it, either loses every chat.
  - **It's the key itself, written out** (`core/storage/recovery-code.ts`): the 32 bytes plus 3
    bytes of SHA-256 checksum in Crockford's base32, 56 characters in 14 groups of 4
    (`QM30-5YZS-…`). There's no I, L, O or U, and typing one of the first three reads as the digit
    it looks like; case, spaces and dashes don't matter. The checksum catches a typo before
    anything is tried (one in 16 million gets through, and then the database itself says no). The
    raw 64-hex key works too. Not a password-protected file: a code in your password manager is one
    thing to keep rather than a file and a password, and it needs no crypto of our own.
  - **Settings → Privacy → Recovery code → Show…, or ⌘K → Recovery code…, any time.** Anyone who
    can open the app can read the chats anyway, so showing it again risks nothing, and you can
    save it later if you skipped it. Copy marks the clipboard concealed
    (`org.nspasteboard.ConcealedType`), as password managers do, so clipboard managers leave it out
    of their history.
  - **One nudge, no quiz:** the Settings row says "Not saved yet" until the code has been shown or
    copied once for this key (`recoveryCodeSaved` in state.json). A fresh start makes a new key, so
    it says so again. It can always be shown again while this Mac works, so checking you typed it
    down adds friction for little.
  - **And a card in a new chat** (pre-release review, 21 December 2026): Settings → Privacy is
    easy never to open, and losing the Keychain entry is ordinary (resetting a forgotten Mac
    password starts a new login keychain), while backups open with the same key. So once you
    have 3 saved chats and the code isn't saved, an amber card at the top of an empty chat says
    "Save your recovery code" with Show code… and Later (`RecoveryNudge`, `AppState.recoveryNudge`).
    Later puts it off a week (`recoveryNudgeLaterAt`); showing the code ends it. Not in a
    temporary chat. It sits above the greeting, which centres in the room left; a window too short
    for both (under 480 points) keeps the card. Each new chat starts with the last answer, so the
    greeting doesn't jump as the card comes back (review).
  - **When the chats can't be unlocked at launch,** a small window opens instead of the app
    (`main/unlock-window.ts`, the app's own page as `#unlock`): it says why (the Keychain can't
    read the key, the key is missing, or it doesn't open them) and where the chats are (Show in
    Finder, rather than the full path broken over five lines, 12.16), and offers:
    - **Unlock:** enter the code. Only a code that opens the chats is saved, encrypted for this
      Mac's Keychain, and the app opens as usual from then on. Moving to a new Mac is copying the
      data folder across and entering the code once.
    - **Start fresh…:** asks first, then moves the chats aside, still encrypted, as
      `chats-locked-<date>.sqlite` (with its log, and `database-locked-<date>.key`), and opens the
      app with none and a new key. The code still opens the old file: quit, put it back as
      `chats.sqlite`, and the app asks for the code (the new key doesn't open it).
    - **Quit,** leaving everything as it was. Quit is an outlined button and Start fresh… a red
      outlined one, as it sets the chats aside (12.16); both were bare text.
  - **A new code** (7.20, Liam's choices), for one that leaked: New code… in the Recovery code
    dialog, or ⌘K → New recovery code…. It asks first, Cancel focused: the current code stops
    opening the chats, and a backup from before (Time Machine, a copy of the data folder) still
    opens only with it, so keep it as long as you keep the backup. Then the dialog shows the new
    code and says to replace the old one in your password manager. Showing it counts as saved, as
    for the first code.
    - **The chats are rekeyed in place,** on the open database (`SqliteChatStore.rekey`): every
      page rewritten with the new key, free ones too, with the write-ahead log emptied before and
      after, so no page is left on the old key. It runs on main's thread, which does nothing else
      meanwhile: about 9.5 seconds a GB, measured at the final review on a 1 GB scratch database
      (attachments live in the file, so a few hundred MB is ordinary). So past about 3 seconds the
      question says how big the chats are and how long it takes, and that pockagent stops
      responding until it's done (`privacy.chatsSize`). The log grows to the file's size while it
      works, so it needs that much free disk; without it the rekey fails and the old key stays.
      Moving it off main's thread waits (ROADMAP Later).
    - **In WAL mode, a crash leaves one key or the other.** The rewrite only counts once it
      commits, so a run killed partway leaves the file whole on the old key, and one killed after
      leaves it whole on the new. 7.4's rollback journal would leave a hot journal instead, which a
      read-only check can't open with either key (tried by killing a 200 MB rekey at random).
    - **The new key is saved first,** as `database.key.new`, and replaces `database.key` once the
      chats open with it (`replaceKey`). A crash between the two leaves both, and the next launch
      keeps whichever opens the chats (`finishNewKey`). One the Keychain can't read is left for
      the recovery code to settle, and Start fresh moves it aside with the rest.
    - **The code counts as unsaved while it's made** (final review): a crash after the chats are
      on the new key, before its code is shown, keeps that key at the next launch, so Settings
      says to save the code rather than trusting the old one you have. A rekey that fails puts
      back what it was.
  - **Try again** (pre-release review) starts pockagent again (`relaunch`): for a Keychain
    question answered no (the window says so, and to choose Always Allow), or a `database.key` put
    back from Finder. A new process, not another try in this one: Electron sets up its Keychain
    access once, so after a no it would fail again without asking (Electron's docs; review).
  - **Other failures, which a code can't fix** (the Keychain unavailable, the file locked by
    another program or too damaged to open), were an error box and Quit at every launch, with
    Restore a backup inside the app they stopped. Now a message box (`askWhenChatsWontOpen`):
    Try Again, Show in Finder, Start Fresh… (asks first, then moves the chats aside with their
    key, as the unlock window does, so the app opens and a backup can be restored), or Quit.
    Start Fresh only when there's a chats.sqlite and the Keychain works, since a new key needs it.
  - **Never stuck without a window** (pre-release security review, 21 December 2026). Tried on
    scratch copies, page by page:
    - **A damaged file** (a page overwritten, the file cut short) mostly opens, then failed in
      `recoverInterrupted` or the purge, which ran before the window and the menu bar icon existed
      and outside any catch: pockagent ran on with neither, holding the single-instance lock, so
      opening it again did nothing. Both are caught now: the app opens, and a toast says some chats
      can't be read and to restore a backup (Settings → Data). Only for SQLite's `SQLITE_CORRUPT`
      or `SQLITE_NOTADB` (`startupProblem`): another program writing to the file (`SQLITE_BUSY`)
      or a full disk says to quit what has it open and restart, since restoring loses chats newer
      than the backup (review). Anything else that stops `start()` shows an error box and quits,
      never a silent hang. While the chats are being unlocked, opening pockagent again brings its
      question forward, and each message box takes focus again (after Show in Finder, Finder is in
      front of an app with no Dock icon).
    - **A new key isn't dropped while the chats can't be reached** (review): after New recovery
      code was cut off between rekeying and renaming, a launch with the file locked by another
      program deleted `database.key.new`, the only key to the chats, whose code you'd never seen.
      `finishNewKey` and `replaceKey` now drop it only on "file is not a database", and otherwise
      keep both keys and say the chats can't be opened right now. Recovering with a code says the
      same, rather than that the code is wrong.
    - **A key file the Keychain decrypts to something that isn't a key** reads as unreadable, so
      the unlock window asks for the code (review).
    - **Damage to the file's first page** reads as "file is not a database", the same as a wrong
      key: SQLCipher can't tell them apart. The unlock window says either may be the cause; Start
      fresh, then Restore, is the way back from it.
    - **Another program holding the file locked, or a file pockagent can't read,** used to read as
      a wrong key too, so the unlock window asked for the code and offered Start fresh. Only
      SQLite's `SQLITE_NOTADB` (and a key that isn't 64 hex characters) counts as a wrong key now
      (`openError`, `isNotADatabase`); anything else says to quit what has the file, with Try
      Again (below). SQLite waits 5 seconds for a lock first.
    - **The key file and JSON files are fsynced** before they're renamed into place
      (`writeSynced` in `core/lib/json-file.ts`): a power cut could keep the rename but not the
      bytes, leaving an empty `database.key`, `keys.json` or `settings.json`.
  - **Older builds can't open it.** Once a build with this has run on a data folder, a build from
    before 7.4 sees "file is not a database". Run older branches with `POCKAGENT_DATA_DIR`.
  - To look inside with another tool (DB Browser for SQLite's SQLCipher mode, the `sqlcipher`
    shell): decrypt `database.key` with safeStorage, then `PRAGMA cipher = 'sqlcipher'; PRAGMA
legacy = 4; PRAGMA key = "x'<key>'"`.
- **Keep chats for a set time** (7.3, Settings → Privacy → Keep chats): Forever (the default), 30
  days, 90 days or 1 year, counted from a chat's last message, so a chat you still use is never
  erased however old it is. Bookmarked chats are never erased by it.
  - **Past that, a chat is erased for good** at the next purge, archived ones too, with its
    attachments, pins and search entry. Its usage log stays (no text), so what was spent still counts.
  - **What you delete goes sooner too:** with a period set, deleted chats and messages are erased
    at the first purge once they've been deleted an hour (`KEEP_DELETED_BRIEFLY_FOR`), rather than
    30 days later, so nothing you deleted outlives the setting. The hour leaves Undo and "Reopen
    deleted chat" their time. Deleted saved prompts keep the usual 30 days: they aren't chats.
  - **A shorter time asks first** when it would erase chats now ("Erase 42 chats?", Cancel
    focused), and is applied at once when you confirm. A longer one, or Forever, just applies.
  - **Erased means unreadable from the file:** `secure_delete` overwrites deleted rows with zeros,
    and after removing anything the purge optimizes the full-text index, which otherwise only marks
    a row deleted and keeps its words until its segments merge. Then it checkpoints the write-ahead
    log and empties it (`wal_checkpoint(TRUNCATE)`): the zeroed pages only reach the file at a
    checkpoint, and the log keeps older copies of them until then (Review 1). Tests read the file
    back to check, the encrypted one too, decrypting its pages with the key: encryption doesn't
    change what `secure_delete` leaves, it just encrypts the zeros.
  - **Not the chat on screen, or one replying:** the purge (daily, or when you shorten Keep chats)
    leaves those, and the count in "Erase 42 chats?" doesn't include them. They go at the first
    purge after, if still unused. Before Review 1, a chat you were reading could vanish under you,
    and your next message failed.
- **Export everything and import it** (11.4, `core/storage/export-file.ts`; Liam's choices, all as
  recommended): Settings → Data, or ⌘K's Export everything… and Import a pockagent export….
  - **What:** your chats, archived ones too, with their branches, attachments, bookmarks, tags,
    pins and tool log, and your saved prompts, personas, projects and memory. Not API keys (locked
    to this Mac's Keychain), settings, the usage log or clipboard history, so an imported chat
    costs nothing in this Mac's usage dashboard: what it spent counts where it was spent. Deleted
    things waiting for Undo or the purge stay out.
  - **The file** is a zip: `pockagent.json` has the rows as the database keeps them, so nothing is
    lost and it needs no format of its own to keep up, and each attachment is a file under
    `files/`. Written a piece at a time, so a big export never sits in memory whole, and one that
    fails partway (a full disk) is removed rather than left to fail at import. It isn't
    encrypted, as an exported Markdown file isn't, so Settings says to keep it somewhere safe;
    backups with a password are 11.7's.
  - **Versions:** it records how many of the database's migrations it had. A newer pockagent
    imports an older export, the columns it lacks taking their defaults; an older one refuses a
    newer export ("Update pockagent to import it") rather than lose what it can't read.
  - **Importing adds what isn't here, by ID,** so importing the same export twice adds nothing:
    new chats, and the new messages of a chat that went on elsewhere (with their files, pins and
    tool runs), which then shows the export's newest. A project for a folder that has one here,
    and a memory with the same words, are left out too. Bookmarked chats go after yours, in their
    order. Nothing here is changed or replaced. A chat you deleted here, still waiting for Undo
    or the purge, comes back, as it would once purged (end-of-phase review: after Delete all
    chats, importing your own export said everything in it was here already).
  - **It says first, then adds:** picking the file opens a dialog ("It adds 412 chats, new
    messages in 2 chats you have and 14 memories."), and Import adds it in one transaction, with
    a toast and Undo, which takes back every row it added, with anything since in a chat it added
    or under a message it added (which would otherwise hang from nothing, out of sight). A chat it
    brought back is deleted again, as before, and a chat of it on screen is left for a new one.
  - **ChatGPT and Claude exports** were planned for 11.4 too. Left for later (Liam: "not that
    important atm"); ROADMAP's Later has them.
- **Backups** (11.7, `core/storage/backups.ts`; Liam's choices, all as recommended): Settings →
  Data → Backups.
  - **What:** a copy of `chats.sqlite`, still encrypted with its key, and `settings.json`, in a
    folder of its own ("pockagent 2026-12-14 09.30", with `backup.json` saying when, how many
    chats, and which key opens it as a hash, `keyId`, so a list of backups needn't open each one:
    in iCloud Drive that would download them all). Safe to keep in iCloud Drive: without the key
    it's noise. API keys stay in this Mac's
    Keychain, so they aren't in it, nor are MCP secrets.
  - **How:** `VACUUM INTO` on a read-only connection of its own, in a worker thread: a consistent
    copy even while a reply is being saved, encrypted with the same key. SQLite's backup API
    refuses an encrypted database. The copy has to open with the key before it counts.
  - **When:** off until you choose a folder, which backs up at once. Then once a day while
    pockagent is open (a day after the newest backup in the folder, looked at soon after launch
    and each hour), keeping the newest 7, and Back up now. Turn off forgets the folder and keeps
    the backups. A new recovery code (7.20) backs up at once, since older backups only open with
    the old code.
  - **Each Mac's own** (end-of-phase review): the day and the 7 count only backups made with
    this key, so two Macs backing up to one iCloud folder don't skip each other's days or remove
    each other's backups, and the 7 from before a new code stay as they are. An old backup that
    won't go is tried again next time rather than costing the new one. A folder that's gone or
    can't be written to says so in a sentence, once until that changes.
  - **Restore replaces** your chats and settings with the backup's (11.4's Import is the way to
    merge): Settings → Data → Restore… lists the backups, newest first, and Choose another backup…
    picks one elsewhere. pockagent restarts, and the swap happens at launch before anything opens
    the chats (`finishRestore`), setting aside what was there as
    `chats-before-restore-<date>.sqlite`, with a copy of its key and the settings, so nothing is
    lost. A toast says where. The backup is copied in before anything is set aside, so one that
    can't be read at launch (iCloud Drive offline, say) leaves today's chats as they were and
    says so. In dev, pockagent quits rather than restarts, since a restart would look for the dev
    server that quit with it: run `pnpm dev` again.
  - **On another Mac** (or a backup from before a new code), the backup doesn't open with this
    Mac's key, so Restore asks for its recovery code and checks it opens the backup first; its key
    waits beside it (`database.key.restore`) and takes over at the restart; restoring one of this
    Mac's removes a key left from a restore that didn't go ahead. The welcome screen has
    Restore your chats from a backup… too. pockagent doesn't go looking through your folders for
    backups.
  - A backup from a newer pockagent is refused ("Update pockagent first").
- **Temporary chats** (7.2) are kept in memory only: a second SQLite database opened as
  `:memory:` (with `temp_store = MEMORY`, so big sorts don't spill to temp files either).
  `WithTemporaryChats` (`core/storage/with-temporary-chats.ts`) puts it and `chats.sqlite` behind
  the one `ChatStore`, and sends each call to the store holding the chat, message, attachment or
  pin it names. Nothing of the chat reaches the disk, and quitting (or a crash) takes it with it.
  - **Starting one:** the "Temporary" switch in a new chat's header, before you send, or ⌘K "New
    temporary chat" (⇧⌘N). The header and the empty chat say it's temporary. ⌘N starts an
    ordinary chat again, and so does ⇧⌘N in one (Liam), which ⌘K then calls "Leave temporary
    chat": before you send, it turns the new chat ordinary and keeps what you've typed; after, it
    leaves it as ⌘N does. Its mark is a ghost (Liam's list; a dashed speech bubble before), in the
    header's chip and on ⌘K's row.
  - **It's marked quietly** (30 December): the chip is dashed, faintly filled while on, with the
    ghost in the accent colour and the word grey; the empty chat's line is grey too, and its mascot
    wears a charcoal balaclava under the red cap. The word, ghost and line were all red before,
    which Liam found "too in your face", and with a red accent the dashed chip looked like the
    missing-folder warning. The masked mascot before wore a grey cap and a blue face mask, which
    read as a bandana.
  - **It ends when you leave it,** one at a time: opening another chat, ⌘N or ⇧⌘N deletes it, and
    the toast's Undo opens it again. Main erases it for good 30 seconds later, once Undo has had
    its time. Quick answers open a chat of their own, so they count as leaving it too.
  - **No list shows it:** not the sidebar, ⌘K's chats, ⌃Tab or ⌘1–9 (`isListed` in
    `shared/recent-chats.ts`), and search and ↑'s history only read saved chats. It can't be
    archived.
  - **Keep this chat** (the header's save-to-disk icon, a bookmark until 11.12, or ⌘K) copies its
    rows to `chats.sqlite` as they are, under the same ID, branches, attachments, pins and
    bookmarks included, and it's an ordinary chat from then on.
  - **It still reads your memory,** and "remember …" still saves the fact, since you asked for
    that. Prompts, personas and memory live in the saved store. Its usage is logged (tokens, model
    and chat ID, no text), so the dashboard and spending limits count it. It gets a title as any
    chat does.
  - **A notification says nothing of it** ("Temporary chat: Your reply is ready."): macOS keeps
    what notifications say in Notification Center, on disk.
  - What you do on purpose still writes: Export, Open in editor, Fork and Move to new chat (both
    make a saved chat), Continue on… with the whole chat (a file for the other app to read,
    cleared at launch), an attachment you open (a copy in the temp folder, cleared at quit), and
    audio you attach, written to the temp folder while the Mac transcribes it (7.7), deleted after
    and cleared at launch and quit.
    Apple Intelligence takes the chat on the helper's stdin, so nothing is written. Claude Code runs with `persistSession: false`, so it
    keeps no transcript. Images and previews come over the app's own schemes, which Chromium
    doesn't cache on disk (Review 1 checked the data folder).
  - **Undo after the erase** says the chat is gone rather than opening an empty one: hovering the
    toast keeps it up past its 30 seconds. Keep changes the chat list at once, so leaving right
    after can't delete it as temporary (Review 1).
- The chat list is sorted by each chat's newest message, not `updated_at`. Renaming or restoring a chat
  has to change `updated_at` for sync, and shouldn't move it to the top.

## Settings

- **Preferences** (`settings.json`) are a zod schema in `shared/settings.ts`. Each field has its own default,
  so a new setting or one bad value never resets the rest. The file keeps only what you changed, so
  defaults that change later still reach you.
- **Things the app remembers** (model lists, window sizes, how to reach Claude Code) go in `state.json`, apart
  from preferences. v1's combined file is split on first launch.
- **Global shortcuts** are saved by command ID. Commands come from one list (`shared/commands.ts`), so a new
  command can get a rebindable shortcut by setting a `globalShortcut`.

## Look and feel

### Themes and colour

- **Themes from Liam's apps** (18 December 2026, Liam: "can we make an eqipd, channelloop,
  drawzilla and other themes?"). Three more themes beside pockagent, each from that app's own
  colours:
  - **eqipd:** its teal buttons on a cool grey with navy text and coral links in light; its mint
    on true black with near-black cards in dark. The teal is a step darker than eqipd's #0f9d8c,
    so white text on it passes.
  - **ChannelLoop:** its logo's yellow (#f6c73b) with black text on buttons, Tailwind's neutral
    greys, white at 10% for edges, on #0a0a0a. ChannelLoop is dark only, so light mode is ours:
    warm white, yellow buttons, and a dark gold for yellow text, focus and switches.
  - **drawzilla:** its blue (#2563eb in light, so white text passes) on the canvas's paper,
    the logo's pink for links, and its midnight navy in dark, where buttons are light blue with
    navy text.
  - **One list of themes,** `shared/themes.ts` (id, name, colour, a line about it). Settings, ⌘K,
    the settings search and the saved setting all read it, so a new theme is a CSS file, its
    import and one line there.
  - **Settings shows a card per theme,** a small chat drawn in that theme's own colours (each card
    sets `data-theme` itself), light or dark as the window is. The hint under Theme says what the
    chosen one is. Two names fit the old side-by-side choice; five didn't.
  - **A test checks every theme** against WCAG AA (`core/themes.test.ts`): text 4.5:1 on what it
    sits on, edges, switches and focus 3:1, worked out from the CSS files, with no exceptions.
  - **Mangle's theme went** (Liam: "Mangle and eqipd seem too similar?"): both were teal on grey.
    Nothing was released, so a saved "mangle" isn't moved; it falls back to pockagent. Mangle's
    card in Settings → General stays.
- **Your own accent colour** (18 December 2026, Liam: "add to default/mangle"), under Theme in
  Settings → Appearance: Theme (its own), Mac (System Settings → Appearance's accent, followed
  live), or Custom, from the Mac's colour picker. Saved as `accent`: "theme", "mac" or `#rrggbb`.
  - **Worked out, not picked colour by colour** (`shared/accent.ts`): the send button's icon is
    white, or near-black on a light accent. Buttons with words on them, and the accent as text,
    links and focus, are moved toward black (light) or white (dark) until they're 4.5:1 on the
    theme's card and page, as the themes' own colours were darkened by hand. A test runs it over
    a spread of colours, the Mac's accents among them, in light and dark.
  - **pockagent keeps its black buttons and grey selection**, so there only the send button,
    focus, the open chat's bar and links change. The other themes' buttons, switches, selection
    and your messages' bubbles take the accent too, since theirs were their brand colour
    (`fills` in `shared/themes.ts`).
  - **Applied over the theme** as variables on the page, read against the theme's own surfaces,
    so it follows a change of theme or light and dark. The theme cards in Settings keep their
    own colours, so you can see each one as it is.
  - **Not on the lock screen**, which shows before settings open; it keeps the theme's colours.
- **Your own themes** (19 December 2026, Liam: "Should we ship with an 'Add' button to create
  your own and name it?"). A "New theme" card after the themes in Settings → Appearance opens an
  editor: a name, the theme it starts from, an accent (Theme, Mac or Custom), a background tint
  (None, Warm, Cool or Custom) and links (Theme or Custom), with a card at the top drawn as it will
  look. Saved in settings as `customThemes`; `theme` is a built-in id or one of theirs.
  - **A few choices, worked out, not every colour.** Each theme has about 30 colours in light and
    30 in dark; setting each makes unreadable themes easy and Settings long. The tint leans the
    window (8%) and cards and fields (4 to 10%) toward its colour, halved until the base theme's
    text, field edges and off switches still pass; the accent and links are then worked out
    against the tinted surfaces as Accent colour is (`shared/custom-themes.ts`). A test runs every
    base, light and dark, through a spread of tints, accents and links against the same WCAG
    pairs as the built-in themes. Setting every colour yourself stays theme files (Later).
  - **A theme of yours has its own accent,** so the Accent colour row gives way to "Your theme"
    with Edit… and Delete while one is chosen. Right-click its card for Edit…, Duplicate and
    Delete. Deleting the chosen one goes back to the theme it started from, and a toast offers
    Undo, so no Delete needs asking first. Settings search's Theme choices list yours too.
  - **The lock screen** draws a theme of yours as the theme it starts from: its own colours are
    in settings, which it shows before.
  - **Starts from is a menu,** since four names side by side don't fit the small window. The
    editor starts from what you have now: the chosen theme, with your accent colour.
  - **In ⌘K** too: "Theme: …" names yours, and its page lists them after the built-in ones, each
    with its accent's dot.
- **Black and red** (12.7, Liam's choices, all as recommended). The default theme, `pockagent`
  (`themes/pockagent.css`), is black and white with the red of the mascot's cap (`#ef3d3f`; a
  step darker, `#d63335`, in light so it reads as text on white).
  - **Buttons are black in light and white in dark,** like Linear's; red marks the brand: the send
    button (Button's `brand` variant) and keyboard focus. It marked what was selected too (the open
    chat, ⌘K's current row) and a switch that's on, until 12.27 calmed it (below). Removing is red
    too, always outlined (12.4), so a red
    button never means "go". Links in replies are the link colour (the text colour in pockagent's
    own theme), underlined in that colour at 40% and solid on hover (and Settings' links too since
    Review 2, as `text-link`). The underline was red until Liam's list of 19 December 2026: under
    white text it looked like a spelling mistake. Also, fields focus in grey, the composer's
    border turns grey rather than red when focused, and the usage chart is black or white: red on
    any of those read as an error. Cheap models and "Your plan" are green (`success`) since
    Review 2: the rename from teal had made them the red of "Very expensive".
  - **Dark is near-black graphite,** not pure black: `#0c0c0d` behind, `#161618` cards and
    `#1c1c1f` menus, so menus and ⌘K lift off the page, still a little translucent for vibrancy.
  - **Colours by job, not by name:** `brand`, `brand-text`, `on-brand`, `success` (a diff's added
    lines, a running server: green, so they don't turn red), `switch-off` and `link` join the
    shadcn set; `teal` is gone from the code. Unread and failed chats were both red dots, so a
    failed one shows a warning sign.
  - **Every pair passes WCAG AA** in light and dark: text 4.5:1, controls 3:1, a switch that's off
    among them. Mangle's text colours were darkened to pass too; its teal fills keep their look.
    Code's comments and numbers didn't (comments 3.4:1 in light) until Review 2 darkened them.
  - **Mangle stays** as a second theme: Theme in Settings → Appearance and "Theme: …" in ⌘K, with
    each theme's colour beside its name. (It went in #368, too like eqipd's.)
  - **13px UI, 14px messages:** `text-sm` is 13px, as in Mac apps; replies, your own messages and
    the composer are `text-md` (14px), their size before. Inputs are 13px at every width, not
    shadcn's 16px below 768px.
  - The menu bar's unread dot was still teal until 12.11b redrew it.
- **Appearance settings** (12.18, Liam's choices, all as recommended), in Settings → Appearance
  and ⌘K:
  - **Text size, 90% to 140%,** in steps of 10, with ⌘+ (⌘=), ⌘− and ⌘0, the Text size row's −
    and +, and "Bigger text" and "Smaller text" in ⌘K. A toast says the size, and at either end
    says it's the largest or smallest. Every type token in `styles.css` is times `--text-scale`, so
    all text grows while spacing, controls (the send button stays 28 px) and the sidebar's width
    stay put, which zoom wouldn't. `--text-scale` is a registered property, so the text eases to
    its new size in 150 ms; with Reduce Motion it changes at once. The reading column keeps
    its width, so bigger text fits fewer words a line. macOS doesn't tell other apps its own text
    size, so this is pockagent's alone.
  - **Message font:** System (SF Pro), Rounded (SF Pro Rounded) or Serif (New York), for
    messages and the composer; the UI stays SF Pro and code SF Mono. Both are macOS's own but
    private to its frameworks, so Chromium can't name them (`ui-rounded` and `ui-serif` fell back
    to SF Pro and Times). Main serves the Mac's own files as `pockagent-font://` (`main/fonts.ts`,
    three fixed paths, read-only), and `lib/fonts.ts` adds the faces once one's picked: nothing
    is downloaded or bundled, and a Mac without one falls back to SF Pro or Georgia. The rounded
    file is its tighter Display cut, so Rounded is opened up with 0.025em of letter spacing.
  - **Density:** Comfortable, or Compact: sidebar rows (32 → 22 px), Settings rows, ⌘K rows and
    the space between messages (24 → 14 px) get tighter; controls keep their sizes (`compact:`
    variant in `styles.css`).
  - **No accent colour yet:** task 27 first decides what red should mark.
- **Provider logos** (12.8, Liam's choices, all as recommended). Each provider's logo sits beside
  its name: the composer's model button, where the logo stands in for the provider's name (Liam,
  after seeing it; 12.10 then folded the provider into that button),
  Settings → Providers, the default model menu, ⌘K's provider and model pages, the add-key form,
  the welcome screen, and a reply or side-by-side column that names its model.
  - **The logo is part of the provider:** `logo` on its definition in
    `core/ai/models/providers/`, which reaches the UI through `ProviderInfo`. `ProviderLogo.tsx`
    draws it hidden from VoiceOver, as the name beside it says it. A brand's mark is SVG markup in
    its own colours (`brand`, made by `brandMark` in `logo.ts`), with a second for dark mode where
    the brand has one; our own are path data on a 24-unit square in the text colour. An extra key or login shares its provider's; a removed key's comes
    from its kind (`useProviderLogo`).
  - **Which marks:** each brand's mark in its own colours (13.8, Liam: "if we're using real color
    logo for anthropic, lets do for other models and providers too"), as every brand guideline we
    could read forbids recolouring one: Anthropic, OpenAI, SpaceXSI and Ollama black, or white in
    dark mode; Claude's spark orange; Gemini's spark in its gradient; OpenRouter's glyph Grape, or Volt
    in dark mode; LM Studio's colour app icon. OpenRouter's, LM Studio's and SpaceXSI's come from
    their brand pages, the rest from Lobe Icons (MIT). Gradient ids are made unique per logo (`{id}` in the
    markup), as two logos on a page would otherwise share one. Claude Code shows Claude's spark
    and Codex OpenAI's blossom, as their makers' products. Apple doesn't let other apps use its
    logo, so Apple Intelligence is a chip, and Mock a flask, both Lucide outlines (`lines`).
  - **A key's name can be cleared,** back to plain "Anthropic" (`useInlineEdit`'s `allowEmpty`);
    an extra key's still needs one.
  - **Removing a key with chats asks where they go** when another key of the same provider is
    connected: "Move to Anthropic" (the default, with a menu when there are several), or "Leave
    them" on the removed key, where each says so when you send. Archived chats move too
    (`core/chats/move-chats.ts`), each on the same model; a moved chat's next message starts
    cold, as the prompt cache belongs to the old account. With no other key, Remove asks again
    as before.
- **Calmer red, firmer edges** (12.27, Liam's choices, all as recommended; from Review 3, where the
  blind scorer read an enabled setting as a warning and measured control edges at 1.2 to 1.7:1).
  - **Switches that are on** are the primary buttons' black in light and white in dark
    (`--switch-on`, with a dark knob in dark). Mangle keeps its teal.
  - **What's selected is grey,** between hovering and pressing, in the text colour: the open chat,
    ⌘K's row, a menu's highlighted item, chats picked with ⌘-click. The open chat kept a thin red
    bar on its left edge, for the brand, until the sidebar's rows became two lines (Liam's list).
    ⌘K's highlighted row has that bar since ⌘K's new look (below); its grey stays.
  - **Edges of 3:1:** fields, outlined buttons and the composer have a border of 45% black in light
    and 40% white in dark (`--input`), 3.3 to 3.8:1 against cards, the page and menus. Cards and
    dividers keep their quiet line. Focused, a field's border is the text colour at 80%, firmer than
    at rest; Increase Contrast goes to 65% and 60%. Fields' dark fill stays a faint 5% white.
- Themes are CSS-variable files, so more themes are easy to add later.
- **The menu bar icon is a face in a backwards cap,** drawn from `resources/logo.svg` by
  `scripts/make-icons.py`. While a reply runs its eyes blink; a glance (eyes left and right) is
  drawn too, and `main/tray.ts` can switch to it in one line. The app icon (Finder, notifications)
  is the same face in colour with thicker lines (Liam, 20 December 2026), from
  `resources/app-icon.png`, and a smaller version
  (`resources/mascot.png`, with its background cut away) greets you on the welcome screen and in an
  empty chat.
  - **The empty chat's mascot is alive** (Liam, 2 + 4 of four ideas): it pops in as each empty chat
    opens (200 ms, a slight overshoot; only a fade with Reduce Motion), blinks every 3 to 7 s and
    now and then twice (130 ms; not while the window is hidden), and drops its eyes to the composer
    while you type, back a second after you stop (`useTyping` in `App.tsx`). Only keys count:
    dictation, a suggestion or a draft put back change the text without anyone typing.
    `make-icons.py` splits each mascot into its face and its eyes (`mascot-face.png`,
    `mascot-eyes.png`, and the pair in a balaclava), so only the eyes move, and stops if an eye box
    cuts through anything but white face, or if the balaclava's eyes, looking down, would leave its
    eye opening. Both pairs stay drawn and inlined, so
    turning temporary never puts one face's eyes on the other for a frame. With Reduce Motion it
    doesn't blink or look. The other mascots (QuickView, ⌘K, unlock, welcome) stay still: one lively
    one is enough. Eyes that follow the pointer were the other idea, but at 48 px they'd move 2 px
    and it watches the mouse everywhere.

### Components and consistency

- **Anything you can click shows the pointing hand** (Liam's list, 19 December 2026: "can hovering
  over clickable items make cursor: pointer?"). The app had kept macOS's arrow everywhere, as
  native apps do. Now buttons, links, menu and ⌘K items, tabs, switches, disclosure triangles and
  clickable rows (a sidebar chat, an attachment) show the hand; disabled ones keep the arrow. One
  rule in `styles.css` covers them by element and role, and the few places that set the arrow
  themselves now set the hand.
- **Toasts are small pills** (Liam's list, 17 December 2026, Liam's choices, both as recommended:
  a pill, and white). The toast was a card as wide as the small window and about 100 px tall for
  one line, and a second one left the first's edge showing above it. Liam found it too big and
  ugly.
  - **A pill as wide as its words,** at most 440 px, centred over the composer, 34 px tall for a
    line. Two lines (a description, or a long message) keep the rounded ends.
  - **White in light mode,** like the composer and the menus, with a soft shadow and a faint edge;
    dark mode keeps its raised grey with a 3:1 edge. 12.32 had made it dark in light mode, because
    the white card read as part of the composer under it (1.1:1). The pill's shape and shadow set
    it apart now, and the dark one was the heaviest thing on a light page. Its edge is still about
    1.1:1, which the scorers may mark down.
  - **Undo is a word in the pill,** underlined, not a button; so are Open usage and the others. An
    error's icon is red.
  - **One at a time:** a new toast takes the last one's place (`visibleToasts={1}`) instead of
    stacking.
  - A toast's second line was Sonner's fixed dark grey, unreadable on the dark toast; it takes the
    pill's text colour at 75%.
  - **After the blind review** (Liam's list, all as recommended): the pill's text and its action
    follow Text size (`--text-sm`; Sonner's were a fixed 13 px); Increase Contrast gives its edge
    45% (`--toast-border`), as every other border; a warning's icon is amber (amber 700 on the
    white pill, 400 on the grey), as an error's is red; it sits 16 px above the composer, not 8.
    The spending warning is one line, "84% of your $10.00 monthly limit · Open usage"
    (`spendingToast`), where it was a four-line card; the limit's row in Settings says it only
    warns, and the notification keeps the full sentence (`spendingWarning`). A copy that fails
    offers Try again, so the error says what to do next. The second round: toasts stay six
    seconds, not Sonner's four, so Undo and Try again can be reached (pointing holds them), and a
    failed reply's card says Try again, as the rest of the app does, where it said Retry.
- **The composer's row** (12.10, Liam's choices, all as recommended). It was persona, provider,
  "/", model and "Thinking: …", which squeezed the small window.
  - **One model button:** the provider's logo and the model's name ("Sonnet 5.5", with a named
    key's name after it: "Sonnet 5.5 · Work"); the tooltip and VoiceOver say both in full. Its
    menu lists this provider's models under its name, then each other connected provider, whose
    models open in place under it: a submenu beside the menu didn't fit in the small window.
    Picking one switches the provider and model together. Side by side with… and "Add …" end it.
    Tabs took the other providers' place on 26 December (One picker, below).
  - **Thinking is a lightbulb** and the level ("High"), only the lightbulb at Default, with
    "Thinking: Default" as its tooltip and name. Folded into the model menu on 26 December.
  - **Describe only when it can work:** the composer chip's Describe button and the ⋯ item show
    only when a connected model sees (`useCanDescribe`, asking the same `pickDescriber` as main,
    now in `shared/model-picks.ts` with `pickSmallModel`). A saved prompt's new image is saved
    as it is when none can, rather than trying and toasting for each.
- **One picker for the model and thinking** (Liam, 26 December: two pickers, and switching from
  Claude Code to Codex meant scrolling to the foot of the menu). The model button says the level
  after the model ("Opus 5.5 · High" with a lightbulb; nothing at Default), and the lightbulb
  button is gone.
  - **A tab for each connected provider** along the top of the menu, in Settings' order so each
    keeps its place: logos, so a row holds them in the small window, and the heading under them
    names the open one. Tabs that share a logo (Codex and an OpenAI key) have their names on, to
    tell apart. A dot marks the chat's own. Clicking one, or ← and →, shows its models without
    switching; picking a model switches the provider and model together. It opens on the chat's
    provider.
  - **Nothing moves as you switch** (Liam: "I HATE the way the size of it is jumping around").
    The open tab's name beside its logo wrapped the row differently for each tab, and the menu
    took each list's height, half as tall for Apple Intelligence's one model. Now a tab is the
    same width open or not, and with more than one provider the menu has one height (60% of the
    window, or the room above the button), the list scrolling inside it. An open tab isn't bolder
    either, which widened a named one.
  - **Over the composer, its width** (Liam: "change size/placement at different widths"), as the
    @ and / menus are: its left edge and width are the composer's, 8 pt above it, measured as it
    opens. Out from the button, it was a 22rem box that ran past the small window's composer and
    sat narrow in the expanded one. Where the composer is 460 pt or wider (the expanded window's
    is 30rem or more), the providers are a named list down the side of the models rather than a
    row of logos on top, so two with the same logo are told apart at a glance.
  - **The thinking levels at the foot**, nearest the button, as one row (Default, Off, Low,
    Medium, High, Max, less the ones the model doesn't take). The tabs and the levels stay put
    while the models between them scroll. Picking a level leaves the menu open, to pick a model
    too. It reads as a macOS segmented control, "Thinking" before it in words, the picked level
    raised and lighter than the track in dark mode too (28 December, Liam picked it from four
    mockups: the lightbulb on its own and the darker, sunken pick looked off). Pointing at a level
    only brightens its name; a box or ring there read as a second pick. What a level is for is
    its tooltip, not a line under the row, so the foot is one line. Where the foot is narrower
    than 24rem (the narrowest window), or a model shows seven levels, the lightbulb stands in for
    the word, and the levels have no side padding, so Medium and Default aren't cut off. While
    another provider's tab is open, the levels are dimmed and the tooltips add that they're for
    the chat's model and a model you pick keeps the level.
  - **VoiceOver:** each tab and each level is a choice of its own (`menuitemradio`), named and
    marked when picked. ↑ and ↓ go through them with the models; ← and → on a tab switch tabs and
    stay on the tabs, and on a level pick the one beside.
  - **All of it from ⇧⌘M** (Liam: open it from the shortcut and change the thinking and the model,
    in this provider or another). It opens on the model in use. ↑ and ↓ pick the model, ← and →
    the provider (onto its models), Tab goes between the models and the levels, ⇧← and ⇧→ step
    the level from anywhere in the menu, and ↩ picks the model and closes it. Used from the
    keyboard (⇧⌘M), a line under the levels shows Model ↑↓, Provider ←→ and Thinking ⇧←→ as
    labels and keycaps, the way ⌘K's footer does, for as long as the menu is open. Opened with a
    click, a key pressed later doesn't add it, which would move the menu under the pointer. Tab
    and ↩ are left out for room; plain text with every key looked cramped (Liam).
- **One set of sizes** (12.4a, Liam's choices, all as recommended). Every size comes from a scale
  written at the top of `styles.css`, so pages match:
  - **Type:** `text-2xs` (11px: hints, counts, badges), `text-xs` (12px), `text-sm` (14px: the
    UI), `text-base` (16px: replies), `text-lg` (18px). These are today's sizes, named; the
    one-offs folded in (10px tags and 12.5px code went to 11 and 12). `text-2xs` takes its
    parent's line height, as the `text-[11px]` it replaced did. Mac-sized type (13px body) waits
    for the new look (12.7) or the font size setting (12.18).
  - **Corners:** `rounded-sm` (6px: chips, small icon buttons, badges), `-md` (8px: buttons,
    inputs, menu items), `-lg` (10px: cards, code blocks, groups of rows), `-xl` (14px: menus,
    dialogs, the composer, the window) and `-full` (pills, switches, round buttons). The 4px
    `rounded`, `rounded-xs` and 16px `rounded-2xl` went onto them.
  - **Control heights:** `control-xs` 24, `control-sm` 28, `control-md` 32 and `control-lg`
    36px (`h-control-sm`, `size-control-md`…). Button's sizes xs, sm, md and default match them,
    and icon-xs to icon likewise; `size="sm"` with `h-7` (26 buttons) is now plain sm, and the
    old 32px sm is md. Inputs, selects and small round buttons use the same tokens.
  - **Checked by pixel:** the same seeded data captured on main and on 12.4a: 90 of 168
    screenshots identical, the rest only the folded sizes (code a half pixel smaller, so long
    replies scroll differently) and the corners.
- **One set of states** (12.4b, Liam's choices, all as recommended). Hover is grey (`bg-muted`)
  and pressing a step darker (`bg-pressed`, a theme colour); the teal tint (`bg-accent`) only
  means selected or highlighted: the open chat, ⌘K's current row, a menu's keyboard choice.
  Keyboard focus is one 3px ring, the shadcn components' own and, for everything else, a base
  `:focus-visible` outline that looks the same. Disabled is half opacity.
  - **One look per kind of control:** a value that opens a menu is a `MenuButton` (the value
    and the composer pickers' ⌄); a setting that's on or off is a switch ("App you came from"
    was a Show/Never menu); removing (Delete, Remove, Disconnect, Delete all) is Button's
    `destructive-outline`, bordered with red text, and filled red only when `ConfirmButton`
    asks; a few options side by side are `Segmented` (Appearance, the spending limit's day or
    month, the add-key form's providers), a radio group moved through with the arrow keys and as
    tall as the controls beside it. Skill and plugin rows centre their switches like every row.
    A dialog's Cancel (and Back, Copy) is `outline`, as Connect and Rename are; it was grey
    filled in six dialogs and plain in one (Review 1).
  - **`ConfirmButton` says its question to VoiceOver** through a polite live region (Review 1):
    a focused button whose name changes from "Delete" to "Delete persona?" isn't read again.
  - **Settings rows are groups** named by their label and described by their hint, so VoiceOver
    says "Prompt cache, 1 hour, pop-up button" rather than a bare "switch, off".
- **One spinner, one empty state, one error box** (12.5, Liam's choices, all as recommended).
  - **The spinner** (`ui/spinner.tsx`) is macOS's eight spokes in the text colour, turning a
    spoke at a time; under Reduce Motion it pulses instead. It replaces lucide's two circles in
    17 places, Sonner's loading toast among them. `Loading` adds "Loading…" to a list that's on
    its way, but only after 300 ms, so one read from disk in a moment doesn't flash it: the
    usage page, the tool log and OpenRouter's model chooser.
  - **The empty state** (`EmptyState.tsx`) is a line saying what's missing, a hint and one
    button when there's one thing to do. A search that finds nothing (the sidebar, ⌘K, the quick
    answer's actions, the model chooser) says "Nothing matches “…”" and offers Clear search; a
    sidebar filter with no chats offers Show every chat. ⌘K's pages keep their own hint for an
    empty search. No providers already went straight to adding one (Welcome, and Settings opens
    the add-key form), so that stays.
  - **The error box** (`ErrorBox.tsx`) is the red-tinted box with what you can do on its right,
    for something that failed: a reply, the quick answer, a request in the inspector, an MCP
    server. A reply that failed before writing anything keeps its ⋯ and Inspect in the box
    rather than alone on a row under it. A form's mistake is a `FieldError`: red text with the
    same icon, read out as it appears.
  - **Waiting with a reason:** Claude Code takes about 1.5 s to start, so its typing dots say
    "Starting Claude Code…" until the first words, in chats and the quick answer.
  - **Waiting for the first words** (12.13, Liam's choices, all as recommended). The typing dots
    are gone. One line of muted text, with a band of the text colour sweeping across it
    (`.shimmer`), says what the reply waits for: "Waiting for Sonnet 5.5…", "Starting Claude Code…" on a
    harness, and after 5 seconds how long it's been ("… 7s"), so a stuck reply doesn't look calm
    (`Waiting.tsx`). The seconds aren't read out, or VoiceOver would count along. With Reduce
    Motion it pulses gently in place instead of sweeping. The quick answer uses the same line, and
    says "Thinking…" while its model thinks, where it showed only dots.
  - **While it thinks,** the thought's row shimmers "Thinking…", counts the seconds after 3, and
    shows its newest line under it, without Markdown's marks (`latestLine`), so you can see it's
    getting somewhere without opening it. Opened, the whole thought shows instead.
  - **"Thought for 12s" after.** Each thought is timed from its start until anything else
    arrives, or the reply ends (`PartsBuilder.endThought`), and saved with it (`ms` on the
    reasoning part). Replies from before this say "Thought". A thought the provider kept to
    itself (OpenAI's) is saved now too when it took a second or more, as a plain row with nothing
    to open: the time is the one thing you can know about it.
  - **Toasts come up from the bottom,** just above the composer as it grows (it sets
    `--composer-height`), and in the expanded window centred on the chat rather than the window.
    At the top they covered the small window's title and buttons.
- **Motion** (12.2, Liam's choices, all as recommended). `tw-animate-css` gives the shadcn
  components the animations their classes already name. Menus and the composer's pickers, dialogs
  and ⌘K (with a fading backdrop), tooltips, and the composer's / and @ menus fade in with a
  slight scale (from 95%) and a 2px slide from the side they open on, in 150 ms; all but the / and
  @ menus close the same way in reverse. Tooltips wait 500 ms before the first and none between
  neighbours. Toasts move in 180 ms rather than Sonner's 400 to 500. Nothing takes longer than
  200 ms.
  - **Reduce Motion fades** rather than cutting everything, as Apple suggests: in
    `styles.css` the scale and slide variables are pinned to nothing, so the same animations
    only change opacity, and toasts fade in place. A message easing in (`.message-in`) still
    stops altogether.
  - **Lists move** (12.14, Liam's choices, all as recommended). The sidebar's rows slide to their
    new places as a chat is added, archived, restored, deleted, pinned or reordered; one that
    comes fades in as the rows below make room, and one that goes fades while the gap closes, in
    150 ms. The composer's attachment chips do the same, growing from 95% as menus do. This is
    `@formkit/auto-animate` (MIT, about 3 KB): it watches a list's children, measures each before
    and after a change, and plays the difference back (FLIP). Our own plugin for it
    (`listMotion` in `lib/motion.ts`) sets the movement, since its own options turn everything off
    with Reduce Motion, where we fade. A search or a new filter swaps every row, so the list stays
    still while you search and as the filter changes (`useListMotion`).
  - **The sidebar's rows don't slide** (10x hunt, #513), changing 12.14 for the sidebar: rows
    and date headings go straight to their new places as chats are added, marked done, deleted,
    pinned or reordered, and a chat that comes fades in, opacity only, in 150 ms (nothing with
    Reduce Motion; `fadeIn`). The sidebar draws only the rows near the screen and places them
    by `top`, and auto-animate's slides started from places it hadn't heard change: rows and
    headings slid across each other, by as much as 700 px as a search closed. The attachment
    chips still move as before.
  - **The composer grows smoothly,** easing to its new height in 120 ms as you type a line, paste
    or add an attachment (`SmoothHeight`, with `overflow: clip`, which the caret can't scroll); a
    long chat stays at its bottom as it grows. With Reduce Motion it changes at once.

### Phase 12's passes, page by page

- **The chat, swept** (12.11a, Liam's choices, all as recommended; 12.11b does the rest).
  - **A reading width:** replies, your messages and the composer share one column,
    `max-w-reading` (30rem, `styles.css`; its least since it grows, below), about 70 characters
    a line at 14px, measured in the app. The "720px" asked for was a guess for 16px text and gave
    about 100 at 14px, so the column follows the 70 characters. Code and tables stay in it and
    scroll sideways; letting them go wider than the text waits.
  - **The column grows in a big window, as T3 Code's does** (Liam, 28 December: "is the margin
    too narrow?", and T3 Code "feels more breathable"). It fills the pane but 4rem a side, up to
    48rem (T3 Code's `max-w-3xl`): `clamp(30rem, 100cqi - 8rem, 48rem)`, in units of the chat
    pane (`@container/chat` on ChatView, so the replies and the composer get the same width).
    Measured in the app at 14px: 65 characters a line at 30rem before, now 84 in the default
    expanded window (a 744px pane) and about 113 from an 896px pane up, near T3 Code's 105 to 111.
    A first try capped at 38rem (about 85) was still narrow beside T3 Code. The small window
    doesn't change. Tables and code grow with it, so a reply keeps one left edge (12.23's lesson).
  - **Resizing keeps your place** (from the review of the wider column). Scrolled up, the text at
    the top of the list stays at the top when the column changes width: a resize, the sidebar,
    ⌘⇧E. MessageList notes a character there as you scroll (`lib/scroll-anchor.ts`; your messages
    sit at the right, so it tries the left, middle and right of the column), and for 300 ms after
    each change of width scrolls by however far that character moved. A row would be too coarse:
    a long reply keeps its top while its text rewraps under you. At the bottom it follows the
    bottom as before. Any scroll that isn't the hold's own (the virtualiser placing rows for it
    counts as its own) lets go at once: the wheel, keys, the scrollbar, ⌥↑/↓ to a message, find
    going to a match (`stillHeld`; from the review of #631, where Page Down and the scrollbar were
    pulled back). Measured in the app (a 1300 ↔ 950 px window):
    the text at the top moved 68 to 91 px before, now under 1 px, also through a dragged resize,
    with frame times the same.
  - **"Paste" everywhere,** as code blocks and tables say; its tooltip still says where it goes.
  - **A reply's notes** stay on one line: what it says about itself ("Stopped", another model)
    stays whole, and the cost, on hover, shortens with "…" in the small window.
  - **A table's Copy and Paste** sit in a row of their own under it, on hover: floating below, they
    covered the next paragraph or the reply's buttons.
  - **A wide diagram** is drawn at no less than 80% of its own size and scrolls sideways in its box;
    Enlarge still opens it whole. Horizontal scrollbars keep clear of rounded corners.
  - **The jump to the latest message** sits on a taller fade while you're scrolled up, so it no
    longer floats over sharp code.
  - **The sidebar's status and ⋯ share one slot** at each row's end (⋯ over the status while you
    point at the row), so every row's tags end at the same place.
  - **The quick answer's footer** shows its actions as buttons with their keys (Open as chat, Copy,
    Paste); the screenshots now wait for the answer to finish, where they caught it mid-stream.
  - **VoiceOver hears a reply end:** a polite live region (`ReplyAnnouncer`) says "Reply
    finished", "Reply stopped" or "Reply failed" with its error, for the open chat's reply you
    watched stream, never an old one. `Loading` puts its words in only once it shows, so they're
    read. Since 12.27 it also says what a reply waits for as it begins ("Waiting for Sonnet 5.5",
    "Starting Claude Code…") and "Thinking" when the model starts to reason, each once, in the
    quick answer too. The waiting line on screen stopped being a live region of its own: one that
    appears with its words already in it often isn't read.
- **The reply's row and wide content** (12.23, Liam's choices, all as recommended; from Review 2).
  - **Tables and code widen** past the 30rem reading column, up to 48rem (`--container-wide`) and
    1rem short of the pane's edges, centred on the text, so a wide one doesn't scroll sideways
    beside empty space. Text stays at 30rem. Only in a pane wider than the small window (a
    container query on the message list, `@container chat`, 34rem and up), only in a reply's own
    text: not inside a list, a thought, your message or replies side by side. Past 48rem they
    still scroll. **Undone** after Phase 12 (the review of Liam's list): a reply with two left
    edges was the top reason in Phase 12's closing review and both rounds of the review, so tables
    and code stay in the reading column and scroll sideways when they're wider. In a table's
    cells, a link is cut with … rather than broken mid-word (its hover says where it goes).
  - **A reply's row is Copy ⌄, Regenerate and Paste ⌄, then ⋯.** Read aloud, Rerun with model (a
    submenu of the connected models) and Inspect the request moved to the top of ⋯, named, above
    Pin, Remember, Bookmark, Fork and Export. While a reply is read aloud its row had Stop reading
    (since 12.25, the Reading aloud pill over the composer instead),
    so you can stop it where you started it. The cost and notes stay on the right.
  - **A tool that didn't run says why,** in a line under its row: it was next, waiting for your
    yes, or running when you stopped the reply, pockagent quit, or the reply failed
    (`shared/tool-endings.ts`). Under the first one, on the last reply, Try again writes it again; a
    failed reply already has Retry in its error box. Replies left streaming when pockagent quit
    are now saved with the finish reason `interrupted`, so they can say so (hover "Stopped").
  - **A toast keeps clear of the reply:** while one shows above the composer, the message list
    leaves 64px more under the last reply and, if you're at the bottom, glides it up (at once with
    Reduce Motion). The Undo button was already our 28px small button (Review 4).
- **The quick answer goes on** (12.31, Liam's choices, all as recommended; from the end-of-phase
  review).
  - **Just start typing:** once a quick answer is in, the bar is a field, "Ask a follow-up…"
    ("Answering…" while it streams), focused. ↩ with something typed asks it in the same chat,
    as short as the first (`quick.followUp`, the `quick` flag); with nothing typed, ↩ still opens
    it as a chat or replaces the selection, and ⌘O always opens it. The hints say ↩ Ask while
    you've typed something. ⌘C in the field with words picked copies the words.
  - **A chat, small:** each question is a small muted line above its answer, the first as you
    typed it or the action you picked (not the message main wrote from it), with the selected
    text beside it; earlier answers stay above, as in a chat.
  - **The model stays a menu,** with its chevron: it picks the follow-up's model (the chat keeps
    it from then on, as a chat's model menu does), and its hover says which answered.
  - **Scrolled, the answer fades under the bar,** where code met it at a cut.
- **The chat's small-window details** (12.28, Liam's choices, all as recommended; from the
  end-of-phase review).
  - **Tables fit before they scroll:** in the small window (the chat's container under 34rem) a
    column's minimum is capped at 8 characters and cells are a little tighter, and a header counts
    only its longest word (`rehypeTableColumns`), so "Output $/M" wraps over its prices. The
    seed's six-column table fits a 440pt window with its text columns wrapped, where it cut
    "Quick ans" at the edge; a wider one still scrolls, its edge fading (12.11).
  - **The jump button** sits at the bottom right, on the fade above the composer, out of the
    reading column, where centred it covered code and diagrams.
  - **A caret while it streams:** the brand's red, after the last word of a paragraph, heading or
    list item, blinking once a second (steps, not a fade); steady with Reduce Motion; not after a
    table or code, which show their own progress (`.markdown[data-streaming]`).
  - **‹ › always shown,** dimmed with nowhere to go, so the title doesn't move the first time
    there's somewhere to go back to: the end-of-phase review read it as light and dark differing,
    but it was history, not the theme.
- **Settings with a point of view** (12.29, Liam's choices, all as recommended; from the
  end-of-phase review, where every Settings page scored 6 for Cool).
  - **A tile and a line per page,** as System Settings does: each page's icon on a coloured tile in
    the list and, larger, at the top of the page beside its title and one line on what's there
    (`SETTINGS_PAGES[].about`). The model pages (Providers, Chat, Tools, Audio) are in the brand's
    red, the housekeeping ones grey. In the small window the title is the menu of pages, so it
    isn't said twice.
  - **Providers: what's connected first,** under Connected, each with a green dot and the word
    Connected (not colour alone); every way to add one under Add a provider (its own section, so
    ⌘K's Add another key lands there). Claude Code's, Codex's and local providers' text starts
    past their logo, one left edge with the rest.
  - **One width for menus and fields:** a row's menu or field is at least 10rem, right-aligned, so
    a page's controls make a column; a longer value still grows.
  - **Skills a line each,** grouped by where they come from (Yours, Claude Code, This folder, a
    plugin) with a count: the name and the start of what it's for, all of it, its files and Remove
    a click away. The one-line text made the small window's page wider than the window, until the
    Settings frame and its scroller were `min-w-0`.
  - **Empty rows say what to do:** Persona offers New persona… (it opens in Personas, scrolled to)
    rather than a greyed None; MCP servers says what a server adds, with examples. The Set… boxes
    for shortcuts have the fields' 3:1 edge.
- **One way to look at what happened** (12.30, Liam's choices, all as recommended; from the
  end-of-phase review, where the tool log scored 7 · 6 · 7 · 5).
  - **The tool log is laid out as the inspector is:** the runs on the left, grouped by day, two lines
    each (what it did and when, then how it ended, who let it run and its chat), with the filters
    above them; the picked run on the right: its result, who allowed it, how long it took and the
    model, why it stopped, and what it was given and returned. The expanded window always shows
    one, the newest until you pick. The small window shows the list, then a run on its own page
    with ← All runs. A run has Open chat (at its reply), Only this chat, and Inspect the request
    when the window is expanded and requests are recorded.
  - **Who allowed it, in words** (`whoAllowed`): "Didn't ask" for a run the reply ended before it
    was asked about, where it said "—"; each answer has a line on hover.
  - **A chat's name after it's gone:** the tool log reads its chats' titles with the runs (a
    deleted chat keeps its row, and its runs, until it's erased), so a deleted one says "(deleted)"
    after its title. The inspector's requests are only this session's, so the window remembers
    each chat's title it has seen this session (`lib/chat-names.ts`) and names a deleted or left
    temporary chat the same way; "A deleted chat" is left only for one it never saw.
  - **Usage:** tokens-in bars at 75% of the muted text colour, 3.3:1 against the page in light and
    4.4:1 in dark (were 1.7 and 1.8); with nothing priced in the range, the first number is the
    tokens used, and "Not billed per token" with why is its note.
  - **Screenshots:** `capture.mjs` takes the tool log in the small window too, its list and a run
    (`tool-log`, `tool-log-run`), 188 a round.
- **Accessible, checked for real** (12.32, from the end-of-phase review, where no page scored above
  7 on Accessible).
  - **How it was checked:** Liam didn't run VoiceOver himself, so the check is what VoiceOver
    reads: Chromium's accessibility tree (Playwright's `ariaSnapshot`) and the order Tab goes in,
    on every page of the built app, small and expanded, from a scratch folder with Mock. VoiceOver
    speaking it, and the system text size, still haven't been tried by a person.
  - **Who said each message:** a heading VoiceOver reads before each one, "You said:" or "Mock
    said:" (the model's name), so VO-⌘H goes message to message. Level 6, below a reply's own
    headings, and hidden on screen. Your message's text now comes before its Copy, Edit and ⋯,
    for VoiceOver and Tab, while they stay to its left on screen.
  - **The sidebar opens from the keyboard:** a chat's title is a button (Return or Space opens it,
    the open one is `aria-current`), where the row could only be clicked; the row shows its focus
    ring. Archive and ⋯ say which chat they're for ("Archive “Trip to Lisbon”").
  - **⌘K is named:** its field is "Commands" (cmdk's `label`), where VoiceOver said a bare "combo
    box", and its hidden title and line are inside the dialog: outside it, every page had a
    "Command Palette" heading and "Search for a command to run..." in it, open or not.
  - **Settings' switches and menus say their row:** "Local only, switch" and "Keep chats, Forever",
    where they were "switch" and "Forever". The row's group name (12.4) isn't read when Tab lands
    inside it, so a Row hands its label's id down (`lib/row-label.ts`) to `Switch` and `MenuButton`.
    Providers' Connect buttons say which provider ("Connect Ollama").
  - **Smaller things:** the model in use is said ("Mock, in use") as well as ticked; a model's tools
    keep their capitals in its line ("MCP servers", not "mcp servers"); the quick answer's buttons
    are named before their keys ("Open as chat (↩)", not "↩ Open as chat"); a code block's and a
    table's Copy and Paste say what they copy ("Copy the code"), apart from the reply's own; the
    chat's title is the window's heading, not a button Tab couldn't reach.
  - **Contrast, measured** in the built app from screenshot pixels, the translucent window laid over
    white in light and black in dark, light and dark, small and expanded. The scorers' guesses:
    the dashed Set… boxes pass (edge 3.4:1 light, 3.8:1 dark; the word 6.0 and 6.6), as do the
    usage chart's bars (In 3.3 and 4.4, Out 4.8 and 4.9). The green "Your plan" was 5.0:1 on a
    plain ⌘K row but 4.1:1 on the highlighted one; `--success` is a step darker in light
    (#18764a), 4.7:1 there. The toast was 1.1:1 against the page in light, its edge too, and 1.5:1
    in dark, so it read as part of the composer under it. A 3:1 edge alone made it a copy of the
    composer, so toasts are dark in light mode, as a Mac's HUDs are (16:1), and a raised grey in
    dark with a 3:1 edge (`--toast`, `--toast-foreground`, `--toast-border`). Undo takes the
    inverse colours, Sonner's own. (Since Liam's list, toasts are white pills in light mode: see
    "Toasts are small pills".)
  - **The global shortcuts stay ⌃⌥** (Liam): it's VoiceOver's own modifier, so while it's on
    ⌃⌥Space is VoiceOver's "press" and VO-Tab has to come first, and macOS uses ⌃⌥Space for the
    next input source when there's more than one. Someone who uses VoiceOver changes the keys, in
    the welcome's hotkey step or Settings → Shortcuts.
- **Usage, the inspector and the tool log, again** (12.24, Liam's choices, all as recommended; from
  Review 2, still 5 to 7 in Review 4).
  - **One frame:** Settings, Usage, the inspector and the tool log have their way back as ← beside
    their name in the title bar (⌘[ or esc), where each had a "Back to chat" link in a different
    place. Usage and the tool log are one centred width (56rem); the inspector keeps its list on
    the left, full height.
  - **The chart has every day,** a faint tick on the empty ones, and each bar split into tokens in
    (grey) and out (the brand's red), with a key. Money splits the same way when anything is priced,
    the output side being its output tokens at the output price (`outputCostOf`). Pointing at a day,
    or ← → once the chart has the keyboard, says its numbers in the caption, which VoiceOver reads.
    A quiet range says "Only 2 days with use" rather than leaving one bar to speak for it.
  - **No price, no Cost column:** when nothing in the range has a price, Spent says "Not billed per
    token" with why (Mock is free, your plan covers these calls, or no known price, `whyNoCost`) and
    the tables drop their Cost column of dashes. With prices, an unpriced row says "Plan" or "No
    price". Deleted and temporary chats come last, quieter, "together".
  - **The inspector reads for people:** two-line list rows (what and which chat, then how it went,
    the model and what it used); a request you stopped is a grey "Stopped", only a failure red, and
    its banner says what stops one; its settings in words ("Tools: The model decides", the AI SDK's
    key on hover, `settingInWords`); the system prompt in monospace with its `<tags>` tinted; long
    text folds at 18rem with Show all; and a line under the tabs says what each shows.
  - **The tool log** says what it is while it has few rows, labels its filters ("Chat:", "Tool:"),
    says "Asked you", "Always allowed" and "Never asks", and a stopped run says whether it ever ran
    (`stoppedWhy`). The day headings line up with the Tool column.
- **Tools per model** (12.22, Liam's choices, all as recommended, and his ask that ⌘K turn tools
  on and off for a chat as you go).
  - **Groups, in layers:** Web search, Read pages, Run code, Memory, Mac tools, MCP servers and
    Skills (`shared/model-tools.ts`). A chat's choice wins (⌘K → Tools in this chat, or the Web
    toggle for search), then the model's, then its provider's (Settings → Tools → Models, ⌘K →
    Tools for this model), then the default. A choice that matches the layer under it is dropped,
    so it follows that layer again. Kept in `settings.modelTools` and the chat's `tools` column.
  - **Defaults:** every group on, search following the Web search setting. Ollama and LM Studio
    start with none of ours: small models call tools badly, and the definitions fill a small
    window. Apple Intelligence, and a model models.dev says calls no tools, are greyed with why.
    With every group off, a long document goes as passages, not as tools.
  - **Claude Code's and Codex's plain chat search.** Claude Code gets its own `WebSearch` and
    `WebFetch` and eight turns; a search goes without asking, a page asks per site on the card
    (`canUseTool`, scoped to the site). Codex gets `web_search: 'cached'`, OpenAI's index rather
    than live pages. Both show their searches as "Searched:" rows, Claude Code's with Sources. Their
    docs don't price a search on a plan; Settings says it counts toward your plan's usage. Codex
    can't read a page in plain chat. Not tried live against either yet: it needs Liam's plans.
  - **Where you pick a model:** a globe (searches) and a wrench (gets tools), dimmed when not,
    saying what on hover, in the model menu and ⌘K.
- **Voice, again** (12.25, Liam's choices, all as recommended, and his additions: bring your own
  dictation, and another reader). In two parts: 12.25a reads and stops, 12.25b listens.
  - **Readers:** this Mac's voices, any installed one by name with System voice first, or OpenAI's
    voice on your key, in one of its voices, which Settings calls an AI voice (OpenAI's usage
    policies). A speed (0.8× to 1.5×) for both, and Try it. Not ElevenLabs or a local TTS server for now. OpenAI's go in pieces, each asked for while
    the one before plays (`speechChunks`), and are logged as "Read aloud" by an estimate of their
    minutes. Mock stands in with silence in development, so it can be tried without a key.
  - **OpenAI's voice is on the Realtime API** (from the provider terms check): `gpt-4o-mini-tts`
    shuts down on 6 January 2027, and its replacement, `gpt-realtime-2.1-mini`, only speaks there
    (`providers/openai-realtime-speech.ts`). Each passage is a WebSocket session: the voice and speed,
    then one response outside any conversation, told to say the text word for word, its PCM
    returned as a WAV. Tried live with Liam's key: five passages read word for word, including a
    question and one telling it to ignore its instructions, each back in 1.6 to 3.2 s. About 2.5
    cents a minute, an estimate. Fable, Nova and Onyx went with the
    old model; a setting on one falls back to Coral. Marin and Cedar are new.
  - **Stop from anywhere:** a "Reading aloud · Stop" pill over the composer, at the column's right
    clear of the jump button, with room left under the last reply while it shows; Esc stops it,
    first, unless ⌘K, a menu or a dialog is open. The reply's own Stop reading (12.23) went.
  - **Transcribers** (12.25b, one choice for what you say and audio you attach): this Mac and
    OpenAI, which write as you speak, ElevenLabs Scribe, which does too since Liam's list, and
    Deepgram Nova-3, Groq's Whisper and your own OpenAI-style server, which write when you stop. Each service is one request, written by
    hand as an AI SDK transcription model (`transcription-services.ts`) rather than with its SDK
    package, whose `@ai-sdk/provider` would have to match ours (12.9's lesson). Keys in
    `audio-keys.json`. Local only allows only your own server, at a local address. The file goes
    named for its type (`audio.m4a`, `audio.mp3`), since OpenAI-style servers tell the format by
    the extension; until the end-of-phase review every file went as `audio.wav`. ElevenLabs is
    `scribe_v2` at $0.20 an hour, the model and price its docs show now (12.25b had `scribe_v1`
    at $0.40). None of the three services has been tried with a real key.
  - **Live:** this Mac through the helper's `listen` (SpeechAnalyzer's progressive preset, sound on
    stdin), OpenAI through `gpt-live-transcribe` and the AI SDK's streamed transcription.
    ElevenLabs (Liam's list) through `scribe_v2_realtime` over its WebSocket, by hand
    (`elevenLabsRecogniser`) for the same reason as its batch Scribe: `@ai-sdk/elevenlabs` streams
    it, but needs its own `@ai-sdk/provider` and the `ws` package for the key's header. A
    single-use token (`/v1/single-use-token/realtime_scribe`) goes in the URL instead, so Node's
    own WebSocket does. `commit_strategy=vad` settles a run at each pause; on stop, always a
    `commit` (it may not have shown the last words yet), and after each run that settles, 0.4 s for
    another, since a pause's settle can cross with the stop. At most 3 seconds from the stop, even
    if the connection never came up. Once you've stopped, an error or a closed connection keeps
    what's shown (Review). The sound is read from the start and held until the session starts;
    after a failure nothing more is sent. $0.22 an hour,
    logged by the second sent. Attached audio stays batch `scribe_v2`. Without a key, or in local-only
    mode, it records and transcribes as before. Tried live with Liam's key in the built app (12 s of
    `say` with two pauses): first words at about 2 s, a run settled at each pause, the final words
    0.17 s after stop (0.58 s since the review's fixes: a commit every time, then 0.4 s for more).
    Guessing the language, it ended every settled English run with `。`, so
    `latinStops` turns full-width punctuation (`。，？！：；`) into English in text with no Chinese or
    Japanese. Your Mac's language isn't sent when the setting is on Detect, as that would break
    dictating in another. The words
    go after what was in the composer when you started; Esc puts it back. Leaving the chat while
    you speak throws the listening away and puts that chat's draft back, as Esc does (the
    end-of-phase review found the mic kept writing into the chat you'd left, and Stop then put
    that chat's draft into the new one). `gpt-live-transcribe` is
    logged at $0.017 a minute, nearly four times `gpt-transcribe`'s $0.0045 (OpenAI's price page,
    checked at the end-of-phase review; until then it was logged at `gpt-transcribe`'s).
  - **Your own dictation app:** pockagent's mic hides; ⌘⇧D focuses the composer and sends
    `startDictation:` to it, as Edit → Start Dictation does.
  - **Tried live** with a WAV in place of the microphone (Chromium's fake capture needs the audio
    service in the main process: `--disable-features=AudioServiceOutOfProcess,AudioServiceSandbox`):
    this Mac and OpenAI's live words, and OpenAI's voice (one call each, Liam's OK).
- **When the Mac sleeps** (12.26, Liam's choices: carry on by itself, over offering Continue).
  - **On `suspend`,** streaming replies stop cleanly, saved with `finishReason: 'slept'`; one waiting
    for your yes (a tool's card, a sign-in) waits on.
  - **On `resume`,** once online, each carries on by itself: from finished tool calls (the 9.2
    resume), from its text (Continue, with `carry-on.md`), or from the start. A background task is a
    reply like any other, so it carries on too, and its notification comes when it finishes.
    Queued messages wait for the carried-on reply (`waitsForWake`).
  - **Only in the run that stopped it:** which replies to carry on is kept in memory. Quit before
    the Mac wakes, and at the next start a `slept` reply is marked `interrupted` with the ones
    left streaming (`recoverInterrupted`), so it says pockagent quit rather than promising to carry
    on (end-of-phase review).
  - **Tried:** in tests, and in the built app by emitting `suspend` and `resume` (Mock's slow reply
    stopped at 15 words, carried on to its 100). The real `pmset sleepnow` with Mock, Claude Code
    and Codex didn't sleep the Mac (a `caffeinate` assertion was held; only the display went off),
    and Playwright's link dropped with it; Liam is to try a real sleep in `pnpm dev`.
- **The rest, swept** (12.11b).
  - **⌘K:** its list always takes the full width (sized to its rows, the small window's
    highlight stopped halfway and its scrollbar sat mid-palette); it has the menus' surface, a
    deeper shadow and in dark a faint edge, so it lifts off the page; and the expanded window's
    preview shows a command's name, keys (in pockagent and anywhere), the other words that find
    it and why it's dimmed, where it was empty for most rows. A model's preview has its logo.
  - **The menu bar** draws unread in the cap's red (green since Liam's list), a tool waiting for you in amber, and a failed
    reply as a red warning sign, as the sidebar does (`make-icons.py`, `resources/tray`).
  - **Every icon button has a tooltip,** its VoiceOver name (44 had none), and the header's name
    their shortcut: Archive, Unarchive and Pin joined New chat and Expand. Send says ↩.
  - **A search snippet's "…"** stays outside the highlight when a match runs to its edge.
  - **The dialog's ×** is a 24px target with a hover, not a bare 16px icon.
  - **Increase Contrast** (`prefers-contrast: more`) gives every theme borders and fields you can
    see, secondary text nearer the main text (9:1 and more) and a solid focus ring.
  - Checked in the built app, light and dark, small and expanded; VoiceOver itself wasn't run,
    but every button now has a name and a tooltip, and replies are announced (12.11a).
- **Usage, the inspector and the tool log** (12.21, Liam's choices, all as recommended).
  - **Usage keeps money and tokens apart:** every table has the same fixed columns, Calls, Tokens
    in, Tokens out and Cost, so they line up from one table to the next. Cost is dollars when
    anything was priced, "Plan" when your plan covered it (hover: what it would have cost at API
    prices), or "—" with no price. Spent at the top is always money ("$0" on a plan), beside
    the tokens. Account and model names are in the text colour: grey looked disabled.
  - **The chart** plots cost when anything was priced, else tokens, against three round gridlines
    with their values (`chartScale`, `shared/usage-display.ts`); each bar says its day and amount
    on hover. The range is the app's `Segmented`. Its steps are 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or
    8 times a power of ten since Review 2, so the tallest bar nearly reaches the top line (35K
    tokens had a scale to 60K).
  - **The tool log is a table across the page,** grouped Today, Yesterday and so on: the tool in
    mono as the chat sets it (with what it did), the chat, who let it run, how it ended and when.
    Each row is still a button that opens its input and output. Its tool filter is our own menu,
    and the chat filter a bordered button with ×.
  - **The inspector:** the request you picked is in the accent tint (grey didn't show in dark); the
    list is larger and names a gone chat "A deleted chat"; the header names the provider with its
    logo and the model's id in mono, not "mock / mock"; its tabs look like the app's other
    choices; section labels are in normal case; Copy as JSON is bordered like Replay…; and its
    empty pages use the one empty state.

### Checking it

- **Keeping up with the harnesses** (12.6, `docs/harness-check.md`, `core/ai/harness/check/`,
  Liam's choices, all as recommended). See [harnesses](concepts/harnesses.md#keeping-up-with-them-126).
  - **A Claude Code routine, not a GitHub Action:** it runs on Liam's plan, with no API key stored
    in GitHub. It follows `docs/harness-check.md` on main, so what it does changes through PRs.
  - **One issue a week, and only when needed:** labelled `harness-check`, one section per change
    with what it touches and a suggested CHANGELOG-AI entry or ROADMAP task. A quiet week opens
    nothing, and an open issue isn't raised twice.
  - **Before an upgrade, a local check that sends nothing:** `pnpm harness:check` (its own vitest
    config, not part of `pnpm test`) runs the installed Claude Code and Codex through pockagent's
    own code against fake model servers, with scratch config folders and a proxy that refuses
    everything else. It fails on a new host either reaches on its own or a new tool plain chat
    offers, so each is a decision rather than a surprise.
  - **`claude` no longer inherits the Claude Code session pockagent was started from** (found by
    the check): started from a terminal inside Claude Code, as `pnpm dev` can be, it was billed as
    that session's entrypoint and given its messaging socket. `claudeEnv` drops those variables.
- **Polish checkpoints** (12.1, Liam's choices). Phase 12 ends when every page scores at least 9
  out of 10 on looking professional, ease, accessibility and cool (HISTORY, Phase 12). The bar for a
  9 is Raycast, Linear and Things 3.
  - **The four:** Professional, consistent with the rest of the app (the same sizes, states and
    components), aligned, and nothing put together from parts, in light and dark, small and
    expanded. Easy, what to do is clear without the docs, nothing you need is hidden, words say
    what they do, and errors say what to do next. Accessible, VoiceOver labels and
    announcements, everything reachable from the keyboard with a visible focus, contrast that
    passes WCAG AA, and Reduce Motion, Increase Contrast and the system text size followed. Cool,
    it has character: the look and the motion feel made on purpose.
  - **Two blind scorers:** a fresh reviewer agent that didn't build anything, and the Claude doing
    the work, each score the same screenshots without seeing the other's numbers. The lower score
    counts, and Liam has the last word. In the baseline the reviewer's report came in before
    Claude's scores were written, so those weren't blind; at each review Claude writes its scores
    first. Review 1 was the first blind round: Claude's scores went to a file before
    the reviewer started, and its report was read after. Reviews 2, 3 and 4 did the same. Review 4
    was an extra round halfway through group D (Liam asked for it after 12.19), before Settings'
    sections and the rest. The end-of-phase review (after all of group D) did the same, and also
    judged group D's motion live: every CSS animation and transition its pages start was logged
    with its duration, with and without Reduce Motion. All are 120 to 180 ms; the two loops (the
    waiting line's shimmer, the reading pill's pulse) stop under Reduce Motion. No box was ticked
    at the end: most pages are 7s, and no Accessible score passed 7, which a still screenshot
    can't show. What's left became tasks 28 to 32, group E (Liam: 30, 29, 28, 31, 32), and a
    closing review that lists every page still below 9 and why ends the phase. Review 3
    also judged group C's motion live (the window opening and hiding, the waiting line, rows
    moving, the composer growing), frame by frame, since still screenshots can't show it.
  - **The close** (16 December 2026, after group E). Phase 12 ended with the closing review, as
    Liam planned, with no box ticked: ten pages rose somewhere, none passed 8, and Accessible
    reached 8 on seven pages. A segmented control's picked chip was measured at 1.1:1 against
    its track in both themes, which a scorer had guessed. What keeps each page below 9, lower
    score first (both scorers' reasons in `docs/scorecard/closing.json`, and under Phase 12 in
    HISTORY):
    - Welcome and unlock (7 · 7 · 7 · 8): Continue changes style between steps; both connect
      cards say Recommended; the small window hides Other ways below the fold; unlock looks like
      another app.
    - Chat in the small window (7 · 7 · 7 · 7): link columns break URLs mid-word; a stopped tool
      shows two statuses and two retries; the 429 box is red throughout; a heavy row of actions
      under every reply.
    - Chat in the expanded window (6 · 8 · 7 · 7): tables and code break out of the reading
      column, so a reply has two left edges; the sidebar's tags don't line up.
    - Quick answer (8 · 7 · 8 · 8): scrolled to the end, nothing shows what you asked; "↩ Open as
      chat" stays when typing makes ↩ ask.
    - ⌘K (8 · 8 · 7 · 8): the preview pane is mostly empty for commands; matches are bold in
      titles but pink in snippets; model rows are busy.
    - Settings → Providers (7 · 8 · 8 · 7): Add another key starts at another indent; the local
      providers' address fields change the rows' shape.
    - Settings → Chat (7 · 7 · 8 · 7): opening a section doesn't bring it into view; jargon in
      the hints; Archive chats and Keep chats are two retention settings in two places.
    - Settings → Audio, Usage, Shortcuts and Appearance (7 · 7 · 6 · 7): the segmented controls'
      picked chip; Appearance's first row repeats its title; Shortcuts has no search.
    - Settings → Tools, MCP servers, skills and plugins (7 · 6 · 7 · 7): Models' chips sit above
      the defaults they override; raw tool names show; skills are 15 alike rows.
    - Settings → Privacy, Data, General and Developer (7 · 6 · 8 · 6): hard sentences; Clipboard
      chip and Folders that can run ! commands don't say what they are.
    - The usage dashboard (8 · 8 · 8 · 7): one day of use is one bar in an empty chart; in and
      out differ only by colour.
    - The inspector (7 · 7 · 7 · 7): Diff, Wire and Stream aren't explained; the system prompt is
      a wall of monospace before the messages.
    - The tool log (7 · 8 · 8 · 6): two ways back in the small window; no icon or colour for how
      a run ended; mostly empty.
    - Dialogs and toasts (8 · 8 · 8 · 7): the System prompt dialog starts with your custom
      instructions, not this chat's prompt; the toast has no icon.
  - **When:** a baseline in 12.1, then a round at each review. The scores and every reason are kept
    in `docs/scorecard/<round>.json` (`blind` and `claude`, one entry per page in the checklist's order),
    and the numbers went on ROADMAP's checklist, kept under Phase 12 in HISTORY since it ended.
  - **The scorecard** is a private Artifact (https://claude.ai/artifact/1HDeJ3XuxEiyqdYocb6Wso):
    a matrix of pages and scores, then each page's reasons and screenshots, light or dark, with
    a round picker. It holds about three rounds of screenshots, so older rounds keep only their
    scores: from Review 3 on, the baseline is scores only. With the welcome's steps a round is 180
    screenshots, so from Review 4 two rounds keep theirs and the rest are scores only. At the
    end-of-phase review, 12.22's Models section moved the later Settings shots up a number, so
    Review 4's were uploaded again under the new numbers (a publish can't copy files within the
    same artifact). A version holds at most 511 files, so at the closing review the oldest round
    with screenshots (Review 4) was removed first (`null` in `files`), in the same publish as part
    of the new round, and the rest followed in a second: one publish sends at most 255.
  - **Screenshots** come from `scripts/screenshots/`, run against the built app (`pnpm build`) on a
    scratch data folder with Mock. `seed.mjs <folder>` connects Mock and makes ten chats, one per
    kind of reply (long, tables, code, thinking, a tool, a 429, a diagram, maths, links, plain).
    `capture.mjs <folder> <out>` takes 188 screenshots (180 before 12.30's small tool log, 184 with
    12.22's Models) in light and dark, small and expanded:
    the welcome and its steps and the unlock screen (from an empty folder and a copy without
    `database.key`; 168 before 12.16 added the steps), chat
    states, ⌘K, a dialog, a toast, Usage, the inspector, the tool log, quick answer and each
    Settings section (each opened on its page since 12.20). `scorecard.mjs <site> <round>=<out> …` builds the page to publish. A
    round given without a folder shows the screenshots already in `<site>/<round>/`; since a
    publish keeps the files it isn't sent, empty `.jpg` files with a published round's names are
    enough to keep its screenshots without uploading them again. Until Review 2, each Settings
    section was scrolled into view with every ancestor, which shifted the whole window up: the
    baseline's and Review 1's Settings shots lack the title bar and show a black strip below.
    It scrolls only Settings' list now (`container: 'nearest'`).
  - **Safe to run:** `app.mjs` wraps `pockagent:invoke` by name and drops paste back, clipboard
    writes and opening links or files, and checks the wrapper sees a call before anything else
    runs. The clipboard chip and App you came from are turned off, so nothing from your Mac shows. It uses
    `playwright-core` (a dev dependency, no browsers) and the main checkout's Electron when a
    worktree has none (`POCKAGENT_ELECTRON` overrides).
  - **A hidden VoiceOver line needs a positioned scroller.** A `sr-only` span is positioned
    `absolute`; with no positioned ancestor it's placed against the window, at its spot deep in a
    scrolled list, and the whole document grows to reach it. On Settings → Privacy (Delete all's
    "Press again to confirm") that made the window itself scroll by a scrollbar's width, found
    because the end-of-phase review's Privacy shots were 8 pt narrower. Settings' scroller is
    `relative` now.
  - **Playwright pins `prefers-color-scheme` to light,** so the script tells the page the theme as
    well as setting Appearance; otherwise every dark screenshot comes out light.

## Tech

- **App:** Electron + electron-vite, React + TypeScript, Tailwind v4 + shadcn/ui, pnpm.
- **Libraries:** Vercel AI SDK, better-sqlite3-multiple-ciphers (better-sqlite3 with encryption, 7.4), zustand,
  nearmatch (typo-tolerant matching for ⌘K, 8.15b; pinned to an exact version while it's 0.x),
  `@formkit/auto-animate` (lists that move, 12.14; pinned to an exact version while it's 0.x),
  undici (Node's HTTP client, for keeping connections open, 12.15; pinned to the version
  Electron's Node bundles).
- **Tooling:** git, ESLint, Prettier, Vitest, and electron-builder for a local `.app` and the
  release dmg.
- **Release builds** (13.1). `pnpm release` (`scripts/release.mjs`) builds the app, signs it with
  the first Developer ID Application certificate in the Keychain, notarizes it with Apple, staples
  the ticket, does the same for the dmg, then checks every signature, that both carry their
  ticket, and that Gatekeeper accepts the app. `pnpm release --no-notarize` signs without waiting for Apple. `pnpm package` stays
  unsigned, so a local build never asks for the Keychain.
  - **Notarizing signs in with an App Store Connect API key** (Liam), kept as a notarytool profile
    in the Keychain (`pockagent-notary`) or, in CI (13.3), as `APPLE_API_KEY`, `APPLE_API_KEY_ID`
    and `APPLE_API_ISSUER`. A key isn't tied to an Apple ID's password, and the same one serves
    both.
  - **The hardened runtime, with only what we use:** JIT (V8 and QuickJS's WebAssembly), the
    microphone (voice input, live words) and Apple Events (paste back, selected text, the
    browser's tab, Finder's selection, Pages exports) for the app (`build/entitlements.mac.plist`);
    JIT and the microphone for Electron's own helpers. No library-validation exception: every
    native module is signed with our certificate.
  - **Electron's fuses** (`electronFuses` in `electron-builder.yml`, pre-release security review,
    21 December 2026): switches in Electron's binary, set before it's signed. By default the
    signed app took `--inspect`, so any program could start it, attach a debugger and run code as
    pockagent, which macOS trusts with its Keychain entry (the key to your chats and API keys) and
    its permissions (tried on a packaged build: the inspector answered). Off now: `--inspect` and
    friends, and `NODE_OPTIONS`. On: it runs only from `app.asar`, and only an `app.asar` whose
    header matches the hash in Info.plist, which the signature covers (tried: an edited header
    stops it at launch). `resetAdHocDarwinSignature` signs an unsigned build again after the flip,
    since Apple silicon kills a binary whose signature no longer matches.
    - **Run-as-node stays on** for now: the command-line tool (10.8) and `check-package` run the
      app's Node with `ELECTRON_RUN_AS_NODE`. Without Electron's APIs it can't reach the Keychain,
      but a program started that way still counts as pockagent for macOS's permissions. So does an
      MCP server a program adds to settings.json, which any program running as you can edit, so
      the Keychain is the line that matters, and run-as-node can wait (ROADMAP, Later).
  - **What a release takes from the environment** (pre-release review): anything that can start
    pockagent can set its environment (`open --env`). `ELECTRON_RENDERER_URL` loaded the page it
    named, with `window.pockagent`, in a release too: a page anywhere could read every chat. Only
    a development build reads it now (`main/dev-server.ts`). `POCKAGENT_DATA_DIR` and
    `POCKAGENT_UPDATE_URL` still work in a release, for trying an installed build on a scratch
    folder and a local update feed: a data folder of another's gives nothing editing the real
    one's settings.json doesn't, and an update must still carry Liam's signature (the worst is an
    older release of his).
    - Cookie encryption stays off (it would ask the Keychain at every launch, for cookies pockagent
      doesn't keep), and so do file:// pages' extra privileges' fuse: the UI loads from file://
      as ES modules, which need them.
  - **The Swift helper is signed on its own** (`scripts/after-pack.mjs`, before electron-builder
    signs the app around it), as `co.liamo.pockagent.helper` with its own entitlements
    (`native/helper/entitlements.plist`): your calendar and reminders, since it asks for them
    itself, and Apple Events, to check whether pockagent may send an app one. electron-builder
    would have signed it under its file name with Electron's entitlements.
  - **macOS 15 or later, Apple silicon only** (Liam). The helper is built for macOS 15; Apple
    Intelligence and on-device transcription (SpeechAnalyzer) need macOS 26, so on 15 the helper
    says "needs macOS 26 or later" for those, in the shapes main already reads (Apple Intelligence
    unavailable, no languages to transcribe) and everything else works. The app's Info.plist asks
    for 15.0, so an older Mac won't open it.
  - **The installer window** (Liam: styled): the app's icon on the left, a red arrow, Applications
    on the right, on a grey drawn by `scripts/make-dmg-background.py`. Liam asked for dark, but
    Finder writes the icons' names in black in light mode and white in dark mode, and a dmg can't
    change that, so the grey sits where both read (4:1 for black, 5.2:1 for white).
  - **Only what main loads goes in the app** (13.11). electron-builder packs every package in
    `dependencies` with everything it depends on, while Vite bundles what the renderer imports, so
    renderer-only libraries (Mermaid, Pierre's trees, auto-animate) are `devDependencies`, like
    React. Mermaid's raw copy alone was 123 MB. `src/main/packaging.test.ts` fails when a package
    in `dependencies` isn't imported by main, core, preload, shared or the command-line tool.
    `files` also leaves out better-sqlite3's C sources and its prebuilt binaries for other
    platforms (the app loads `prebuilds/darwin-arm64.node`), and libraries' source maps and
    TypeScript files. The dmg went from 195 MB to 135 MB, the installed app from 530 MB to
    308 MB, and `app.asar` from 237 MB to 47 MB; Electron's own framework is 252 MB of what's
    left.
  - **Main's libraries are bundled too** (13.14). Vite bundles what main, the command-line tool
    and the workers import into out/main, minified with function names kept (so stack traces in
    the log still read), and the renderer minified, which electron-vite doesn't do by default.
    Only four packages stay folders of their own in app.asar, each listed in
    `src/main/packaging.test.ts` with why: better-sqlite3 (a native binary), QuickJS's
    release-sync build (it loads its .wasm from beside itself; we depend on that one build, not
    `quickjs-emscripten`, which brings all four), the Agent SDK (it finds Claude Code relative to
    its own folder) and undici (the AI SDK requires it by name to download a picture). The trap
    with bundling is a library that loads a package or a file by name at run time, which works in
    tests and breaks only in the built app, so `pnpm check:package` (and `pnpm release`) runs
    `out/main/self-check.js` inside the built app as its own Node: it reads a PDF, a web page and a
    Word file, runs JavaScript, copies an encrypted database, has each provider send a request and
    downloads a picture, all offline, and it fails on any package the bundled code loads that the
    app doesn't carry. `files` also leaves out libraries' docs, tests and headers. `app.asar` went
    from 49 MB to 17 MB, the installed app from 309 MB to 278 MB and the dmg from 102 MB to 97 MB; an update
    that changes only our code should download about 5 MB where it was about 13 MB (13.4). Not the
    first update, though: electron-updater compares against the zip it last downloaded, which an
    app installed from the dmg doesn't have, so that one downloads the whole zip (about 120 MB) and
    keeps it in `~/Library/Caches/pockagent-updater` for the next.
  - **Chromium's strings in English only** (13.15): `electronLanguages` keeps `en` and `en_GB`
    and drops Chromium's other translations, 8.6 MB of its own menus and messages in a UI that's
    English anyway. Without its translation, Chromium's locale falls back to English, and with it
    `navigator.language` and every Intl default, so a French Mac would see "12/20/2026" and
    "2:30 PM" (tried on Electron with only English kept and the language set to French and
    German). So main reads your Mac's first language with `app.getPreferredSystemLanguages()`,
    which doesn't depend on Chromium's files, and hands it to the window as a switch the preload
    script reads (`shared/locale.ts`); the UI and shared code pass `locale()` wherever they write a
    date, a time or a number, and `src/main/packaging.test.ts` fails on one that leaves it out.
    The read-aloud voices still sort by your language, and pages rendered for the model (9.20)
    still ask sites for your languages (`Accept-Language`, which Chromium would set to English).
    Words for a model stay in English. What does turn English for everyone: Chromium's own text
    (spelling suggestions, a form field's error), macOS's panels (Open, Save), which macOS shows
    in the languages an app has folders for, and the schedule editor's time field, which Chromium
    draws in its own locale (so 12-hour outside the UK).
  - **The dmg is LZMA-compressed** (13.13): 102 MB where electron-builder's zlib made 135 MB, for
    the same app. macOS has opened LZMA dmgs (ULMO) since 10.15. It takes about 3 s longer to open
    and copy to Applications (4.2 s where zlib took 0.9 s), which a download 32 MB smaller pays
    back on most connections. electron-builder's settings won't take ULMO, so `pnpm release`
    converts the dmg with `scripts/compress-dmg.mjs` and signs it again before notarizing it. The
    others save less: lzfse (ULFO) 2 MB, bzip2 (UDBZ) 12 MB. The dmg has no blockmap, since
    updates (13.4) download the zip.
- **Versions and release notes** (13.2, Liam). pockagent starts at 0.9.0, and every release goes
  to everyone. **No beta builds** (Liam, 21 December 2026, at Phase 13's Review 1): 0.9.x is
  "beta" only in name, for an app that's early, not a separate channel. So there are no
  `-beta.N` versions (`pnpm changelog` refuses them) and no Get betas setting, which 13.4 had
  added. [CHANGELOG.md](../CHANGELOG.md) is for people using the app and HISTORY.md stays ours.
  - **The notes are written as the work lands**, not at release time: a pull request that changes
    what you see or do adds a line under `## Unreleased`. `pnpm changelog pr` fails a branch that
    changes `src/`, `native/` or `resources/` (tests aside) without one, and CI runs it on pull
    requests (13.3); one that changes nothing people notice is labelled "no changelog".
  - **Releasing** is `pnpm changelog release 0.9.1`: Unreleased's notes move under `## 0.9.1`
    with the day's date and package.json's version follows. `pnpm changelog notes 0.9.1` prints
    them for the GitHub release. The test suite checks CHANGELOG.md's shape (newest first, a date
    on each, package.json not behind it).
  - **0.9.0's notes say what pockagent is** and list the main things it does, since it's the
    first anyone sees; later versions list only what changed.
  - **Settings → About** shows the version (from package.json, put in the window's code at
    build time) and opens What's new. A dev build adds "(development)". Updates (13.4) are
    there too, and so are Licences (13.5b).
- **CI** (13.3, GitHub Actions; the steps for a release are in [RELEASING.md](RELEASING.md)).
  - **Every pull request runs on Linux and macOS**, now the repo is public: typecheck, lint and
    the tests on Linux, the tests on macOS, and `pnpm changelog pr`; main runs Linux after each
    merge. Linux and the changelog must pass before a merge (`pnpm repo:protect`). macOS was
    required too from Review 1 (Liam: a test that fails only on a Mac is as real as one that fails
    everywhere), until GitHub's free macOS runners stopped turning up: on 21 Dec 2026 four pull
    requests waited over 30 minutes and GitHub cancelled each macOS job that found no runner in 15.
    So it now reports without blocking (Liam), runs on macos-15 (the oldest macOS we support,
    whose runners are less sought after than macos-26's); `pnpm test` runs on a Mac before every
    commit anyway. It stopped running on main after each merge (Liam: "its showing as main timing
    out on that test, and therefore an x icon"): it never timed out, it got no runner, and that
    cancelled job marked the merge commit ✗ on three of the last six merges on 22 and 23 Dec 2026. Actions → CI → Run workflow still runs it on main by hand.
  - **macOS kept quick** (Liam: "the CI for mac takes ages"). The macOS job itself takes about two
    minutes (cache 36 s, install 8 s, tests 58 s); the wait is for a free macOS runner, which has
    taken 10 minutes. So a pull request of only docs (`docs/`, Markdown) skips it, Linux still
    running every test; the changelog check is its own workflow, so a label added or removed
    doesn't queue the tests again; and main runs CI after each merge, so a new pull request starts
    from main's pnpm cache, where each had made and saved its own (pull requests can't read each
    other's). The daily scheduled run went with that: it never fired. While the
    repo was private, pull requests ran on Linux only (Liam): Actions bills a private repo's
    minutes, macOS's at 10× and Windows' at 2×, and all three on every pull request would have
    used the free 2,000 a month in about 40. The workflow still checks, so it would go back to
    that by itself. Linux keeps `core/` honest for Phase 16; tests that need macOS skip themselves
    there.
  - **Not Windows yet** (Liam): its first run failed 38 tests, from commands run through
    `/bin/zsh`, paths shown with `\`, Unix permissions and the command line's Unix socket. That's
    Phase 16's work, so Windows joins CI when Phase 16 fixes them, rather than failing every day
    until then.
  - **A tag builds the release.** Pushing `v0.9.1` runs `pnpm release` on GitHub's Xcode 27 runner
    (the helper uses the macOS 27 SDK) and makes a draft release with the dmg, the zip (which
    auto-update needs), the zip's blockmap and `latest-mac.yml`, and its notes from
    CHANGELOG.md. The tag must match package.json. The draft is for Liam to try and publish, so a
    tag never ships anything by itself.
  - **The certificate lives in a keychain of its own** for the build, in the search list
    because `codesign` finds the Developer ID by name, and deleted afterwards; the .p8 is written
    to the runner's temp folder and removed. electron-builder never publishes: it would upload
    the zlib dmg from before `scripts/compress-dmg.mjs`.
  - **Actions are pinned to commits**, not tags, so a moved tag can't change what runs with the
    signing secrets.
- **Auto-update** (13.4, Liam's choices; `core/updates/updates.ts`, `main/updates.ts`).
  electron-updater reads the GitHub releases: `publish` in electron-builder.yml puts
  `app-update.yml` (where to look) in the app, and each release carries `latest-mac.yml` beside
  the zip, which Squirrel.Mac installs.
  - **It checks at launch and once a day**: 10 s after every start, then on the first hourly tick
    a day after the last check that worked. A check works when it finds nothing newer or the newer
    version has downloaded, so a failed check or download (offline, say) is tried again within
    the hour. The time is kept in state.json, so the daily rhythm carries across relaunches and
    About can say when it last checked. Check for updates
    automatically (Settings → About, on) turns that off; Check now still works. Local Only turns
    it all off, and a development build never updates (Squirrel only replaces a signed app).
  - **It downloads quietly and says so in two places only**: Restart to Update at the top of the
    menu bar menu, and Settings → About. Nothing pops up. Quitting installs it too, so the
    restart is only a way to have it now.
  - **Ready means Squirrel has it.** electron-updater's download ends once it has handed the zip
    to Squirrel.Mac, before Squirrel has unpacked it and checked its signature, so the status
    waits for Squirrel's own `update-downloaded` (or its error, which shows as failed). Otherwise
    a zip Squirrel refused would still say ready, and Restart would do nothing.
  - **A restart never stops a reply, a background task or a recording.** Asked for while one
    runs, it waits, saying what for ("0.9.1 installs once the reply finishes"), and goes when the
    last one ends. Don't restart calls it off. The window says when a microphone button records
    or writes out what was said (`updates.recording`), since main can't see that; a window that
    reloads or crashes drops its recordings, as it can't say they stopped.
  - **One copy of an update on disk, once it's installed** (memory review). electron-updater keeps
    each download twice in ~/Library/Caches/pockagent-updater: `update.zip`, which the next update
    downloads only the changed blocks against, and `pending/`, which Squirrel installs and which
    then stays until the next update (120 MB). A release's launch removes `pending/` once the
    version it holds is the one running (`core/updates/installed-download.ts`); a newer one still
    waiting to install stays. Not with `POCKAGENT_DATA_DIR`: a packaged build tried on a scratch
    folder shares the cache with the installed app, which may be running. `update.zip` stays, for the smaller download.
  - **Only full releases, never an older one:** electron-updater's `allowPrerelease` and
    `allowDowngrade` are off, so a release marked a prerelease on GitHub is never offered.
  - **"Updated to 0.9.1"**, with What's new, the first time a newer version starts (the last one
    is in state.json), held until the window shows when it starts at login. What's new shows
    CHANGELOG.md's notes for every version since the last one you ran, each under its own
    heading, so a skipped version misses nothing. The app carries
    CHANGELOG.md, whose sections tagging names.
  - **Installing closes every window first**, and the chat window only hides unless it's quitting,
    so it's told it is on Electron's `before-quit-for-update`.
  - **Tried end to end** with `POCKAGENT_UPDATE_URL` (a folder with latest-mac.yml and a zip,
    over HTTP; see RELEASING.md): two builds signed with the Developer ID, 0.9.0 installed in a
    scratch folder, found and downloaded 0.9.1, Restart to Update quit it, Squirrel put 0.9.1 in
    its place within two seconds and opened it, and 0.9.1 said "Updated to 0.9.1".
- **Crash reports go through no service** (13.9; Liam: bugs and feedback go to GitHub issues, no
  email). Electron's crash reporter writes a minidump to the data folder's `Crashpad/` and
  uploads nothing; it starts before the app is ready, so a crash while starting up counts too.
  - **The app crashing** is told apart from a clean quit by a flag in state.json, set while it
    runs and cleared on `will-quit`: a launch that finds it set and a dump newer than the last
    look crashed last time (`core/problems/crashes.ts`). A dump alone isn't enough, since
    Chromium's GPU process can crash and restart with the app still up; the flag alone isn't
    either, since a kill or a power cut leaves no dump. Dumps from before the first launch don't
    count.
  - **Dumps go after a week** (`removeOldDumps`, at each launch; pre-release review). A dump is a
    copy of a process's memory, so it can hold chat text and API keys, unencrypted, and
    Crashpad keeps them for good. A week leaves time to report a crash, which only needs the
    dump if someone asks for it.
  - **The window crashing** (`render-process-gone` with `crashed`, `oom`, `abnormal-exit`,
    `launch-failed` or `integrity-failure`) reloads the app's page, not whatever it was on, so
    a page that crashes it can't crash it again. A kill (`killed`, which Electron's
    `forcefullyCrashRenderer` also gives) reloads quietly. The app's own page can still crash
    as it loads (a chat it opens at launch, say), so past three reloads a minute it stops and
    asks: Try Again, Report a Problem… or Quit pockagent (`WindowReloads`, end-of-phase review).
  - **The notice** is a warning toast, "pockagent quit unexpectedly last time." or "The window
    crashed and was reloaded.", with Report a problem, for 20 seconds once the window shows
    (toasts have no close button). Main keeps the crash until you report it or quit, so Report a
    problem from anywhere still includes it.
  - **Report a problem** is in the menu bar menu, Settings → About and ⌘K (`report-problem`). It
    opens GitHub's bug form in your browser (`core/problems/report.ts`), filled in by its fields'
    ids: the version, macOS, and Copy diagnostics' text in a Diagnostics field, which says how the
    app is set up and nothing private, with the crash's line first and a title after a crash. It's
    cut to 4,000 characters, as GitHub's links stop working past about 8,000. You read it and send
    it yourself. The log's last lines go in a field of their own (14.5).
  - **A log of events, not content** (14.5, `core/problems/log.ts`). What happened before a
    problem: the app starting (version, macOS) and quitting, it having crashed last time, a window
    or a Chromium helper going away and why, the window's uncaught errors, a failed reply (the
    provider's kind, the model, the error's kind, name, HTTP status and message), an MCP server
    not starting or stopping (its type and the first line of why, not the name you gave it), an
    update failing or downloaded, a new chat a spending limit stopped, and the main process's
    uncaught errors with the line they came from.
    - **Nothing that could be a chat goes in.** Errors that can quote the model's or your words
      log only their name: the AI SDK's (a tool input that didn't parse, a reply that didn't fit
      a schema), JSON.parse's `SyntaxError` (it quotes what it couldn't read), and ones marked
      with `quoting()`, which are Claude Code's own words when a run ends in an error (that can
      be its reply) and the last line Codex printed as it went away (Review 1; the chat still
      shows them). The window's uncaught errors keep their message only for the engine's own
      (`TypeError`, `ReferenceError`, `RangeError`), which name code: one from main can name a
      chat or a file (`windowError`). An MCP server's printed output and the window's other
      console lines aren't logged at all. Each line is scrubbed on the way in: `/Users/<name>`
      (or `%2FUsers%2F<name>`) becomes `~`, a link's `user:password@` becomes `[login]@`, email
      addresses become `[email]`, and key-shaped text becomes `[key]`: a known key prefix, a
      Bearer or Basic header, the value after `api_key=`, `token:`, `secret` or `password`, long
      hex, and runs of 20 or more letters and digits with nothing between them (Review 1 added
      the last three, for keys of small letters and digits). A line is cut to 300 characters.
      Model names, paths and file names are kept, since they're what a report needs.
    - **Short:** `logs/pockagent.log` in the data folder, readable only by you; past 256 KB it
      becomes `pockagent.old.log`, replacing the one before. Written as each event happens, so the
      lines before a crash are there.
    - **Report a problem** adds the last 40 lines, dropping the oldest until the link is under
      7,500 characters. The bug form's Log field says to read it and take out anything you'd
      rather not share. Settings → About → Log shows the file in Finder.
  - Tried by crashing a test app on a scratch data folder: a crashed window reloaded and said so,
    Report a problem opened the filled-in form, `process.crash()` was told about at the next
    launch, and a clean quit after it said nothing.
- **Outside pull requests are welcome** (13.7, Liam's choices). The repo's root has what GitHub
  shows people arriving:
  - **CONTRIBUTING.md:** issues for bugs, an issue first for an idea or anything big, then setup
    (`POCKAGENT_DATA_DIR` from the first command), the layers, the checks, and the docs a change
    updates, pointing at CLAUDE.md for the full rules. Someone outside can't add the "no
    changelog" label, so they say so in the pull request and we add it. Contributions are MIT,
    as the code is. The README's Building it keeps a few commands and points there.
  - **SECURITY.md:** reports go to GitHub's private vulnerability reporting, with no email
    address published (Liam: GitHub only). `pnpm repo:protect` turns it on. It says what counts
    (reading your chats, keys or files, running something, a tool running unasked, a way around
    Local only, a leaked key) and what doesn't (a model's words, a provider's service, Claude Code
    and Codex themselves). Only the latest release is supported, as the app updates itself.
  - **PRIVACY.md:** what stays on your Mac and each thing that leaves it, with where it goes:
    the model, Claude Code and Codex, side jobs, web search, reading a page, voice, Count exactly,
    MCP servers, model lists and models.dev, and the daily update check. Local only stops it all.
    The README's providers section links it.
  - **Issue forms** for a bug (version and macOS required) and an idea (`enhancement`), with the
    security link beside them; blank issues stay allowed. A pull request template with the checks.
  - **No code of conduct for now** (Liam).
- **The licence covers the code, not the name or the icon** (13.5a, Liam: "licence is only for the
  code"). `LICENSE` is MIT, copyright Liam O'Donnell, word for word, so GitHub shows it as MIT.
  `TRADEMARKS.md` says the name pockagent, and the icon and mascot (the face in a backwards cap,
  listed by file), belong to Liam and can't be used without his permission. Anyone may name
  pockagent to talk about it, and build and run the code for themselves, icon and all; releasing
  a fork, or anything built from the code, needs its own name and icon. The README's Licence
  section says the same in short, and package.json says MIT. The providers' logos and Mangle's
  icon belong to their owners.
- **Other people's licences ship with the app** (13.5b), in Settings → About → Licences: our MIT
  licence and trademarks first, then every library with its version, licence, source and the
  LICENSE and NOTICE files it ships, which MIT, BSD and Apache ask to go with a copy. A filter
  finds one, and Chromium's licences opens the page Electron ships in the app's Resources.
  - **The build collects them** (`core/licences/collect.ts`, a plugin in
    `electron.vite.config.ts`): Vite bundles the libraries, so their LICENSE files aren't in the
    app. Each build lists the packages its modules came from into a `licences.json` beside its
    code; main's adds Electron, the packages left outside the bundle (`dependencies`, with all of
    theirs) and what isn't a package: Lobe Icons, whose logos we copied. Main merges the two
    lists when you open it. About 300 libraries, 0.5 MB.
  - **A licence an MIT app can't carry fails the build**, naming the package. Allowed: MIT, ISC,
    BSD, Apache-2.0, 0BSD, BlueOak, CC0, CC-BY-4.0, Zlib and the like, and EPL-2.0 and MPL-2.0,
    which cover only the library's own files and ship unmodified with their licence and source
    (elkjs, mermaid's layout engine, is EPL-2.0 or GPL-3.0). An OR needs one allowed side, an
    AND all. The one exception is the Claude Agent SDK, "© Anthropic PBC. All rights reserved",
    used under Anthropic's terms as a package of its own; it shows as "Its own terms".
  - **`pnpm check:package` checks the built app** lists every package in its node_modules.
  - **A dev build** lists main's libraries and the renderer's from its last `pnpm build`, if any,
    as `pnpm dev` serves the renderer without building it.
- **The README is for people installing it** (13.6, Liam's choices): what it is, two screenshots,
  how to install, what it does (in the words of CHANGELOG.md's first notes), the main shortcuts,
  your providers and their terms, then how to build it and where the docs are.
  - **The screenshots have code in them** (Liam, 27 December 2026: people reading a GitHub README
    are probably developers). First the expanded window, on Claude Code fixing a bug in a small
    made-up project the script writes, with its diff open: the project and branch chips, and
    Review, Commit and Undo. Further down the small window, on a React snippet that crashes on first load.
  - **It has to look like a developer's ordinary week** (Liam, after test-like prompts were
    turned down): questions typed casually, short titles, made-up projects, and chats spread over
    five days (`clock.cjs` backdates them). Brevity comes from the custom instructions and the
    project's CLAUDE.md, not from "just the code" in the message.
  - **Real chats**, not Mock's, which would say "Mock" on the model button: Claude Haiku 5.5 with
    a copy of `keys.json`, a few cents, and Claude Code on your plan
    (`scripts/screenshots/readme.mjs`), with skills and MCP servers off.
  - **Light and dark**, chosen by the reader's own theme (`<picture>`).
    `scripts/screenshots/frame.py` makes the window opaque (its background is a little
    see-through, for macOS's vibrancy), adds a shadow and runs pngquant: about 60 KB for a small
    window, 135 KB for an expanded one, in `docs/images/`.
- **Homebrew** (Liam, 22 December 2026). `brew install --cask pockagent` from our own tap,
  [liamo94/homebrew-tap](https://github.com/liamo94/homebrew-tap), which holds one file,
  `Casks/pockagent.rb`.
  - **Our own tap, not Homebrew's list.** Homebrew's own casks turn down GitHub projects with fewer
    than about 75 stars (or 30 forks or watchers), and pockagent had none. Once it's past that, the
    cask can move there (ROADMAP, Later), where Homebrew's bot keeps it current and the tap and
    trust steps go away.
  - **You trust the cask first.** Homebrew 7 won't load a cask from a tap outside its own until you
    run `brew trust`. The README trusts the one cask (`brew trust --cask liamo94/tap/pockagent`),
    not the whole tap.
  - **It installs the zip, not the dmg.** A cask needs a url and checksum that never change, and the
    dmg's name has no version (Release builds). The zip auto-update reads is
    `pockagent-<version>-arm64-mac.zip`, and has the same signed, notarized app.
  - **The app still updates itself.** `auto_updates true` tells Homebrew so: `brew upgrade` leaves
    pockagent alone, and `brew upgrade --greedy` updates it through Homebrew.
  - **Publishing a release updates it** (`.github/workflows/homebrew.yml`): it downloads the zip,
    takes its SHA-256 and pushes the new `version` and `sha256` to the tap, with a deploy key that
    can write to the tap and no other repo. It runs on publish, not on the tag, because the draft
    isn't public until then.
  - **`brew uninstall --zap` deletes everything**: the app's folders in Application Support,
    Caches, HTTPStorages and Preferences, and the `pockagent` command in ~/.local/bin (10.8).
- **Going public** (13.16, Liam). Making the repo public publishes its whole history and every
  pull request, not only main, so it was checked first (20 December 2026): gitleaks over every
  commit, then searches of the history, docs/, the pull requests, issues and Actions logs for keys,
  personal paths, emails and files that shouldn't be there. Nothing was found but the commit
  author emails.
  - **The old commit emails stay** (Liam, 20 December 2026). About 1,100 commits made before
    going public carry Liam's own addresses. Rewriting the history into a new repo would remove
    them but lose every pull request and issue, which are much of what the repo teaches. New
    commits use GitHub's noreply address, and GitHub refuses pushes that show the private one.
  - **Merged branches are deleted.** 378 branches already in main were deleted before going
    public, and GitHub now deletes a pull request's branch when it merges. A deleted branch can be
    restored from its pull request.
  - **`pnpm repo:protect` locks the repo down once it's public**, because GitHub allows rulesets
    and approval for outside pull requests only on a public repo (or a paid plan):
    - main can't be force-pushed or deleted, by anyone, Liam included;
    - changes reach main by pull request with Checks (Linux) and Changelog green (Tests (macOS)
      too until 21 Dec 2026, CI above), which Liam, as admin, can bypass, so pushing to main
      himself still works;
    - only Liam can make, move or delete a `v*` tag, because a tag starts a signed release;
    - Actions waits for Liam's approval before running a pull request from outside the repo
      (forks never get the secrets, but they could still use the minutes or try the workflow);
    - secret scanning with push protection, so GitHub refuses a push with a key it recognises.
    - private vulnerability reporting (13.7), where SECURITY.md sends reports.
- **Guiding rule:** keep the code easy to maintain and understand. Use libraries where they fit; write it
  ourselves when that's simpler.
- **Layers:** `core/` holds the logic and never imports Electron; `main/` wires it to Electron; the UI only
  talks to main through `window.pockagent`. Lint enforces this. Details in [ARCHITECTURE.md](ARCHITECTURE.md).
- **No workspace packages.** Folders and lint rules separate the code without a build step per package. Code
  can move into a package if something turns out to be reusable on its own.
- **The repo doubles as a way to learn how AI apps work.** AI code is named after the concepts in
  [concepts/](concepts/README.md), those pages stay current, and [CHANGELOG-AI.md](CHANGELOG-AI.md) logs
  outside changes that affected us.

## Not yet

- Windows and Linux (Phase 16, after 1.0).
- Accounts and sync across Macs (ROADMAP, Later).
- Alternate reply branches: Regenerate replaces a reply rather than keeping both.
