import type { MergeRequest } from './merges'
import type { CarryOn } from './waiting'
import type { KnowledgeStatus } from './knowledge'
import type { ToolChoices } from './model-tools'
// Types shared by the main process and the UI.
import type { CameFrom } from './came-from'
import type { DeepLink } from './deep-link'
import type { ChatStatus } from './chat-status'
import type { DocumentFormat } from './documents'
import type { Spending } from './spending'
import type { WindowCommandId } from './commands'
import type { PartUpdate } from './message-parts'
import type { ConflictReport } from './git'
import type { Settings } from './settings'
import type { UpdateStatus } from './updates'
import type { Kept } from './settled'

/** e.g. 'anthropic', 'openai', 'claude-code'. Providers are defined in core/ai/models/providers. */
export type ProviderId = string

export interface ModelRef {
  providerId: ProviderId
  modelId: string
}

/** USD per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  /** Reading from the prompt cache, usually a tenth of `input`. Missing means the same as `input`. */
  cacheRead?: number
  /** Writing to the prompt cache: Anthropic charges a little more than `input`. Missing means the same as `input`. */
  cacheWrite?: number
  /**
   * Writing to Anthropic's 1-hour cache, which costs twice `input`. `cacheWrite` is the 5-minute
   * cache's price, the one models.dev gives. Missing means twice `input`.
   */
  cacheWriteHour?: number
  /** A transcription model's price per minute of audio, in USD (shared/audio.ts). */
  audioMinute?: number
  /** What one web search by the provider costs, in USD (9.4): its own fee, on top of the tokens. */
  search?: number
  /**
   * What one picture costs, in USD (14.6), from an image model priced by the picture (SpaceXSI's).
   * OpenAI's and Gemini's charge by the token instead, and say how many.
   */
  image?: number
  /**
   * Higher prices for a long prompt (7.23), smallest first: a call whose prompt is over `above`
   * tokens (cache reads and writes included) is charged the tier's price for every token, output
   * too (shared/pricing.ts, priceAt). Claude Haiku 5.5 is five times as much past 100K.
   */
  tiers?: PriceTier[]
}

/** A price for a prompt over `above` tokens. A price it leaves out scales with its input price. */
export interface PriceTier {
  above: number
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  cacheWriteHour?: number
}

/** What a model can do, when the catalogue knows. Missing means unknown, not no. */
export interface ModelCapabilities {
  /** Can think before answering (extended thinking / reasoning effort). */
  reasoning?: boolean
  /** Can read images. */
  vision?: boolean
  /**
   * Can read a PDF itself, each page as its text and an image, so charts and scans count.
   * models.dev says so, or the provider takes PDFs and the model reads images (ProviderRegistry).
   */
  pdf?: boolean
  /** Can call tools. */
  tools?: boolean
  /**
   * Can be held to a JSON Schema by its provider (structured output). Missing means it can, as
   * far as the provider says (ProviderRegistry.holdsToSchema); OpenRouter lists the ones that can't.
   */
  structuredOutput?: boolean
  /**
   * The thinking levels it takes, when the provider says (Claude Code does). Missing means any:
   * the AI SDK steps a level a model lacks down to one it has.
   */
  reasoningLevels?: ReasoningLevel[]
}

/**
 * How many tokens a model handles, from the catalogue. The context window holds everything in one
 * request: what you send plus the reply. See docs/concepts/context.md.
 */
export interface ModelLimits {
  /** The whole context window. */
  context: number
  /** The most it reads in one request, when that's less than the window (OpenAI keeps room for the reply). */
  input?: number
  /** The longest reply it can write. */
  output?: number
  /** What an image costs it, where that's known to differ from IMAGE_TOKENS (Apple's model, 9.23). */
  imageTokens?: number
}

/** Where the tokens of what a chat sends go, by estimate (core/ai/context/estimate-tokens.ts). */
export interface TokenBreakdown {
  /** The system prompt: your custom instructions, and the summary in a compacted chat. */
  instructions: number
  /** Your messages, without their attachments. */
  user: number
  /** Replies, without their tool calls. */
  assistant: number
  /** Tool calls and their results. */
  tools: number
  /** Images and text files you attached. */
  attachments: number
}

/** What Chat info shows that only main can work out: what the next request would send. */
export interface ChatInfo {
  /** By estimate throughout. */
  breakdown: TokenBreakdown
  /**
   * The chat's size, as the bar above the composer measures it: `counted` when it starts from the
   * provider's count of the last reply (core/ai/context/chat-size.ts). And the most the model can
   * be sent, when it's known.
   */
  size: { tokens: number; counted: boolean; limit: number | null }
  /** The provider can count the next request exactly (`chats.countTokens`). */
  canCount: boolean
  /** The system prompt starts with the note that the chat has no tools (core/ai/prompts/no-tools.md). */
  noTools: boolean
  /** The few messages that take the most of the next request, by estimate, biggest first. */
  biggest: { messageId: string; tokens: number }[]
  /** What the chat sends from your memory, by estimate, or null when it's off for this chat. */
  memory: { facts: number; tokens: number } | null
}

/** How full a chat is for its model, by estimate. */
export interface ContextSize {
  /** The chat's size, in tokens: from the provider's count of the last reply where there is one, else estimated. */
  tokens: number
  /** The most the model can be sent. */
  limit: number
  /** 'near' from 80% of the limit, 'over' past it. */
  level: 'ok' | 'near' | 'over'
  /**
   * When the chat has pins: what they add to every request, and the whole system prompt with them
   * (your instructions, memory and pins), which compaction can't shrink.
   */
  pins?: { tokens: number; instructions: number }
}

export interface ModelInfo extends ModelRef {
  name: string
  /** The model an alias stands for today, when the provider says: Claude Code's `opus` is claude-opus-5-5. */
  resolvesTo?: string
  /** Rough price, when the catalogue knows the model. */
  price?: ModelPrice
  /** One line on what the model is good for. */
  about?: string
  /**
   * 'plan': covered by your subscription (Claude Code) rather than billed per token. 'local': runs
   * on this Mac (Ollama, LM Studio), so it costs nothing.
   */
  billing?: 'plan' | 'local'
  capabilities?: ModelCapabilities
  limits?: ModelLimits
}

/**
 * A provider's logo (12.8): SVG path data on a 24-unit square, drawn in the text colour. Filled,
 * with the even-odd rule, as brand marks are; or as 2px lines for a generic icon (`lines`).
 */
/**
 * A provider's logo (12.8). A brand's own mark comes as `brand`, in its own colours as its files
 * have them (13.8: brands don't allow recolouring); our own icons (Apple Intelligence's chip,
 * Mock's flask) as `d`, path data on a 24-unit square drawn in the text colour.
 */
export interface ProviderLogo {
  d?: string
  /** `d` is outlines (Lucide's), not filled shapes. */
  lines?: true
  brand?: BrandMark
}

/**
 * SVG markup for inside `<svg viewBox>`: for light backgrounds, and for dark ones where the brand
 * has a version for them (black marks come in white). `{id}` stands for an id unique to each drawing,
 * for gradients, so a logo drawn twice never borrows the other's.
 */
export interface BrandMark {
  viewBox: string
  light: string
  dark?: string
}

/** A library the app carries, with its licence (13.5b, core/licences/collect.ts). */
export interface Licence {
  name: string
  version: string
  /** Its SPDX expression from package.json ("MIT", "(MIT OR Apache-2.0)"), or "SEE LICENSE". */
  licence: string
  /** Its LICENSE and NOTICE files, as they are. Empty when the package has none. */
  text: string
  /** Where its source is: its repository, or its page on npm. */
  source: string
}

interface ProviderBase {
  id: ProviderId
  name: string
  /** The name it went by before, which search still finds: "xAI" for SpaceXSI. */
  formerly?: string
  logo: ProviderLogo
  billing: 'per-token' | 'plan' | 'local'
  /** Ready to chat with: a key is saved, Claude Code is connected, or a local app was found. */
  connected: boolean
  /** It has a web search of its own, which its models can use (9.4): the composer's Web toggle shows. */
  webSearch?: boolean
  /** False when its models take none of pockagent's tools (Claude Code, Apple Intelligence), MCP's included. */
  clientTools?: false
  /** One line for Settings, e.g. "Key ending 4f2a" or "Signed in · Pro plan". */
  status: string | null
  models: ModelInfo[]
}

/**
 * How you sign in: paste an API key, connect a program on this Mac (Claude Code you're signed in to,
 * or pockagent's helper for Apple Intelligence), or point at an app serving models on this Mac.
 */
