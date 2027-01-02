import { providerKind } from '@shared/accounts'
import { seesImages } from '@shared/capabilities'
import { needsYou, waitingOn, type Activity, type ChatStatus } from '@shared/chat-status'
import { documentFormat, documentType, type DocumentFormat } from '@shared/documents'
import { folderName, shortPath } from '@shared/folders'
import { answersKept } from '@shared/questions'
import {
  finishedTools,
  keptOfFailed,
  lastStep,
  messageText,
  PartsBuilder,
  partsToSave,
  type PartUpdate,
} from '@shared/message-parts'
import { modelName, sameModel } from '@shared/model-ref'
import { pdfPageLimit, pdfsAsFiles, sentPdfs } from '@shared/pdf'
import { projectOf } from '@shared/projects'
import { isSearched, passagesPerMessage, searchOver } from '@shared/retrieval'
import { levelToSend } from '@shared/reasoning'
import type { ModelMessage } from 'ai'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import type {
  AllowedBy,
  AppEvent,
  Chat,
  ErrorAction,
  FinishReason,
  Message,
  MessagePart,
  ModelInfo,
  ModelLimits,
  ModelPrice,
  ModelRef,
  ReasoningLevel,
  ReplyFormat,
  RequestLabel,
  TokenUsage,
  ToolOutcome,
  SubagentRun,
  ToolPart,
  ToolState,
  StepLimitPart,
  SignInPart,
  FolderServersPart,
  TurnSnapshot,
  ToolRun,
  ChatWorktree,
  HarnessMode,
} from '@shared/types'
import { TASK_STEPS } from '@shared/types'
import { TOOL_OUTPUT_KEPT } from '@shared/tool-log'
import { HARNESSES, takeMarker } from '@shared/needs-harness'
import { takeLinkMarker, withoutLinkMarker } from '@shared/link-project'
import {
  buildContext,
  type BuiltContext,
  type FolderContext,
  type FolderGit,
  type LoadPictures,
  type ModelContext,
} from '../ai/context/build-context'
import { folderOutline } from '../ai/context/folder'
import { askForFormat, checked } from '../ai/loop/structured'
import { chatSize, type ChatSize } from '../ai/context/chat-size'
import {
  dropOldest,
  planCompaction,
  shouldCompact,
  sizeBetweenSteps,
  type CountedInput,
} from '../ai/context/compaction'
import { classifyError, describeError, errorAction, KnownError, type ErrorKind } from '../ai/errors'
import { errorSummary, log } from '../problems/log'
import type { SpendingGate } from '../ai/spending-limit'
import { pastLimitMessage } from '@shared/spending'
import { runAgent, toSdkTools, type AgentEvent } from '../ai/loop/agent-loop'
import { askAside, callFor, type RequestsInFlight, type SideAnswer } from '../ai/side-question'
import { PROMPTS } from '../ai/prompts'
import {
  finalText,
  HandOffInbox,
  handOffTool,
  type HandOffGate,
  type HandOffInput,
  type WorkerEnd,
} from '../ai/tools/hand-off'
import { CHAT_TOOLS, FIND_CHATS_TOOL, READ_CHAT_TOOL } from '@shared/chat-tools'
import {
  HAND_OFF_TOOL,
  isWorker,
  isWorkerCall,
  runningHandOffs,
  WORKER_CHAT_IS_READ_ONLY,
  type RunningWorker,
} from '@shared/hand-offs'
import { pickSmallModel } from '@shared/model-picks'
import { textParts } from '@shared/message-parts'
import type { NamedModel } from '@shared/named-model'
import type { ProviderRegistry } from '../ai/models/registry'
import { refuseAll, type ApprovalAnswer, type Approver } from '../ai/tools/approval'
import type { Tool, ToolRegistry } from '../ai/tools/tool'
import { chatHas, groupOf, type ToolGroup } from '@shared/model-tools'
import { MAKE_IMAGE_TOOL } from '@shared/made-images'
import type { Skill } from '../ai/skills/library'
import { sessionGone, type HarnessWeb, type HarnessWork } from '../ai/harness/work'
import type { Snapshots } from '../ai/harness/snapshot'
import type { Worktrees } from '../folders/worktrees'
import { branchStatus } from '../folders/branches'
import { filesFolder } from '@shared/worktrees'
import type { BranchStatus } from '@shared/git'
import { preparerFor, worktreeEnv } from '../folders/worktree-setup'
import { applySwitch, planNotes, planWords } from '../folders/chat-switch'
import { markForeign } from '../folders/run-git'
import type { ChatToolRun, SwitchRequest } from '../ai/tools/chat-tools'
import { USE_WORKTREE_TOOL, switchActionOf, type SwitchAction } from '@shared/chat-tools'
import {
  claudeToolScope,
  describeClaudeTool,
  readsOutside as harnessReadsOutside,
} from '../ai/harness/claude-code/tools'
import { skillsText, skillTool } from '../ai/skills/skill-tool'
import { rememberTool } from '../ai/tools/remember'
import { documentTools } from '../ai/tools/documents'
import { SEARCH_KNOWLEDGE_TOOL } from '../ai/tools/knowledge'
import { documentText, indexOf } from '../ai/context/retrieval'
import { runCodeTool, type RunJavaScript } from '../ai/tools/run-code'
import { estimateTokens, estimateToolTokens } from '../ai/context/estimate-tokens'
import { estimateUsage, sumUsage, withPrice } from '../ai/usage'
import type { ReadPdf } from '../ai/context/pdf'
import type { ReadDocument } from '../ai/context/office'
import { readZipped } from '../ai/context/document-reader'
import { readAgentFiles } from '../folders/projects'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import type { Compactor } from './compactor'
import type { StatusTracker } from './status-tracker'
import type { Titler } from './titler'

export interface RunnerDeps {
  store: ChatStore
  /** Each reply's request in flight, for a side question (/btw) mid-reply to send again. */
  requestsInFlight?: RequestsInFlight
  providers: Pick<ProviderRegistry, 'languageModel' | 'models' | 'billingUrl' | 'counting' | 'holdsToSchema'> &
    // Missing (in tests) means every model takes tools, none searches, and none is watched for silence.
    Partial<Pick<ProviderRegistry, 'webSearch' | 'takesTools' | 'searchPrice' | 'silence' | 'name'>>
  settings: SettingsStore
  tools: ToolRegistry
  approve: Approver
  statuses: StatusTracker
  titler: Titler
  compactor: Compactor
  emit: (event: AppEvent) => void
  /** Called when a reply finishes while you weren't looking at it. */
  onUnseenReply: (chat: Chat, message: Message) => void
  /** Reads a PDF's text with its scans (8.9), for a scan sent before pockagent read them. */
  readPdf?: (name: string, data: Uint8Array) => Promise<ReadPdf>
  /** Reads an Office file's text again, for one sent before pockagent read its pictures (8.10). */
  readDocument?: (name: string, format: DocumentFormat, data: Uint8Array) => Promise<ReadDocument>
  /** Word's and PowerPoint's pictures, ready to send to a model that sees (PictureReader, 8.10). */
  loadPictures?: LoadPictures
  /**
   * Starts the MCP servers `chat` uses, if they aren't running (9.6), and resolves to those that
   * couldn't start, whose tools this reply goes without.
   */
  prepareTools?: (chat: Chat) => Promise<{ id: string; name: string; error: string; signIn?: true }[]>
  /** Signs in to a web MCP server in your browser, then connects to it again (9.7). */
  signIn?: (serverId: string, signal: AbortSignal) => Promise<void>
  /**
   * The MCP servers `chat` uses, by ID (9.24): its own that are on, and Claude Code's for it, less
   * those it turned off. Missing (in tests): every server but those it turned off.
   */
  mcpFor?: (chat: Chat) => string[]
  /** The chat's folder's `.mcp.json` servers that wait for your yes (9.24), or null. */
  folderServers?: (chat: Chat) => { folder: string; servers: string[] } | null
  /** Keeps your answer about a folder's `.mcp.json` servers. */
  answerFolderServers?: (folder: string, allow: boolean) => Promise<void> | void
  /** The skills `chat` has (9.8): yours, Claude Code's and its folder's, on and not shadowed. */
  skillsFor?: (chat: Chat) => Skill[]
  /** Reads one of a skill's other files, inside its folder. */
  readSkillFile?: (skill: Skill, file: string) => Promise<string>
  /** Gives chats that use memory the remember tool (9.21). */
  remembers?: boolean
  /** The tools for your chats (core/ai/tools/chat-tools.ts) for a reply in `chat`. */
  chatTools?: (chat: Chat, run?: ChatToolRun) => Tool[]
  /**
   * Sends pockagent's message carrying on after use_worktree moved the chat (15.11), once the reply
   * that asked has ended and the chat is let go.
   */
  carryOn?: (chatId: string, text: string, steers: string[]) => void
  /**
   * The pull request a merge waits for on the chat's branch (15.6), if one does: a switch then
   * isn't applied, as it would leave it (15.11 review).
   */
  mergeWaiting?: (chatId: string) => number | null
  /** The base of the pull request from `folder`'s branch, if it has one (Codex's /code-review). */
  pullRequestBase?: (folder: string) => Promise<string | null>
  /** Why pockagent holds `folder` (15.8: updating its branch), or null: a switch doesn't go into one. */
  folderHeld?: (folder: string, pass?: string) => string | null
  /**
   * search_knowledge and read_knowledge (14.9) over the knowledge folder of `chat`'s project, or
   * none when it isn't in a project that has one.
   */
  knowledgeTools?: (chat: Chat) => Tool[]
  /**
   * The make_image tool (14.6), while a connected provider has an image model: null when none has
   * (no OpenAI, Gemini or SpaceXSI key), so the model isn't offered a tool that can only fail.
   */
  imageTool?: () => Tool | null
  /** Gives chats the run_code tool (9.11), with Python's path, or null for JavaScript only. */
  runsCode?: { python: string | null; javascript?: RunJavaScript }
  /** A reply you aren't looking at reached its step limit and asks whether to go on (9.14). */
  onStepLimit?: (chatId: string, steps: number) => void
  /** A background task started or ended (9.14), for the menu bar's count. */
  onTasksChanged?: () => void
  /**
   * The MCP servers Claude Code gets when it works in `chat`'s folder (9.12), in its own config
   * format: Claude Code's servers for that folder, as your answers have them (9.24).
   */
  harnessMcp?: (chat: Chat) => Promise<Record<string, unknown>> | Record<string, unknown>
  /** Snapshots of the folder Claude Code works in, before and after each reply, for Undo (9.16). */
  snapshots?: Snapshots
  /** Chats' own worktrees, made on the first working reply of a chat that wants one. */
  worktrees?: Worktrees
  /** Your spending limits (14.4): past one, a background task stops before its next step. */
  spending?: Pick<SpendingGate, 'stops'>
  /** The caps on workers (hand_off), one gate for the app. Without it, no model gets hand_off. */
  handOffs?: HandOffGate
  /** The model a name picks (start_chat's pickNamedModel), for hand_off's `model`. */
  pickModel?: (name: string, chat: Chat) => Promise<NamedModel>
}

/**
 * A worker's run (hand_off): the reply in its parent that handed off to it, and what it may do,
 * which is never more than that reply could.
 */
interface WorkerLink {
  parentId: string
  /** The hand_off call in the parent's reply: its row, and the prefix of the worker's calls there. */
  handOffId: string
  /** The tools the parent's reply had, by name: the worker gets no other. */
  tools: Set<string>
  /** The parent's reply could search the web with its provider's search. */
  search: boolean
  /** The parent's reply had read outside text (9.19) when it handed off: the worker starts as having. */
  readOutside: boolean
  /** The parent's chat held outside text from earlier replies, which tools like remember ask after. */
  outsideEarlier: boolean
  /** Its cards are the parent's: asked in the parent, under the parent's allowances. */
  approve: Approver
  /** Shows its calls, and how it's getting on, in the parent's reply. */
  mirror: (event: AgentEvent) => void
  /** It reached its step limit, and ended with what it had. */
  hitLimit?: boolean
  /** How many of its calls wait on a card in the parent now: then it's waiting for you too. */
  asking: number
  /** The Mac's sleep stopped it (12.26). */
  slept?: boolean
  /** The parent's mode as its reply has it now, for a parent on Claude Code or Codex (hand_off). */
  parentMode?: () => Promise<Pick<HarnessWork, 'mode' | 'edits'>>
}

interface Run {
  controller: AbortController
  /** A quick answer (⌃⌥Q), so the system prompt asks for a short reply. */
  quick?: boolean
  /** The replies so far: one, or two side by side. Their parts are only saved when they finish. */
  replies: LiveReply[]
  /** Rerun with model (6.8): this one reply is written by it. The chat keeps its own model. */
  model?: ModelRef
  /** What you sent between steps that the model hasn't read yet (9.5). */
  steers: string[]
  /** A harness at work takes them as they come: this wakes it (`HarnessWork.steers`). */
  wakeHarness?: () => void
  /**
   * Stops one of the harness's subagents by its hand-off's call ID: one for each harness run going,
   * two side by side, each answering only for its own.
   */
  stoppers: Set<(toolCallId: string) => Promise<boolean>>
  /** Answers the step-limit question while it's asked (9.5). */
  keepGoing?: (yes: boolean) => void
  /** Answers each sign-in card while it asks, by server (9.7). */
  signIns: Map<string, (signIn: boolean) => void>
  /** Answers the folder's `.mcp.json` question while it's asked (9.24). */
  folderServers?: (allow: boolean) => void
  /** A background task's own reply (9.14): counted in the menu bar while it runs. */
  task?: boolean
  /** Stopped because the Mac went to sleep (12.26): saved as such, to carry on after. */
  slept?: boolean
  /** Its system prompt asked for the link-project marker (contextFor), so a reply's is taken out. */
  offersLink?: boolean
  /**
   * Carrying on after you linked the project a note offered, whose reply or the chat before it read
   * outside text (LinkProjectPart.asks): working in the folder, it asks before each change, even in
   * Full access.
   */
  asksFirst?: boolean
  /**
   * This reply only reads and edits files, whatever the chat's mode (15.9: pockagent's own message
   * asking it to fix a rebase's conflicts), and edits only `files` (absolute). Nothing you send goes
   * into it while it works.
   */
  editsOnly?: { files: string[] }
  /** Told how the reply ended, once it has: 15.9's conflict fix waits on it. */
  whenEnded?: (ended: ReplyEnded) => void
  /** Side by side (6.9): two replies at once, so neither moves the chat (15.11). */
  alongside?: boolean
  /** pockagent's message carrying on after a switch (15.11): this reply doesn't move the chat again. */
  carriesOn?: boolean
  /** The switch use_worktree asked for (15.11), the latest call's: applied once the reply ends. */
  switchTo?: SwitchRequest
  /** A worker's run (hand_off), for its parent's reply. */
  worker?: WorkerLink
  /**
   * Between turns, held open for its workers' answers (hand_off from Claude Code or Codex): nothing
   * is on the network, so the Mac's sleep leaves it, and stops only its workers.
   */
  holding?: boolean
}

/** How one reply of a run goes. */
interface ReplyOptions {
  /** A reply that was cut off, to add to. */
  continuing?: Message
  /**
   * A failed reply whose tools ran (9.2): it keeps the finished ones and goes on from them, so
   * nothing runs twice. Its text and any call that hadn't finished are dropped.
   */
  resuming?: Message
  /** Written by this model rather than the chat's (or the run's rerun model). */
  model?: ModelRef
  /** The message it answers, when that isn't simply the end of the chat (side by side). */
  parentId?: string | null
  /** Side by side's second reply leaves summarising to the first, so they don't both compact. */
  mayCompact?: boolean
  /** Told the reply's ID once it's saved and about to stream, and waited for. */
  onStarted?: (messageId: string) => Promise<void>
}

interface LiveReply {
  messageId: string
  parts: PartsBuilder
  /** How many updates have been sent to the UI, so it can line them up (Message.seq). */
  seq: number
  /** What this run's finished model calls used, as the provider counted them. */
  finished: TokenUsage | null
  /** The text and thinking since the last model call finished, to estimate usage from if it breaks off. */
  written: string
  /** The thinking level the latest model call's request carried, as the provider was sent it. */
  sent: ReasoningLevel | null
  /** The chat and model, for the tool log (9.3). */
  chatId: string
  model: ModelRef
  /** Its tool calls so far, by ID: when each started and who let it run, for the tool log. */
  tools: Map<string, { startedAt: number; allowedBy: AllowedBy | null; logged?: true }>
  /** Its events, as the agent loop sends them: a worker's run shows its calls here (hand_off). */
  onEvent?: (event: AgentEvent) => void
  /** The steps of a reply it picks up after (a Retry, a Continue), which its own steps go on from. */
  stepsBefore?: number
  /** A worker's reply (hand_off): its calls are logged in its parent's, whose allowances ran them. */
  unlogged?: true
  /** The model each of its workers' calls ran on (hand_off), by the call's ID, for the tool log. */
  toolModels?: Map<string, ModelRef>
}

/** How one go at the agent loop turned out. Whether you stopped it is read from the run's signal. */
type Attempt =
  | { ok: true; usage: TokenUsage; finishReason: FinishReason | null }
  | { ok: false; kind: ErrorKind; message: string; sessionGone?: boolean }

/** What's saved about how a reply ended. */
/** How a reply ended, and the reply; null when it couldn't start. */
export type ReplyEnded = { status: Ending['status']; message: Message } | null

interface Ending {
  status: 'complete' | 'stopped' | 'error'
  finishReason: FinishReason | null
  error: string | null
  errorAction: ErrorAction | null
  usage: TokenUsage | null
}

/** A saved reply, with what finish() needs to know about it. */
interface Ended {
  chat: Chat
  message: Message
  status: Ending['status']
  /** Your first message in the chat, to name it from. */
  question: string
}

/** The reply before your message (the one `parentId` names, or the latest): the one a new reply follows. */
function previousReply(branch: Message[], parentId: string | null | undefined): Message | undefined {
  const at = parentId ? branch.findIndex((m) => m.id === parentId) : branch.length - 1
  return branch.slice(0, Math.max(0, at)).findLast((m) => m.role === 'assistant')
}

/**
 * A reply's usage and its Continue's, added up. The Continue's call was sent the reply's first
 * part, which the chat's size would then count again (core/ai/context/chat-size.ts), so the total
 * keeps no size, and the chat's size starts from an earlier reply.
 */
function continued(reply: TokenUsage, more: TokenUsage): TokenUsage {
  const usage = sumUsage(reply, more)
  delete usage.contextTokens
  return usage
}

