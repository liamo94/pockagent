import type {
  EmbeddingModelV4,
  ImageModelV4,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  SharedV4ProviderOptions,
  SpeechModelV4,
  TranscriptionModelV4,
} from '@ai-sdk/provider'
import type { ModelInfo, ModelPrice, ProviderId, ProviderLogo } from '@shared/types'
import type { TokenCounter } from '../count-tokens'

/**
 * A provider is somewhere models live, plus how you sign in to it. Each one is a plain object
 * in providers/, and ProviderRegistry treats them all the same way. Adding a provider (Codex, say)
 * means adding a file there and listing it in providers/index.ts.
 * See docs/concepts/models-and-providers.md.
 *
 * Whatever the sign-in, a provider hands back an AI SDK model (LanguageModelV4), so chats, titles and
 * the agent loop never need to know which provider they're talking to.
 */
interface Base {
  id: ProviderId
  name: string
  /** The name it went by before, which ⌘K's Provider page still finds: "xAI" for SpaceXSI. */
  formerly?: string
  /** Its logo, shown beside its name in the pickers, Settings and ⌘K (12.8). A new provider brings its own. */
  logo: ProviderLogo
  /** How it's paid for: per token on your API account, covered by a subscription, or free on this Mac. */
  billing: 'per-token' | 'plan' | 'local'
  /** Where to add credit, offered when a request fails for lack of it. */
  billingUrl?: string
  /** This provider's name on models.dev, where prices, capabilities and context limits come from. */
  catalogueId?: string
  /**
   * The provider only caches a prompt up to breakpoints the request marks, so pockagent marks them
   * (core/ai/prompt-caching.ts). Anthropic does. OpenAI caches without being asked, and a harness
   * like Claude Code manages its own cache. A provider with models from many makers says which of
   * its models need them: OpenRouter's Claude does (7.9), its other models cache on their own.
   */
  cacheBreakpoints?: boolean | ((modelId: string) => boolean)
  /**
   * For a router that sends each request to one of several hosts, each with its own cache: the
   * options that keep a chat on one host, so the next turn finds what this one cached (OpenRouter's
   * `session_id`). `chatId` names the chat.
   */
  sameHost?(chatId: string): SharedV4ProviderOptions
  /**
   * A chat reply's call, asking for the model's thinking to come back as text
   * (core/ai/show-thinking.ts). Each provider sends it only when asked: Anthropic's newest models
   * think at Default but send the thought empty, OpenAI sends a summary only with
   * `reasoning.summary`, Gemini thoughts only with `includeThoughts`. Only for a model that thinks.
   * `params.reasoning` is already a level it takes.
   */
  showThinking?(params: LanguageModelV4CallOptions, modelId: string): LanguageModelV4CallOptions
  /**
   * The provider can say why a request missed the cache (core/ai/cache-diagnosis.ts), so recorded
   * replies ask it. Anthropic can.
   */
  cacheDiagnostics?: boolean
  /**
   * The provider fills every gap in a streamed reply with keep-alives, documented and seen arriving
   * (Anthropic's `ping` events), so a reply on it that goes quiet once the model has begun writing
   * is given up on sooner (core/ai/stream-watchdog.ts).
   */
  keepsAlive?: true
  /**
   * False when the provider can't hold its models to a JSON Schema (Claude Code): a structured
   * reply is asked for in the instructions instead, and checked after (loop/structured.ts).
   */
  holdsToSchema?: false
  /**
   * The provider takes PDFs as files. Its models that read images get them whole, even where
   * models.dev doesn't list PDF input; the rest get a PDF's text (shared/pdf.ts).
   */
  readsPdf?: boolean
  /**
   * The provider's own web search (9.4): a tool it runs itself, on its side, when the model asks.
   * A server tool, unlike ours, which pockagent runs (core/ai/tools/). See docs/concepts/tools.md.
   */
  webSearch?: WebSearch
  /**
   * A harness that searches with its own tool in plain chat (12.22): Claude Code's WebSearch,
   * Codex's web_search. Shown as having web search, though it's no server tool of ours to add.
   */
  ownWebSearch?: true
  /**
   * False when the provider can't take tools pockagent runs: a harness with its own (Claude Code)
   * or a model that calls none (Apple Intelligence). Its chats get no tools, and the no-tools note.
   */
  clientTools?: false
}