export type ProviderInfo =
  | (ProviderBase & {
      auth: 'api-key'
      /**
       * The provider's own name, "Anthropic", where `name` says which key: "Anthropic · Work" (8.16a,
       * shared/accounts.ts). The same for a first key you haven't named.
       */
      kindName: string
      /** The name you gave this key, "Work", if any. */
      keyName?: string
      /** Where to get a key, shown in the add-key form. */
      keyUrl: string
      keyPlaceholder: string
      /** A line about the key worth knowing before you add one, under the key field and in Settings. */
      keyNote?: string
      /**
       * It has more models than a picker can show (OpenRouter), so only some are listed: the ones
       * you chose in Settings, or a short list to start. `models` holds those.
       */
      choosesModels?: boolean
    })
  | (ProviderBase & {
      auth: 'cli'
      /** One line for the Connect button. */
      about: string
      /** "Claude Code", where `name` says which login: "Claude Code · Work" (8.16b). */
      kindName: string
      /** The name you gave this login, "Work", if any. */
      keyName?: string
      /** It can have another login, in a config folder of its own (8.16b): Claude Code can. */
      logins?: boolean
      /** An extra login's config folder, like `~/.claude-work`, for Settings to show. */
      folder?: string
    })
  | (ProviderBase & {
      /** An app serving models on this Mac or your network (Ollama, LM Studio). */
      auth: 'local'
      about: string
      /** Where it's reached: the one it was found at, or its usual one before that. */
      address: string
      /** Its usual address, for Settings to go back to. */
      defaultAddress: string
    })

export type KeyProviderInfo = Extract<ProviderInfo, { auth: 'api-key' }>
export type CliProviderInfo = Extract<ProviderInfo, { auth: 'cli' }>
export type LocalProviderInfo = Extract<ProviderInfo, { auth: 'local' }>