/** How long a reply held open for its workers waits, once one answers, for others ending with it. */
const HELD_SETTLE_MS = 1500

/** Waits `ms`, or less once `signal` ends. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })

/** How long a stopped reply waits for its workers to save before it carries on without them. */
const WORKER_STOP_WAIT = 2000

/** The most of a worker's call's output its parent's reply keeps: the rest is in the worker's chat. */
const MIRRORED_OUTPUT = 2000

/** A worker's call's output, cut for its row in the parent's reply. */
function cutOutput(output: unknown): unknown {
  const text = typeof output === 'string' ? output : JSON.stringify(output)
  if (text === undefined || text.length <= MIRRORED_OUTPUT) return output
  return `${text.slice(0, MIRRORED_OUTPUT)}… (the rest is in the worker’s chat)`
}

/**
 * The tools a worker (hand_off) may have of its parent's: not hand_off (one level deep), not
 * make_image, and of the tools for your chats only finding and reading them. The rest act on chats
 * you see, or wait.
 */
const forWorkers = (name: string): boolean =>
  name !== HAND_OFF_TOOL &&
  // Its picture would be kept with the worker's reply, where no one sees it.
  name !== MAKE_IMAGE_TOOL &&
  (!CHAT_TOOLS.includes(name) || name === FIND_CHATS_TOOL || name === READ_CHAT_TOOL)

/** How much a harness's mode lets go, to pick the narrower of two: Plan, Ask, its own, Edits, Full. */
const modeRank = ({ mode, edits }: Pick<HarnessWork, 'mode' | 'edits'>): number =>
  mode === 'plan' ? 0 : mode === 'full' ? 4 : edits === 'allow' ? 3 : edits === 'ask' ? 1 : 2

/** The narrower of two modes (a worker's and its parent's, hand_off). */
function narrower(
  a: Pick<HarnessWork, 'mode' | 'edits'>,
  b: Pick<HarnessWork, 'mode' | 'edits'>,
): Pick<HarnessWork, 'mode' | 'edits'> {
  return modeRank(b) < modeRank(a) ? b : a
}

/**
 * Runs one reply for a chat: builds the context, runs the agent loop, and saves what comes back
 * as message parts, streaming each change to the UI. One run per chat at a time, and the chat's
 * status (shared/chat-status.ts) says what the run is doing.
 */
/** How long a linked folder's outline is kept before it's listed again (folderContext). */
const OUTLINE_MS = 60_000
/** How long a folder's git branch and changes are kept before git is asked again (folderGit). */
const GIT_STATUS_MS = 5_000

export class ChatRunner {
  private runs = new Map<string, Run>()
  /** The Mac is asleep (12.26): a reply held open for its workers starts no turn till it wakes. */
  private asleep = false
  /** The inboxes of replies held open for their workers (hand_off), poked when the Mac wakes. */
  private readonly inboxes = new Set<HandOffInbox>()
  /**
   * Old scans and Office files that couldn't be read again (readOldScans, readOldDocuments), by
   * attachment, so a broken one isn't read again on every send while the app is open.
   */
  private unreadable = new Set<string>()
  /**
   * Linked folders' outlines (folderContext), by folder, for a minute: the context is built for the
   * composer's size bar as you type, not only to send, and listing a folder each time would be slow.
   */
  private outlines = new Map<string, { at: number; tree: Promise<string | null> }>()
  /** Folders' git branch and changes (folderGit), by folder, for a few seconds. */
  private gitStatuses = new Map<string, { at: number; status: Promise<BranchStatus | null> }>()
  /**
   * The tools running in each chat, for what the chat list says it's doing: the last one still
   * going, or thinking again once they're all back. By chat, not by reply, as side by side's two
   * replies share the chat's status.
   */
  private tools = new Map<string, Map<string, Activity>>()
  /**
   * By chat: harness calls waiting on their card, to ask again when its mode changes, and the mode
   * they were last asked with.
   */
  private modeWatchers = new Map<string, { seen?: string; calls: Set<() => void> }>()

  constructor(private deps: RunnerDeps) {
    // You may pick another mode while a harness works (or Settings' row for its harness, on Default):
    // a call waiting on its card goes if the new mode lets it (Full access, say). Its next calls
    // read the mode themselves (`work.now`).
    deps.store.onChange((chatId) => void this.modeMayHaveChanged(chatId))
    deps.settings.onChange(() => {
      for (const chatId of this.modeWatchers.keys()) void this.modeMayHaveChanged(chatId)
    })
  }

  /** Asks the calls waiting in `chatId` again, if its mode changed: most changes to a chat are other things. */
  private async modeMayHaveChanged(chatId: string): Promise<void> {
    const watching = this.modeWatchers.get(chatId)
    if (!watching) return
    const chat = await this.deps.store.getChat(chatId).catch(() => null)
    if (!chat) return
    // Both harnesses' rows: side by side, a reply by the other harness may be waiting too.
    const { harnessEdits, codexEdits } = this.deps.settings.settings
    const mode = JSON.stringify([chat.harnessMode, harnessEdits, codexEdits])
    if (mode === watching.seen) return
    watching.seen = mode
    for (const recheck of watching.calls) recheck()
  }

  /** A tool call that's running or waiting, in the chat list's words: what's asking, for "Needs you". */
  tool(chatId: string, toolCallId: string): Activity | undefined {
    return this.tools.get(chatId)?.get(toolCallId)
  }

  isRunning(chatId: string): boolean {
    return this.runs.has(chatId)
  }

  /** The chats with a run going. */
  running(): string[] {
    return [...this.runs.keys()]
  }

  /** How many background tasks (9.14) are running, for the menu bar. */
  runningTasks(): number {
    return [...this.runs.values()].filter((run) => run.task).length
  }

  stop(chatId: string): void {
    this.runs.get(chatId)?.controller.abort()
  }

  /**
   * The Mac is going to sleep (12.26): stops each reply that's streaming, as Stop does, keeping what
   * it wrote and its finished tool calls, and saves it as stopped by sleep, rather than leaving the
   * connection to drop mid-reply and fail. One waiting for you (a tool's card, a sign-in) is left
   * to wait: nothing's on the wire, as is one waiting for commands it left running in the
   * background. Resolves to the chats it stopped, once they've saved (or after
   * `wait` ms).
   */
  async stopForSleep(wait = WORKER_STOP_WAIT + 1500): Promise<string[]> {
    // No worker waiting its turn starts while the Mac sleeps, though one stopped here frees its place.
    this.deps.handOffs?.pause()
    this.asleep = true
    const stopped: string[] = []
    const workers: [string, Run][] = []
    for (const [chatId, run] of this.runs) {
      if (run.worker) {
        workers.push([chatId, run])
        continue
      }
      // Held open between turns for its workers (hand_off): nothing of its own is on the network.
      // Its workers stop below; their answers wait for the Mac to wake. One you stopped already is
      // only saving: it stays stopped by you.
      if (run.holding || run.controller.signal.aborted) continue
      const status = this.deps.statuses.get(chatId)
      // Nor one waiting for commands it left running in the background: nothing is on the network
      // meanwhile, and they carry on after the Mac wakes.
      // Only commands: a subagent still calls its model, which the Mac's sleep would break off.
      const quiet = status?.type === 'replying' && status.activity?.type === 'waiting' && !status.activity.subagent
      if (needsYou(status) || quiet) continue
      run.slept = true
      run.controller.abort()
      stopped.push(chatId)
    }
    // A worker goes with its parent's reply, which stops it: saved as stopped, not to carry on by
    // itself after the Mac wakes. But a parent waiting for you (a card, its own or a worker's) is
    // left to wait, and its other workers still call their models: they stop by themselves, and
    // the parent hears the Mac slept. One whose own call waits on a card waits too. Neither carries
    // on when the Mac wakes: only its parent can start it.
    const saving = [...stopped]
    for (const [chatId, run] of workers) {
      const link = run.worker!
      // A parent you stopped is stopping its workers already: they stopped because of you.
      const parentStopping = !!this.runs.get(link.parentId)?.controller.signal.aborted
      if (stopped.includes(link.parentId) || parentStopping || link.asking > 0) continue
      link.slept = true
      run.slept = true
      run.controller.abort()
      saving.push(chatId)
    }
    const until = Date.now() + wait
    while (saving.some((id) => this.runs.has(id)) && Date.now() < until)
      await new Promise((done) => setTimeout(done, 50))
    return stopped
  }

  /** The Mac is awake (12.26): workers waiting their turn may start again. */
  woke(): void {
    this.asleep = false
    this.deps.handOffs?.resume()
    for (const inbox of this.inboxes) inbox.poke()
  }

  /**
   * Stops every reply, for quitting: a harness at work stops its program (Claude Code, Codex's
   * app-server) rather than leaving it running on its own. Resolves once they've saved, or after
   * `wait` ms.
   */
  async stopAll(wait = 3000): Promise<void> {
    for (const run of this.runs.values()) run.controller.abort()
    const until = Date.now() + wait
    while (this.runs.size > 0 && Date.now() < until) await new Promise((done) => setTimeout(done, 50))
  }

  /**
   * Adds what you sent while the reply is between steps (9.5): the model reads it before its next
   * step. False when there's no reply running, so it goes as a message of its own. If the reply
   * ends without another step, it comes back (a `steer-returned` event) to send after all.
   */
  steer(chatId: string, text: string): boolean {
    const run = this.runs.get(chatId)
    // pockagent's own conflict fix (Run.editsOnly) takes nothing more: it waits for the reply.
    if (!run || run.editsOnly || !text.trim()) return false
    run.steers.push(text.trim())
    run.wakeHarness?.()
    return true
  }

  /**
   * Stops one subagent a harness's hand-off started (Claude Code's `Query.stopTask`), leaving the
   * reply running: the model hears it stopped. False when there's none to stop.
   */
  async stopSubagent(chatId: string, toolCallId: string): Promise<boolean> {
    for (const stop of this.runs.get(chatId)?.stoppers ?? []) if (await stop(toolCallId)) return true
    return false
  }

  /** Answers a sign-in card (9.7): sign in to the server now and go on with it, or go on without it. */
  answerSignIn(chatId: string, serverId: string, signIn: boolean): void {
    this.runs.get(chatId)?.signIns.get(serverId)?.(signIn)
  }

  /** Answers the folder's `.mcp.json` question (9.24): use its servers, or not in this folder. */
  answerFolderServers(chatId: string, allow: boolean): void {
    this.runs.get(chatId)?.folderServers?.(allow)
  }

  /** Answers the step-limit question (9.5): keep going for as many steps again, or stop there. */
  keepGoing(chatId: string, yes: boolean): void {
    this.runs.get(chatId)?.keepGoing?.(yes)
  }

  /**
   * Summarises the chat's older messages now, as a run of its own so Stop works and sends wait.
   * `keep`: what you asked the summary to keep (`/compact …`), as Claude Code's /compact takes.
   */
  async compact(chatId: string, keep?: string): Promise<void> {
    const run = this.begin(chatId, { type: 'compacting' })
    try {
      const chat = await this.deps.store.getChat(chatId)
      if (!chat) return
      const summary = await this.summariseOlder(chat, run, null, keep)
      if (!summary) throw new Error('There’s nothing older to summarise yet.')
    } catch (error) {
      if (!run.controller.signal.aborted) throw error
    } finally {
      this.runs.delete(chatId)
      this.deps.statuses.set(chatId, null)
    }
  }

  /**
   * The workers running now in every reply still streaming (⌘K's Running page): ours and the
   * harnesses' own subagents, by the chat whose reply started them. A worker's own run isn't
   * listed apart: it's its parent's row.
   */
  runningWorkers(): RunningWorker[] {
    return [...this.runs].flatMap(([chatId, run]) =>
      run.worker
        ? []
        : run.replies.flatMap((reply) => runningHandOffs(reply.parts.parts).map((w) => ({ chatId, ...w }))),
    )
  }

  /** Fills in the replies still streaming, so a chat opened mid-reply shows them so far. */
  withLiveParts(chatId: string, messages: Message[]): Message[] {
    const replies = this.runs.get(chatId)?.replies ?? []
    if (replies.length === 0) return messages
    return messages.map((m) => {
      const reply = replies.find((r) => r.messageId === m.id)
      return reply ? { ...m, parts: [...reply.parts.parts], seq: reply.seq } : m
    })
  }

  /**
   * Starts a reply in the background. With `continuing`, a reply that was cut off, the new text
   * is added to that reply instead of a new one. With `quick`, it's a quick answer.
   */
  start(
    chatId: string,
    {
      continuing,
      resuming,
      quick,
      model,
      alongside,
      asksFirst,
      editsOnly,
      whenEnded,
      carriesOn,
      worker,
    }: {
      continuing?: Message
      resuming?: Message
      quick?: boolean
      model?: ModelRef
      alongside?: ModelRef
      asksFirst?: boolean
      editsOnly?: Run['editsOnly']
      whenEnded?: Run['whenEnded']
      carriesOn?: boolean
      worker?: WorkerLink
    } = {},
  ): void {
    const run = this.begin(chatId, { type: 'replying' })
    run.worker = worker
    run.quick = quick
    run.model = model
    run.asksFirst = asksFirst
    run.editsOnly = editsOnly
    run.whenEnded = whenEnded
    run.alongside = !!alongside
    run.carriesOn = carriesOn
    const replying = alongside
      ? this.sideBySide(chatId, run, alongside)
      : this.reply(chatId, run, { continuing, ...(resuming && { resuming }) })
    void replying
      .catch(async (error) => {
        // Something failed outside the model call (e.g. the database). Say so, and don't leave the chat
        // stuck. A worker's failure is its hand_off's to say, on its row.
        if (!worker) this.deps.emit({ type: 'toast', kind: 'error', message: describeError(error), chatId })
        await this.abandon(run.replies, describeError(error))
        return null
      })
      .then(async (ended) => {
        // A switch use_worktree asked for (15.11) goes now, before the chat is let go, so nothing
        // you send starts in the old place or a half-made worktree.
        const carryOn = run.switchTo ? await this.applySwitch(chatId, run, ended).catch(() => null) : null
        try {
          await this.finish(chatId, ended, run, carryOn !== null)
        } finally {
          run.whenEnded?.(ended && { status: ended.status, message: ended.message })
        }
        if (carryOn) this.deps.carryOn?.(chatId, carryOn.text, carryOn.steers)
      })
  }

  /**
   * Applies the switch use_worktree asked for in `run` (15.11): only after a reply that ended
   * normally, and not into a worktree pockagent is updating. Marks the call's chip with what
   * happened (an earlier call in the same reply as replaced) and resolves to the message that
   * carries on there, with anything you sent meanwhile in it; null when it didn't switch.
   */
  private async applySwitch(
    chatId: string,
    run: Run,
    ended: Ended | null,
  ): Promise<{ text: string; steers: string[] } | null> {
    const { store, emit } = this.deps
    const request = run.switchTo!
    const mark = async (next: (asked: SwitchAction) => SwitchAction): Promise<void> => {
      if (!ended) return
      const calls = ended.message.parts.filter(
        (p): p is ToolPart =>
          p.type === 'tool' && p.toolName === USE_WORKTREE_TOOL && switchActionOf(p.output)?.action === 'switching',
      )
      const latest = calls.at(-1)
      if (!latest) return
      const parts = ended.message.parts.map((p) => {
        if (p.type !== 'tool' || !calls.includes(p)) return p
        const asked = switchActionOf(p.output)!
        return { ...p, output: p === latest ? next(asked) : { ...asked, action: 'replaced' as const, note: undefined } }
      })
      const message = await store.updateMessage(ended.message.id, { parts })
      emit({ type: 'message-updated', message })
    }
    const notSwitched = (reason: string) =>
      mark((asked) => ({ ...asked, action: 'not-switched', reason, note: undefined }))
    if (!ended || ended.status !== 'complete' || run.controller.signal.aborted) {
      await notSwitched('The reply stopped before it ended.')
      return null
    }
    const chat = await store.getChat(chatId)
    const worktrees = this.deps.worktrees
    try {
      if (!chat || !worktrees) throw new Error('This chat can’t have a worktree here.')
      const files = filesFolder(chat)
      const held = files && this.deps.folderHeld?.(files)
      if (held) throw new Error(held.replace(/ Send again in a moment\.$/, ''))
      // A merge asked for later in the same reply (15.11 review): moving away would leave it.
      const waiting = this.deps.mergeWaiting?.(chatId)
      if (waiting) throw new Error(`pockagent is waiting to merge #${waiting} from this chat’s branch.`)
      const applied = await applySwitch(chat, request.plan, request.stash, {
        dir: worktrees.dir,
        prepare: preparerFor(chat, () => store.listProjects()),
        chats: () => store.listChats(),
        whileRemoving: (top, remove) => worktrees.whileRemoving(top, remove),
      })
      await store.updateChat(chatId, { worktree: applied.tree })
      const fromWords =
        applied.from.kind === 'folder' ? 'the project folder' : (applied.from.branch ?? 'a commit with no branch')
      const to = planWords(request.plan)
      // A stash of the user's made earlier on the branch it landed on: the chip offers it back.
      const kept = applied.kept && { ...applied.kept, folder: applied.tree.top }
      await mark((asked) => ({
        action: 'switched',
        to: asked.to,
        branch: asked.branch,
        fromWords,
        from: applied.from,
        ...(kept && { kept }),
      }))
      // Stopped while it switched (a setup command can take minutes): it's there, with Back, but
      // doesn't carry on (15.11 review).
      if (run.controller.signal.aborted) return null
      const steers = run.steers.splice(0)
      const text = [
        `pockagent moved this chat as you asked: it now works in its own worktree on ${to}, not ${applied.from.kind === 'folder' ? 'in the user’s folder' : `on ${fromWords}`}. Carry on there with what the user asked for.`,
        ...planNotes(request.plan),
        applied.from.kind === 'branch'
          ? 'The files changed with the branch, so read again any you read before relying on them.'
          : '',
        applied.stashed
          ? `The ${applied.stashed.files === 1 ? 'file' : `${applied.stashed.files} files`} not committed on ${applied.stashed.from} were stashed; pockagent offers them back when the chat comes back to that branch.`
          : '',
        applied.kept
          ? `The user stashed changes to ${applied.kept.files === 1 ? '1 file' : `${applied.kept.files} files`} on ${applied.kept.branch} earlier; they aren’t in the files now, and pockagent offers them back to the user.`
          : '',
        steers.length ? `While you replied, the user also wrote:\n\n${steers.join('\n\n')}` : '',
      ]
        .filter(Boolean)
        .join(' ')
        .replace(' While you replied', '\n\nWhile you replied')
      return { text, steers }
    } catch (error) {
      await notSwitched(describeError(error))
      emit({ type: 'toast', kind: 'error', message: `Didn’t switch: ${describeError(error)}`, chatId })
      return null
    }
  }