/** A provider's own web search (9.4). */
export interface WebSearch {
  /** The AI SDK's tool for it, by the name the model calls it, or null where this model can't search. */
  tools(modelId: string): Record<string, unknown> | null
  /**
   * What one search costs, in USD, on top of the tokens its results add. Missing where the
   * provider's own usage report already includes it (OpenRouter's `cost`).
   */
  price?(modelId: string): number | undefined
  /**
   * How many searches a call ran, from its finish metadata, for a provider whose searches don't
   * come back as tool calls (Gemini's grounding), with the queries for the reply's search rows.
   */
  queries?(metadata: unknown): string[]
  /**
   * The search suggestions a call's metadata carries, as the provider's own HTML, for a provider
   * whose terms say they must show with the reply (Gemini's Search Suggestions). Never saved.
   */
  suggestions?(metadata: unknown): string | undefined
  /**
   * How many searches one model call is charged for, from the inputs of the searches it ran as
   * calls and the queries its metadata lists. Missing: one a call. Gemini 3 charges each query, and
   * one call can run several; older Gemini charges each request that searched, however many.
   */
  charged?(modelId: string, calls: unknown[], queries: string[]): number
}

/** You paste an API key. The key is stored in the Keychain and passed in on each call. */
export interface ApiKeyProvider extends Base {
  auth: 'api-key'
  keyUrl: string
  /**
   * One of the provider's own URLs that a GET without a key answers with a small error, keeping the
   * connection open: what's connected to before you ask (core/ai/latency.ts, 12.15).
   */
  warmUrl?: string
  keyPlaceholder: string
  /** A line about the key worth knowing before you add one (Gemini's free tier). */
  keyNote?: string
  /**
   * For a provider with more models than a picker can show (OpenRouter): the IDs listed until you
   * choose your own in Settings. Without it, every model is listed.
   */
  shortList?(models: ModelInfo[]): string[]
  /** Lists chat models. Also how a new key gets tested: a bad key throws. */
  listModels(key: string): Promise<ModelInfo[]>
  /** `fetch` replaces the one the model sends requests with, for counting tokens. */
  languageModel(key: string, modelId: string, fetch?: typeof globalThis.fetch): LanguageModelV4
  /** The provider's free endpoint that counts a request's tokens without running it (core/ai/count-tokens.ts). */
  tokenCounter?: TokenCounter
  /** A model that turns audio into text (core/ai/transcription.ts), signed in with your key. */
  transcription?: Transcription<string>
  /** A model that also tells who said what (core/ai/diarization.ts, 8.14), signed in with your key. */
  speakers?: Transcription<string>
  /** A model that reads text aloud (core/ai/speech.ts, 12.25), signed in with your key. */
  speech?: Speech<string>
  /** A model that transcribes as you speak (core/ai/dictation.ts, 12.25), signed in with your key. */
  liveTranscription?: Transcription<string>
  /** A model that makes pictures (core/ai/image-generation.ts, 14.6), signed in with your key. */
  images?: Images<string>
  /** A model that turns text into embeddings (core/ai/embeddings.ts, 14.8), signed in with your key. */
  embeddings?: Embeddings<string>
}

/** What a text is embedded as: a passage to be found, or a question looking for one (14.8). */
export type EmbeddingPurpose = 'passage' | 'query'

/**
 * A provider's embedding model (14.8): which one, what Settings calls it, its price (by the token,
 * input only), and how many numbers to ask for. OpenAI's and Gemini's give fewer than their own
 * when asked, cutting a vector to its first numbers with little lost, as they were trained to allow.
 */
export interface Embeddings<SignIn> {
  modelId: string
  name: string
  price?: ModelPrice
  /** How many numbers a vector has, asked for where the model can give fewer than its own. */
  dimensions?: number
  /** Sent with passages and with questions: Gemini embeds each differently when told which. */
  options?(purpose: EmbeddingPurpose): SharedV4ProviderOptions
  model(signIn: SignIn): EmbeddingModelV4
}

/**
 * A provider's image model: which one, what it's called in Settings, and its price. OpenAI and
 * Gemini charge by the token, as chat models do (a picture is about a thousand output tokens), and
 * say how many; SpaceXSI charges by the picture (`price.image`).
 */
export interface Images<SignIn> {
  modelId: string
  name: string
  price?: ModelPrice
  /** Sent with each picture: OpenAI's quality, say. */
  options?: SharedV4ProviderOptions
  model(signIn: SignIn): ImageModelV4
}

/** A provider's speech model: which one, its price, and how to make it from a sign-in. */
export interface Speech<SignIn> {
  modelId: string
  price?: ModelPrice
  model(signIn: SignIn): SpeechModelV4
}