/** Every record carries these so a future sync service can merge without a migration. */
export interface Timestamps {
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

/** 'pending' means no title yet; 'auto' was written by a model; 'user' was typed by you. */
export type TitleSource = 'pending' | 'auto' | 'user'

export interface Chat extends Timestamps {
  id: string
  title: string
  titleSource: TitleSource
  model: ModelRef
  /** When it was moved out of the chat list, or null. */
  archivedAt: number | null
  /** When it last came back from Archived, or null: archiving by itself (11.13) counts from then. */
  unarchivedAt: number | null
  /** When it comes back from a snooze, or null when it isn't snoozed (shared/snooze.ts). */
  snoozedUntil: number | null
  /**
   * Its place among bookmarked chats, lowest first, or null when it isn't bookmarked. Named for the
   * Pinned section bookmarked chats had until they joined bookmarks; the column kept its name.
   */
  pinned: number | null
  /** Labels you gave it (11.2, shared/tags.ts), in the order you added them. */
  tags: string[]
  /** When its newest message was added (or it was made). Lists sort by this, not `updatedAt`. */
  lastActiveAt: number
  /** Its own system prompt, sent in place of your custom instructions. Null uses them; '' sends none. */
  systemPrompt: string | null
  /** How hard its model thinks first, when the model can (shared/reasoning.ts). */
  reasoning: ReasoningLevel
  /**
   * The persona its system prompt, model and level came from, for its name. Null once you change
   * the system prompt yourself, or when it never had one.
   */
  personaId: string | null
  /** It's sent your memory (shared/memory.ts). On unless you turn it off for this chat. */
  usesMemory: boolean
  /** The model it had before its current one, for Previous model (⌃⌘M), or null. */
  previousModel: ModelRef | null
  /**
   * The folder it's linked to (8.1), as a full path, or null: its working directory, where `@`
   * paths, Link code and `!` commands start. The model gets its name, path and an outline of its files (folderText).
   */
  folder: string | null
  /** The tools that run without asking in it: those you allowed with "Allow in this chat" (9.1). */
  allowedTools: string[]
  /**
   * Whether its model may search the web with its provider's own search (9.4), or null for the
   * default in Settings (on). The Web toggle in the composer sets it.
   */
  webSearch: boolean | null
  /** The MCP servers it doesn't use, by ID (9.6): every server that's on goes to every chat but these. */
  mcpOff: string[]
  /**
   * Tool groups turned on or off for this chat alone (12.22), over its model's (shared/model-tools.ts).
   * Search is `webSearch`, the Web toggle.
   */
  tools: ToolChoices
  /**
   * Claude Code works in its folder with its own tools on (9.12): reading, editing and running
   * commands there, asking before the ones that change something. Off: it's plain chat.
   */
  worksInFolder: boolean
  /**
   * How much asks while the harness works in its folder: its own mode, or null for Settings →
   * Tools' row for its harness (`HarnessMode`).
   */
  harnessMode: HarnessMode | null
  /**
   * Its own worktree, where the harness works instead of the folder: made on its next working reply
   * (`new`), then where it is. Null: it works in the folder itself.
   */
  worktree: ChatWorktree | 'new' | null
  /**
   * Started as a background task (9.14): it ran without opening, and its reply pinged you. Its step
   * limit is higher (50), and the sidebar marks it.
   */
  task: boolean
  /**
   * The chat it was started from (start_chat), by ID, so it can say where it came from and open
   * it. That chat may be gone since. Null for a chat started any other way.
   */
  startedFrom: string | null
  /**
   * A worker a reply handed work to (hand_off): the call in its parent's reply (`startedFrom`) that
   * started it, by ID. Hidden from the chat list and search, and deleted with its parent. Null
   * for any other chat.
   */
  handOff: string | null
  /**
   * The Claude Code session it works in (9.12), to carry on, and the reply it got to: a send that
   * follows that reply carries on; an edit or a retry before it starts a new one.
   */
  harnessSession: HarnessSession | null
  /** A reply in it changed files (12.19): Claude Code or Codex, with a changes part. The sidebar marks it. */
  changedFiles: boolean
  /**
   * Kept in memory only, never saved, and gone once you leave it (7.2). Chat lists and search
   * leave it out.
   */
  temporary: boolean
}

/** What can be set about a chat in one go: by picking a persona, or undoing that. */
export type ChatSettings = Partial<Pick<Chat, 'model' | 'systemPrompt' | 'reasoning' | 'personaId'>>

/**
 * 'summary' stands in for every message before it: the model is sent the summary instead of them.
 * See docs/concepts/compaction.md.
 */
export type MessageRole = 'user' | 'assistant' | 'summary'
export type MessageStatus = 'complete' | 'streaming' | 'stopped' | 'error'

/**
 * A 'folder' is its file tree as text; the files ticked in it are attachments of their own. 'audio'
 * goes as its transcript, and a 'page' (from a link) as its article in Markdown.
 */
export type AttachmentKind =
  | 'image'
  | 'text'
  | 'pdf'
  | 'document'
  | 'folder'
  | 'audio'
  | 'page'
  | 'chat'
  | 'skill'
  /** The app you opened pockagent from (10.1): its name, and its bundle ID as the data. */
  | 'app'

/**
 * Another chat linked into a message (8.4): which one, its title then, and whether its summary or
 * its full text goes, or its last message: a chat this one started and waited on, passed on by
 * pockagent when it ended (core/chats/carry-on.ts). The text itself is the attachment's data.
 */
export interface ChatLink {
  chatId: string
  title: string
  form: 'summary' | 'full' | 'reply'
  /**
   * A last message passed on whose reply brought outside text in (a page, a search, an MCP server's
   * answer): the reply it wakes counts as having read it, so tools that ask after outside text ask.
   */
  outside?: true
}

/** How a linked chat goes, in a few words: "full text". */
export const CHAT_FORM_WORDS: Record<ChatLink['form'], string> = {
  summary: 'summary',
  full: 'full text',
  reply: 'last message',
}

/** A page from a link (shared/pages.ts): where it was, its title, and how much text it had. */
export interface PageInfo {
  url: string
  title: string
  words: number
  /**
   * Hardly any text: the page probably fills itself in with JavaScript, or, when `ranScripts`,
   * needs signing in or isn't an article.
   */
  thin?: true
  /** Loaded again in a hidden window with its JavaScript run, since a plain fetch was thin (9.20). */
  ranScripts?: true
}

/** An audio file's length, when it could be read, and its transcript's words (shared/audio.ts). */
export interface AudioInfo {
  seconds: number | null
  words: number
  /** The video it's the soundtrack of (8.13): "Call.mov". */
  video?: string
  /** How many voices were told apart, when you asked who said what (8.14). */
  speakers?: number
  /** The names you gave them, by number: `{ 1: 'Sam' }` for "Speaker 1" (8.14). */
  names?: Record<number, string>
}

/** The languages this Mac can transcribe (7.7), and which is its own. */
export interface TranscriptionLanguages {
  /** The Mac's language, as the transcriber has it (`en_GB`), or null when it hasn't got it. */
  current: string | null
  /** `{ id: 'fr_FR', name: 'French (France)', installed }`, by name. Not installed downloads once. */
  languages: { id: string; name: string; installed: boolean }[]
}

/** What main read from a Word, Excel or PowerPoint file (shared/documents.ts). */
export interface DocumentInfo {
  format: DocumentFormat
  /** How long its text is, and in words. */
  chars: number
  words: number
  /** Excel's sheets or PowerPoint's slides; 0 for Word. */
  parts: number
  /**
   * Word's and PowerPoint's pictures, where they sit in the text (8.10), for models that see.
   * Missing for Excel, and for a file read before 8.10, which is read again when it's next sent.
   */
  pictures?: DocumentPicture[]
  /** How many charts went into the text as tables of their numbers (8.10). */
  charts?: number
  /**
   * Read without its structure, by Spotlight (8.11): no tables or slides, and for an old Excel
   * file, no numbers. Its app can read all of it (shared/documents.ts's `app`).
   */
  textOnly?: boolean
  /** The file it was exported from by its app (Read with Pages, 8.11): "Report.pages". */
  from?: string
}

/** A picture in a Word or PowerPoint file (8.10), sent where it sat (shared/documents.ts). */
export interface DocumentPicture {
  /** Where it sat: how far into the document's text, at the end of what came before it. */
  at: number
  /** Its file inside the Office file: `ppt/media/image3.png`. */
  path: string
  /** The slide it's on, in a PowerPoint file. */
  slide?: number
  /** Its alt text, when it has some. */
  alt?: string
  /** A format no model takes and this Mac can't turn into one, like EMF: its name. */
  unreadable?: string
}

/** What main read from a PDF: its pages, and how much text they have (none for a scan). */
export interface PdfInfo {
  pages: number
  /** Characters of text, the text read from its scanned pages included. */
  chars: number
  /**
   * Pages with no text of their own (8.9): scans, or pictures of text. Missing for a PDF read
   * before 8.9, which said nothing about them.
   */
  scanned?: number
  /**
   * How many of those were read on this Mac with Vision (core/ai/context/scans.ts), up to
   * MAX_SCAN_PAGES. Missing while they're being read.
   */
  read?: number
}

export interface AttachmentMeta {
  id: string
  kind: AttachmentKind
  name: string
  mediaType: string
  size: number
  /** A PDF's pages and text, and whether you chose to send its text rather than the file. */
  pdf?: PdfInfo & { asText: boolean }
  /** An Office file's format and what's in it, and whether you chose to send it without its pictures. */
  document?: DocumentInfo & { noPictures?: boolean }
  /** An audio file's length and its transcript's words. */
  audio?: AudioInfo
  /** A page's link and title. */
  page?: PageInfo
  /** A linked chat (8.4). */
  chat?: ChatLink
  /** A skill you picked for the message (9.8). */
  skill?: SkillLink
  /** An image described for models that can't see (6.29): they read the description in its place. */
  described?: boolean
  /** A long document you chose to send whole rather than have searched (9.18). */
  sendWhole?: boolean
  /** You bookmarked this image (11.12). */
  bookmarked?: boolean
}

/**
 * One piece of a message. A reply can mix several, in order: the model's thinking, some text,
 * a tool call, more text. User messages are a single text part (attachments sit alongside).
 * See docs/concepts/messages-and-parts.md.
 */
export type MessagePart =
  | TextPart
  | ReasoningPart
  | ToolPart
  | SourcePart
  | SteerPart
  | StepLimitPart
  | SignInPart
  | FolderServersPart
  | ChangesPart
  | NeedsHarnessPart
  | LinkProjectPart

/**
 * A message you sent while the reply was between tool steps (9.5): the model read it before its
 * next step. It's yours, so later requests send it as your message, where it came.
 */
export interface SteerPart {
  type: 'steer'
  text: string
}

/** The reply reached its step limit and asked whether to go on (9.5); then what you said. */
export interface StepLimitPart {
  type: 'step-limit'
  steps: number
  state: 'asking' | 'kept-going' | 'stopped'
}

/**
 * The chat's folder has a `.mcp.json` adding MCP servers (9.24), which run programs on this Mac:
 * asked once per folder, before the reply's first step, unless Claude Code was told already.
 */
export interface FolderServersPart {
  type: 'folder-servers'
  folder: string
  servers: string[]
  /** `stopped`: the reply stopped before you answered, so it asks again next time. */
  state: 'asking' | 'allowed' | 'denied' | 'stopped'
}

/**
 * An MCP server on the web needs you to sign in (9.7): before the reply's first step, or when its
 * sign-in ran out mid-reply. The reply waits on it; then what happened.
 */
export interface SignInPart {
  type: 'sign-in'
  serverId: string
  server: string
  /** Asking; your browser is open at the sign-in page; done; the reply went on without it; or Stop. */
  state: 'asking' | 'signing-in' | 'signed-in' | 'skipped' | 'stopped'
  /** Why the last try didn't work, while it asks again. */
  error?: string
}

/** A page the provider's web search drew on (9.4), listed at the end of the reply. */
export interface SourcePart {
  type: 'source'
  url: string
  title?: string
}

export interface TextPart {
  type: 'text'
  text: string
  /**
   * Which of the reply's model calls wrote it, from 1, so the reply goes back to the model a call
   * at a time, as it went while it was written (the prompt cache). Missing on replies saved before.
   */
  step?: number
  /** On your side of the chat, written by pockagent, not you (15.9's conflict fix: `byPockagent`). */
  by?: 'pockagent'
  /**
   * pockagent's message carrying on after use_worktree moved the chat (15.11): labelled as
   * pockagent's, but its reply is an ordinary one, retried and undone as any (`byPockagent` is false).
   */
  carryOn?: boolean
  /**
   * pockagent's message when what the model waited on is done (Carry on when done): labelled as
   * pockagent's, with an ordinary reply, retried and undone as any (`byPockagent` is false).
   */
  woke?: boolean
  /** On pockagent's last message of a conflict fix: how the fix ended, shown under its reply. */
  report?: ConflictReport
}

/** The model's thinking before it answers, when reasoning is on. */
export interface ReasoningPart {
  type: 'reasoning'
  text: string
  /** When it started, while it's still thinking (12.13). */
  startedAt?: number
  /** How long it thought, once the reply moved on: "Thought for 12s". Older replies have none. */
  ms?: number
  /** Which of the reply's model calls thought it, from 1, as TextPart's. */
  step?: number
}

/**
 * 'queued' is asked for but not started (tools run one at a time once the reply finishes);
 * 'awaiting-approval' waits for you (9.1); 'denied' means you said no.
 */
export type ToolState = 'queued' | 'awaiting-approval' | 'running' | 'done' | 'error' | 'denied'

/**
 * The model said this reply needed files changed in the chat's folder, which it can't do (9.17):
 * a note offering Claude Code, which can.
 */
export interface NeedsHarnessPart {
  type: 'needs-harness'
}

/**
 * The model said the chat wants a project it isn't linked to (shared/link-project.ts): a note
 * offering to link the folder `name` matches and carry on there.
 */
export interface LinkProjectPart {
  type: 'link-project'
  /** The folder as the model named it: matched to one you've used when the note shows. */
  name: string
  /**
   * The chat had read outside text (a page, an MCP server's answer) before this reply, which could
   * have asked for the marker: the reply after linking asks before each change, even in Full access.
   */
  asks: boolean
}

/**
 * How much a harness asks while it works in a chat's folder, as Claude Code's and Codex's own modes:
 * `ask`, edits and commands ask; `edits`, edits in the folder go and commands ask; `plan`, it only
 * reads and plans, then asks to go ahead; `full`, nothing asks (questions and a plan still do).
 */
export type HarnessMode = 'ask' | 'edits' | 'plan' | 'full'

/**
 * A chat's own worktree: a checkout of its folder's repo on a branch of its own (`pockagent/<id>`), in
 * pockagent's data folder.
 */
export interface ChatWorktree {
  /** Where the chat works: its folder, inside the worktree. */
  path: string
  /** The worktree's top. */
  top: string
  branch: string
  /** The repo it's a worktree of: the top of the chat's folder's repo. */
  repo: string
  /**
   * A port of its own, free when it was made (15.1b): its commands get it as `PORT`, and the
   * harness is told to start servers on it, so five chats' dev servers don't fight over one.
   */
  port?: number
  /** What setting it up did, when its project says to (15.1b). */
  setup?: WorktreeSetup
  /**
   * When it was made and set up, in ms: an ignored file changed after this (an edited `.env`)
   * keeps the worktree when the chat is done (15.2); what setup made is older.
   */
  readyAt?: number
  /**
   * When it was removed, its chat being done and nothing in it only there (15.3): it's made again
   * at the same path on the chat's next reply, `!` or `@`, so its session carries on.
   */
  removedAt?: number
  /** Its branch went too, being merged: made again, it starts from the default branch. */
  branchDeleted?: boolean
  /**
   * Its chat was done with the worktree already removed, and its branch, looked at on its own then,
   * stayed: not merged at its tip. It isn't looked at again (Review 1b).
   */
  branchKept?: boolean
  /** Why it stayed when its chat was done (15.3), until it's removed or the chat isn't done. */
  kept?: Kept[]
  /** Its branch's latest pull request, as last asked (15.3b). */
  pr?: WorktreePullRequest
  /**
   * The commit pockagent made its branch at (15.11): a branch still there with no upstream is one
   * nothing happened on, which switching away from deletes. Unset for one it didn't make.
   */
  from?: string
  /**
   * Its branch was there before the chat took it (15.11's `use_worktree`, by its own name): Mark
   * done, Clean up merged and a switch never delete it.
   */
  borrowed?: boolean
  /**
   * A fork's code (15.11): no setup command or copied files, the folder's trust not lent to it, and
   * every reply there asks before each change.
   */
  foreign?: boolean
}

/** A branch (a new one with `create`, from the default branch) or a pull request a chat goes to (15.11). */
export type WorktreeAsk = { branch: string; create?: boolean } | { pr: number }

/**
 * Where a chat was before `use_worktree` moved it (15.11), for its chip's Back: its worktree on
 * another branch (`tip` to make that branch again if it went), or the folder itself, `worktree`
 * being what the chat had then (none, or one still to make).
 */
export type WorktreeSwitchFrom =
  | { kind: 'branch'; branch: string | null; tip: string | null; tree: ChatWorktree; deleted?: boolean }
  | { kind: 'folder'; worktree: ChatWorktree | 'new' | null }

/** A chat's branch's pull request, as pockagent last saw it on GitHub (15.3b). */
export interface WorktreePullRequest {
  number: number
  url: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  /** Merged with the branch's tip in it, so nothing on the branch is left out. */
  merged: boolean
  /** "Not now" on "Mark done?": it doesn't ask again for this pull request. */
  notNow?: boolean
  /** The commit at its head when last asked, while it's open (15.5). */
  head?: string
  /** How the checks that count were going at `head` (shared/git.ts `checksSummary`), while open. */
  checks?: 'passing' | 'failing' | 'pending' | null
  /** What the chat was told about its checks at `head`, until the next commit or run (15.5). */
  checksNotice?: ChecksNotice
}

/** "#518's checks passed", or "#518: Check failed" (15.5), above the composer and on the row. */
export interface ChecksNotice {
  /** The commit they passed or failed at. */
  head: string
  checks: 'passing' | 'failing'
  /** The counted checks that failed, by name. */
  failed: string[]
  /** The first failed one's run, else the pull request. */
  link: string
  /** Its chat was opened since, so the row's mark goes. */
  seen?: boolean
  /** Closed with ×, so the line above the composer goes too. */
  dismissed?: boolean
}

/** What setting up a new worktree did (15.1b): the project's files copied in, then its command. */
export interface WorktreeSetup {
  /** The paths copied in from the project, as its settings name them. */
  copied: string[]
  /** The paths it names that the project doesn't have. */
  missing: string[]
  /** The command it ran, if any, and how that ended. */
  command?: string
  exitCode?: number | null
  timedOut?: boolean
  /** The end of what it printed, enough to see why it failed. */
  output?: string
}

/** One of Claude Code's own `/` commands, for the menu of a chat it works in. */
export interface HarnessCommand {
  name: string
  description: string
  argumentHint?: string
  /** One of Claude Code's built-ins (/compact), not yours, the folder's or a plugin's. */
  builtin?: true
}

/** A harness's session for a chat (9.12): its ID, and the last reply it was part of. */
export interface HarnessSession {
  id: string
  through: string
  /** The folder it ran in: sessions are kept by folder, so another folder's can't carry on. */
  folder: string
  /**
   * The harness and login it's in (`claude-code`, `codex`, `claude-code~2`): Codex can't carry on a
   * Claude Code session, nor one login another's. Missing on sessions from before it was kept.
   */
  provider?: string
  /** Files you put back with Undo since (9.16): the next message tells it, so it reads them again. */
  undone?: string[]
  /**
   * What its workers (hand_off) came to after its reply ended (stopped, say), which the session
   * never heard: the next message that carries it on tells it.
   */
  unheard?: string
  /** What the session has cost so far at API prices: Claude Code reports a running total. */
  spent?: number
  /**
   * What Claude Code's session started with in its system prompt beyond the chat's instructions
   * (the chat before a `/command`, the note on a transcript): sent again on each run that carries
   * it on, as the system prompt goes fresh each time.
   */
  preface?: string
}

/**
 * Where a turn's snapshot is (9.16): in a git repo, commits under `refs/pockagent/` (before, and
 * after once the turn ends); outside git, copies in pockagent's own folder of the files its edit
 * tools touched.
 */
export type TurnSnapshot =
  { kind: 'git'; root: string; before: string; after?: string } | { kind: 'copies'; root: string; dir: string }

/**
 * What Undo would do with a reply's changes (9.16): files it puts back, files you changed since
 * (left alone), and later replies whose changes to those files go too, by message ID.
 */
export interface UndoPlan {
  restore: string[]
  yours: string[]
  later: { id: string; files: string[] }[]
}

/** Where a repo stands, for the Changed row's buttons. */
export interface RepoState {
  branch: string | null
  /** The branch new work usually merges into: the remote's default, else `main`. */
  base: string
  /** It has a remote to push to (`origin`, or the first). */
  remote: string | null
  /** Commits on this branch the remote doesn't have yet, or null when it isn't pushed at all. */
  ahead: number | null
  /** Of the files asked about, those with changes not committed. */
  uncommitted: string[]
  /**
   * Asked with the reply's snapshot: HEAD has its files as the reply left them, so they were
   * committed, not thrown away (`git checkout`) or changed since.
   */
  committed?: boolean
}

/** One file a turn changed (9.16), by path inside the repo or folder. */
export interface FileChange {
  path: string
  status: 'added' | 'modified' | 'deleted'
  added: number
  removed: number
}

/**
 * What Claude Code changed in the folder in this reply (9.16), with the snapshot to undo it from.
 * Outside git, only its edit tools' changes are known (`partial`).
 */
export interface ChangesPart {
  type: 'changes'
  snapshot: TurnSnapshot
  files: FileChange[]
  partial?: true
  /** Undone: the files put back, and those left alone because you'd changed them since. */
  undone?: { files: string[]; kept: string[] }
}

/** The model asked to run a tool, and (once it has run) what came back. */
export interface ToolPart {
  type: 'tool'
  toolCallId: string
  toolName: string
  input: unknown
  state: ToolState
  output?: unknown
  error?: string
  /** Why you said no, when you said (9.1): the model is told it too. */
  reason?: string
  /** It asked though you'd allowed it, as the reply had read outside text since (9.19). */
  askedAgain?: true
  /**
   * It could read a secret you gave on a request_secret card (it names its path, or comes while
   * another call reads it): it asks whatever you allowed, even in Full access, and can't be
   * allowed for the chat.
   */
  readsSecret?: true
  /**
   * It asks every time and can't be allowed for the chat: start_chat for a chat that could do more
   * than this one (Tool.asksFor).
   */
  asksEachTime?: true
  /** It ran at the provider, not here: its web search (9.4). Never asks, and isn't sent back later. */
  provider?: true
  /**
   * The harness ran it with its own tools (Claude Code in the chat's folder, 9.12). It asks as ours
   * do, but the harness keeps its result, so it isn't sent back later either.
   */
  harness?: true
  /** What it does in a few words, for its card: "Read example.com/docs" (Tool.describe). */
  summary?: string
  /** What allowing it covers, when it isn't the whole tool: fetch's site (9.4). */
  scope?: string
  /** Who let it run (9.3). */
  allowedBy?: AllowedBy
  /**
   * Which of the reply's model calls asked for it, from 1, so "Used 4 tools in 3 steps" can count
   * steps that wrote nothing between them (Review 1). Missing on replies saved before. Later
   * requests send the reply back a step at a time by it, as the reply went (the prompt cache).
   */
  step?: number
  /**
   * Anthropic's `caller` on the call, as the provider sent it, sent back with the call to the same
   * model so the next request starts the same as this reply's did (the prompt cache).
   */
  caller?: unknown
  /**
   * The hand-off it ran under, by that call's ID: a call Claude Code's subagent made (its
   * `parent_tool_use_id`), which shows folded under the call that started the subagent.
   */
  parent?: string
  /** On a hand-off (Claude Code's Agent call): how its subagent is getting on, or got on. */
  subagent?: SubagentRun
}

/**
 * A subagent a hand-off started (Claude Code's Agent tool): a fresh agent loop with a context of
 * its own, which knows only its brief and answers with one message.
 */
export interface SubagentRun {
  /** Its model as Claude Code names it (`claude-sonnet-5-5`), or a worker's model's name. */
  model?: string
  /** `queued`: a worker waiting its turn past the caps (shared/hand-offs.ts). */
  state?: 'queued' | 'running' | 'completed' | 'failed' | 'stopped'
  /** When it started, for the time while it runs. */
  startedAt?: number
  /** How long it ran, once it ended, or so far at its latest progress. */
  ms?: number
  /** Tokens it used, as Claude Code counted them. */
  tokens?: number
  /** Tool calls it made. */
  tools?: number
  /** What it's doing, in a line its model writes every half minute or so (`agentProgressSummaries`). */
  progress?: string
  /**
   * It runs in the background (Claude Code's default): the call's own result only says it started,
   * and the subagent carries on after it, with the reply held open for it (#648).
   */
  background?: true
  /** Its answer, without what Claude Code adds to the call's result for the model (its ID, usage). */
  answer?: string
  /** Claude Code said which task it is, so Stop can reach it (`Query.stopTask`). */
  stoppable?: true
  /** A worker's chat (hand_off), hidden from the list, to open and see what it did. */
  chatId?: string
  /**
   * A worker's usage, priced as its model was: it counts toward the chat's spend (chat info), and
   * the row shows its cost.
   */
  usage?: TokenUsage
  /** A worker read outside text (9.19): its answer is outside text to the reply, as a page is. */
  outside?: true
}

/**
 * Who let a tool run (9.3): you, on its card; it was allowed in the chat or everywhere already;
 * it's one that doesn't ask; it ran at the provider (its web search); or it's a harness's edit in
 * the chat's folder, which Edits in Settings → Tools lets go.
 */
export type AllowedBy = 'asked' | 'chat' | 'everywhere' | 'no-ask' | 'provider' | 'edits' | 'full'

/** How a tool run ended (9.3): it ran, failed, you said no, or the reply stopped before it finished. */
export type ToolOutcome = 'done' | 'error' | 'denied' | 'stopped'

/** One tool call in the tool log (9.3), kept with its chat. */
export interface ToolRun {
  id: string
  chatId: string
  messageId: string
  toolCallId: string
  toolName: string
  /** The model that asked for it. */
  model: ModelRef
  input: unknown
  /** What it returned, its first 4,000 characters (TOOL_OUTPUT_KEPT); null when it returned nothing. */
  output: string | null
  /** How long the whole output was, in characters. */
  outputLength: number
  outcome: ToolOutcome
  /** Null when it never got as far as being allowed or refused (stopped while queued). */
  allowedBy: AllowedBy | null
  /** Why you said no, when you said. */
  reason?: string
  error?: string
  /** What it did in a few words, as its card said: "Read example.com/docs". */
  summary?: string
  startedAt: number
  finishedAt: number
  /**
   * Its chat as the log read it (12.30): the title, and whether you've deleted it since, so a run
   * keeps its chat's name after the chat has gone from the list.
   */
  chat?: { title: string; deleted: boolean }
}

/**
 * How you answered a tool's approval card (9.1): once, for the rest of the chat, or no, with why if
 * you said. A harness's question (its AskUserQuestion, Codex's request_user_input) is answered with
 * what you picked or wrote for each question, by its ID (`shared/questions.ts`).
 */
export type ToolAnswer =
  { allow: 'once' | 'chat' } | { deny: true; reason?: string } | { answers: Record<string, string[]> }

/** A tool the model can be given, for Settings → Tools. */
export interface ToolInfo {
  name: string
  description: string
  /** Its name and a line for people (12.20), for a tool of pockagent's own. */
  forPeople?: { title: string; about: string }
  /** Whether it asks you first. */
  needsApproval: boolean
  /** The MCP server it comes from, by ID (9.6). */
  server?: string
  /** What Settings → Tools allows it for one at a time, rather than whole: your shortcuts (9.10). */
  scopes?: string[]
}

/** Tokens a reply used, added up over every step of the run. */
export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  /** Included in outputTokens. */
  reasoningTokens?: number
  /** Included in inputTokens: read from the provider's prompt cache, which is cheaper. */
  cachedInputTokens?: number
  /** Included in inputTokens: written to the provider's prompt cache, which costs a little more. */
  cacheWriteTokens?: number
  /** Included in cacheWriteTokens: written to Anthropic's 1-hour cache, which costs more again. */
  cacheWriteHourTokens?: number
  /**
   * Our estimate, not the provider's count. Providers count a reply when it finishes, so one that
   * was stopped or broke off partway has no count, though the provider charged for it.
   */
  estimated?: true
  /** The model's price when this was used, so the cost stays what it was. Missing on a plan or an unknown price. */
  price?: ModelPrice
  /**
   * What the provider says it charged, in USD, when it says (OpenRouter does). It wins over the
   * price: a router's price is its usual one, but each call goes to whichever host it picks.
   */
  billed?: number
  /**
   * On a plan: what this would have cost at API prices, when the harness says (Claude Code does).
   * Only ever shown as a note, never added to what you spent.
   */
  apiCost?: number
  /**
   * The input tokens of the last model call: how long the chat was, as the provider counted it.
   * `inputTokens` adds up every call (each step of the agent loop, both goes of a continued
   * reply), so it isn't the chat's size. Missing on an estimate.
   */
  contextTokens?: number
  /**
   * The biggest prompt of any one call in it, cache included, which a long prompt's price goes by
   * (7.23). Kept only for several calls added up, where `inputTokens` is more than any one was sent.
   */
  promptTokens?: number
  /** Audio transcribed, for a transcription model priced by the minute. */
  audioSeconds?: number
  /** Web searches the provider ran (9.4), each charged `price.search` on top of the tokens. */
  searches?: number
  /** Pictures an image model made (14.6), each charged `price.image` on top of any tokens. */
  images?: number
}