  /**
   * Side by side (6.9): the chat's model and `alongside` answer your message at once, as two
   * replies to it that know of each other (`comparedWith`), until you keep one. The chat's model's
   * is the one on screen until then, and the only one that may summarise older messages.
   */
  private async sideBySide(chatId: string, run: Run, alongside: ModelRef): Promise<Ended | null> {
    const { store, emit } = this.deps
    const parentId = (await store.listMessages(chatId)).at(-1)?.id ?? null
    // A failure outside the model call fails only its own reply, so the other one can finish.
    const alone = (replying: Promise<Ended | null>, id: () => string | null): Promise<Ended | null> =>
      replying.catch(async (error) => {
        emit({ type: 'toast', kind: 'error', message: describeError(error), chatId })
        await this.abandon(
          run.replies.filter((r) => r.messageId === id()),
          describeError(error),
        )
        return null
      })
    // The second starts once the first is saved, so the first is the older version (the one a
    // branch shows when you flip back to it) and any summary the first writes goes to both.
    let firstId = null as string | null
    let saved = (): void => {}
    const firstSaved = new Promise<void>((resolve) => (saved = resolve))
    const onFirst = async (id: string): Promise<void> => {
      firstId = id
      saved()
    }
    const first = alone(this.reply(chatId, run, { parentId, onStarted: onFirst }), () => firstId)
    void first.then(saved)
    await firstSaved
    // Stopped before the first had begun: there's nothing to answer beside.
    if (!firstId) return first
    const paired = firstId
    // Paired as soon as the second starts, so they stream in as two columns.
    let secondId = null as string | null
    const onSecond = async (id: string): Promise<void> => {
      secondId = id
      await store.compare(paired, id)
      await store.setLeaf(chatId, paired)
      emit({ type: 'messages-changed', chatId })
    }
    const second = alone(
      this.reply(chatId, run, { parentId, model: alongside, mayCompact: false, onStarted: onSecond }),
      () => secondId,
    )
    const [a, b] = await Promise.all([first, second])
    return a ?? b
  }

  /**
   * Marks replies that broke off outside the model call as failed, rather than leaving them
   * streaming until the next launch. A message queued behind one then goes back to the composer.
   */
  private async abandon(replies: LiveReply[], error: string): Promise<void> {
    for (const { messageId, parts } of replies) {
      parts.endThought()
      const message = await this.deps.store
        .updateMessage(messageId, { parts: partsToSave(parts.parts), status: 'error', error })
        .catch(() => null)
      if (message) this.deps.emit({ type: 'message-updated', message })
    }
  }

  /**
   * Registers a run before the first await, so a second one can't slip in. The chat stays held
   * until the run's status is settled, so "running" and the status never disagree.
   */
  private begin(chatId: string, status: ChatStatus): Run {
    if (this.runs.has(chatId)) throw new Error('Wait for the current reply, or stop it first.')
    const run: Run = {
      controller: new AbortController(),
      replies: [],
      steers: [],
      signIns: new Map(),
      stoppers: new Set(),
    }
    this.runs.set(chatId, run)
    this.deps.statuses.set(chatId, status)
    return run
  }

  /** Writes the reply and saves it. Null when there's no reply to report on. */
  private async reply(chatId: string, run: Run, options: ReplyOptions = {}): Promise<Ended | null> {
    const { continuing, parentId, mayCompact = true } = options
    const { store, emit } = this.deps
    const { signal } = run.controller
    const saved = await store.getChat(chatId)
    if (!saved) return null
    // A worker's chat only ever runs for the hand_off that made it: anything else (a Retry, a message
    // sent there, carrying on after sleep) would run it without its parent's limits.
    if (isWorker(saved) && !run.worker) throw new Error(WORKER_CHAT_IS_READ_ONLY)
    // Retry on a failed reply whose tools ran: it's in the chat again with only those, so the model
    // is sent them and goes on, and the new text is added to it.
    const resuming =
      options.resuming &&
      (await store.updateMessage(options.resuming.id, {
        parts: keptOfFailed(options.resuming.parts),
        status: 'streaming',
        error: null,
        errorAction: null,
        finishReason: null,
      }))
    if (resuming) emit({ type: 'message-updated', message: resuming })
    // A rerun on another model is that model's reply, sized and sent for it. The model that wrote a
    // cut-off reply finishes it, so its images and PDFs go the way that model takes them.
    const writer = continuing ? continuing.model : (options.model ?? run.model)
    const chat = writer ? { ...saved, model: writer } : saved
    const branch = await store.listMessages(chatId)
    const question = branch.find((m) => m.role === 'user')
    // A background task's own reply (9.14), carried on or retried too: its 50 steps, its stop at a
    // spending limit and the menu bar's count. A message you send in its chat later is an ordinary
    // reply (Review 4 of Phase 9).
    if (saved.task && !run.task && branch.filter((m) => m.role === 'user').length <= 1) {
      run.task = true
      this.deps.onTasksChanged?.()
    }
    // The shape your latest message asks its reply to fit, if any. Continuing keeps the reply's own.
    const format = continuing ? continuing.format : (branch.findLast((m) => m.role === 'user')?.format ?? null)
    const model = chat.model
    // A harness carrying on its session is sent only your new message (9.12): it has the rest, and
    // makes its own room. Only a new session reads the chat, which may need compacting first.
    const working = this.worksIn(chat, model)
    const carriesOn = working && this.followsSession(chat, previousReply(branch, parentId), !!(continuing || resuming))
    const context = carriesOn
      ? await this.contextFor(chat, run, continuing)
      : await this.fitContext(chat, model, run, continuing, mayCompact)
    if (!context) {
      // Stopped while the older messages were being summarised. Saved as a stopped reply, as Stop
      // anywhere else is, so Regenerate is there. A cut-off reply being continued stays as it was.
      if (resuming) {
        emit({ type: 'message-updated', message: await store.updateMessage(resuming.id, { status: 'stopped' }) })
      } else if (!continuing) {
        const stopped = await store.addMessage({
          chatId,
          role: 'assistant',
          parts: [],
          model,
          status: 'stopped',
          ...(parentId !== undefined ? { parentId } : {}),
        })
        emit({ type: 'message-added', message: stopped })
      }
      return null
    }

    let message: Message
    if (resuming) message = resuming
    else if (continuing) {
      message = await store.updateMessage(continuing.id, { status: 'streaming', finishReason: null })
      emit({ type: 'message-updated', message })
    } else {
      message = await store.addMessage({
        chatId,
        role: 'assistant',
        parts: [],
        model,
        status: 'streaming',
        ...(parentId !== undefined ? { parentId } : {}),
        ...(format
          ? { format: { name: format.name, schema: format.schema, ...(format.action && { action: format.action }) } }
          : {}),
      })
      emit({ type: 'message-added', message })
    }

    const parts = new PartsBuilder(message.parts)
    const partsBefore = parts.parts.length
    const live: LiveReply = {
      messageId: message.id,
      parts,
      seq: 0,
      finished: null,
      written: '',
      sent: null,
      chatId,
      model,
      // Calls a Retry picked up after (9.2) are in the log already.
      tools: new Map(
        finishedTools(message.parts).map((p) => [p.toolCallId, { startedAt: 0, allowedBy: null, logged: true }]),
      ),
    }
    run.replies.push(live)
    await options.onStarted?.(message.id)
    // A Retry's steps go on from the ones it picked up after, so its tools' steps don't repeat them.
    // A cut-off reply carries on its last step, so its words go on in the same part.
    const stepsBefore = continuing && !resuming ? Math.max(0, lastStep(message.parts) - 1) : lastStep(message.parts)
    const streamed = this.streamTo(chatId, live, stepsBefore)
    // A worker's calls and progress show in its parent's reply too (hand_off).
    const worker = run.worker
    const onEvent = worker
      ? (event: AgentEvent): void => {
          streamed(event)
          worker.mirror(event)
        }
      : streamed
    live.onEvent = onEvent
    live.stepsBefore = stepsBefore
    if (worker) live.unlogged = true

    // A web MCP server that wants you to sign in (9.7): a card in the reply, and the chat needs you,
    // until you sign in (it carries on with the server), skip it, or stop. True once signed in.
    // Skip holds for the rest of the reply: another of its tools doesn't ask again.
    const skipped = new Set<string>()
    const askSignIn = (server: { id: string; name: string }): Promise<boolean> =>
      new Promise((resolve) => {
        if (!this.deps.signIn || signal.aborted || skipped.has(server.id)) return resolve(false)
        const index = parts.parts.length
        const show = (state: SignInPart['state'], error?: string): void =>
          void this.deps.emit({
            type: 'message-delta',
            chatId,
            messageId: live.messageId,
            seq: ++live.seq,
            update: (index < parts.parts.length ? parts.replace.bind(parts, index) : parts.add.bind(parts))({
              type: 'sign-in',
              serverId: server.id,
              server: server.name,
              state,
              ...(error && { error }),
            }),
          })
        const done = (signedIn: boolean): void => {
          run.signIns.delete(server.id)
          signal.removeEventListener('abort', stopped)
          if (!signedIn && !signal.aborted) skipped.add(server.id)
          show(signedIn ? 'signed-in' : signal.aborted ? 'stopped' : 'skipped')
          this.deps.statuses.set(chatId, { type: 'replying' })
          resolve(signedIn)
        }
        const stopped = (): void => done(false)
        run.signIns.set(server.id, (signIn) => {
          if (!signIn) return done(false)
          show('signing-in')
          this.deps.signIn!(server.id, signal).then(
            () => done(true),
            (error: Error) => (signal.aborted ? done(false) : show('asking', error.message)),
          )
        })
        signal.addEventListener('abort', stopped, { once: true })
        show('asking')
        this.deps.statuses.set(chatId, { type: 'replying', needsYou: true })
      })

    // A folder's .mcp.json adds servers that run programs on this Mac (9.24): asked once per folder,
    // in the reply, before any of them starts. No (or Stop) leaves them out.
    const askFolderServers = (pending: { folder: string; servers: string[] }): Promise<void> =>
      new Promise((resolve) => {
        if (signal.aborted) return resolve()
        const index = parts.parts.length
        const show = (state: FolderServersPart['state']): void =>
          void this.deps.emit({
            type: 'message-delta',
            chatId,
            messageId: live.messageId,
            seq: ++live.seq,
            update: (index < parts.parts.length ? parts.replace.bind(parts, index) : parts.add.bind(parts))({
              type: 'folder-servers',
              ...pending,
              state,
            }),
          })
        const done = (allow: boolean | null): void => {
          run.folderServers = undefined
          signal.removeEventListener('abort', stopped)
          show(allow === null ? 'stopped' : allow ? 'allowed' : 'denied')
          this.deps.statuses.set(chatId, { type: 'replying' })
          // Stopping doesn't answer: it asks again next time.
          void Promise.resolve(allow === null ? undefined : this.deps.answerFolderServers?.(pending.folder, allow))
            .catch(() => {})
            .then(() => resolve())
        }
        const stopped = (): void => done(null)
        run.folderServers = (allow) => done(allow)
        signal.addEventListener('abort', stopped, { once: true })
        show('asking')
        this.deps.statuses.set(chatId, { type: 'replying', needsYou: true })
      })

    // Claude Code working in the folder (9.12) gets the folder's .mcp.json servers too: asked first.
    // A worker asks nothing nobody would see: it goes without servers not answered for yet.
    if (working && !worker) {
      const pending = this.deps.folderServers?.(chat)
      if (pending) await askFolderServers(pending)
    }
    // Its MCP servers start the first time a chat needs them (9.6). One that wants a sign-in asks
    // here (9.7); one that can't start is left out, and a toast says why.
    // Not when the chat or its model has MCP servers off (12.22).
    if (this.deps.providers.takesTools?.(model) !== false && this.has('mcp', model, chat)) {
      const pending = worker ? null : this.deps.folderServers?.(chat)
      if (pending) await askFolderServers(pending)
      for (const failed of (await this.deps.prepareTools?.(chat)) ?? []) {
        if (worker) continue
        if (failed.signIn && this.deps.signIn) await askSignIn(failed)
        else {
          emit({
            type: 'toast',
            kind: 'error',
            message: `The MCP server “${failed.name}” couldn’t start, so this reply goes without its tools. ${failed.error}`,
          })
        }
      }
    }
    let tools = this.toolsFor(model, chat)
    // A long document goes as its outline, for the model to search (9.18): then it gets the tools.
    const over = searchOver((await this.infoOf(model))?.limits)
    if (tools.length > 0 && branch.some((m) => m.attachments.some((a) => isSearched(a, over))))
      tools.push(...this.documentTools(chat.id))
    // The project's knowledge folder (14.9), for a model that takes tools, as long documents' are.
    if (tools.length > 0) tools.push(...(this.deps.knowledgeTools?.(chat) ?? []))
    // A worker gets no tool its parent's reply didn't have (never wider), and none of the chat
    // tools that act or wait, which belong to a chat you see: only finding and reading chats.
    if (worker) tools = tools.filter((t) => worker.tools.has(t.name) && forWorkers(t.name))
    // hand_off (Agents that hand off work, step 2): a reply on a model on your keys hands pieces of
    // work to workers. Never a worker's own: one level deep.
    if (!worker && !working && this.handsOff(chat, model, tools.length, run)) {
      tools.push(
        this.handOffFor(
          chat,
          run,
          live,
          () => tools,
          () => !!search,
          () => outsideEarlier,
          // A Retry or a carry-on goes on in the same reply: its hand-offs so far count.
          message.parts.filter((p) => p.type === 'tool' && isWorkerCall(p)).length,
        ),
      )
    }

    const label: RequestLabel = { kind: continuing ? 'continue' : 'reply', chatId, messageId: message.id }
    // The chat's level, unless its model can't think (or takes only some levels: Claude Code).
    const reasoning = levelToSend(chat.reasoning, await this.infoOf(model))
    // A structured reply: the provider holds the model to the schema, or it's asked in words (Claude
    // Code, Apple Intelligence, and models OpenRouter says can't be held to one). Not a Continue: it
    // carries on half-written JSON, which a fresh object held to the schema would start again. The
    // finished reply is checked either way.
    const asking = continuing ? null : format
    const held =
      !!asking &&
      this.deps.providers.holdsToSchema(model.providerId) &&
      (await this.infoOf(model))?.capabilities?.structuredOutput !== false
    const shaped = (base: ModelContext): ModelContext => (asking && !held ? askForFormat(base, asking) : base)
    // A Retry that picks up after a tool that brought outside text in (9.2) has read it already (9.19).
    // The provider's searches count: their results are outside text too.
    const readsOutside = (name: string, input: unknown): boolean => {
      const tool = tools.find((t) => t.name === name)
      return typeof tool?.readsOutside === 'function' ? tool.readsOutside(input) : !!tool?.readsOutside
    }
    // A harness's own (Claude Code's WebFetch, an MCP server's) count by name: no tool of ours stands behind them.
    const broughtOutside = (p: MessagePart): boolean =>
      workerRead(p) ||
      (p.type === 'tool' &&
        p.state === 'done' &&
        (!!p.provider || (p.harness ? harnessReadsOutside(p.toolName, p.input) : readsOutside(p.toolName, p.input))))
    // A worker's answer brings outside text in if the worker read some (hand_off).
    const workerRead = (p: MessagePart): boolean =>
      p.type === 'tool' && p.state === 'done' && isWorkerCall(p) && !!p.subagent?.outside
    // A chat this one started and waited on, whose last message pockagent passes on (carry-on.ts),
    // brought outside text in if its reply did: the reply it wakes has read it, as after read_chat.
    const passedOn = (m: Message): boolean => !!m.attachments?.some((a) => a.chat?.outside)
    const asked = branch.findLast((m) => m.role === 'user')
    const passedOut = !!asked && passedOn(asked)
    const readOutside = !!resuming?.parts.some(broughtOutside) || passedOut || !!worker?.readOutside
    // Earlier replies' outside text is sent again, and a page you attached is outside text too: the
    // remember tool asks after either, since memory goes into every chat (Review 4).
    // A worker's brief was written with its parent's chat in view, so it counts that chat's too.
    const outsideEarlier =
      !!worker?.outsideEarlier ||
      branch.some(
        (m) =>
          m.id !== resuming?.id &&
          (m.parts.some(broughtOutside) || !!m.attachments?.some((a) => a.kind === 'page') || passedOn(m)),
      )
    // What a harness's own call that never asks (ours, 'no-ask') still asks after.
    const earlierOutside = readOutside || outsideEarlier
    // A worker searches only if its parent's reply could.
    const search = worker && !worker.search ? null : this.searchFor(chat, model)
    // Asked between steps once the reply reaches its step limit (9.5): a card in the reply, and the
    // chat says it needs you, until you answer or stop it.
    const askToKeepGoing = (steps: number): Promise<boolean> =>
      new Promise((resolve) => {
        const index = parts.parts.length
        const ask = (state: StepLimitPart['state']): void =>
          void this.deps.emit({
            type: 'message-delta',
            chatId,
            messageId: live.messageId,
            seq: ++live.seq,
            update:
              index < parts.parts.length
                ? parts.replace(index, { type: 'step-limit', steps, state })
                : parts.add({ type: 'step-limit', steps, state }),
          })
        const answer = (yes: boolean): void => {
          run.keepGoing = undefined
          signal.removeEventListener('abort', stopped)
          ask(yes ? 'kept-going' : 'stopped')
          this.deps.statuses.set(chatId, { type: 'replying' })
          resolve(yes)
        }
        const stopped = (): void => answer(false)
        run.keepGoing = answer
        signal.addEventListener('abort', stopped, { once: true })
        ask('asking')
        this.deps.statuses.set(chatId, { type: 'replying', needsYou: true })
        // Away from it (a background task, say), you're told it's waiting (9.14).
        if (!this.deps.statuses.isSeen(chatId)) this.deps.onStepLimit?.(chatId, steps)
      })
    // A worker's card would be in a chat nobody looks at: it ends with what it has (WorkerEnd.hitLimit).
    const workerLimit = async (): Promise<boolean> => {
      if (worker) worker.hitLimit = true
      return false
    }
    const takeSteers = (): string | null => run.steers.splice(0).join('\n\n') || null
    const { work, snapshot } = working
      ? await this.workFor(
          chat,
          branch,
          parentId,
          live,
          onEvent,
          !!(continuing || resuming),
          earlierOutside,
          !!run.asksFirst,
          run.editsOnly,
          passedOut,
          worker,
        )
      : { work: null, snapshot: null }
    // What you send while it works goes into its running task, and shows where it went in.
    if (work) {
      work.steers = {
        take: takeSteers,
        subscribe: (wake) => {
          run.wakeHarness = wake
          return () => void (run.wakeHarness === wake && delete run.wakeHarness)
        },
        delivered: (text) => onEvent({ type: 'steer', text }),
        giveBack: (text) => void run.steers.unshift(text),
      }
      // Its subagents: how each is getting on, shown on its hand-off, and Stop for one.
      work.onSubagent = (toolCallId, change) => onEvent({ type: 'subagent', toolCallId, change })
      work.onStopper = (stop) => {
        run.stoppers.add(stop)
        return () => void run.stoppers.delete(stop)
      }
    }
    // A harness's plain chat with its own search and page reading (12.22), asking per site on the card.
    // And the tools for your chats, in a folder or not.
    // A worker's: only what its parent's reply had (never wider), and none that act on your chats.
    const chatTools = this.harnessChatTools(chat, model, run).filter(
      (t) => !worker || (worker.tools.has(t.name) && forWorkers(t.name)),
    )
    const reply = { chatId: chat.id, messageId: message.id }
    // hand_off for Claude Code or Codex at work: its workers run in the background, and the reply
    // stays open for their answers, which come in as its next turn (below). They stop with the
    // reply, or once it ends however it ends.
    const inboxStop = new AbortController()
    // Once the reply is saved, a worker ending late changes nothing of it.
    let inboxDone = false
    const inbox =
      work && !worker && this.handsOff(chat, model, 0, run)
        ? new HandOffInbox(
            inboxStop.signal,
            (toolCallId, said) =>
              // The row keeps what its worker came to, for a reply that doesn't carry on the session.
              inboxDone ||
              onEvent({
                type: 'tool-state',
                toolCallId,
                state: this.toolPart(live, toolCallId)?.state ?? 'done',
                output: said,
              }),
          )
        : null
    if (inbox && work) {
      signal.addEventListener('abort', () => inboxStop.abort(), { once: true })
      chatTools.push(
        this.handOffFor(
          chat,
          run,
          live,
          () => chatTools,
          // Claude Code and Codex at work search the web with their own tools: so may its workers.
          () => true,
          () => outsideEarlier,
          message.parts.filter((p) => p.type === 'tool' && isWorkerCall(p)).length,
          {
            inbox,
            readOutside: () => readOutside || outsideEarlier || this.harnessRead(live),
            parentMode: async () => (work.now ? await work.now() : { mode: work.mode, edits: work.edits }),
          },
        ),
      )
    }
    if (work && chatTools.length > 0) Object.assign(work, { tools: chatTools, reply })
    // The session its turns run in and what it's spent, to carry on in its next turn (hand_off).
    let session = work?.sessionId ?? null
    let preface = work?.preface
    let spent = work?.spentBefore
    if (work && inbox) {
      const onSession = work.onSession.bind(work)
      const onSpent = work.onSpent?.bind(work)
      work.onSession = (id, started) => {
        if (!work.sessionId) preface = started
        session = id
        onSession(id, started)
      }
      work.onSpent = (total) => {
        spent = total
        onSpent?.(total)
      }
    }
    // A worker searches and reads pages only if its parent's reply could.
    const plainWeb = working || (worker && !worker.search) ? null : this.harnessWeb(chat, model)
    const web: HarnessWeb | null =
      plainWeb || (!working && chatTools.length > 0)
        ? {
            search: plainWeb?.search ?? false,
            fetch: plainWeb?.fetch ?? false,
            // With no project, the chat's mode: Full access lets its pages go without the card.
            full: this.plainFull(chat),
            now: async () =>
              this.plainFull({ ...((await this.deps.store.getChat(chat.id)) ?? chat), model: chat.model }),
            ...(chatTools.length > 0 && { tools: chatTools, reply }),
            // A worker's cards are its parent's, as at work (hand_off).
            approve: this.harnessApprover(
              chat,
              live,
              onEvent,
              '',
              earlierOutside,
              passedOut || !!worker?.readOutside,
              worker,
            ),
          }
        : null
    // Tools' results can fill the model's room partway through the reply: before each later step
    // (makeRoom, in the agent loop), the chat's older messages are summarised then, or the oldest
    // left out. `chatPart` is what the
    // loop's conversation starts with from the chat; the rest is this reply's own steps.
    let chatPart = context
    let summarise = mayCompact
    // One toast a reply for leaving messages out, though later steps may leave out more.
    let dropped = false
    const limits = (await this.infoOf(model))?.limits
    const counts = this.deps.providers.counting(model.providerId).chatSize
    // The tools' definitions go with every step, and an estimate leaves them out.
    const definitions = estimateToolTokens(tools)
    const makeRoom =
      limits &&
      (async (now: ModelContext, counted: CountedInput | null): Promise<ModelContext | null> => {
        const tokens = counts ? sizeBetweenSteps(now, counted, definitions) : estimateTokens(now) + definitions
        if (!shouldCompact(tokens, limits)) return null
        const steps = now.messages.slice(chatPart.messages.length)
        const made = await this.fitRequest(chat, run, continuing, {
          context: chatPart,
          steps,
          tokens,
          limits,
          summarise,
          quiet: dropped,
          fixed: definitions,
        })
        // Once is enough: what's older than your message is summarised by then, or can't be.
        summarise = false
        if (!made) return null
        dropped ||= made.dropped > 0
        chatPart = made.context
        return { instructions: shaped(chatPart).instructions, messages: [...chatPart.messages, ...steps] }
      })
    const how = {
      ...(work && { work }),
      ...(makeRoom && { makeRoom }),
      ...(web && { web }),
      // A background task gets more steps before it asks (9.14), and stops past your limit (14.4), as
      // does a worker, which runs while nobody watches it.
      ...((run.task || worker) && { maxSteps: TASK_STEPS }),
      ...((run.task || worker) && this.deps.spending && { beforeStep: this.pastLimitStops(model) }),
      ...(worker && { approve: worker.approve }),
      model,
      reasoning,
      readOutside,
      outsideEarlier,
      search,
      askToKeepGoing: worker ? workerLimit : askToKeepGoing,
      takeSteers,
      tools,
      ...(!worker && { askSignIn }),
      ...(asking && held ? { output: asking } : {}),
    }
    let sent = shaped(context)
    let attempt = await this.attempt(chatId, how, label, sent, run, onEvent)
    // The estimate ran low and the provider refused the chat as too long. Summarise and try once
    // more, as long as nothing has streamed yet.
    if (
      mayCompact &&
      !attempt.ok &&
      attempt.kind === 'too-long' &&
      !signal.aborted &&
      parts.parts.length === partsBefore
    ) {
      const smaller = await this.compacted(chat, run, continuing).catch(() => null)
      // The harness's own session was what was too long: a new one starts from the chat, which it
      // reads whole, so that's made to fit as any request is.
      const stale = !!work?.sessionId
      if (work && stale) {
        work.sessionId = null
        delete work.spentBefore
      }
      const retry = stale ? await this.fitContext(chat, model, run, continuing, false) : smaller
      if (retry && !signal.aborted) {
        chatPart = retry
        sent = shaped(retry)
        attempt = await this.attempt(chatId, how, label, sent, run, onEvent)
      }
    }
    // The session it was carrying on is gone (Claude Code deletes them after 30 days): a new one
    // starts from the chat in this same send, rather than failing it and leaving the next to.
    if (work && !attempt.ok && attempt.sessionGone && !signal.aborted && parts.parts.length === partsBefore) {
      work.sessionId = null
      delete work.spentBefore
      const retry = await this.fitContext(chat, model, run, continuing, false)
      if (retry && !signal.aborted) {
        chatPart = retry
        sent = shaped(retry)
        attempt = await this.attempt(chatId, how, label, sent, run, onEvent)
      }
    }

    // Its workers in the background (hand_off): the reply stays open while any runs, and their
    // answers come in as its next turn, carrying its session on. What you send meanwhile goes in
    // with them, or starts the turn itself. No turn starts while the Mac sleeps.
    if (inbox && work) {
      this.inboxes.add(inbox)
      let usage = attempt.ok ? attempt.usage : null
      try {
        while (attempt.ok && !signal.aborted && (inbox.pending > 0 || inbox.hasAnswers)) {
          const ready = (): boolean => !this.asleep && (inbox.hasAnswers || run.steers.length > 0)
          if (!ready()) {
            run.holding = true
            const tasks = inbox.waitingOn
            onEvent({
              type: 'waiting',
              on: tasks.length === 1 ? waitingOn([{ description: tasks[0]! }]) : `${tasks.length} workers`,
            })
            const wake = (): void => inbox.poke()
            run.wakeHarness = wake
            while (!signal.aborted && !ready()) await inbox.next(signal)
            // Workers ending together come as one turn: still held meanwhile, so sleep leaves it.
            if (!signal.aborted && inbox.pending > 0 && !run.steers.length) await pause(HELD_SETTLE_MS, signal)
            if (run.wakeHarness === wake) delete run.wakeHarness
            run.holding = false
            if (signal.aborted) break
            // The Mac fell asleep in the pause: held again till it wakes.
            if (!ready()) continue
          }
          onEvent({ type: 'waiting', on: null })
          const steer = takeSteers()
          if (steer) onEvent({ type: 'steer', text: steer })
          const said = [inbox.take(), steer].filter(Boolean).join('\n\n')
          if (!said) continue
          // Its next turn carries on the session the last one ran in, with only this message, and
          // counts only what it spends itself.
          work.sessionId = session
          if (preface) work.preface = preface
          else delete work.preface
          if (spent !== undefined) work.spentBefore = spent
          delete work.note
          live.stepsBefore = lastStep(parts.parts)
          attempt = await this.attempt(
            chatId,
            how,
            label,
            { instructions: sent.instructions, messages: [...sent.messages, { role: 'user', content: said }] },
            run,
            onEvent,
          )
          if (attempt.ok) usage = usage ? sumUsage(usage, attempt.usage) : attempt.usage
        }
      } finally {
        this.inboxes.delete(inbox)
        run.holding = false
        // However the reply ended, no worker of it runs on, and each says how it ended on its row
        // (a moment at most) before the reply is saved.
        inboxStop.abort()
        await inbox.ended(WORKER_STOP_WAIT + 500)
        inboxDone = true
        // What they came to that the session never heard (the reply stopped, say): the next message
        // that carries the session on tells it, as a new session reads it from the rows.
        const unheard = inbox.take(true)
        if (unheard) {
          const now = await this.deps.store.getChat(chatId).catch(() => null)
          if (now?.harnessSession)
            await this.deps.store
              .updateChat(chatId, { harnessSession: { ...now.harnessSession, unheard } })
              .catch(() => {})
        }
      }
      if (attempt.ok && usage) attempt = { ...attempt, usage }
    }

    // What Claude Code changed in the folder (9.16), finished or not: a row at the end, with Undo.
    if (snapshot) await this.addChanges(chatId, live, snapshot)

    if (continuing && !attempt.ok && !signal.aborted) {
      // Its usual sentence says to retry, but here Continue is what tries again.
      const said =
        attempt.kind === 'dropped' ? 'The connection dropped. Press Continue to get the rest.' : attempt.message
      emit({ type: 'toast', kind: 'error', message: `Couldn’t continue the reply. ${said}` })
    }
    // A run that stopped or failed keeps what its finished calls used, plus an estimate of the one
    // that broke off after words arrived: the provider charged for it but never counted it. Tool
    // definitions aren't in `sent`, so they're added (9.4), as the usage log's guess does.
    const { finished, written } = live
    const partial = written ? estimateUsage(estimateTokens(sent) + definitions, written) : null
    const brokeOff = finished && partial ? sumUsage(finished, partial) : (finished ?? partial)
    const ended = this.ending(attempt, signal.aborted, model, brokeOff, continuing, resuming?.usage)
    // Stopped for the Mac's sleep (12.26), to carry on when it wakes.
    const ending: Ending = ended.status === 'stopped' && run.slept ? { ...ended, finishReason: 'slept' } : ended
    // A Continue that added nothing keeps the price the reply was written at.
    const added = ending.usage !== (continuing ?? resuming)?.usage
    const usage = ending.usage && added ? withPrice(ending.usage, await this.priceOf(model)) : ending.usage
    const thinking = reasoning === 'provider-default' ? null : { asked: chat.reasoning, sent: live.sent }
    // A reply that ended while thinking (stopped, failed) still says how long it thought.
    parts.endThought()
    // The model said this needed files changed, which it can't do here (9.17): its marker becomes a note.
    const marked = takeMarker(parts.parts)
    const flagged = marked.found
      ? [...marked.parts.filter((p) => p.type !== 'needs-harness'), { type: 'needs-harness' as const }]
      : marked.parts
    // Or that the chat wants a project it isn't linked to (shared/link-project.ts): a note offering
    // to link it. The reply after linking asks before changes if outside text came before the marker,
    // in the chat or in this reply's own searches and pages, which could have asked for it (review).
    const linking = run.offersLink ? takeLinkMarker(flagged) : { parts: flagged, name: null }
    const asks = outsideEarlier || readOutside || parts.parts.some(broughtOutside)
    const kept = linking.name
      ? [...linking.parts, { type: 'link-project' as const, name: linking.name, asks }]
      : linking.parts
    // A finished structured reply is checked against its shape, without the marker; one that
    // stopped or failed isn't.
    const shape =
      format && ending.status === 'complete' ? { format: checked(format, messageText({ parts: kept })) } : {}
    message = await store.updateMessage(message.id, {
      parts: partsToSave(kept),
      ...ending,
      usage,
      reasoning: thinking,
      ...shape,
    })
    emit({ type: 'message-updated', message })
    // Calls the reply left unfinished (stopped, or it failed first) go in the log as stopped.
    for (const part of parts.parts) if (part.type === 'tool') this.logTool(live, part, 'stopped')
    return { chat, message, status: ending.status, question: question ? messageText(question) : '' }
  }

