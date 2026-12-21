# Provider terms

What each provider's terms say about how pockagent uses it, checked on 18 December 2026 and read
again on 21 December 2026 before the first public release (13.8). This isn't legal advice: it's
what the providers' own pages say, where we stand against them, and what's left to do. Check again
whenever a provider or the way we use one changes.

Open-source apps that use Claude and ChatGPT plans were the reference, checked in their code on
18 December 2026. They split on one line, the one Anthropic draws: running the `claude` the user
installed and signed in to is fine; signing in to Claude yourself and sending the plan's tokens to
the API is not.

| App                                                                                         | How it reaches your Claude plan                                                                                                        | Like pockagent?                                           |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [T3 Code](https://github.com/pingdotgg/t3code) (MIT)                                        | Agent SDK on your installed `claude`; installs it and starts its sign-in from the app; titles on Haiku                                 | Yes, and goes further                                     |
| [Happy](https://github.com/slopus/happy) (MIT)                                              | Your installed `claude`, but with a wrapper around its `fetch` to watch its requests; "reuses the subscriptions you already pay for"   | Yes, though it reaches further into the binary than we do |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban)                                       | Runs Claude Code's CLI; warns when an API key would bill instead of your plan                                                          | Yes                                                       |
| [CloudCLI](https://github.com/siteboon/claudecodeui)                                        | Agent SDK on Claude Code, even hosted (its Cloud), with your own plan                                                                  | Yes, and goes further                                     |
| [opcode](https://github.com/winfunc/opcode)                                                 | A GUI over your installed `claude`                                                                                                     | Yes                                                       |
| [OpenClaw](https://github.com/openclaw/openclaw)                                            | Was blocked in early 2026; now an API key, or "Claude CLI": your installed `claude` with its own login                                 | Yes, since it changed                                     |
| [OpenCode](https://opencode.ai)                                                             | Signed in to Claude itself and called the API as if it were Claude Code; removed in v1.3.0 (March 2026) after Anthropic's legal demand | No                                                        |
| [claude-agent-acp](https://github.com/agentclientprotocol/claude-agent-acp) (Zed's adapter) | Agent SDK on Claude Code with your plan, by default                                                                                    | Yes                                                       |

claude-agent-acp also shows where the line moves for a company's product: with
`--hide-claude-auth`, which JetBrains' AIR uses, it refuses Free, Pro, Max and Team plans ("this
integration must never bill a claude.ai subscription") and takes only Enterprise plans, API keys
and setup tokens. Zed, an open-source editor, doesn't pass it. That matches Anthropic's wording:
an end user's own plan in the unmodified binary is fine, a commercial product offering plan login
needs Anthropic's approval. pockagent, MIT and free, sits with Zed, T3 Code and Happy.

## Where we stand

| Provider                           | How we use it                                                    | For Liam's own use                        | For a public release                             |
| ---------------------------------- | ---------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| Claude Code                        | Your installed `claude`, your Claude plan, through the Agent SDK | Fine                                      | Low: as T3 Code, Happy and Zed do; ask Anthropic |
| Codex                              | Your installed `codex app-server`, your ChatGPT plan             | Fine                                      | Fine while pockagent is free and open source     |
| Anthropic, OpenAI, xAI, OpenRouter | Your own API key                                                 | Fine, but check OpenAI's inline citations | Same                                             |
| Gemini                             | Your own API key                                                 | Fine (Search Suggestions shown)           | 18+ and UK/EEA notes (README)                    |
| OpenAI's voice                     | Your own key                                                     | Fine: says it's an AI voice               | Fine: on the Realtime API                        |
| ElevenLabs, Deepgram, Groq         | Your own key, transcription                                      | Fine                                      | Fine                                             |
| Apple Intelligence                 | On-device, Apple's guardrails on                                 | Fine                                      | Fine                                             |
| Ollama, LM Studio                  | On this Mac                                                      | Fine                                      | Fine                                             |

## Claude Code (your Claude plan)

**What we do.** pockagent runs the `claude` you installed, unmodified, through the Agent SDK, with
`CLAUDE_AGENT_SDK_CLIENT_APP=pockagent` so Anthropic can see which app it is. We never read, copy or
store the login: you sign in with `claude` in Terminal, or Settings starts Claude Code's own
browser flow for a second login (`claude auth login --claudeai`), and Claude Code keeps it in the
Keychain. API key variables are taken out of its environment. A second login (a work plan) is allowed, but we never switch between logins on
our own to get round a limit. Plain chat uses it too, with its tools off, and so do side jobs
(titles, summaries, recaps, image descriptions) for a chat on it.

**What the terms say.** Claude Code's
[legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance):

- "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra,
  Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code
  and other native Anthropic applications."
- "Developers building products or services that interact with Claude's capabilities, including
  those using the Agent SDK, should use API key authentication … Anthropic does not permit
  third-party developers to offer Claude.ai login into their own applications, or to route
  requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover,
  developers may not collect, store, or intermediate Claude.ai credentials or session tokens —
  sign-in to a Claude account must complete through Anthropic's own flow."
- It doesn't "prevent an end user from signing in to the unmodified Claude Code binary with their
  own Claude subscription".
- "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of
  Claude Code and the Agent SDK."

The [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview): "Unless previously
approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits
for their products, including agents built on the Claude Agent SDK."

Anthropic's help article
[Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
(30 October 2026): the separate Agent SDK credit announced in May was paused on 15 June, and
"Claude Agent SDK, `claude -p`, and third-party app usage still draw from your subscription
limits."

**Where we stand.** For Liam on his own Mac, this is the case Anthropic allows: his own plan, in
the unmodified binary, signed in through Anthropic's flow. The help article also treats
third-party app usage on a plan as something that happens and is counted, not something banned.

A public release is less clear, for three reasons:

1. **Connect offers Claude login inside pockagent.** It's Claude Code's own flow in your browser,
   and we never see the token, but "offer Claude.ai login into their own applications" can be read
   to cover a Connect button. T3 Code does the same and says it stays within the terms; Anthropic
   hasn't said so.
2. **Plain chat isn't "ordinary use of Claude Code".** Using Claude Code, tools off, as a chat
   backend for everything is further from what the plan is for than letting it work in a folder.
3. **Side jobs spend your plan without you asking.** A title or summary on a Claude Code chat goes
   to Claude Code too.

**Read again on 21 December 2026:** the compliance page's sentences above are word for word the
same, and it adds two that fit what we do: "The Claude Code binary must not be modified", and
"Each end user must authenticate with their own Anthropic API key, Claude subscription plan
credentials, or 3P inference provider credential". The help article still says third-party app
usage draws from your subscription limits. The Agent SDK's branding rules are for products built on
it: keep your own name and look, never "Claude Code" or anything that looks like it.

**What to do.** Keep Claude Code as it is (Liam, 18 December 2026): it's what T3 Code, Happy and
Zed's adapter do too, and the second-login button and side jobs are no further than T3 Code goes.
Before a public release, ask Anthropic anyway (the compliance page says to contact sales); if it
objects, plain chat on Claude Code goes, and it stays for working in a folder. Never sign in to
Claude ourselves, read Claude Code's credentials, or call the API with its token: that's what got
OpenCode stopped.

**Names.** "Claude Code" is fine as a provider's name in our UI. It mustn't be in pockagent's own
name or logo, or suggest Anthropic endorses it.

### The question for Anthropic

A draft for Liam to send through
[Anthropic's sales contact form](https://www.anthropic.com/contact-sales), which the compliance
page points to (13.8). The answer goes here when it comes.

> **Subject:** Claude plans in pockagent, a free, open-source Mac app
>
> Hello,
>
> I make pockagent (https://github.com/liamo94/pockagent), a free, MIT-licensed chat app that lives
> in the macOS menu bar. It has no accounts, servers or payments: it runs on your Mac and talks
> straight to the providers you connect. Before its first public release I'd like to check that
> the way it uses Claude Code is all right with you.
>
> How it works:
>
> - It runs the `claude` you installed yourself, unmodified, through the Claude Agent SDK, with
>   `CLAUDE_AGENT_SDK_CLIENT_APP=pockagent` so you can see which app it is.
> - It never signs in to Claude itself, and never reads, stores or passes on your credentials or
>   tokens. You sign in with `claude` in Terminal, or a Connect button runs
>   `claude auth login --claudeai`, Claude Code's own sign-in in your browser. Claude Code keeps the
>   login.
> - It uses Claude Code three ways: working in a folder you choose, where Claude Code reads and
>   edits it with its own tools; plain chat, with Claude Code's tools off; and small jobs for a
>   chat that's on Claude Code, such as its title or a summary when it gets long.
> - Its model picker shows Anthropic's mark beside "Anthropic" and Claude's spark beside "Claude
>   Code", in their own colours, only to say which provider a model comes from.
>
> My questions:
>
> 1. Is the Connect button, which starts Claude Code's own sign-in, all right, or should people
>    sign in from Terminal?
> 2. Is plain chat with tools off, and the small jobs, ordinary use of a Claude plan, or should
>    pockagent offer Claude Code only for working in a folder?
> 3. May pockagent show the two marks that way? If not, it will show the names alone.
> 4. Is there anything else you'd like changed?
>
> Thank you,
> Liam O'Donnell

## Codex (your ChatGPT plan)

**What we do.** pockagent runs `codex app-server`, the protocol Codex's VS Code extension uses,
introducing itself as `pockagent`. You sign in with `codex login` in Terminal; pockagent only reads
who you are (`account/read`) and never starts a login or handles tokens. API key variables are
taken out of its environment.

**What the terms say.** Codex's [app-server page](https://developers.openai.com/codex/app-server):
"If you've built a local or open-source application using Codex app-server authentication, you can
continue using it, though we recommend migrating to Sign in with ChatGPT so users have greater
control over and visibility into their usage. App-server authentication has never been permitted
for commercial or hosted services. We launched Sign in with ChatGPT to support these use cases."
[Sign in with ChatGPT](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)
is a partner programme for commercial apps, by application.

**Where we stand.** A local app, so fine now. It stays fine for a public release while pockagent is
free and open source (the licence is still to pick). If it's ever sold, or runs Codex on a server,
it would need Sign in with ChatGPT instead.

## API keys: Anthropic, OpenAI, xAI, OpenRouter

Each person brings their own key, and requests go from their Mac straight to the provider, so
they're the provider's customer under its terms, not us. Nothing in these terms stops a desktop
app doing that. Two display rules apply to web search:

- **Anthropic:** "When displaying API outputs directly to end users, citations must be included to
  the original source"
  ([web search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool)).
  The Sources row does this.
- **OpenAI:** "When your interface displays web results or information from them, you must show
  inline citations as prominent, clickable links"
  ([web search](https://developers.openai.com/api/docs/guides/tools-web-search)). Our Sources row
  is at the end, not inline, and hides sites past six behind "+3 more". The model usually writes
  links into its reply as well, but we don't make sure of it. In the roadmap.
- **xAI** is now SpaceX Super Intelligence: x.ai redirects to spacexsi.com, and the docs moved
  to docs.grok.com. Its pages refuse automated fetches, so they were read in a browser
  (21 December 2026). The [API terms](https://x.ai/legal/terms-of-service-enterprise) (last
  updated 27 October 2026) are "for enterprise (business) users of the SpaceXSI API … who are at
  least 18 years old", for "Customer's business purposes". Each person who makes a key is that
  customer, using it themselves; a public release shouldn't present xAI as a consumer service,
  as with Gemini. The [acceptable use policy](https://x.ai/legal/acceptable-use-policy) (effective
  14 August 2026) asks for being open about using AI, not "providing services that appear to be
  from you, when they are in fact from SpaceXSI": pockagent names the provider and model on every
  reply. Its search returns citations, inline by default, with no display rule.
- **OpenRouter** ([terms](https://openrouter.ai/terms), 31 August 2026): 18 or over, and each
  model's own terms apply through it.

## Gemini

**What the terms say** ([Gemini API Additional Terms](https://aistudio.google.com/docs/terms),
effective 23 March 2026, unchanged on 21 December 2026):

- "You must be 18 years of age or older to use the APIs", and not in an app "directed towards or is
  likely to be accessed by individuals under the age of 18".
- "You may use only Paid Services when making API Clients available to users in the European
  Economic Area, Switzerland, or the United Kingdom." A key is a Paid Service only on a Cloud
  project with billing on.
- On the free tier Google uses prompts and replies to improve its products, and people may read
  them. Settings already says so beside the key.
- "Use of Google AI Studio and Gemini API is for developers building with Google AI models for
  professional or business purposes, not for consumer use." Someone who makes their own key is a
  developer using it themselves, but a public release shouldn't present Gemini as a consumer
  service.
- **Grounding with Google Search:** "you … will only display the Grounded Results with the
  associated Search Suggestion(s) to the end user who submitted the prompt", without changing them
  or putting anything between them and their links. Search Suggestions may only be kept for "the
  minimum time necessary to comply with applicable law"; the grounded text may stay in your chat
  history. No tracking of clicks on them.

**Where we stand.** A reply that searched shows Google's Search Suggestions under its sources,
unchanged, in a frame of their own; they're never saved, so an older reply has only its text and
sources, which the terms allow. Settings says that the UK, EEA and Switzerland need a key on a
billed project, and the README gives the age limit.

## OpenAI's voice

OpenAI's [text to speech guide](https://developers.openai.com/api/docs/guides/text-to-speech): "Our
usage policies require you to provide a clear disclosure to end users that the TTS voice they are
hearing is AI-generated and not a human voice." Settings → Audio now says "an AI voice" beside it.

The same page: "The `tts-1`, `tts-1-hd`, and `gpt-4o-mini-tts` models are deprecated and will shut
down on January 6, 2027." The reader now uses the replacement, `gpt-realtime-2.1-mini`, on the
Realtime API, tried live on 18 December 2026.

## Transcription: ElevenLabs, Deepgram, Groq

Your own key, one request per recording or ElevenLabs' live stream. Nothing in their terms limits an
app doing that. ElevenLabs' free accounts are for non-commercial use, which is the user's to keep.

## Apple Intelligence

Apple's
[acceptable use requirements for the Foundation Models framework](https://developer.apple.com/apple-intelligence/acceptable-use-requirements-for-the-foundation-models-framework)
list what you may not "use, prompt, or expose" the model for, including "circumventing the
framework's safety policies or guardrails". Our helper keeps Apple's guardrails on and reports a
guardrail refusal as one. Nothing to disclose.

## Logos

Settings and the pickers show each provider's logo beside its name (12.8). Until 13.8 they were
drawn in the text colour. Every brand guideline we could read forbids recolouring a mark, so each is
now drawn in its own colours (Liam, 21 December 2026: "if we're using real color logo for
anthropic, lets do for other models and providers too"), from the brand's own files where it
publishes them and Lobe Icons (MIT) where it doesn't:

| Brand      | What its guidelines say                                                                                                                                                                | What we show                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Anthropic  | [Trademark guidelines](https://www.anthropic.com/legal/trademark-guidelines): only "as specifically permitted by us and only in materials we approve beforehand"; no changes to colour | Its mark, black or white; Claude's spark in orange |
| OpenAI     | [Brand](https://openai.com/brand/): "Don't use the logo without permission or outside OpenAI's terms"; no changes to colour                                                            | The blossom, black or white (OpenAI and Codex)     |
| Gemini     | No guidelines found (its branding page is gone)                                                                                                                                        | The spark in its colours                           |
| xAI        | [Brand](https://spacexsi.com/brand), for "building with Grok": black or white files, "Use the files as they are. Don't recolor"                                                        | Its old mark, black or white (see below)           |
| OpenRouter | [Brand](https://openrouter.ai/brand): Grape for light backgrounds, Volt for dark; "don't stretch, recolor, or remix the marks"                                                         | Its current glyph, Grape or Volt                   |
| Ollama     | None found                                                                                                                                                                             | The llama, black or white                          |
| LM Studio  | [Brand](https://lmstudio.ai/brand): colour, monochrome or outline, unchanged; "Use LM Studio logo when referring to LM Studio"; don't imply endorsement                                | Its colour app icon                                |
| Apple      | Doesn't let other apps use its logo                                                                                                                                                    | A chip of our own                                  |

**Still open:**

- **Anthropic and OpenAI want permission** for any use of their marks, whatever the colour. The
  question for Anthropic asks; OpenAI has no form for it, so if neither says yes, those marks go
  and their names stand alone.
- **xAI's files are SpaceX Super Intelligence's now**, a new symbol. The mark we show is xAI's,
  which those files no longer have, beside the name "xAI". Whether the provider becomes "SpaceX
  Super Intelligence" (or "Grok") with the new symbol is Liam's call (ROADMAP).

## pockagent's own terms

pockagent will be released under MIT, free. It needs no terms of service of its own: it has no
accounts, servers or payments, so there's nothing for anyone to agree to, and MIT's licence already
says it comes "as is", without warranty. What people need to know instead is in the README's "Your
providers and their terms": that each provider's terms apply, that their keys and plans are their
own, the age and region limits, and that pockagent isn't affiliated with any provider. If pockagent
ever runs a service (sync, accounts, a hosted model), it will need terms and a privacy policy then.