/** What a model call was for, and the chat and reply it belongs to. */
export interface RequestLabel {
  kind:
    | 'reply'
    | 'continue'
    | 'title'
    | 'summary'
    | 'recap'
    | 'replay'
    | 'transcription'
    | 'description'
    | 'speech'
    | 'commit-message'
    /** A side question (/btw): the chat's next request (or the one in flight), with the question after it. */
    | 'btw'
    /** A picture the make_image tool made (14.6), for 'image': `messageId` is the reply it's in. */
    | 'image'
    /** Text a model turned into embeddings (14.8): for no chat, `chatId` is ''. */
    | 'embedding'
  chatId: string
  /** The reply it wrote, for 'reply' and 'continue'; the reply it was sent again for, for 'replay'. */
  messageId?: string
  /** For 'replay': the recorded request it replays. */
  replays?: string
  /** For 'replay': which replay this is, so the inspector can stop it. */
  run?: string
  /** For 'transcription': the audio file it transcribed. */
  fileName?: string
}

/** How hard the model should think first. 'provider-default' leaves it to the provider. */
export type ReasoningLevel = 'provider-default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** The thinking level a reply asked for, and what the provider was sent once the SDK translated it. */
export interface ReplyReasoning {
  asked: ReasoningLevel
  /** Read back from the request (shared/reasoning.ts). Null when it didn't say. */
  sent: ReasoningLevel | null
}