  /** Ends a reply's run: sets the chat's status, tells you if you weren't looking, names a new chat. */
  private async finish(chatId: string, ended: Ended | null, run?: Run, carriesOn = false): Promise<void> {
    this.runs.delete(chatId)
    this.tools.delete(chatId)
    if (run?.task) this.deps.onTasksChanged?.()
    // What you sent between steps that the model never read: sent now after a finished reply, or
    // back in the composer after a stopped or failed one, as a queued message is (9.5). After a
    // switch (15.11) they went in pockagent's message carrying on.
    if (run?.steers.length && !carriesOn) {
      this.deps.emit({
        type: 'steer-returned',
        chatId,
        text: run.steers.join('\n\n'),
        send: ended?.status === 'complete' && !run.controller.signal.aborted,
      })
    }
    if (!ended) return this.deps.statuses.set(chatId, null)
    const { chat, message, status, question } = ended
    if (this.deps.statuses.finished(chatId, status)) {
      const latest = await this.deps.store.getChat(chatId).catch(() => null)
      if (latest) this.deps.onUnseenReply(latest, message)
    }
    if (status === 'complete' && chat.titleSource === 'pending' && !run?.editsOnly) {
      void this.deps.titler.write(chat, question, messageText(message))
    }
  }

  /** One go at the agent loop. Never throws: a failure comes back as its kind and sentence. */
  private async attempt(
    chatId: string,
    {
      model,
      reasoning,
      output,
      readOutside,
      outsideEarlier,
      search,
      askToKeepGoing,
      takeSteers,
      tools,
      askSignIn,
      work,
      web,
      maxSteps,
      makeRoom,
      beforeStep,
      approve,
    }: {
      model: ModelRef
      /** Whom its calls ask: a worker's asks its parent (hand_off). */
      approve?: Approver
      /** Before each later step: a background task stops once it's past your spending limit (14.4). */
      beforeStep?: () => Promise<void>
      tools: Tool[]
      /** Makes room between steps when tools' results nearly fill the model (compaction). */
      makeRoom?: (context: ModelContext, counted: CountedInput | null) => Promise<ModelContext | null>
      /** Steps before it asks whether to go on: a background task's 50 (9.14). */
      maxSteps?: number
      /** Claude Code working in the chat's folder (9.12). */
      work?: HarnessWork
      /** A harness's plain chat with its web search (12.22). */
      web?: HarnessWeb
      askSignIn?: (server: { id: string; name: string }) => Promise<boolean>
      reasoning: ReasoningLevel
      output?: ReplyFormat
      readOutside?: boolean
      outsideEarlier?: boolean
      search?: ReturnType<ProviderRegistry['webSearch']>
      askToKeepGoing?: (steps: number) => Promise<boolean>
      takeSteers?: () => string | null
    },
    label: RequestLabel,
    context: ModelContext,
    run: Run,
    onEvent: (event: AgentEvent) => void,
  ): Promise<Attempt> {
    const silence = this.deps.providers.silence?.(model.providerId)
    try {
      const made = await (work || web
        ? this.deps.providers.languageModel(model, label, work, web)
        : this.deps.providers.languageModel(model, label))
      const result = await runAgent(
        {
          chatId,
          ...(label.messageId && { messageId: label.messageId }),
          // Each call kept as the request in flight, for a side question (/btw) mid-reply.
          model: this.deps.requestsInFlight ? this.deps.requestsInFlight.wrap(made, chatId, model) : made,
          ...context,
          tools,
          approve: approve ?? this.deps.approve,
          signal: run.controller.signal,
          reasoning,
          ...(output ? { output } : {}),
          ...(readOutside ? { readOutside } : {}),
          ...(outsideEarlier ? { outsideEarlier } : {}),
          // The provider's own web search (9.4), which it runs itself.
          ...(search ? { providerTools: search.tools } : {}),
          ...(search?.searchQueries ? { searchQueries: search.searchQueries } : {}),
          ...(search?.searchSuggestions ? { searchSuggestions: search.searchSuggestions } : {}),
          ...(search?.searchesCharged ? { searchesCharged: search.searchesCharged } : {}),
          ...(askToKeepGoing ? { askToKeepGoing } : {}),
          ...(makeRoom ? { makeRoom } : {}),
          ...(beforeStep ? { beforeStep } : {}),
          ...(maxSteps ? { maxSteps } : {}),
          ...(takeSteers ? { takeSteers } : {}),
          ...(askSignIn ? { signIn: askSignIn } : {}),
          // A reply whose connection goes quiet is given up on, as a dropped one (stream-watchdog.ts).
          ...(silence ? { silence } : {}),
        },
        onEvent,
      )
      return { ok: true, usage: result.usage, finishReason: result.finishReason }
    } catch (error) {
      // A session it couldn't carry on (gone, or broken by this run) isn't tried again: the next
      // send starts a new one from the chat. One you stopped is fine, and carries on.
      if (work?.sessionId && !run.controller.signal.aborted) {
        await this.deps.store.updateChat(chatId, { harnessSession: null }).catch(() => {})
      }
      const failed = classifyError(error)
      // Which model and why, never the chat (14.5). A reply you stopped didn't fail.
      if (!run.controller.signal.aborted) {
        log.warn(
          `A reply failed on ${providerKind(model.providerId)}/${model.modelId} (${failed.kind}): ${errorSummary(error)}`,
        )
      }
      // The harness deleted the session it was told to carry on (Claude Code's, after 30 days).
      const gone = !!work?.sessionId && !run.controller.signal.aborted && sessionGone(error)
      return { ok: false, ...failed, ...(gone && { sessionGone: true }) }
    } finally {
      // Nothing is in flight now: a side question builds its request from the chat as it is.
      this.deps.requestsInFlight?.forget(chatId, model)
    }
  }