/** A provider's transcription model: which one, its price, and how to make it from a sign-in. */
export interface Transcription<SignIn> {
  modelId: string
  price?: ModelPrice
  /** The most it takes in one request; bigger audio is shrunk first. */
  maxBytes?: number
  /** `fetch` replaces the one it sends requests with, to see when the audio has gone (7.22). */
  model(signIn: SignIn, fetch?: typeof globalThis.fetch): TranscriptionModelV4
}

/**
 * You sign in to a command-line app (Claude Code, later Codex), and we run it. We never see
 * your login. `Connection` is what we save to find it again, e.g. where it's installed.
 */
export interface CliProvider<Connection = unknown> extends Base {
  auth: 'cli'
  /** One line for the Connect button. */
  about: string
  /**
   * Finds the app and checks you're signed in, to the login kept in `folder` when given. `first` is
   * the first login's connection, whose app another login runs (8.16b). Throws a readable error if
   * not: a `SignedOut` one when it's there but not signed in.
   */
  connect(folder?: string, first?: Connection): Promise<Connection>
  /** Re-checks a saved connection (still installed, still signed in) and returns it updated. */
  check(connection: Connection): Promise<Connection>
  /** For Settings, e.g. "Signed in · Pro plan". */
  describe(connection: Connection): string
  listModels(connection: Connection): Promise<ModelInfo[]>
  languageModel(connection: Connection, modelId: string): LanguageModelV4
  transcription?: Transcription<Connection>
  speakers?: Transcription<Connection>
  speech?: Speech<Connection>
  images?: Images<Connection>
  embeddings?: Embeddings<Connection>
  /**
   * Other logins of the app, each in a config folder of its own (8.16b): "Claude Code · Work" is
   * a provider of its own, like a second key (shared/accounts.ts).
   */
  logins?: {
    /** Where a new login named `slug` keeps its sign-in: `~/.claude-work`. */
    folder(slug: string): string
    /**
     * Starts signing in to `folder` in your browser, with the app the `first` login runs. `onUrl`
     * gets the page, for when the browser didn't open.
     */
    signIn(first: Connection, folder: string, onUrl: (url: string) => void): SigningIn
    /** Who a connection is signed in as, when the app says: the same account twice is refused. */
    signedInAs(connection: Connection): string | undefined
  }
}

/** The app answered but isn't signed in: a new login's folder before you sign in to it (8.16b). */
export class SignedOut extends Error {}

/** A sign-in that `logins.signIn` started. */
export interface SigningIn {
  /** Resolves once you've signed in; rejects with a readable reason, or when stopped. */
  done: Promise<void>
  stop(): void
}

/** Where a local app was found. */
export interface LocalConnection {
  url: string
}

/**
 * An app that serves models over HTTP on this Mac, or another on your network (Ollama, LM Studio).
 * No key: Connect looks for it at its usual address, and Settings can change that. It's free, so
 * its models are `billing: 'local'`.
 */
export interface LocalProvider extends Base {
  auth: 'local'
  billing: 'local'
  /** One line for the Connect button. */
  about: string
  defaultUrl: string
  /** The app's name, for Start (`open -a`) and for saying it isn't running. */
  appName: string
  /**
   * What Start runs before opening the app, when the app has a command that does more: LM Studio's
   * `lms server start` starts its server too, which opening it doesn't.
   */
  startCommand?: string[]
  /** What to do when it isn't answering, after "Ollama isn't running." */
  startHint: string
  /** Lists its chat models. Throws when nothing answers at `url`. */
  listModels(url: string): Promise<ModelInfo[]>
  /**
   * `info` is the model as listed: a provider that must ask for its window (Ollama) asks for its
   * limits, and one that would turn thinking off by default leaves it on where the model thinks.
   */
  languageModel(url: string, modelId: string, info?: ModelInfo): LanguageModelV4
  /** Unloads the models it loaded for pockagent (LM Studio), for quitting. Never throws. */
  release?(): Promise<void>
  /**
   * Its embedding models (14.8), listed apart from its chat models, which leave them out. Throws
   * when nothing answers at `url`.
   */
  embeddingModels?(url: string): Promise<LocalEmbeddingModel[]>
  embeddingModel?(url: string, modelId: string): EmbeddingModelV4
}

/** An embedding model an app on this Mac has (14.8): `nomic-embed-text`, say. */
export interface LocalEmbeddingModel {
  modelId: string
  name: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each CLI provider has its own Connection type
export type ProviderDefinition = ApiKeyProvider | CliProvider<any> | LocalProvider