/** What to change when a reply's request is sent again from the inspector. */
export interface ReplayOptions {
  model: ModelRef
  reasoning: ReasoningLevel
  /** The system prompt to send instead. Empty for none. */
  instructions: string
}

/**
 * How a request's connection went (12.15), in ms from when the call started: how long opening it
 * took (DNS, TCP and TLS), or null when an open one was used; when the request was sent; and when
 * the provider's answer began (its headers). Missing while it isn't known yet.
 */
export interface ConnectionTiming {
  connecting?: number | null
  sent?: number
  answered?: number
}

/**
 * One model call, as the request recorder saw it (core/ai/recorder.ts). Attachments are left
 * out of `call` and `body`, named by their size instead. See docs/concepts/requests.md.
 */
export interface RecordedRequest {
  id: string
  label: RequestLabel
  model: ModelRef
  startedAt: number
  /**
   * What the AI SDK handed the provider: the prompt (system prompt and messages, in its own
   * format), tool definitions and settings like the longest reply and the reasoning level.
   */
  call: unknown
  /** The body the provider sent over the wire, in the provider's own format, when it says. */
  body?: unknown
  /**
   * Our estimate of the request's input tokens (core/ai/context/estimate-tokens.ts), to compare
   * with the provider's count in `usage`.
   */
  estimate?: number
  /**
   * What came back: each stream part as it arrived, `at` milliseconds after the request started.
   * A call that doesn't stream (titles, summaries) has one 'result' part.
   */
  events: { at: number; part: unknown }[]
  /** How long it took, once it's done. */
  duration?: number
  usage?: TokenUsage
  error?: string
  /** The provider's id for its reply, when it says: Anthropic's message id. */
  messageId?: string
  /** Why it missed the prompt cache, as Anthropic's cache diagnostics said (core/ai/cache-diagnosis.ts). */
  cacheDiagnosis?: CacheDiagnosis
  /** How its connection went (core/ai/latency.ts, 12.15). None for a harness, which makes its own requests. */
  connection?: ConnectionTiming
}