  /**
   * A side question (/btw) about `chat`, answered by its model with the whole chat in view, and
   * nothing added to the chat. Mid-reply, the request in flight goes again with the question after
   * it; otherwise the request the chat's next reply would send, made from the chat as it is (a
   * branch, a model or a summary since included). Either way the chat's tools and thinking are the
   * same, so it starts as the chat's requests do and reads that from the cache. Claude Code or
   * Codex carrying on a session in the chat's folder answers in a throwaway fork of it
   * (`asideWork`), from the system prompt and the question. `onText` hears the answer so far.
   */
  async askAside(
    chat: Chat,
    question: string,
    signal: AbortSignal,
    onText: (text: string) => void,
  ): Promise<SideAnswer> {
    const label: RequestLabel = { kind: 'btw', chatId: chat.id }
    const reasoning = levelToSend(chat.reasoning, await this.infoOf(chat.model))
    const messages = await this.deps.store.listMessages(chat.id)
    const work = this.asideWork(chat, messages)
    const model = await (work
      ? this.deps.providers.languageModel(chat.model, label, work)
      : this.deps.providers.languageModel(chat.model, label))
    const inFlight = this.isRunning(chat.id) ? this.deps.requestsInFlight?.get(chat.id, chat.model) : null
    // With the link-project line where the next reply's system prompt has it (contextFor), or the
    // cache misses from the system prompt on. The marker it may end with is taken out.
    const shaped = !!messages.findLast((m) => m.role === 'user')?.format
    const call =
      inFlight ??
      (await callFor(
        model,
        await this.contextOf(chat, messages, !shaped),
        toSdkTools(this.toolsFor(chat.model, chat), this.searchFor(chat, chat.model)?.tools),
        reasoning,
      ))
    const answer = await askAside(model, call, question, signal, (text) => onText(withoutLinkMarker(text).text))
    return { ...answer, text: withoutLinkMarker(answer.text).text }
  }

  /**
   * How Claude Code or Codex answers a side question in the chat's folder: in a fork of the session
   * it carries on, thrown away after (`aside`), reading only, with nothing asked, trusted as its
   * replies are. Null where it carries on no session there, or one that missed a reply since
   * (another model's), and while a reply runs: a session mid-turn may end on a call with no result
   * yet, which a fork might refuse. Then the chat's request goes, as for any model.
   */
  private asideWork(chat: Chat, messages: Message[]): HarnessWork | null {
    const saved = chat.harnessSession
    if (!this.worksIn(chat, chat.model) || !saved || saved.provider !== chat.model.providerId) return null
    if (this.isRunning(chat.id)) return null
    const through = messages.findIndex((m) => m.id === saved.through)
    if (through === -1 || messages.slice(through + 1).some((m) => m.role !== 'user')) return null
    const tree = chat.worktree && chat.worktree !== 'new' && chat.worktree.path === saved.folder ? chat.worktree : null
    return {
      folder: saved.folder,
      sessionId: saved.id,
      ...(saved.preface && { preface: saved.preface }),
      aside: true,
      // Trusted as the folder it came from, unless it's a fork's code (15.11), as in `workFor`.
      ...(tree && {
        ...(!tree.foreign && { trustFrom: chat.folder! }),
        ...(tree.foreign && { worktreeForeign: true }),
        worktreeBranch: tree.branch,
      }),
      editsOnly: { files: [] },
      onSession: () => {},
      approve: async () => ({ allow: false, reason: 'A side question only reads.' }),
    }
  }

  /** Throws when a call on `model` is past your spending limit (14.4): a task stops there. */
  private pastLimitStops(model: ModelRef): () => Promise<void> {
    return async () => {
      const past = await this.deps.spending?.stops(model.providerId)
      if (past) throw new KnownError('other', pastLimitMessage(past, true))
    }
  }

  /** Whether Claude Code works in `chat`'s folder with its tools on (9.12), for `model`. */
  worksIn(chat: Pick<Chat, 'worksInFolder' | 'folder'>, model: ModelRef): boolean {
    return chat.worksInFolder && !!chat.folder && HARNESSES.includes(providerKind(model.providerId))
  }

  /**
   * Whether a reply after `previous` is the harness's next in its session, on its model's provider,
   * so it carries the session on (9.12), as long as it's in the same folder (workFor). Not `fresh`.
   */
  private followsSession(chat: Chat, previous: Message | undefined, fresh: boolean): boolean {
    const saved = chat.harnessSession
    return !fresh && !!saved && saved.provider === chat.model.providerId && saved.through === previous?.id
  }

  /**
   * Whether the next message you send carries on the harness's session: then it's sent only that
   * message, so the chat's size here isn't what the model reads.
   */
  carriesOnNext(chat: Chat, messages: Message[]): boolean {
    return (
      this.worksIn(chat, chat.model) &&
      this.followsSession(
        chat,
        messages.findLast((m) => m.role === 'assistant'),
        false,
      )
    )
  }

  /**
   * How Claude Code works in the chat's folder for this reply (9.12). It carries on its session when
   * this reply follows the one it last answered; otherwise (an edit, a Retry, another model's reply
   * between) it starts a new one from the chat. Each tool call it asks about gets the card ours do,
   * asking again after text from outside (9.19); what "Allow in this chat" covers for a command
   * is its program (`Bash:git`).
   */
  private async workFor(
    chat: Chat,
    branch: Message[],
    parentId: string | null | undefined,
    live: LiveReply,
    onEvent: (event: AgentEvent) => void,
    fresh: boolean,
    earlier: boolean,
    asksFirst = false,
    editsOnly?: Run['editsOnly'],
    outsideAtStart = false,
    worker?: WorkerLink,
  ): Promise<{ work: HarnessWork; snapshot: TurnSnapshot | null }> {
    // Linked from a note after outside text was read (Run.asksFirst): this reply asks before each
    // change, whatever the chat's mode, until you pick another. Plan mode already asks for more.
    const started = chat.harnessMode
    const modeNow = (now: Pick<Chat, 'harnessMode' | 'model'>): Pick<HarnessWork, 'mode' | 'edits'> => {
      // Only editing files (Run.editsOnly), its edits go, whatever mode is picked meanwhile.
      if (editsOnly) return { edits: 'allow' }
      const mode = this.modeOf(now)
      return asksFirst && now.harnessMode === started && mode.mode !== 'plan' ? { edits: 'ask' } : mode
    }
    // A worker (hand_off) also goes no wider than its parent's mode as it is now: you may pick Plan
    // there while it works.
    const parentMode = async (): Promise<Pick<HarnessWork, 'mode' | 'edits'>> => {
      if (worker?.parentMode) return worker.parentMode()
      const parent = worker && (await this.deps.store.getChat(worker.parentId))
      if (!parent) return { mode: 'full' }
      if (HARNESSES.includes(providerKind(parent.model.providerId))) return this.modeOf(parent)
      return parent.harnessMode === 'plan' ? { mode: 'plan' } : { edits: 'ask' }
    }
    // In its own worktree, when it has one (made now, on its first working reply).
    const tree = await this.worktreeOf(chat)
    const folder = tree?.path ?? chat.folder!
    // A fork's code (15.11): every reply there asks before each change, as after outside text, and
    // its worktree is marked so pockagent's git runs no hooks there (one made before the mark).
    if (tree?.foreign) {
      asksFirst = true
      await markForeign(tree.top).catch(() => {})
    }
    // Its own snapshot of the folder, so Undo doesn't rely on Claude Code (9.16). Without one (git
    // failing, say) it still works, without Undo.
    const snapshots = this.deps.snapshots
    const snapshot = snapshots ? await snapshots.take(folder, live.messageId).catch(() => null) : null
    const saved = chat.harnessSession
    const provider = chat.model.providerId
    const carriesOn =
      !!saved && saved.folder === folder && this.followsSession(chat, previousReply(branch, parentId), fresh)
    // Starting a new session from the chat, it reads its own replies saying it made those changes:
    // the note goes then too.
    const undone = saved?.folder === folder ? (saved.undone ?? []) : []
    const note = [
      undone.length &&
        `(Before this message, the user undid your changes to ${undone.join(', ')}: those files are back as they were before that turn. Read them again before relying on them.)`,
      // Its workers' answers after its last reply ended: only a session carried on needs telling.
      carriesOn && saved.unheard,
    ]
      .filter(Boolean)
      .join('\n\n')
    const work: HarnessWork = {
      folder,
      // A worktree is trusted as the folder it came from is, and it's told where it is.
      ...(tree && {
        // Not a fork's code (15.11): its own settings and hooks would run as trusted.
        ...(!tree.foreign && { trustFrom: chat.folder! }),
        ...(tree.foreign && { worktreeForeign: true }),
        worktreeBranch: tree.branch,
        // Its port and which chat it is, for its commands (15.1b), and what setting it up did.
        env: worktreeEnv(chat.id, tree),
        ...(tree.port && { worktreePort: tree.port }),
        ...(tree.setup && { worktreeSetup: tree.setup }),
      }),
      sessionId: carriesOn ? saved.id : null,
      ...(carriesOn && saved.preface && { preface: saved.preface }),
      ...(this.deps.pullRequestBase && { reviewBase: () => this.deps.pullRequestBase!(folder) }),
      ...(note && { note }),
      ...(snapshot?.kind === 'copies' &&
        snapshots && { beforeEdit: (path: string) => snapshots.beforeEdit(snapshot, path) }),
      onSession: (id, started) => {
        // What the session began with stays with it: the one it carried on, or the one it started.
        // Read from `work` as it is now: a held reply's later turn carries on the session it began.
        const preface = work.sessionId ? work.preface : started
        void this.deps.store
          .updateChat(chat.id, {
            // Carrying on, what it has cost so far stays, for the next run's share (`spentBefore`).
            harnessSession: {
              id,
              through: live.messageId,
              folder,
              provider,
              ...(work.sessionId && work.spentBefore && { spent: work.spentBefore }),
              ...(preface && { preface }),
            },
          })
          .catch(() => {})
      },
      ...(carriesOn && saved.spent && { spentBefore: saved.spent }),
      onSpent: (total) =>
        void this.deps.store
          .getChat(chat.id)
          .then((now) =>
            now?.harnessSession
              ? this.deps.store.updateChat(chat.id, { harnessSession: { ...now.harnessSession, spent: total } })
              : undefined,
          )
          .catch(() => {}),
      mcpServers: (await this.deps.harnessMcp?.(chat)) ?? {},
      // A fork's code (15.11) is someone else's words: every reply there has read outside text.
      approve: this.harnessApprover(
        chat,
        live,
        onEvent,
        folder,
        earlier,
        // A worker started after its parent's reply read outside text asks as after it (hand_off).
        !!tree?.foreign || outsideAtStart || !!worker?.readOutside,
        worker,
      ),
      // Its turn ended with commands still running in the background: the reply stays open for
      // them, and the chat says it's waiting rather than thinking (Liam: "different from running").
      onWaiting: (commands) =>
        onEvent({
          type: 'waiting',
          on: commands && waitingOn(commands),
          ...(commands?.some((c) => c.agent) && { subagent: true as const }),
        }),
      ...(editsOnly && { editsOnly }),
      ...(worker && { noSubagents: true as const }),
      ...(worker && !worker.search && { noWeb: true as const }),
      ...(worker ? narrower(modeNow(chat), await parentMode()) : modeNow(chat)),
      // A mode you pick while it works counts from its next call. By the harness writing this reply,
      // which side by side or a rerun may not be the chat's own: each has its row in Settings.
      now: async () => {
        const own = modeNow({
          ...((await this.deps.store.getChat(chat.id)) ?? chat),
          model: chat.model,
        })
        const { mode, edits } = worker ? narrower(own, await parentMode()) : own
        return { mode, edits }
      },
    }
    return { work, snapshot }
  }

  /**
   * The chat's mode; without one, Settings → Tools' row for its harness (Codex's or Claude Code's),
   * and left as Claude Code has it, its own setting.
   */
  private modeOf(chat: Pick<Chat, 'harnessMode' | 'model'>): Pick<HarnessWork, 'mode' | 'edits'> {
    const { harnessMode } = chat
    if (harnessMode === 'ask' || harnessMode === 'edits') return { edits: harnessMode === 'edits' ? 'allow' : 'ask' }
    if (harnessMode) return { mode: harnessMode }
    const { settings } = this.deps.settings
    const edits = providerKind(chat.model.providerId) === 'codex' ? settings.codexEdits : settings.harnessEdits
    if (edits === 'full') return { mode: 'full' }
    return edits === 'claude-code' ? {} : { edits }
  }

  /**
   * Whether a chat with no project is in Full access: its own mode, else Settings → Tools' row for
   * its harness. Ask, Edits and Plan all ask there, as plain chat always did. A project chat with
   * the hammer off is plain chat too, and still asks: its mode is for working in the folder.
   */
  private plainFull(chat: Pick<Chat, 'harnessMode' | 'model' | 'folder'>): boolean {
    if (chat.folder) return false
    if (chat.harnessMode) return chat.harnessMode === 'full'
    return this.modeOf({ harnessMode: null, model: chat.model }).mode === 'full'
  }

  /**
   * The chat's own worktree, making it if it's wanted and not made yet. One that can't be made (the
   * folder left git, say) fails the reply, saying why: working in the folder instead would change
   * the files you asked it to keep apart from.
   */
  private async worktreeOf(chat: Chat): Promise<ChatWorktree | null> {
    if (!chat.worktree) return null
    // Made, and still there: ensure says so without git, but there may be no Worktrees here.
    if (!this.deps.worktrees && chat.worktree !== 'new' && !chat.worktree.removedAt) return chat.worktree
    if (!this.deps.worktrees) throw new Error('This chat’s own worktree can’t be made here.')
    const store = this.deps.store
    return this.deps.worktrees
      .ensure(
        chat,
        (made) => store.updateChat(chat.id, { worktree: made }),
        preparerFor(chat, () => store.listProjects()),
      )
      .catch((error: Error) => {
        throw new Error(
          `Couldn’t make this chat’s own worktree: ${error.message.replace(/\.?$/, '.')} Turn off Its own worktree in the mode menu to work in the folder.`,
          { cause: error },
        )
      })
  }

  /**
   * Whether a harness's reply has read outside text so far: its searches (shown as the provider's,
   * 12.22), its pages and commands that read out, and a worker's answer when the worker read some
   * (hand_off).
   */
  private harnessRead(live: LiveReply): boolean {
    return live.parts.parts.some(
      (p) =>
        p.type === 'tool' &&
        p.state === 'done' &&
        (isWorkerCall(p)
          ? !!p.subagent?.outside
          : (p.harness || p.provider) && harnessReadsOutside(p.toolName, p.input)),
    )
  }

  /**
   * Asks you on its card about a call a harness wants to make (9.12), as ours do: asking again after
   * outside text came in (9.19); "Allow in this chat" covering a command's program, or a page's site
   * (12.22). Working in a folder, or in plain chat with the web (no folder). `earlier`: outside text
   * in the chat's earlier replies, or before a Retry, which one that never asks ('no-ask': ours,
   * like start_chat) asks after too, as the agent loop has it for any model. `foreign`: working in a
   * fork's code (15.11), whose files are someone else's words, so the whole reply counts as having
   * read outside text, from its first call (end-of-phase review of Phase 15); and a reply woken with
   * a started chat's last message that brought outside text in (carry-on.ts), likewise.
   */
  private harnessApprover(
    chat: Chat,
    live: LiveReply,
    onEvent: (event: AgentEvent) => void,
    folder: string,
    earlier = false,
    foreign = false,
    worker?: WorkerLink,
  ): HarnessWork['approve'] {
    // A worker's cards are its parent's (hand_off), and so are the mode changes that answer them.
    const asks = worker?.approve ?? this.deps.approve ?? refuseAll
    const watchOn = worker?.parentId ?? chat.id
    const readOutside = (): boolean => foreign || this.harnessRead(live)
    return async ({ toolCallId, toolName, input, ...said }, signal) => {
      // A call it asks about before its row arrived (still on its way, or a subagent's): the row
      // goes in first, and the row arriving later only fills it in. The harness may say what the
      // call does and what allowing it covers (Codex does); else Claude Code's names are read.
      const row = this.toolPart(live, toolCallId)
      if (!row) {
        const summary = said.summary ?? describeClaudeTool(toolName, input, folder)
        onEvent({ type: 'tool-call', toolCallId, toolName, input, state: 'running', harness: true, step: 1, summary })
      } else if (said.asksEachTime && said.summary && said.summary !== row.summary) {
        // One of ours that asks every time says on its card what it would do (start_chat's mode).
        onEvent({ type: 'tool-state', toolCallId, state: row.state, summary: said.summary })
      } else if (toolName === 'ExitPlanMode' && hasPlan(input) && !hasPlan(row.input)) {
        // Claude Code's call carries no plan since 2.1.352: it reads the plan file and hands the
        // plan over with the question, so the row (and the plan's card) gets it from here.
        onEvent({ type: 'tool-state', toolCallId, state: row.state, input })
      }
      // An edit the harness lets go (Edits in Settings → Tools): no card, but the log says why. Once
      // the reply has read outside text, which could have asked for it, it asks again (9.19).
      // Full access lets everything go, outside text or not: that's what it says.
      const outside = readOutside() || !!said.outsideRead || (said.allowed === 'no-ask' && earlier)
      // A command that reads a secret you gave asks, whatever the mode (request_secret), as one of
      // ours that asks every time does (Tool.asksFor).
      const always = !!said.readsSecret || !!said.asksEachTime
      if (!always && (said.allowed === 'full' || (said.allowed && !outside))) {
        onEvent({ type: 'tool-state', toolCallId, state: 'running', allowedBy: said.allowed })
        return { allow: true }
      }
      const scope = said.scope ?? claudeToolScope(toolName, input)
      // Stopped on its way here: no card.
      if (signal.aborted) return { allow: false }
      // While it waits on its card, picking a mode that lets it go answers for you.
      const asking = new AbortController()
      const stopAsking = (): void => asking.abort()
      signal.addEventListener('abort', stopAsking, { once: true })
      const watching = this.modeWatchers.get(watchOn) ?? { calls: new Set<() => void>() }
      this.modeWatchers.set(watchOn, watching)
      const watchers = watching.calls
      let recheck: (() => void) | undefined
      const modeLets = new Promise<{ allow: true; by: 'edits' | 'full'; answers?: undefined }>((resolve) => {
        const { lets } = said
        if (!lets || always) return
        recheck = () =>
          void lets()
            .then((by) => {
              if (by === 'full' || (by && !readOutside())) resolve({ allow: true, by })
            })
            .catch(() => {})
        watchers.add(recheck)
        // Once now too: the mode may have changed since the harness asked it.
        recheck()
      })
      const answer: ApprovalAnswer | Awaited<typeof modeLets> = await Promise.race([
        asks(
          {
            chatId: chat.id,
            toolCallId,
            toolName,
            input,
            ...(outside && { afterOutside: true }),
            ...(scope && { scope }),
            ...(always && { always: true }),
          },
          asking.signal,
          (again) =>
            onEvent({
              type: 'tool-state',
              toolCallId,
              state: 'awaiting-approval',
              ...((again || !!said.allowed) && !always && { askedAgain: true }),
              ...(said.readsSecret && { readsSecret: true as const }),
              ...(said.asksEachTime && { asksEachTime: true as const }),
              ...(scope && { scope }),
            }),
        ),
        modeLets,
      ]).finally(() => {
        // Takes its card away, if the mode answered it.
        asking.abort()
        signal.removeEventListener('abort', stopAsking)
        if (recheck) watchers.delete(recheck)
        if (watchers.size === 0) this.modeWatchers.delete(watchOn)
      })
      if (signal.aborted) return { allow: false }
      if (!answer.allow) {
        onEvent({ type: 'tool-state', toolCallId, state: 'denied', ...(answer.reason && { reason: answer.reason }) })
        return answer
      }
      onEvent({ type: 'tool-state', toolCallId, state: 'running', allowedBy: answer.by })
      // Its plan agreed, it works as the chat's default from here, the next message too.
      // Not when you picked another mode while it planned.
      if (toolName === 'ExitPlanMode' && chat.harnessMode === 'plan') {
        void this.deps.store
          .getChat(chat.id)
          .then((now) =>
            now?.harnessMode === 'plan' ? this.deps.store.updateChat(chat.id, { harnessMode: null }) : undefined,
          )
          .catch(() => {})
      }
      // Codex's question has no item of its own to finish it: your answers are its result, a
      // secret one kept as dots.
      if (answer.answers && toolName === 'request_user_input') {
        onEvent({ type: 'tool-state', toolCallId, state: 'done', output: answersKept(toolName, input, answer.answers) })
      }
      return { allow: true, ...(answer.answers && { answers: answer.answers }) }
    }
  }

  /** Adds what Claude Code changed in this reply, from its snapshots, as a row at the end (9.16). */
  private async addChanges(chatId: string, live: LiveReply, before: TurnSnapshot): Promise<void> {
    const done = await this.deps.snapshots?.finish(before, live.messageId).catch(() => null)
    if (!done || done.files.length === 0) return
    void this.deps.emit({
      type: 'message-delta',
      chatId,
      messageId: live.messageId,
      seq: ++live.seq,
      update: live.parts.add({
        type: 'changes',
        snapshot: done.snapshot,
        files: done.files,
        ...(done.snapshot.kind === 'copies' && { partial: true as const }),
      }),
    })
  }

  /**
   * What to save about how the reply ended. A Continue that stops or fails never makes the reply
   * worse: it keeps the text it had, plus any that arrived, and stays cut off so you can continue
   * again. `brokeOff` is what a run that stopped or failed used: its finished model calls, and an
   * estimate of the one that broke off.
   */
  private ending(
    attempt: Attempt,
    stopped: boolean,
    model: ModelRef,
    brokeOff: TokenUsage | null,
    continuing?: Message,
    /** What a failed reply picked up after (9.2) had used already: its calls were paid for too. */
    resumed?: TokenUsage | null,
  ): Ending {
    const none = { error: null, errorAction: null }
    const before = continuing ? continuing.usage : resumed
    const plus = (usage: TokenUsage | null): TokenUsage | null =>
      before && usage ? continued(before, usage) : (before ?? usage)
    if (continuing && (stopped || !attempt.ok)) {
      return { status: 'complete', finishReason: 'length', ...none, usage: plus(brokeOff) }
    }
    if (stopped) return { status: 'stopped', finishReason: null, ...none, usage: plus(brokeOff) }
    if (!attempt.ok) {
      const action = errorAction(attempt.kind, this.deps.providers.billingUrl(model.providerId), model.providerId)
      return { status: 'error', finishReason: null, error: attempt.message, errorAction: action, usage: plus(brokeOff) }
    }
    return { status: 'complete', finishReason: attempt.finishReason, ...none, usage: plus(attempt.usage) }
  }

  /** Turns the agent loop's events into part updates for the UI, and waits to retry into the chat's status. */
  private streamTo(chatId: string, reply: LiveReply, stepsBefore = 0): (event: AgentEvent) => void {
    const { emit, statuses } = this.deps
    // The reply's steps before this turn's: a later turn of a held reply (hand_off) goes after them.
    const before = (): number => reply.stepsBefore ?? stepsBefore
    const { messageId, parts } = reply
    const send = (update: PartUpdate | null): void => {
      if (update) emit({ type: 'message-delta', chatId, messageId, seq: ++reply.seq, update })
    }
    let retrying = false
    const running = this.tools.get(chatId) ?? new Map<string, Activity>()
    this.tools.set(chatId, running)
    // What this reply last said it was doing: every word would say "Writing…" again otherwise.
    let said = ''
    const doing = (activity: Activity): void => {
      const key = JSON.stringify(activity)
      if (key === said) return
      said = key
      statuses.doing(chatId, activity)
    }
    const thinkingOrTool = (): Activity => [...running.values()].at(-1) ?? { type: 'thinking' }
    // Waiting on commands it left running in the background. What the stream still brings from the
    // turn before (it comes after the harness says it waits) doesn't say otherwise.
    let waiting = false
    const show = (activity: Activity): void => {
      if (!waiting) doing(activity)
    }
    // What's known of each subagent, by its hand-off: a change can come before the hand-off's row,
    // since it doesn't pass through the AI SDK's stream as the row does, so it waits for it.
    const subagents = new Map<string, SubagentRun>()
    return (event) => {
      if (event.type === 'subagent') {
        const subagent = { ...subagents.get(event.toolCallId), ...event.change }
        subagents.set(event.toolCallId, subagent)
        if (this.toolPart(reply, event.toolCallId)) send(parts.updateTool(event.toolCallId, { subagent }))
        return
      }
      if (event.type === 'sent') {
        reply.sent = event.reasoning
        return
      }
      if (event.type === 'step-usage') {
        reply.finished = reply.finished ? sumUsage(reply.finished, event.usage) : event.usage
        reply.written = ''
        return
      }
      // Its turn ended with commands still running in the background, or a turn started again.
      // Through `doing`, so what it does next says so even if it said the same before the wait.
      if (event.type === 'waiting') {
        waiting = !!event.on
        const { on, subagent } = event
        doing(on ? { type: 'waiting', on, messageId, ...(subagent && { subagent }) } : thinkingOrTool())
        return
      }
      if (event.type === 'retrying') {
        retrying = true
        const retry = { reason: event.reason, attempt: event.attempt, at: Date.now() + event.delay }
        statuses.set(chatId, { type: 'replying', retry })
        return
      }
      if (retrying) {
        // Something arrived, so the wait is over.
        retrying = false
        statuses.set(chatId, { type: 'replying' })
      }
      if (event.type === 'reasoning') show({ type: 'thinking' })
      else if (event.type === 'text') show({ type: 'writing' })
      else if (event.type === 'tool-call') {
        const { toolName: name, summary, provider } = event
        const tool: Activity = { type: 'tool', name, ...(summary && { summary }), ...(provider && { provider }) }
        // One that's over already (a search the provider ran, input that didn't fit) isn't running.
        if (event.state !== 'done' && event.state !== 'error') running.set(event.toolCallId, tool)
        show(thinkingOrTool())
      } else if (
        event.type === 'tool-state' &&
        (event.state === 'done' || event.state === 'error' || event.state === 'denied') &&
        running.delete(event.toolCallId)
      ) {
        show(thinkingOrTool())
      }
      // Anything else arriving ends a thought, which says how long it took (12.13).
      if (event.type !== 'reasoning') send(parts.endThought())
      if (event.type === 'text' || event.type === 'reasoning') {
        reply.written += event.text
        send(parts.append(event.type, event.text, event.step === undefined ? undefined : event.step + before()))
      } else if (event.type === 'tool-call' && event.harness && this.toolPart(reply, event.toolCallId)) {
        // Claude Code asked about it before its row came (9.12): the row is there, and may be
        // waiting. A subagent's call says here which hand-off it ran under.
        if (event.parent) send(parts.updateTool(event.toolCallId, { parent: event.parent }))
        return
      } else if (event.type === 'tool-call') {
        const subagent = subagents.get(event.toolCallId)
        send(parts.add({ ...event, type: 'tool', step: event.step + before(), ...(subagent && { subagent }) }))
        // A harness's call that never asked ran on its own permissions (9.12): it doesn't ask.
        const allowedBy = event.provider ? 'provider' : event.harness ? 'no-ask' : null
        reply.tools.set(event.toolCallId, { startedAt: Date.now(), allowedBy })
        // One that's over already: a search the provider ran, or input that didn't fit the schema.
        if (event.state === 'done' || event.state === 'error')
          this.logTool(reply, this.toolPart(reply, event.toolCallId))
      } else if (event.type === 'source') send(parts.addSource(event.url, event.title))
      // Google's terms keep them out of chats.sqlite: they go to the window, not into the parts.
      else if (event.type === 'search-suggestions')
        emit({ type: 'search-suggestions', chatId, messageId, html: event.html })
      else if (event.type === 'steer') {
        // It shows in the reply where the model read it, and the chip above the composer goes.
        send(parts.add({ type: 'steer', text: event.text }))
        emit({ type: 'steer-taken', chatId })
      } else {
        const { toolCallId, ...change } = event
        send(parts.updateTool(toolCallId, { ...change, type: 'tool' }))
        const known = reply.tools.get(toolCallId)
        // What a running command has printed so far (a harness's, as it prints) isn't a new start,
        // nor is the input filled in later (Claude Code's plan, as it asks).
        if (event.state === 'running' && known && event.output === undefined && event.input === undefined) {
          known.startedAt = Date.now()
          if (event.allowedBy) known.allowedBy = event.allowedBy
        }
        if (event.state === 'done' || event.state === 'error' || event.state === 'denied')
          this.logTool(reply, this.toolPart(reply, toolCallId))
      }
    }
  }

  /** The model's price, with what a web search costs on top (9.4), saved with a reply's usage. */
  private async priceOf(model: ModelRef): Promise<ModelPrice | undefined> {
    const price = (await this.infoOf(model))?.price
    const search = this.deps.providers.searchPrice?.(model)
    return price && search ? { ...price, search } : price
  }

  private toolPart(reply: LiveReply, toolCallId: string): ToolPart | undefined {
    const part = reply.parts.parts.find((p) => p.type === 'tool' && p.toolCallId === toolCallId)
    return part?.type === 'tool' ? part : undefined
  }

  /**
   * Puts a finished tool call in the tool log (9.3), once: what it was given and returned (the
   * first TOOL_OUTPUT_KEPT characters), how it ended and who let it run. Without `outcome`, it's
   * the call's own state; a call the reply left unfinished goes as stopped.
   */
  private logTool(reply: LiveReply, part: ToolPart | undefined, outcome?: ToolOutcome): void {
    if (!part || reply.unlogged) return
    const known = reply.tools.get(part.toolCallId) ?? { startedAt: Date.now(), allowedBy: null }
    if (known.logged) return
    const ended: ToolOutcome =
      part.state === 'done' || part.state === 'error' || part.state === 'denied' ? part.state : (outcome ?? 'stopped')
    reply.tools.set(part.toolCallId, { ...known, logged: true })
    const output =
      part.output === undefined ? null : typeof part.output === 'string' ? part.output : JSON.stringify(part.output)
    const run: ToolRun = {
      id: randomUUID(),
      chatId: reply.chatId,
      messageId: reply.messageId,
      toolCallId: part.toolCallId,
      toolName: part.toolName,
      model: reply.toolModels?.get(part.toolCallId) ?? reply.model,
      input: part.input,
      output: output === null ? null : output.slice(0, TOOL_OUTPUT_KEPT),
      outputLength: output?.length ?? 0,
      outcome: ended,
      allowedBy: ended === 'denied' ? null : (part.allowedBy ?? known.allowedBy),
      ...(part.reason && { reason: part.reason }),
      ...(part.error && { error: part.error }),
      ...(part.summary && { summary: part.summary }),
      startedAt: known.startedAt,
      finishedAt: Date.now(),
    }
    void this.deps.store
      .addToolRun(run)
      .then(() => this.deps.emit({ type: 'tool-runs-changed', chatId: reply.chatId }))
      .catch(() => {})
  }

  /** What's known about the model now: its price, saved with the reply's usage, and whether it thinks. */
  private async infoOf(model: ModelRef): Promise<ModelInfo | undefined> {
    return (await this.deps.providers.models()).find((m) => sameModel(m, model))
  }

  /**
   * What the model is sent for this run: the saved chat, plus a request to go on when continuing,
   * and a request to keep it short for a quick answer.
   */
  private async contextFor(chat: Chat, run: Run, continuing?: Message): Promise<BuiltContext> {
    let messages = await this.deps.store.listMessages(chat.id)
    const scans = await this.readOldScans(chat, messages)
    const documents = await this.readOldDocuments(messages)
    if (scans || documents) messages = await this.deps.store.listMessages(chat.id)
    // The marker's line, but not in a quick answer, a background task or a reply with a set shape,
    // where nobody would see the note or it would break the shape.
    const shaped = !!messages.findLast((m) => m.role === 'user')?.format
    const context = await this.contextOf(chat, messages, !run.quick && !run.task && !run.worker && !shaped)
    run.offersLink = context.offersLink
    // The model sees its cut-off reply, then a request to go on that you never see.
    if (continuing) {
      context.messages.push({
        role: 'user',
        content: continuing.finishReason === 'slept' ? PROMPTS.carryOn : PROMPTS.continue,
      })
      context.messageIds.push(continuing.id)
    }
    // Last, so the rest of the system prompt is the same as the chat's later requests.
    if (run.quick) context.instructions = [context.instructions, PROMPTS.quickAnswer].filter(Boolean).join('\n\n')
    return context
  }

  /**
   * Scans sent before pockagent read them (8.9) have no text saved. The first reply that sends
   * one as text reads it now and saves what it read with it, so it's read once. Resolves to
   * whether it saved any.
   */
  private async readOldScans(chat: Chat, messages: Message[]): Promise<boolean> {
    const { readPdf, store } = this.deps
    if (!readPdf) return false
    const pdfs = sentPdfs(messages)
    const asFiles = pdfsAsFiles(
      pdfs.map((a) => a.pdf!),
      pdfPageLimit(await this.infoOf(chat.model)),
    )
    const old = pdfs.filter(
      (a, i) => !asFiles[i] && a.pdf!.scanned === undefined && a.pdf!.chars === 0 && !this.unreadable.has(a.id),
    )
    let saved = false
    for (const a of old) {
      const stored = await store.getAttachmentData(a.id)
      // One that can't be read at all goes as before, saying it has no text.
      const read = stored && (await readPdf(a.name, stored.data).catch(() => null))
      if (!read) this.unreadable.add(a.id)
      else {
        await store.setPdfText(a.id, read.text, read.info)
        saved = true
      }
    }
    return saved
  }

  /**
   * Word and PowerPoint files sent before pockagent read their pictures and charts (8.10) are
   * read again from the file kept with the message the first time a reply sends them, and saved,
   * so their pictures go from then on. Resolves to whether it saved any.
   */
  private async readOldDocuments(messages: Message[]): Promise<boolean> {
    const { store } = this.deps
    const read = this.deps.readDocument ?? (async (...args: Parameters<typeof readZipped>) => readZipped(...args))
    const from = messages.findLastIndex((m) => m.role === 'summary')
    const old = messages
      .slice(from + 1)
      .flatMap((m) => m.attachments)
      // Only Office's own Word and PowerPoint files have pictures read (8.11's formats don't yet).
      .filter(
        (a) =>
          a.document &&
          a.document.format !== 'excel' &&
          !a.document.pictures &&
          documentType(a.name)?.reading === 'office' &&
          !this.unreadable.has(a.id),
      )
    let saved = false
    for (const a of old) {
      const format = documentFormat(a.name)
      const stored = format && (await store.getAttachmentData(a.id))
      // One that can't be read now goes as before.
      const done = format && stored && (await read(a.name, format, stored.data).catch(() => null))
      if (!done) this.unreadable.add(a.id)
      else {
        await store.setDocumentText(a.id, done.text, done.info)
        saved = true
      }
    }
    return saved
  }

  /**
   * The tools `model` is given in `chat`: the groups it has there (12.22: the chat's choice over
   * its model's), a development tool only for the providers it's for, no MCP server's the chat
   * turned off (9.6), and none for a model that can't take ours (Claude Code, Apple Intelligence).
   */
  toolsFor(model: ModelRef, chat?: Chat): Tool[] {
    if (this.deps.providers.takesTools?.(model) === false) return []
    const kind = providerKind(model.providerId)
    const has = (group: ToolGroup): boolean => this.has(group, model, chat)
    const used = chat && this.deps.mcpFor?.(chat)
    const uses = (server: string): boolean => (used ? used.includes(server) : !chat?.mcpOff.includes(server))
    const tools = this.deps.tools.list().filter((tool) => {
      const group = groupOf(tool)
      return (
        (!tool.onlyFor || tool.onlyFor.includes(kind)) &&
        (!tool.server || uses(tool.server)) &&
        (group === null || has(group))
      )
    })
    // Skills the model may load (9.8), with the tool that loads them.
    const skills = has('skills') ? this.modelSkills(chat) : []
    const withSkills =
      skills.length > 0 && this.deps.readSkillFile ? [...tools, skillTool(skills, this.deps.readSkillFile)] : tools
    // A chat that uses memory can add to it (9.21); a temporary one keeps nothing, so it can't.
    const withMemory =
      this.deps.remembers && chat?.usesMemory && !chat.temporary && has('memory')
        ? [...withSkills, this.remember]
        : withSkills
    // Your chats (start one from this, mark done, find and read): a temporary chat keeps nothing.
    const withChats =
      this.deps.chatTools && chat && !chat.temporary && has('chats')
        ? [...withMemory, ...this.deps.chatTools(chat)]
        : withMemory
    // Code in a sandbox (9.11), with copies of the chat's files to read.
    const withCode = this.deps.runsCode && chat && has('code') ? [...withChats, this.runCode(chat.id)] : withChats
    // Pictures (14.6), kept with the reply, so only in a chat.
    const images = chat && has('images') ? this.deps.imageTool?.() : null
    return images ? [...withCode, images] : withCode
  }