/**
 * What Anthropic's cache diagnostics said about a request, compared with `previousId`, the last
 * reply in the chat: there was nothing to compare with (`first`), nothing changed before the last
 * breakpoint (`matched`), it was still comparing (`pending`), no answer came (`failed`), or
 * `reason` changed first, such as `system_changed`.
 */
export type CacheDiagnosis =
  | { previousId: string | null; state: 'first' | 'matched' | 'pending' | 'failed' }
  | { previousId: string | null; state: 'changed'; reason: string; missedTokens?: number }

/**
 * One model call's usage, kept for good in the usage log (core/ai/usage-meter.ts), whatever it was
 * for: replies, titles, summaries, replays. What the usage dashboard adds up.
 */
export interface UsageEntry {
  at: number
  /** The chat it was for. The chat may be gone since: spending stays spent. */
  chatId: string
  kind: RequestLabel['kind']
  model: ModelRef
  /** With the price at the time, so its cost doesn't change. */
  usage: TokenUsage
  /** It was in a temporary chat (7.2), gone once you left it. Noted from 11.5 on. */
  temporary?: boolean
}

/** A recorded request without what was sent and what came back: enough for the inspector's list. */
export type RequestSummary = Omit<RecordedRequest, 'call' | 'body' | 'events'>

/**
 * Why the model stopped writing, in the AI SDK's words. 'stop' is a normal ending; 'length'
 * means it hit its output token limit mid-reply. See docs/concepts/streaming.md. Ours too:
 * 'interrupted' when pockagent quit while it streamed (12.23), 'slept' when the Mac went to sleep,
 * which stops it first and carries it on after (12.26).
 */
export type FinishReason =
  'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'interrupted' | 'slept' | 'other'

/** A button next to a failed reply's error, for the step most likely to fix it. */
export type ErrorAction =
  | { type: 'open-settings' }
  | { type: 'open-billing'; url: string }
  | { type: 'new-chat' }
  | { type: 'switch-model' }
  /** Opens a local app that wasn't running (Ollama, LM Studio). */
  | { type: 'start-app'; providerId: ProviderId }

/**
 * A version of a message that was deleted with everything below it (6.28), for Undo: what went, and
 * when, so only that comes back.
 */
export interface DeletedVersion {
  messageId: string
  messageIds: string[]
  deletedAt: number
}

export interface Message extends Timestamps {
  id: string
  chatId: string
  /** The message this one answers or follows. Null for the first. Lets chats branch later. */
  parentId: string | null
  role: MessageRole
  parts: MessagePart[]
  /** The model that wrote an assistant message. */
  model: ModelRef | null
  status: MessageStatus
  error: string | null
  errorAction: ErrorAction | null
  /** Why a finished reply ended. Null while streaming, and when it failed or you stopped it. */
  finishReason: FinishReason | null
  attachments: AttachmentMeta[]
  usage: TokenUsage | null
  /** A reply's thinking level, when it asked for one. */
  reasoning: ReplyReasoning | null
  /**
   * Which of its versions this is, "2 of 3", when an edit (or a new reply) made others: the chat
   * shows one branch at a time. Null when it's the only one.
   */
  branch: { at: number; of: number } | null
  /**
   * Side by side (6.9): the other reply written to the same message at the same time, until you
   * keep one. The screen shows them as two columns; a request only ever sees the one on the branch.
   */
  comparedWith: string | null
  /**
   * Structured output (6.11): on your message, the shape its reply has to fit; on the reply, the
   * same, with whether it did. Null for ordinary messages.
   */
  format: ReplyFormat | null
  /** The folder the chat was linked to when it was written (8.1), or null. */
  folder: string | null
  /** You bookmarked it (11.12): this version, wherever it branches. */
  bookmarked?: boolean
  /**
   * Only on a reply fetched while it streams: how many of its updates (`message-delta`) its parts
   * already include. Never saved.
   */
  seq?: number
}

/** A JSON Schema: the shape a structured reply has to fit (shared/structured.ts). */
export type JsonSchema = Record<string, unknown>

/** One field of a saved prompt's reply shape, as the field editor writes it. */
export interface ShapeField {
  name: string
  type: 'text' | 'number' | 'yes-no' | 'date' | 'list'
  description: string
}

/**
 * What a structured reply's card can do with it (9.22): add it to Calendar or Contacts (through the
 * app's own Add dialog), add it to Reminders (at once, with Undo: 9.10's EventKit), or hand its
 * JSON to one of your shortcuts. You press the button; the model can't.
 */
export type ShapeAction =
  { kind: 'calendar' } | { kind: 'contacts' } | { kind: 'reminders' } | { kind: 'shortcut'; shortcut: string }

/** What macOS lets pockagent do with your calendar or reminders (9.10): `allowed` is full access. */
export type MacAccess = 'allowed' | 'write-only' | 'denied' | 'restricted' | 'not-asked'

/** Calendar's events, or Reminders' reminders (9.10). */
export type EventKitKind = 'events' | 'reminders'

/** What pressing a card's button did (9.22): what to tell you, and the reminder it added, for Undo. */
export interface ActResult {
  said: string
  reminderId?: string
}

/** The shape a saved prompt's reply fits: its fields, or your own JSON Schema, which wins. */
export interface ReplyShape {
  fields: ShapeField[]
  schema: JsonSchema | null
  /** What its card can do with the reply (9.22). */
  action?: ShapeAction
}

/**
 * What a message asks its reply to fit, named after the saved prompt it came from. On a reply,
 * `fits` says whether it did, once it's finished.
 */
export interface ReplyFormat {
  name: string
  schema: JsonSchema
  fits?: boolean
  /** What its card can do with the reply (9.22), from the shape. */
  action?: ShapeAction
}

/** A prompt you saved to run again (Settings → Saved prompts). */
export interface SavedPrompt extends Timestamps {
  id: string
  name: string
  /** What it sends, as your message. */
  text: string
  /** The model it runs with. Null keeps the chat's. */
  model: ModelRef | null
  /** Becomes the chat's own system prompt when it runs (see Chat). Null leaves the chat's alone. */
  systemPrompt: string | null
  /** Sent with it, as your message's attachments are. */
  attachments: AttachmentMeta[]
  /** The shape its reply fits (structured output), or null for an ordinary reply. */
  shape: ReplyShape | null
  /** When it runs by itself (9.15), or null for only when you run it. */
  schedule: PromptSchedule | null
  /** When it last ran on its schedule, or when the schedule was set: a time due after this runs. */
  scheduledAt: number | null
}

/**
 * When a saved prompt runs by itself (9.15): on some days of the week at a time (local, "09:00";
 * days as JavaScript numbers them, Sunday 0), or every few hours from midnight.
 */
export type PromptSchedule = { kind: 'days'; days: number[]; time: string } | { kind: 'hours'; every: number }

export type SavedPromptPatch = Partial<
  Pick<SavedPrompt, 'name' | 'text' | 'model' | 'systemPrompt' | 'shape' | 'schedule'>
>

/**
 * A system prompt saved with the model and thinking level it suits (Settings → Personas). Picking
 * one copies them into a chat (shared/personas.ts); editing it later leaves those chats alone.
 */
export interface Persona extends Timestamps {
  id: string
  name: string
  systemPrompt: string
  /** Null keeps the chat's model. */
  model: ModelRef | null
  /** Null keeps the chat's level. */
  reasoning: ReasoningLevel | null
  /**
   * Apps whose new chats start with it (10.2), in place of Settings' persona for new chats. An app
   * is in one persona's list at most.
   */
  apps: AppRef[]
}

/** An app on this Mac, by its bundle ID, with the name it had when picked. */
export interface AppRef {
  bundleId: string
  name: string
}

export type PersonaPatch = Partial<Pick<Persona, 'name' | 'systemPrompt' | 'model' | 'reasoning' | 'apps'>>

/**
 * A project (8.6): a folder you named and gave instructions. Chats linked to its folder, or a
 * folder inside it, are in it, the closest project winning (shared/projects.ts). Every chat in it
 * gets its instructions and notes; new ones start with its model, thinking and persona.
 */
export interface Project extends Timestamps {
  id: string
  name: string
  /** Its folder, a full path. */
  folder: string
  /** Sent with every chat in it, after your system prompt. */
  instructions: string
  /** Notes pinned to every chat in it, sent the way a chat's pins are. */
  notes: ProjectNote[]
  /** Send the folder's CLAUDE.md and AGENTS.md too, read again at each send. */
  agentFiles: boolean
  /** What a new chat in it starts with. Null keeps what a new chat would have. */
  model: ModelRef | null
  reasoning: ReasoningLevel | null
  personaId: string | null
  /**
   * Its knowledge folder (14.9), a full path: notes, PDFs and documents indexed for its chats to
   * search (search_knowledge). Its own, apart from the project's folder. Null for none.
   */
  knowledge: string | null
  /** Its chats' own worktrees (15.1). */
  worktrees: ProjectWorktrees
}

/** How a project's chats get worktrees of their own (15.1). */
export interface ProjectWorktrees {
  /** New chats in it get their own worktree, made on their first send, `!` or `@`. */
  own: boolean
  /** A command run in each new worktree once it's made (`pnpm install`, say); '' for none. */
  setup: string
  /** Files and folders copied from the project into each new worktree (`.env`), as paths in it. */
  copy: string[]
}

export const NO_WORKTREES: ProjectWorktrees = { own: false, setup: '', copy: [] }

export interface ProjectNote {
  id: string
  name: string
  text: string
}

export type ProjectPatch = Partial<
  Pick<
    Project,
    | 'name'
    | 'folder'
    | 'instructions'
    | 'notes'
    | 'agentFiles'
    | 'model'
    | 'reasoning'
    | 'personaId'
    | 'knowledge'
    | 'worktrees'
  >
>

/**
 * Text pinned to a chat: a note, or a copy of a message's text. It's sent with every request, in
 * the system prompt, so compaction never folds it away (core/ai/context/build-context.ts).
 */
export interface Pin extends Timestamps {
  id: string
  chatId: string
  name: string
  text: string
  /** The message it was copied from, if any. Editing the pin never changes the message. */
  messageId: string | null
}

export type PinPatch = Partial<Pick<Pin, 'name' | 'text'>>

/** A fact you asked pockagent to keep, sent with every chat that uses memory (shared/memory.ts). */
export interface Memory extends Timestamps {
  id: string
  text: string
}

/** An attachment to open or save: a saved one by its ID, or one still in the composer by its bytes. */
export type AttachmentFile =
  { id: string; name: string } | { kind: AttachmentKind; name: string; mediaType: string; data: Uint8Array }

/** An attachment on its way in from the UI, before it's saved. */
export interface AttachmentInput {
  kind: AttachmentKind
  name: string
  mediaType: string
  data: Uint8Array
  /** A PDF's pages and text, read by main when you attach it, for the composer to show. */
  pdf?: PdfInfo
  /** A PDF you chose to send as its text ("Send as text"), even to a model that reads PDFs. */
  asText?: boolean
  /** An Office file's format and what's in it, read by main when you attach it. */
  document?: DocumentInfo
  /** A Word or PowerPoint file you chose to send without its pictures (8.10). */
  noPictures?: boolean
  /** An audio file's transcript, written when you attach it, since writing it costs money. */
  audio?: AudioInfo & { transcript: string }
  /** A page's link and title. Its Markdown is the data. */
  page?: PageInfo
  /** A linked chat (8.4). Its summary or full text is the data. */
  chat?: ChatLink
  /** A skill you picked for the message (9.8). Its instructions are the data. */
  skill?: SkillLink
  /** An image's description, written when you asked, for models that can't see (6.29). */
  description?: string
}

export interface SearchResult {
  chatId: string
  title: string
  /** A bit of matching message text with the match wrapped in [[ ]], or null for a title match. */
  snippet: string | null
  /** The message the snippet is from, which may be on another branch (ChatService.reveal). */
  messageId: string | null
  lastActiveAt: number
  /** Archived chats come after the rest. */
  archived: boolean
}

export type { Appearance, ClickAwayChoice, Settings, Theme, WindowOpens } from './settings'
import type { SkillLink } from './skills'
export type { ChatStatus, RetryNote } from './chat-status'

/** A note pockagent saved in the vault (11.11), as ⌘K's Saved… page lists it. */
export interface VaultNote {
  fileName: string
  title: string
  /** When it was saved, as written (local time, `2026-12-14T15:30`). */
  saved: string
  /** The chat it came from, if it was a saved chat. */
  chatId: string | null
  /** The first line of what was saved that matches the search, or its first line. */
  snippet: string
}

/** What a bookmark points at (11.12): a message, or an image in one. */
export type BookmarkTarget = { kind: 'message'; id: string } | { kind: 'image'; id: string }

/** A bookmark, as ⌘K's Bookmarks… lists it. */
export interface Bookmark {
  target: BookmarkTarget
  chatId: string
  chatTitle: string
  messageId: string
  role: MessageRole
  /** The message's first words, or the image's name. */
  text: string
  bookmarkedAt: number
  archived: boolean
}

/**
 * What importing a pockagent export (11.4) adds, as the dialog says before you import: chats new
 * here, ones already here (`grown` of them with messages to add), and the setup that's new.
 */
export interface ImportSummary {
  file: string
  chats: number
  alreadyHere: number
  grown: number
  prompts: number
  personas: number
  projects: number
  memories: number
}

/** A backup (11.7), as Settings and Restore list it. */
export interface BackupChoice {
  path: string
  name: string
  madeAt: number
  chats: number
  /** Not this Mac's key (another Mac's, or from before a new recovery code): restoring asks for its code. */
  needsCode: boolean
}

/** Something you copied, kept in clipboard history (10.3): what ⌘K lists, without the image itself. */
export interface ClipboardEntry {
  id: string
  kind: 'text' | 'image'
  /** The start of the text, or an image's size. */
  preview: string
  /** Bytes: the text's, or the image's PNG. */
  size: number
  at: number
}

export interface ClipboardOffer {
  kind: 'text' | 'image'
  /** A short preview for text, a size like "1280×720" for images. */
  preview: string
}

/** The model and system prompt you'd set in the window for a new chat; null for the defaults. */
export interface NewChat {
  model: ModelRef | null
  systemPrompt: string | null
  /** Left out, it's Settings' level for new chats. */
  reasoning?: ReasoningLevel | null
  /** The persona the rest came from, if any. */
  personaId?: string | null
  /** A temporary chat: in memory only, gone once you leave it (7.2). */
  temporary?: boolean
  /** The model picked before this one while it was a new chat, for Previous model. */
  previousModel?: ModelRef | null
  /** The folder it's linked to (8.1), picked before its first message. */
  folder?: string | null
  /** Whether it searches the web (9.4), set with the Web toggle before its first message; null for the default. */
  webSearch?: boolean | null
  /** Tool groups on or off for it alone (12.22), set in ⌘K before its first message. */
  tools?: ToolChoices
  /** The MCP servers it doesn't use (9.6), set before its first message. */
  mcpOff?: string[]
  /** Claude Code works in its folder (9.12), on unless switched off before its first message. */
  worksInFolder?: boolean
  /** Its mode at work (HarnessMode), picked before its first message; null for the default. */
  harnessMode?: HarnessMode | null
  /**
   * The worktree of the chat it was started from (start_chat): a background task gets a copy of
   * it, with its changes not committed yet, so it works on the same files without sharing them.
   * 'new' for one wanted but not made yet: it gets its own, made on its first reply. 'folder' for
   * a chat working in the folder itself: a worktree of the folder's repo, with the folder's changes.
   */
  worktreeFrom?: ChatWorktree | 'new' | 'folder' | null
  /**
   * A branch or pull request it starts on instead (start_chat's `branch` or `pr`, 15.11): a
   * worktree of its own made there, as use_worktree's, before its first reply.
   */
  worktreeOn?: WorktreeAsk
  /** The chat that started it (start_chat): a background task says where it came from. */
  startedFrom?: string | null
}