  /**
   * The tools for your chats that a harness gets, through an MCP server of pockagent's: its tools
   * are its own, so ours reach it as a server's. Claude Code's runs inside pockagent; Codex reaches
   * one on this Mac for the reply (15.12).
   */
  harnessChatTools(chat: Chat, model: ModelRef, run?: Run): Tool[] {
    if (!HARNESSES.includes(providerKind(model.providerId))) return []
    // use_worktree (15.11) only in a reply that may move the chat: one reply, the chat's own model,
    // not a conflict fix, a quick answer, or the carry-on after a switch.
    const moves = run && !run.alongside && !run.editsOnly && !run.carriesOn && !run.quick && !run.model
    const tools: ChatToolRun = moves ? { switchTo: (request) => void (run.switchTo = request) } : {}
    const chats =
      !chat.temporary && this.deps.chatTools && this.has('chats', model, chat) ? this.deps.chatTools(chat, tools) : []
    // The project's knowledge folder (14.9): neither harness can search it itself.
    const knowledge = this.deps.knowledgeTools?.(chat) ?? []
    // Pictures too (14.6), kept with the reply: Claude Code can't make them itself, and Codex's own
    // aren't shown.
    const images = this.has('images', model, chat) ? this.deps.imageTool?.() : null
    return images ? [...chats, ...knowledge, images] : [...chats, ...knowledge]
  }

  /** Whether `model` can search the knowledge folder of `chat`'s project (14.9), so the prompt says it's there. */
  private searchesKnowledge(chat: Chat, model: ModelRef): boolean {
    if (this.harnessChatTools(chat, model).some((t) => t.name === SEARCH_KNOWLEDGE_TOOL)) return true
    return (
      !this.worksIn(chat, model) &&
      this.toolsFor(model, chat).length > 0 &&
      (this.deps.knowledgeTools?.(chat).length ?? 0) > 0
    )
  }

  /** Whether `model` has a tool group in `chat` (12.22): the chat's choice, then its model's, then its provider's. */
  has(group: ToolGroup, model: ModelRef, chat?: Pick<Chat, 'tools' | 'webSearch'> | null): boolean {
    return chatHas(group, model, this.deps.settings.settings, chat)
  }

  /** The run_code tool for `chatId` (9.11): its runs get copies of the chat's attached files. */
  private runCode(chatId: string): Tool {
    return runCodeTool({
      python: this.deps.runsCode!.python,
      ...(this.deps.runsCode!.javascript && { javascript: this.deps.runsCode!.javascript }),
      files: async () => {
        const messages = await this.deps.store.listMessages(chatId)
        const files: { name: string; data: Uint8Array }[] = []
        for (const attachment of messages.flatMap((m) => m.attachments ?? [])) {
          if (attachment.kind === 'folder' || attachment.kind === 'skill') continue
          const stored = await this.deps.store.getAttachmentData(attachment.id).catch(() => null)
          if (stored) files.push({ name: attachment.name, data: stored.data })
        }
        return files
      },
    })
  }

  /** search_document and read_document (9.18), over the documents attached to `chatId`. */
  private documentTools(chatId: string): Tool[] {
    return documentTools({
      documents: async () => {
        const messages = await this.deps.store.listMessages(chatId)
        const found = []
        for (const a of messages.flatMap((m) => m.attachments)) {
          if (!['pdf', 'document', 'audio', 'page', 'text'].includes(a.kind)) continue
          const stored = await this.deps.store.getAttachmentData(a.id).catch(() => null)
          if (stored) found.push({ name: a.name, index: indexOf(a.id, documentText(a, stored)) })
        }
        return found
      },
    })
  }

  /** The remember tool (9.21): saves to your memory, and tells the UI, which reloads it. */
  private readonly remember = rememberTool({
    listMemories: () => this.deps.store.listMemories(),
    addMemory: async (text) => {
      const memory = await this.deps.store.addMemory(text)
      this.deps.emit({ type: 'memory-changed' })
      return memory
    },
  })

  /** The skills the model may load in `chat`: not those only you can pick. */
  private modelSkills(chat?: Chat): Skill[] {
    return chat ? (this.deps.skillsFor?.(chat) ?? []).filter((s) => !s.youOnly) : []
  }

  /** The provider's own web search, when the chat has it on and `model`'s provider has one (9.4). */
  searchFor(chat: Pick<Chat, 'webSearch' | 'tools'>, model: ModelRef): ReturnType<ProviderRegistry['webSearch']> {
    return this.has('search', model, chat) ? (this.deps.providers.webSearch?.(model) ?? null) : null
  }

  /** Whether `model`'s replies in `chat` go without tools, so the system prompt starts with the no-tools note. */
  noTools(chat: Chat, model: ModelRef): boolean {
    // Claude Code working in the folder has tools: its own (9.12).
    if (this.worksIn(chat, model)) return false
    return (
      this.toolsFor(model, chat).length === 0 &&
      !this.searchFor(chat, model) &&
      !this.harnessWeb(chat, model) &&
      this.harnessChatTools(chat, model).length === 0
    )
  }

  /**
   * What a harness searches with in `chat`'s plain chat (12.22): its own search, and Claude Code's
   * page reading, as the chat and its model have them. Null when neither, or it works in the folder.
   */
  harnessWeb(chat: Chat, model: ModelRef): { search: boolean; fetch: boolean } | null {
    const kind = providerKind(model.providerId)
    if (!HARNESSES.includes(kind) || this.worksIn(chat, model) || this.deps.settings.settings.localOnly) return null
    const web = {
      search: this.has('search', model, chat),
      fetch: kind === 'claude-code' && this.has('pages', model, chat),
    }
    return web.search || web.fetch ? web : null
  }

  /**
   * What `messages` would send to the model, with the chat's system prompt as it is now (its own,
   * or your custom instructions), its PDFs as files if its model reads them and they fit, and its
   * images as a line naming them if the model can't see.
   */
  async contextOf(
    chat: Chat,
    messages: Message[],
    mayOfferLink = true,
  ): Promise<BuiltContext & { offersLink: boolean }> {
    const { store, settings, providers } = this.deps
    const models = await providers.models()
    const model = models.find((m) => sameModel(m, chat.model))
    const project = projectOf(chat.folder, await store.listProjects())
    const worker = isWorker(chat)
    // With no project, the model may offer to link one: once a chat, so it doesn't ask on every
    // reply, and not in local-only mode, where no agent may work in it.
    const offersLink =
      mayOfferLink &&
      !chat.folder &&
      !settings.settings.localOnly &&
      !messages.some((m) => m.parts.some((p) => p.type === 'link-project'))
    const built = await buildContext({
      messages,
      linkProject: offersLink,
      // By modelName, so a reply on a key you've since removed keeps its model's name.
      writers: { now: chat.model, nameOf: (ref) => modelName(models, ref) },
      systemPrompt: chat.systemPrompt ?? settings.settings.systemPrompt,
      loadAttachment: (id) => store.getAttachmentData(id),
      noTools: this.noTools(chat, chat.model),
      webOnly: !!this.harnessWeb(chat, chat.model),
      harnessChats: !this.worksIn(chat, chat.model) && this.harnessChatTools(chat, chat.model).length > 0,
      pdfPages: pdfPageLimit(model),
      // Searched with tools where the model gets ours (the run adds them); otherwise each message
      // brings its passages (9.18). Claude Code working in the folder has only its own tools.
      documents: {
        over: searchOver(model?.limits),
        // With none of its tool groups on (12.22: a model on this Mac, by default), passages instead.
        tools: !this.worksIn(chat, chat.model) && this.toolsFor(chat.model, chat).length > 0,
        passages: passagesPerMessage(model?.limits),
      },
      seesImages: seesImages(model),
      labelsPictures: [...this.toolsFor(chat.model, chat), ...this.harnessChatTools(chat, chat.model)].some(
        (tool) => tool.name === MAKE_IMAGE_TOOL,
      ),
      ...(model?.limits?.imageTokens !== undefined && { imageTokens: model.limits.imageTokens }),
      loadPictures: this.deps.loadPictures,
      memory: chat.usesMemory ? await store.listMemories() : [],
      // Listed only where the model can load them: it takes tools.
      skills: providers.takesTools?.(chat.model) === false ? '' : skillsText(this.modelSkills(chat)),
      pinned: await store.listPins(chat.id),
      // A worker knows only its brief (hand_off): its folder's name, for its tools, but not the
      // project's instructions, notes or agent files, nor the folder's files or git state, which the
      // parent puts in the brief if they matter.
      project: project && {
        name: project.name,
        instructions: worker ? '' : project.instructions,
        notes: worker ? [] : project.notes,
        // Claude Code working in the folder reads its CLAUDE.md itself (9.12), so it isn't sent twice.
        files:
          project.agentFiles && !worker && !this.worksIn(chat, chat.model) ? await readAgentFiles(project.folder) : [],
        knowledge: this.searchesKnowledge(chat, chat.model),
      },
      // Claude Code working in the folder sees it itself. Its model can't change the files there, so
      // it marks replies that needed to, for Claude Code (9.17); not in local-only mode, where
      // neither harness may run.
      folder: !chat.folder
        ? null
        : worker
          ? { name: folderName(chat.folder), path: shortPath(chat.folder, homedir()), tree: '' }
          : !this.worksIn(chat, chat.model)
            ? await this.folderContext(chat.folder, !settings.settings.localOnly, filesFolder(chat))
            : null,
    })
    return { ...built, offersLink }
  }

  /**
   * What the model is told about the chat's folder (Liam's list): its name, its path from your home
   * folder, and its files near the top, listed at most once a minute. Null for a folder that's gone
   * or can't be read, unless it carries the needs-harness marker: then without its files, so an
   * unmounted drive or a folder macOS won't list doesn't lose the note (Review).
   */
  private async folderContext(
    folder: string,
    needsHarness: boolean,
    files: string | null = folder,
  ): Promise<FolderContext | null> {
    let outline = this.outlines.get(folder)
    if (!outline || Date.now() - outline.at > OUTLINE_MS) {
      outline = { at: Date.now(), tree: folderOutline(folder) }
      this.outlines.set(folder, outline)
    }
    const [tree, git] = await Promise.all([outline.tree, this.folderGit(files ?? folder, files !== folder)])
    if (tree === null && !needsHarness) return null
    return {
      name: folderName(folder),
      path: shortPath(folder, homedir()),
      tree: tree ?? '',
      ...(needsHarness && { needsHarness }),
      ...(git && { git }),
    }
  }

  /**
   * The git branch and changes of `folder` (15.11): the chat's own worktree's when `worktree`. Kept
   * for a few seconds, as the context is built as you type; a branch switched in ⌘K shows by the
   * time you've written the question. Null outside git.
   */
  private async folderGit(folder: string, worktree: boolean): Promise<FolderGit | null> {
    let status = this.gitStatuses.get(folder)
    if (!status || Date.now() - status.at > GIT_STATUS_MS) {
      status = { at: Date.now(), status: branchStatus(folder) }
      this.gitStatuses.set(folder, status)
    }
    const found = await status.status
    if (!found) return null
    return { branch: found.branch, commit: found.commit, changed: found.changed, ...(worktree && { worktree }) }
  }

  /**
   * The size of `context`, the next request after `messages`, the way the bar above the composer
   * measures it (core/ai/context/chat-size.ts).
   */
  sizeOf(chat: Chat, messages: Message[], model: ModelRef, context: ModelContext): Promise<ChatSize> {
    return chatSize({
      messages,
      context,
      contextOf: (some) => this.contextOf(chat, some),
      model,
      countsChat: this.deps.providers.counting(model.providerId).chatSize,
      toolTokens: this.toolTokens(chat, model),
    })
  }

  /**
   * What the chat's tools' definitions add to each request, by estimate: with 20 MCP servers that
   * can be more than the chat itself (the 10x win hunt measured 832 KB). Servers not started yet
   * aren't known until the first send starts them.
   */
  private toolTokens(chat: Chat, model: ModelRef): number {
    const tools = this.toolsFor(model, chat)
    if (tools.length === 0) return 0
    const handOff = this.handsOff(chat, model, tools.length) ? [this.handOffDefinition] : []
    return estimateToolTokens([...tools, ...(this.deps.knowledgeTools?.(chat) ?? []), ...handOff])
  }

  /** hand_off as the model sees it, for estimating what its definition adds to a request. */
  private get handOffDefinition(): Tool {
    const gate = this.deps.handOffs!
    const never = (): never => {
      throw new Error('Only its definition is read.')
    }
    return handOffTool({
      gate,
      lane: gate.lane(),
      workers: { pickModel: never, mayStart: never, queued: never, ended: never, run: never },
    })
  }

  /**
   * Whether a reply on `model` in `chat` gets hand_off (Agents that hand off work): in a chat that
   * keeps what it does (not temporary) and isn't itself a worker, with Hand off on. A model on your
   * keys that takes tools (`tools` of them already); Claude Code or Codex working in the chat's
   * folder, whose session carries the answers on as the reply's next turn (plain chat keeps none),
   * in a reply of its own: not side by side (which share what you send), a quick answer, a rerun
   * on another model, or a fix that only edits files.
   */
  private handsOff(chat: Chat, model: ModelRef, tools: number, run?: Run): boolean {
    if (!this.deps.handOffs || chat.temporary || isWorker(chat) || !this.has('workers', model, chat)) return false
    if (!HARNESSES.includes(providerKind(model.providerId))) return tools > 0
    return !!run && this.worksIn(chat, model) && !run.alongside && !run.quick && !run.model && !run.editsOnly
  }

  /**
   * hand_off for one reply: its workers count in the reply's own lane, show in its parts, and stop
   * with it. `tools` and `searches` are what the reply has, read when a worker starts.
   */
  private handOffFor(
    chat: Chat,
    run: Run,
    live: LiveReply,
    tools: () => Tool[],
    searches: () => boolean,
    outsideEarlier: () => boolean,
    earlier: number,
    background?: {
      inbox: HandOffInbox
      /** Whether the reply has read outside text so far: a harness's call doesn't say. */
      readOutside: () => boolean
      /** The parent's mode as its reply has it now. */
      parentMode: () => Promise<Pick<HarnessWork, 'mode' | 'edits'>>
    },
  ): Tool {
    const gate = this.deps.handOffs!
    const subagent = (toolCallId: string, change: Partial<SubagentRun>): void =>
      live.onEvent?.({ type: 'subagent', toolCallId, change })
    const modelFor = async (name: string | undefined): Promise<ModelRef> => {
      const models = await this.deps.providers.models()
      if (name?.trim()) {
        const named = this.deps.pickModel
          ? await this.deps.pickModel(name, chat)
          : { error: `There’s no model called ${name}.` }
        if ('error' in named) throw new Error(named.error)
        return named.model
      }
      return defaultModel(models)
    }
    // Settings' hand-off model while it's still connected and on a key; else the cheap one beside
    // the chat's, as titles use, if it takes tools (the worker has the reply's), or the chat's own.
    const defaultModel = (models: ModelInfo[]): ModelRef => {
      const set = this.deps.settings.settings.handOffModel
      const usable = set && !HARNESSES.includes(providerKind(set.providerId)) && models.some((m) => sameModel(m, set))
      if (usable) return set
      const small = pickSmallModel(models, chat.model)
      const info = models.find((m) => sameModel(m, small))
      const callsTools = this.deps.providers.takesTools?.(small) !== false && info?.capabilities?.tools !== false
      return callsTools ? small : chat.model
    }
    // A call's model, picked once: a name like "OpenAI" goes by the chats you used lately, which could
    // change between the card asking and the worker starting.
    const picked = new WeakMap<HandOffInput, Promise<ModelRef>>()
    const modelOf = (ask: HandOffInput): Promise<ModelRef> => {
      let model = picked.get(ask)
      if (!model) picked.set(ask, (model = modelFor(ask.model)))
      return model
    }
    return handOffTool({
      gate,
      lane: gate.lane(earlier),
      ...(background && { inbox: background.inbox }),
      workers: {
        pickModel: async (ask) => {
          const model = await modelOf(ask)
          return {
            name: modelName(await this.deps.providers.models(), model),
            heavy: HARNESSES.includes(providerKind(model.providerId)),
          }
        },
        // On a model it names, as start_chat does, when Settings → Tools says to ask first.
        asksFor: async (ask) => {
          const { task, model } = ask
          if (!model?.trim() || !this.deps.settings.settings.askBeforeOtherModel) return false
          const models = await this.deps.providers.models()
          const target = await modelOf(ask).catch(() => null)
          if (!target || sameModel(target, defaultModel(models))) return false
          return `Hand off “${task.trim() || 'a task'}” to a worker on ${modelName(models, target)}`
        },
        mayStart: async (ask) => {
          const past = await this.deps.spending?.stops((await modelOf(ask)).providerId)
          if (past) throw new Error(pastLimitMessage(past).replace('so it didn’t go', 'so the worker didn’t start'))
        },
        // In the background (a harness's parent), the call's own result only says it started.
        queued: (toolCallId) => subagent(toolCallId, { state: 'queued', ...(background && { background: true }) }),
        ended: (toolCallId, how) => subagent(toolCallId, { state: how, stoppable: undefined }),
        run: async (ask, schema, context) => {
          if (background) subagent(context.toolCallId!, { background: true })
          return this.runWorker({ chat, run, live }, { ...ask, ...(schema && { schema }) }, await modelOf(ask), {
            handOffId: context.toolCallId!,
            signal: context.signal,
            readOutside: !!context.readOutside || !!background?.readOutside(),
            outsideEarlier: outsideEarlier(),
            broughtOutside: () => context.broughtOutside?.(),
            tools: tools(),
            search: searches(),
            ...(background && { parentMode: background.parentMode }),
          })
        },
      },
    })
  }