/** The steps a background task (9.14) takes before asking whether to go on; a chat reply takes 20. */
export const TASK_STEPS = 50

/**
 * A side question (/btw) and its answer so far: the chat's model answers it with the whole chat in
 * view, and nothing goes in the chat unless you add it.
 */
export interface Aside {
  chatId: string
  id: string
  question: string
  text: string
  state: 'streaming' | 'done' | 'failed'
  /** Why it failed. */
  error?: string
  /** It asked for a tool, which a side question doesn't get, so the answer stops there. */
  wantedTool?: boolean
  /** Claude Code or Codex carries on a session in the chat, so Add to chat isn't offered. */
  keepsSession?: boolean
}

/** Events the main process pushes to the UI. */
export type AppEvent =
  | { type: 'message-added'; message: Message }
  /** A side question's answer grew, finished or failed. */
  | { type: 'aside'; aside: Aside }
  /** A streaming reply grew: see shared/message-parts.ts. `seq` counts the reply's updates from 1. */
  | { type: 'message-delta'; chatId: string; messageId: string; seq: number; update: PartUpdate }
  | { type: 'message-updated'; message: Message }
  /** A chat or its messages were saved; reload the chat list. */
  | { type: 'chats-changed' }
  /** How full the open chat is, sent when you open it and whenever it changes. */
  | { type: 'context-size'; chatId: string; size: ContextSize | null }
  /** Messages were removed or rewritten (edit, regenerate); reload the chat. */
  | { type: 'messages-changed'; chatId: string }
  /** Every chat's status (shared/chat-status.ts), sent whenever one changes. */
  | { type: 'statuses'; statuses: Record<string, ChatStatus> }
  | { type: 'settings-changed'; settings: Settings }
  /** The Mac's accent colour changed (System Settings → Appearance), as `#rrggbb`. */
  | { type: 'mac-accent'; colour: string }
  | { type: 'providers-changed' }
  /**
   * `back`: it came back after getting out of the way for a screenshot, so you never left
   * pockagent, and focus went back to the app it hid in front of.
   */
  | { type: 'window-shown'; clipboard: ClipboardOffer | null; back: boolean }
  /** A pockagent:// link to follow (10.5): fill in a new chat or the quick box, or open a chat. */
  | { type: 'deep-link'; link: DeepLink }
  /**
   * The app you opened pockagent from (its persona starts new chats, 10.2), and what it offers the
   * composer (10.1); null for nothing.
   */
  | { type: 'came-from'; app: AppRef | null; cameFrom: CameFrom | null }
  | { type: 'open-chat'; chatId: string }
  /** Run a command in the UI (shared/commands.ts), e.g. one started by a global shortcut. */
  | { type: 'run-command'; id: WindowCommandId }
  /** `quick`: shrunk to the compact answer view, for a quick answer or acting on selected text. */
  | { type: 'window-mode'; expanded: boolean; pinned: boolean; quick: boolean }
  /**
   * The window is about to change size (⌘⇧E): its content fades out until the next window-mode
   * (12.3), or with `hold` until window-resized, once the morph has landed (Liam's list).
   */
  | { type: 'window-resizing'; hold?: boolean }
  | { type: 'window-resized' }
  /**
   * The window is about to appear, fading in (12.12): the content grows from `origin`, in the
   * window's points, the cursor or the menu bar icon it opened from.
   */
  | { type: 'window-appearing'; origin: { x: number; y: number } }
  /** The window is fading out to hide (12.12): the content shrinks a little as it goes. */
  | { type: 'window-hiding' }
  /** A global hotkey was pressed (12.16): the welcome's hotkey step ticks when you try it. */
  | { type: 'hotkey'; command: string }
  /** `chatId`: the chat a reply failed in, for the command-line tool (10.8) to say why. */
  | { type: 'toast'; message: string; kind: 'info' | 'error'; chatId?: string }
  /** Merge when green's requests changed (15.6): the card, the chip and the transcript's line. */
  | { type: 'merges-changed'; merges: MergeRequest[] }
  /** Carry on when done's waits changed: the chat list's Waiting. */
  | { type: 'carry-ons-changed'; carryOns: CarryOn[] }
  /** What's been heard so far as you speak (12.25): `said` settled, `tentative` still a guess. */
  | { type: 'heard'; id: string; said: string; tentative: string }
  /** A recorded request was added or grew (core/ai/recorder.ts); the inspector reloads. */
  | { type: 'requests-changed' }
  /** A model call's usage was logged (core/ai/usage-meter.ts); the usage dashboard reloads. */
  | { type: 'usage-changed' }
  /** Spending neared or passed your limit (core/ai/spending-limit.ts), with the window showing: a toast says so. */
  | { type: 'spending-warning'; spending: Spending }
  /** A saved prompt was added, changed or deleted; reload them. */
  | { type: 'prompts-changed' }
  | { type: 'personas-changed' }
  /** A project was added, changed or deleted (8.6); reload them. */
  | { type: 'projects-changed' }
  | { type: 'pins-changed'; chatId: string }
  | { type: 'memory-changed' }
  /** A knowledge folder's index changed or moved on (14.9): reading, embedding, ready. */
  | { type: 'knowledge-changed'; status: KnowledgeStatus }
  /** The Quick answer shortcut: the compact answer view opens empty, for a question. */
  | { type: 'quick-ask' }
  /** Text selected in another app, read by the "Act on selected text" shortcut; pick what to do with it. */
  | { type: 'selection'; text: string }
  /**
   * The Mac is downloading a language from Apple before it can transcribe the audio `transcribe`
   * was given `id` for (7.22). `language` is an identifier like `fr_FR`, and null once it's done.
   */
  | { type: 'transcription-downloading'; id: string; language: string | null }
  /** The model read what you sent between steps (9.5), so its chip goes. */
  | { type: 'steer-taken'; chatId: string }
  /**
   * Gemini's Search Suggestions for a reply that searched, as Google's own HTML. Google's terms say
   * they show with the reply and aren't stored, so they live in the window until it reloads.
   */
  | { type: 'search-suggestions'; chatId: string; messageId: string; html: string }
  /**
   * The reply ended before the model read what you sent between steps (9.5): `send` it now (the
   * reply finished), or put it back in the composer (stopped or failed).
   */
  | { type: 'steer-returned'; chatId: string; text: string; send: boolean }
  /** A tool run went into the tool log (9.3), so the log view, if open, lists it. */
  | { type: 'tool-runs-changed'; chatId: string }
  /** An MCP server started, stopped or changed its tools, or Settings' list of them changed (9.6). */
  | { type: 'mcp-changed' }
  /** A skill was added, removed, or turned on or off (9.8). */
  | { type: 'skills-changed' }
  /** A plugin was added, updated, removed, or turned on or off (9.9). */
  | { type: 'plugins-changed' }
  /** A video's sound has been taken out, and it's being transcribed (8.13). */
  | { type: 'soundtrack-taken'; id: string }
  /** How far reading a PDF's scanned pages has got (8.9), for the one readScan was given `id` for. */
  | { type: 'scan-progress'; id: string; read: number; total: number }
  /** The page to sign in to a new Claude Code login on (8.16b), for when the browser didn't open. */
  | { type: 'sign-in-page'; url: string }
  /** A screenshot from the "Ask about a screenshot" shortcut (⌃⌥S), to ask about in the answer view. */
  | { type: 'screenshot'; image: AttachmentInput }
  /** Auto-update moved on (13.4): checking, downloading, ready to restart. */
  | { type: 'update-status'; status: UpdateStatus }
  /** This launch is the first on a newer version (13.4), up `from` the last one, for "Updated to …". */
  | { type: 'updated'; version: string; from: string }

/** One entry in the composer's `@` menu (8.2): a file or folder to mention. */
export interface MentionItem {
  /** What goes after `@`: a path from the chat's folder, or one starting `~/` or `/`. */
  path: string
  name: string
  dir: boolean
  /** Where it is, to tell two of the same name apart. */
  where: string
  /** A chat to link instead (8.4), whose title is the name. */
  chat?: { id: string }
  /** Another folder you've used, outside the chat's own: `path` starts `~/` or `/`. */
  project?: boolean
}