  /**
   * The mode a worker on Claude Code or Codex (`model`) starts in: never wider than its parent's
   * reply. A parent on Claude Code or Codex passes on its reply's mode as it is now (`parentMode`:
   * asking first after a note, in a fork's code); one on your keys, whose tools change no files,
   * gives Ask (every change asks, on the parent's card), or Plan when the chat is in Plan. A
   * parent left as Claude Code has it passes that on to Claude Code, and Ask to Codex, whose own
   * row in Settings could let more go.
   */
  private async workerMode(
    parent: Chat,
    model: ModelRef,
    parentMode?: () => Promise<Pick<HarnessWork, 'mode' | 'edits'>>,
  ): Promise<HarnessMode | null> {
    const kind = providerKind(parent.model.providerId)
    if (!HARNESSES.includes(kind)) return parent.harnessMode === 'plan' ? 'plan' : 'ask'
    const { mode, edits } = parentMode ? await parentMode() : this.modeOf(parent)
    if (mode) return mode
    if (edits) return edits === 'allow' ? 'edits' : 'ask'
    return kind === providerKind(model.providerId) ? null : 'ask'
  }

  /**
   * A worker's copy of its parent's files (Worktrees.copyForWorker), as start_chat's copy is: of the
   * parent's own worktree, else of the folder, with what isn't committed yet, so it starts from
   * what the parent sees. Null where the folder isn't in git (it works there itself, asking
   * first). One that can't be made fails the hand-off, saying why: working in the folder instead
   * would share its files with the parent and the other workers.
   */
  private async workerCopy(parent: Chat, workerId: string): Promise<{ tree: ChatWorktree; base: string } | null> {
    const worktrees = this.deps.worktrees
    const folder = parent.folder!
    // As it is now: the parent's own worktree may have been made since its reply started.
    const now = (await this.deps.store.getChat(parent.id)) ?? parent
    const tree = now.worktree && now.worktree !== 'new' && !now.worktree.removedAt ? now.worktree : null
    if (!worktrees || (!tree && !worktrees.canHave(folder))) return null
    try {
      return await worktrees.copyForWorker(tree ?? folder, workerId)
    } catch (error) {
      const said = error instanceof Error ? error.message.replace(/\.?$/, '.') : ''
      throw new Error(`Couldn’t copy the folder for the worker. ${said}`.trim(), { cause: error })
    }
  }

  /**
   * A worker's copy once it ends (Worktrees.settleCopy): gone when it changed nothing there, else
   * its work committed on its branch. What its answer then says of it, for the parent to review
   * and bring over: '' for a copy that went.
   */
  private async settleCopy(
    workerId: string,
    copied: { tree: ChatWorktree; base: string },
    task: string,
  ): Promise<string> {
    const { tree, base } = copied
    const title = task.replace(/\s+/g, ' ').trim().slice(0, 60) || 'its task'
    const settled = await this.deps.worktrees?.settleCopy(tree, base, `Worker: ${title}`).catch(() => null)
    if (settled && 'removed' in settled) {
      await this.deps.store.updateChat(workerId, { worktree: null }).catch(() => {})
      return ''
    }
    const range = `${base.slice(0, 9)}..${tree.branch}`
    const what = settled
      ? `${settled.commits} commit${settled.commits === 1 ? '' : 's'}${settled.committedLeft ? ' (what it left uncommitted, committed by pockagent)' : ''}${settled.stat ? `:\n${settled.stat}` : '.'}`
      : 'changes pockagent couldn’t read.'
    return (
      `It worked in its own copy of the folder, at ${tree.path}, on the branch ${tree.branch}, and left ${what}\n` +
      // Only its own commits: a merge would bring the parent's uncommitted changes, copied in first.
      `Its work is only there until it's brought over: from the folder, \`git cherry-pick ${range}\`, after reviewing it (commit or stash what's uncommitted there first).`
    )
  }

  /**
   * Makes a worker's chat (hidden, deleted with its parent) with the brief as its message, runs its
   * reply to the end, and says how it ended. Its calls and cards show in the parent's reply, under
   * the hand_off's row; Stop on that row, or on the parent, stops it.
   */
  private async runWorker(
    parent: { chat: Chat; run: Run; live: LiveReply },
    ask: HandOffInput & { schema?: ReplyFormat['schema'] },
    model: ModelRef,
    how: {
      handOffId: string
      signal: AbortSignal
      readOutside: boolean
      outsideEarlier: boolean
      broughtOutside: () => void
      /** The parent's reply's tools. */
      tools: Tool[]
      search: boolean
      /** The parent's mode as its reply has it now, for a parent on Claude Code or Codex. */
      parentMode?: () => Promise<Pick<HarnessWork, 'mode' | 'edits'>>
    },
  ): Promise<WorkerEnd> {
    const { store, statuses } = this.deps
    const { chat, live } = parent
    const { handOffId } = how
    const startedAt = Date.now()
    const show = (change: Partial<SubagentRun>): void =>
      live.onEvent?.({ type: 'subagent', toolCallId: handOffId, change })
    // On Claude Code or Codex, in a chat working in its folder, it works in the folder too: in a
    // copy of it (its own worktree, the parent's changes included), so two never change the same
    // files; outside git, in the folder itself, asking before each change. Its mode is never wider
    // than the parent's (workerMode).
    const heavy = HARNESSES.includes(providerKind(model.providerId))
    const inFolder = heavy && !!chat.folder && chat.worksInFolder
    const mode = heavy ? await this.workerMode(chat, model, how.parentMode) : null
    // Its chat: as the parent's reply has it where that matters to its tools (the folder, for the
    // project's knowledge; the tools and servers turned off), and nothing of the conversation. Its
    // own system prompt, not your instructions, which are for talking to you; no memory.
    const made = await store.createChat(model, {
      systemPrompt: PROMPTS.worker,
      reasoning: chat.reasoning,
      folder: chat.folder,
      webSearch: chat.webSearch,
      tools: chat.tools,
      mcpOff: chat.mcpOff,
      worksInFolder: inFolder,
      ...(mode && { harnessMode: mode }),
      startedFrom: chat.id,
      handOff: handOffId,
    })
    statuses.hide(made.id)
    const copied = inFolder ? await this.workerCopy(chat, made.id) : null
    const copy = copied?.tree ?? null
    if (copy) await store.updateChat(made.id, { worktree: copy })
    else if (inFolder && mode !== 'plan') await store.updateChat(made.id, { harnessMode: 'ask' })
    await store.updateChat(made.id, { title: ask.task.trim() || 'Worker', titleSource: 'user', usesMemory: false })
    await store.addMessage({
      chatId: made.id,
      role: 'user',
      parts: textParts(ask.brief.trim()),
      ...(ask.schema && { format: { name: 'answer', schema: ask.schema } }),
    })
    const price = await this.priceOf(model)
    // A harness's model says which harness: "Claude Code · Sonnet 5.5".
    const named = modelName(await this.deps.providers.models(), model)
    const harness = heavy ? (this.deps.providers.name?.(model.providerId) ?? '') : ''
    const name = harness && !named.startsWith(harness) ? `${harness} · ${named}` : named
    show({ state: 'running', startedAt, chatId: made.id, model: name, stoppable: true })

    // Its calls show under the row, with IDs of their own there: a local model's server numbers its
    // calls call_0 in every chat, and two workers' would meet.
    const mirrored = (id: string): string => `${handOffId}~${id}`
    const handOffStep = this.toolPart(live, handOffId)?.step ?? 1
    let usage: TokenUsage | null = null
    let calls = 0
    // Whether it read outside text (9.19): then its answer is outside text to the parent's reply.
    let outside = how.readOutside
    const asked = new Map<string, { toolName: string; input: unknown; provider: boolean; harness: boolean }>()
    const readsOutside = (id: string): boolean => {
      const call = asked.get(id)
      if (!call) return false
      if (call.provider) return true
      // Claude Code's or Codex's own (a page, a command, an MCP server's) count by name.
      if (call.harness && !how.tools.some((t) => t.name === call.toolName))
        return harnessReadsOutside(call.toolName, call.input)
      const tool = how.tools.find((t) => t.name === call.toolName)
      return typeof tool?.readsOutside === 'function' ? tool.readsOutside(call.input) : !!tool?.readsOutside
    }
    // Its words since its last model call, for the line on what it's doing.
    let written = ''
    // Once the parent has its answer (or stopped waiting), nothing more of it goes into the parent's
    // reply, which may be saved by then.
    let detached = false
    // Each of its calls' latest state, so the ones it never finished can be settled in the parent's
    // reply when it ends: a card left waiting there would go on asking for nothing.
    const states = new Map<string, ToolState>()
    const settle = (): void => {
      for (const [id, state] of states) {
        if (state !== 'awaiting-approval' && state !== 'running' && state !== 'queued') continue
        const error = state === 'running' ? 'Stopped before it finished.' : 'Stopped before it ran.'
        live.onEvent?.({ type: 'tool-state', toolCallId: mirrored(id), state: 'error', error })
      }
      states.clear()
    }
    const mirror = (event: AgentEvent): void => {
      if (detached) return
      if (event.type === 'tool-call' || event.type === 'tool-state') states.set(event.toolCallId, event.state)
      if (event.type === 'tool-call') {
        asked.set(event.toolCallId, {
          toolName: event.toolName,
          input: event.input,
          provider: !!event.provider,
          harness: !!event.harness,
        })
        if (event.provider && event.state === 'done') outside = true
        calls++
        // Logged with the parent's reply, whose allowances let it run, under the worker's model.
        live.toolModels ??= new Map()
        live.toolModels.set(mirrored(event.toolCallId), model)
        live.onEvent?.({
          ...event,
          toolCallId: mirrored(event.toolCallId),
          // The parent's stream adds the steps before its reply's own; the row's step is saved with them.
          step: handOffStep - (live.stepsBefore ?? 0),
          parent: handOffId,
        })
        show({ tools: calls })
      } else if (event.type === 'tool-state') {
        if (event.state === 'done' && readsOutside(event.toolCallId)) outside = true
        // Its output is kept whole in the worker's chat; the row shows the start of it, so a page
        // it read isn't saved and sent twice.
        const output = event.output === undefined ? {} : { output: cutOutput(event.output) }
        live.onEvent?.({ ...event, ...output, toolCallId: mirrored(event.toolCallId) })
      } else if (event.type === 'text') {
        // What it's doing, in the latest line it wrote.
        written += event.text
        const line = written.split('\n').findLast((l) => l.trim())
        if (line) show({ progress: line.trim().slice(0, 200) })
      } else if (event.type === 'step-usage') {
        written = ''
        usage = usage ? sumUsage(usage, event.usage) : event.usage
        show({ usage: withPrice(usage, price), tokens: usage.inputTokens + usage.outputTokens })
      }
    }
    const approve: Approver = async (request, signal, waiting) => {
      link.asking++
      try {
        return await this.deps.approve(
          { ...request, chatId: chat.id, toolCallId: mirrored(request.toolCallId) },
          signal,
          waiting,
        )
      } finally {
        link.asking--
      }
    }

    const link: WorkerLink = {
      parentId: chat.id,
      handOffId,
      tools: new Set(how.tools.map((t) => t.name)),
      search: how.search,
      readOutside: how.readOutside,
      outsideEarlier: how.outsideEarlier,
      approve,
      mirror,
      asking: 0,
      ...(how.parentMode && { parentMode: how.parentMode }),
    }
    // Stop on its row stops it alone; the parent's Stop stops it with the rest.
    const stopper = async (toolCallId: string): Promise<boolean> => {
      if (toolCallId !== handOffId || !this.runs.has(made.id)) return false
      this.stop(made.id)
      return true
    }
    parent.run.stoppers.add(stopper)
    const stopAll = (): void => this.stop(made.id)
    how.signal.addEventListener('abort', stopAll, { once: true })
    try {
      const finished = new Promise<ReplyEnded>((resolve) => {
        this.start(made.id, { worker: link, whenEnded: resolve })
        // Stopped before it began: it began anyway, so stop it now.
        if (how.signal.aborted) stopAll()
      })
      // Stopped, the parent doesn't wait long for it to save (it could be starting MCP servers, which
      // take no Stop): it saves in its own time. Stopped with the parent, on its row, or by the Mac's
      // sleep: each aborts its own run.
      const own = this.runs.get(made.id)?.controller.signal
      const stopped = new Promise<'gone'>((resolve) => {
        let waiting = false
        const gone = (): void => {
          if (waiting) return
          waiting = true
          setTimeout(() => resolve('gone'), WORKER_STOP_WAIT)
        }
        for (const signal of [how.signal, own]) {
          if (signal?.aborted) gone()
          else signal?.addEventListener('abort', gone, { once: true })
        }
      })
      const ended = await Promise.race([finished, stopped])
      settle()
      const slept = !!(link.slept || parent.run.slept)
      if (ended === 'gone') {
        detached = true
        show({ state: 'stopped', ms: Date.now() - startedAt, stoppable: undefined })
        // Still saving, so its copy is left as it is: only where it is.
        const where = copied
          ? `It worked in its own copy of the folder, at ${copied.tree.path}, on the branch ${copied.tree.branch}: look there for anything it changed before it stopped.`
          : ''
        return { chatId: made.id, status: 'stopped', text: '', ...(slept && { slept }), ...(where && { where }) }
      }
      const message = ended?.message
      const status = ended?.status ?? 'error'
      const text = message ? finalText(message.parts) : ''
      if (outside) how.broughtOutside()
      const state = status === 'complete' ? 'completed' : status === 'stopped' ? 'stopped' : 'failed'
      show({
        state,
        ms: Date.now() - startedAt,
        answer: text,
        ...(outside && { outside: true as const }),
        ...(message?.usage && { usage: message.usage }),
        stoppable: undefined,
      })
      // Where its changes are, when it worked in a copy: the parent reviews or brings them over.
      const where = copied ? await this.settleCopy(made.id, copied, ask.task) : ''
      return {
        chatId: made.id,
        status,
        text,
        ...(where && { where }),
        ...(message?.error && { error: message.error }),
        ...(link.hitLimit && { hitLimit: true }),
        ...(status === 'stopped' && slept && { slept }),
      }
    } finally {
      detached = true
      parent.run.stoppers.delete(stopper)
      how.signal.removeEventListener('abort', stopAll)
    }
  }

  /** The size of the next request in `chat`, which sends `context`. */
  private async tokensIn(chat: Chat, model: ModelRef, context: ModelContext): Promise<number> {
    return (await this.sizeOf(chat, await this.deps.store.listMessages(chat.id), model, context)).tokens
  }

  /**
   * The context, made to fit the model when it nearly doesn't (fitRequest). Null if you stopped the
   * run while it was summarising.
   */
  private async fitContext(
    chat: Chat,
    model: ModelRef,
    run: Run,
    continuing: Message | undefined,
    mayCompact: boolean,
  ): Promise<BuiltContext | null> {
    const context = await this.contextFor(chat, run, continuing)
    const limits = (await this.infoOf(model))?.limits
    if (!limits) return context
    const tokens = await this.tokensIn(chat, model, context)
    if (!shouldCompact(tokens, limits)) return context
    const fixed = this.toolTokens(chat, model)
    const made = await this.fitRequest(chat, run, continuing, { context, tokens, limits, summarise: mayCompact, fixed })
    return made && made.context
  }

  /**
   * Makes room in a request `tokens` long, which nearly doesn't fit `limits`: first by summarising
   * the chat's older messages, then, if that fails or isn't enough, by leaving out the oldest.
   * `context` is the chat's part of the request; `steps`, this reply's own so far, go after it and
   * always stay. The chat's part as it is now, with how many of its messages were left out, or null
   * if you stopped the run while it summarised. A toast says when some were, unless `quiet`.
   */
  private async fitRequest(
    chat: Chat,
    run: Run,
    continuing: Message | undefined,
    input: {
      context: BuiltContext
      steps?: ModelMessage[]
      tokens: number
      limits: ModelLimits
      summarise: boolean
      quiet?: boolean
      /** The tools' definitions, which go with the request whatever's left out. */
      fixed?: number
    },
  ): Promise<{ context: BuiltContext; dropped: number } | null> {
    const { limits, steps = [], fixed = 0 } = input
    let { context, tokens } = input
    const whole = (): ModelContext => ({
      instructions: context.instructions,
      messages: [...context.messages, ...steps],
    })
    let failure: unknown = null
    try {
      const smaller = input.summarise ? await this.compacted(chat, run, continuing) : null
      if (smaller) {
        context = smaller
        // There's no count of the request since: it changed.
        tokens = estimateTokens(whole()) + fixed
      }
    } catch (error) {
      if (run.controller.signal.aborted) return null
      failure = error
    }
    if (!shouldCompact(tokens, limits)) return { context, dropped: 0 }

    const { dropped } = dropOldest(whole(), limits, { keep: context.latest, tokens, fixed })
    if (dropped === 0) return { context, dropped }
    if (!input.quiet)
      this.deps.emit({
        type: 'toast',
        kind: 'info',
        message: failure
          ? `Couldn’t summarise the older messages (${describeError(failure)}), so the oldest messages were left out of this request.`
          : 'The oldest messages were left out of this request to make it fit.',
      })
    const fitted = {
      ...context,
      messages: context.messages.slice(dropped),
      messageIds: context.messageIds.slice(dropped),
      latest: context.latest - dropped,
    }
    return { context: fitted, dropped }
  }

  /** Summarises the older messages: the context with the summary in, or null if there was nothing to summarise. */
  private async compacted(chat: Chat, run: Run, continuing?: Message): Promise<BuiltContext | null> {
    const summary = await this.summariseOlder(chat, run, { type: 'replying' })
    return summary ? this.contextFor(chat, run, continuing) : null
  }

  /**
   * Summarises the messages before your latest one, with the chat showing as compacting until it's
   * done, then as `after`. The saved summary, or null when there's nothing older to summarise.
   */
  private async summariseOlder(chat: Chat, run: Run, after: ChatStatus | null, keep?: string): Promise<Message | null> {
    const plan = planCompaction(await this.deps.store.listMessages(chat.id))
    if (!plan) return null
    this.deps.statuses.set(chat.id, { type: 'compacting' })
    try {
      return await this.deps.compactor.compact(chat, plan, run.controller.signal, keep)
    } finally {
      this.deps.statuses.set(chat.id, after)
    }
  }
}

/** Whether a harness's ExitPlanMode input has its plan in words (PlanCard shows `input.plan`). */
const hasPlan = (input: unknown): boolean =>
  typeof (input as { plan?: unknown } | null)?.plan === 'string' && !!(input as { plan: string }).plan.trim()
