import { randomUUID } from 'node:crypto'
import { describeError } from '../ai/errors'
import { streamText } from 'ai'
import { latestSummary } from '@shared/compaction'
import { documentFormat } from '@shared/documents'
import { isWorker, WORKER_CHAT_IS_READ_ONLY, withoutWorkers, type RunningWorker } from '@shared/hand-offs'
import { memoryTokens } from '@shared/memory'
import { byPockagent, finishedTools, messageText, textParts } from '@shared/message-parts'
import { sameModel } from '@shared/model-ref'
import { leastThinking, recordedReasoning, sentReasoning } from '@shared/reasoning'
import { canReplay, replyOf } from '@shared/requests'
import { pastLimitMessage } from '@shared/spending'
import { estimateTextTokens } from '@shared/token-estimate'
import type {
  BookmarkTarget,
  AppEvent,
  Aside,
  AttachmentInput,
  Chat,
  ChatInfo,
  ChatStatus,
  ContextSize,
  DeletedVersion,
  Message,
  MessagePart,
  ModelLimits,
  ModelRef,
  RecordedRequest,
  ReplayOptions,
  ReplyFormat,
  RequestLabel,
} from '@shared/types'
import { buildContext, pinnedText, type BuiltContext, type LoadPictures } from '../ai/context/build-context'
import { toSdkTools } from '../ai/loop/agent-loop'
import { RequestsInFlight } from '../ai/side-question'
import type { SpendingGate } from '../ai/spending-limit'
import type { Skill } from '../ai/skills/library'
import type { Snapshots } from '../ai/harness/snapshot'
import type { Worktrees } from '../folders/worktrees'
import { filesFolder } from '@shared/worktrees'
import type { ChatSize } from '../ai/context/chat-size'
import { measureContext, roomToSend } from '../ai/context/context-window'
import { estimateBreakdown, estimateTokens } from '../ai/context/estimate-tokens'
import type { ReadDocument } from '../ai/context/office'
import { readZipped } from '../ai/context/document-reader'
import type { DocumentFormat } from '@shared/documents'
import { describeImage } from '../ai/context/describe-image'
import { readPdf, type ReadPdf } from '../ai/context/pdf'
import { Summariser, type Summary } from '../ai/context/summariser'
import { pickDescriber } from '@shared/model-picks'
import type { ProviderRegistry } from '../ai/models/registry'
import { refuseAll, type Approver } from '../ai/tools/approval'
import type { RunJavaScript } from '../ai/tools/run-code'
import { ToolRegistry, type Tool } from '../ai/tools/tool'
import type { ChatToolRun } from '../ai/tools/chat-tools'
import type { HandOffGate } from '../ai/tools/hand-off'
import type { NamedModel } from '@shared/named-model'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import { ChatRunner, type ReplyEnded } from './chat-runner'
import { Compactor } from './compactor'
import { StatusTracker } from './status-tracker'
import { firstLine, Titler } from './titler'
import { isBusy, type Activity } from '@shared/chat-status'

interface Deps {
  store: ChatStore
  providers: Pick<
    ProviderRegistry,
    | 'languageModel'
    | 'models'
    | 'listedModels'
    | 'defaultModel'
    | 'billingUrl'
    | 'counting'
    | 'countTokens'
    | 'holdsToSchema'
  >
  settings: SettingsStore
  emit: (event: AppEvent) => void
  /** Whether the window is on screen; a chat only counts as seen when it is. */
  isWindowVisible: () => boolean
  /** Called when a reply finishes while you weren't looking at it. */
  onUnseenReply: (chat: Chat, message: Message) => void
  onStatusesChanged: (statuses: Record<string, ChatStatus>) => void
  tools?: ToolRegistry
  /** Asks you before a tool that needs it runs (Approvals, 9.1). Refuses them all without it. */
  approve?: Approver
  /** A tool in a chat you aren't looking at started waiting for your answer (9.1). */
  onNeedsYou?: (chatId: string, toolName: string) => void
  /**
   * Starts the MCP servers a chat uses before its reply (9.6): those that failed, and why, and
   * whether signing in would fix it (9.7).
   */
  prepareTools?: (chat: Chat) => Promise<{ id: string; name: string; error: string; signIn?: true }[]>
  /** Signs in to a web MCP server in your browser, then connects to it again (9.7). */
  signIn?: (serverId: string, signal: AbortSignal) => Promise<void>
  /** The MCP servers a chat uses, by ID: its own, and Claude Code's for it (9.24). */
  mcpFor?: (chat: Chat) => string[]
  /** The chat's folder's `.mcp.json` servers that wait for your yes (9.24), or null. */
  folderServers?: (chat: Chat) => { folder: string; servers: string[] } | null
  /** Snapshots of the folder Claude Code works in, for Undo (9.16). */
  snapshots?: Snapshots
  /** Chats' own worktrees, made on the first working reply of a chat that wants one. */
  worktrees?: Worktrees
  /** The MCP servers Claude Code gets when it works in a chat's folder (9.12), in its config format. */
  harnessMcp?: (chat: Chat) => Promise<Record<string, unknown>> | Record<string, unknown>
  /** Keeps your answer about a folder's `.mcp.json` servers. */
  answerFolderServers?: (folder: string, allow: boolean) => Promise<void> | void
  /** The skills a chat has (9.8). */
  skillsFor?: (chat: Chat) => Skill[]
  /** Reads one of a skill's other files, inside its folder. */
  readSkillFile?: (skill: Skill, file: string) => Promise<string>
  /** Gives chats that use memory the remember tool (9.21). */
  remembers?: boolean
  /** The tools for your chats (core/ai/tools/chat-tools.ts) for a reply in `chat`. */
  chatTools?: (chat: Chat, run?: ChatToolRun) => Tool[]
  /** search_knowledge and read_knowledge (14.9) for a chat in a project with a knowledge folder. */
  knowledgeTools?: (chat: Chat) => Tool[]
  /** The make_image tool (14.6), or null while no connected provider has an image model. */
  imageTool?: () => Tool | null
  /** Gives chats the run_code tool (9.11), with Python's path, or null for JavaScript only. */
  runsCode?: { python: string | null; javascript?: RunJavaScript }
  /** A reply you aren't looking at reached its step limit and asks whether to go on (9.14). */
  onStepLimit?: (chatId: string, steps: number) => void
  /** A background task started or ended (9.14), for the menu bar's count. */
  onTasksChanged?: () => void
  /**
   * Reads a document's text: in the app through DocumentReader (a worker thread, or macOS for the
   * formats only it reads); here by default, Office and OpenDocument files only.
   */
  readDocument?: (name: string, format: DocumentFormat, data: Uint8Array) => Promise<ReadDocument>
  /**
   * Reads a PDF's text, its scanned pages' too in the app (ScanReader, 8.9), sharing the reading
   * attaching it started. Only the typed text by default.
   */
  readPdf?: (name: string, data: Uint8Array) => Promise<ReadPdf>
  /** Word's and PowerPoint's pictures, ready to send to a model that sees (PictureReader, 8.10). */
  loadPictures?: LoadPictures
  /**
   * Your spending limits (14.4): past one, a send, regenerate or edit on a model that charges
   * doesn't go until you keep going, and a background task stops before its next step.
   */
  spending?: Pick<SpendingGate, 'stops'>
  /**
   * Why the folder a chat works in is held (core/folders/folder-holds.ts: pockagent is rebasing its
   * branch), or null: a reply doesn't start there until it's let go, but the one sent with the hold's
   * own pass (FolderHolds.letOne), which it uses up.
   */
  folderHeld?: (folder: string, pass?: string) => string | null
  /** The pull request a merge waits for on the chat's branch (15.6), if one does. */
  mergeWaiting?: (chatId: string) => number | null
  /** The base of the pull request from `folder`'s branch, if it has one (Codex's /code-review). */
  pullRequestBase?: (folder: string) => Promise<string | null>
  /** The caps on workers (hand_off). Without it, no model gets hand_off. */
  handOffs?: HandOffGate
  /** The model a name picks (pickNamedModel), for hand_off's `model`. */
  pickModel?: (name: string, chat: Chat) => Promise<NamedModel>
}

interface NextRequest {
  chat: Chat
  messages: Message[]
  context: BuiltContext
  limits?: ModelLimits
}

/**
 * What you can do in a chat: send, regenerate, edit your last message, stop, delete. Each one
 * changes the saved messages, then hands over to ChatRunner for the reply. It also tells the UI
 * when chats change, and how full the open chat is.
 */
export class ChatService {
  private tools: ToolRegistry
  private statuses: StatusTracker
  private runner: ChatRunner
  private summariser: Summariser
  /** The chat open in the window, whose context size the UI is kept up to date with. */
  private viewing: string | null = null
  /** Chats written to since the UI was last told. */
  private changed = new Set<string>()
  /** Replays still running, by their label's `run`, so they can be stopped. */
  private replays = new Map<string, AbortController>()
  /** Counts measurements, so one that finishes late can't replace a newer one. */
  private measurements = 0

  /** Each chat's side question (/btw), running or answered: one at a time. */
  private asides = new Map<string, { aside: Aside; stop: AbortController }>()
  /** A temporary chat that started over, and the chat its worktree went to: Undo hands it back. */
  private handedOver = new Map<string, { to: string; path: string }>()
  /** Each reply's request in flight, which a side question mid-reply sends again. */
  private requestsInFlight = new RequestsInFlight()

  constructor(private deps: Deps) {
    this.tools = deps.tools ?? new ToolRegistry()
    this.summariser = new Summariser(deps.providers)
    this.statuses = new StatusTracker(deps.isWindowVisible, (statuses) => {
      deps.emit({ type: 'statuses', statuses })
      deps.onStatusesChanged(statuses)
    })
    this.runner = new ChatRunner({
      ...deps,
      requestsInFlight: this.requestsInFlight,
      tools: this.tools,
      approve: this.approveIn(deps.approve ?? refuseAll),
      statuses: this.statuses,
      titler: new Titler(deps),
      compactor: new Compactor({ ...deps, summariser: this.summariser }),
      // After use_worktree moved the chat (15.11): pockagent's message, so it carries on there. A
      // message of yours that started first carries on there too, so this one isn't needed.
      // What you sent while the reply ran went in it: if it can't be sent, it comes back to the
      // composer rather than being lost (15.11 review).
      carryOn: (chatId, text, steers) =>
        void this.send(chatId, text, [], { by: 'pockagent', carryOn: true }).catch((error: Error) => {
          if (!this.runner.isRunning(chatId))
            this.deps.emit({ type: 'toast', kind: 'error', message: describeError(error), chatId })
          if (steers.length) this.deps.emit({ type: 'steer-returned', chatId, text: steers.join('\n\n'), send: false })
        }),
    })
    deps.store.onChange((chatId) => this.storeChanged(chatId))
  }

  /** Adds what you sent to the running reply, before its next step (9.5). False when none is running. */
  steer(chatId: string, text: string): boolean {
    return this.runner.steer(chatId, text)
  }

  /** The workers running now in every reply, for ⌘K's Running page. */
  runningWorkers(): RunningWorker[] {
    return this.runner.runningWorkers()
  }

  /** Stops one subagent of the running reply, by its hand-off's call ID. False when there's none. */
  stopSubagent(chatId: string, toolCallId: string): Promise<boolean> {
    return this.runner.stopSubagent(chatId, toolCallId)
  }

  /** Answers a running reply's sign-in card (9.7): sign in now, or go on without the server. */
  answerSignIn(chatId: string, serverId: string, signIn: boolean): void {
    this.runner.answerSignIn(chatId, serverId, signIn)
  }

  /** Answers a running reply's question about its folder's `.mcp.json` servers (9.24). */
  answerFolderServers(chatId: string, allow: boolean): void {
    this.runner.answerFolderServers(chatId, allow)
  }

  /**
   * Past a spending limit (14.4), nothing on a model that charges starts until you keep going (the
   * composer asks first) or the day or month ends. `model`: another than the chat's, for this reply.
   * Nor does anything start in a folder whose branch pockagent is updating (15.8, `folderHeld`).
   * From then until the reply starts (or doesn't), the chat counts as starting
   * (`replyingOrStarting`), so an update doesn't begin in the gap: saving the message, or reading a
   * PDF sent with it, can take a while (15.8 review). Resolves to letting that go.
   */
  private async mayStart(chatId: string, model?: ModelRef, pass?: string): Promise<() => void> {
    const chat = await this.deps.store.getChat(chatId)
    // Before anything is saved there: only its hand_off runs a worker (ChatRunner), not this.
    if (chat && isWorker(chat)) throw new Error(WORKER_CHAT_IS_READ_ONLY)
    // Asked once: a pass through the hold is used up by asking (15.9).
    const held = this.heldFolder(chat, pass)
    if (held) throw new Error(held)
    this.starting.set(chatId, (this.starting.get(chatId) ?? 0) + 1)
    let once = false
    const started = (): void => {
      if (once) return
      once = true
      const left = (this.starting.get(chatId) ?? 1) - 1
      if (left) this.starting.set(chatId, left)
      else this.starting.delete(chatId)
    }
    try {
      const of = model ?? chat?.model
      const past = this.deps.spending && of && (await this.deps.spending.stops(of.providerId))
      if (past) throw new Error(pastLimitMessage(past))
    } catch (error) {
      started()
      throw error
    }
    return started
  }

  /** Chats past `mayStart` whose reply hasn't started yet, and how many times (side by side asks twice). */
  private readonly starting = new Map<string, number>()

  /**
   * Why the folder `chat` works in is held (15.8: pockagent is updating its branch), or null. `pass`:
   * the one-use pass for pockagent's own message while it holds it (15.9's conflict fix).
   */
  private heldFolder(chat: Chat | null | undefined, pass?: string): string | null {
    const folder = chat && filesFolder(chat)
    return (folder && this.deps.folderHeld?.(folder, pass)) || null
  }

  /** Answers the running reply's step-limit question (9.5). */
  keepGoing(chatId: string, yes: boolean): void {
    this.runner.keepGoing(chatId, yes)
  }

  /**
   * The approver, saying in the chat's status while a call waits for you ("Needs you", for the
   * chat list and the menu bar icon), and telling you when you aren't looking at the chat (9.1).
   */
  private approveIn(approve: Approver): Approver {
    // How many calls wait in each chat: side by side's two replies can each show a card, and the
    // chat needs you until both are answered.
    const waitingIn = new Map<string, number>()
    return async (request, signal, waiting) => {
      const { chatId } = request
      let asked = false
      // A subagent left running in the background asked while the reply waits on it: it waits
      // again once you've answered, rather than saying the card's tool runs.
      let wasWaiting: Activity | undefined
      try {
        return await approve(request, signal, (again) => {
          asked = true
          const was = this.statuses.get(chatId)
          if (was?.type === 'replying' && was.activity?.type === 'waiting') wasWaiting = was.activity
          waitingIn.set(chatId, (waitingIn.get(chatId) ?? 0) + 1)
          waiting?.(again)
          // What's asking, in its card's words: a harness can ask before its call's row arrives.
          const activity = this.runner.tool(chatId, request.toolCallId) ?? { type: 'tool', name: request.toolName }
          this.statuses.set(chatId, { type: 'replying', needsYou: true, activity })
          if (!this.statuses.isSeen(chatId)) this.deps.onNeedsYou?.(chatId, request.toolName)
        })
      } finally {
        if (asked) {
          const left = (waitingIn.get(chatId) ?? 1) - 1
          if (left > 0) waitingIn.set(chatId, left)
          else waitingIn.delete(chatId)
          if (left === 0 && this.statuses.get(chatId)?.type === 'replying') {
            this.statuses.set(chatId, { type: 'replying', ...(wasWaiting && { activity: wasWaiting }) })
          }
        }
      }
    }
  }

  /**
   * A send or a reply writes several times in a row, so the UI is told once they're done: the chat
   * list reloads, and the open chat is measured again.
   */
  private storeChanged(chatId: string): void {
    if (this.changed.size === 0) setTimeout(() => this.announceChanges())
    this.changed.add(chatId)
  }

  private announceChanges(): void {
    const changed = this.changed
    this.changed = new Set()
    this.deps.emit({ type: 'chats-changed' })
    if (this.viewing && changed.has(this.viewing)) this.measure(this.viewing)
  }

  /** Sends the UI the chat's context size, for the warning above the composer. */
  private measure(chatId: string): void {
    const measurement = ++this.measurements
    this.contextSize(chatId)
      .then((size) => {
        if (measurement === this.measurements) this.deps.emit({ type: 'context-size', chatId, size })
      })
      .catch(() => {
        // The warning stays as it was; it's only an estimate anyway.
      })
  }

  /**
   * Saves your message and starts the reply. `quick` asks for a short one (a quick answer, ⌃⌥Q).
   * `alongside` asks a second model too, side by side (6.9). `format` is the shape the reply has to
   * fit, from a saved prompt (structured output, 6.11). Replies left side by side are settled
   * first: carrying on keeps the one on screen.
   */
  async send(
    chatId: string,
    text: string,
    attachments: AttachmentInput[],
    {
      quick = false,
      alongside,
      format = null,
      editsOnly,
      pass,
      by,
      whenEnded,
      carryOn,
      woke,
    }: {
      quick?: boolean
      alongside?: ModelRef
      format?: ReplyFormat | null
      /** The reply only reads files and edits these (15.9's conflict fix: ChatRunner's Run.editsOnly). */
      editsOnly?: { files: string[] }
      /** The pass through its folder's hold, for the reply pockagent sends while holding it. */
      pass?: string
      /** pockagent wrote it, not you (`byPockagent`). */
      by?: 'pockagent'
      /** Told how the reply ended (ChatRunner's Run.whenEnded). */
      whenEnded?: (ended: ReplyEnded) => void
      /** pockagent's message carrying on after a switch (15.11): its reply doesn't move the chat again. */
      carryOn?: boolean
      /** pockagent's message when what the model waited on is done (Carry on when done). */
      woke?: boolean
    } = {},
  ): Promise<void> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the current reply, or stop it first.')
    // Refused before anything's saved: `notStarted`, so pockagent's own message tries again later.
    const started = await this.mayStart(chatId, undefined, pass).catch((error: Error) => {
      throw Object.assign(error, { notStarted: true })
    })
    try {
      if (alongside) (await this.mayStart(chatId, alongside))()
      await this.sendNow(chatId, text, attachments, {
        quick,
        alongside,
        format,
        editsOnly,
        by,
        whenEnded,
        carryOn,
        woke,
      })
    } finally {
      started()
    }
  }

  /** `send` once it may start. */
  private async sendNow(
    chatId: string,
    text: string,
    attachments: AttachmentInput[],
    {
      quick,
      alongside,
      format,
      editsOnly,
      by,
      whenEnded,
      carryOn,
      woke,
    }: {
      quick: boolean
      alongside?: ModelRef
      format: ReplyFormat | null
      editsOnly?: { files: string[] }
      by?: 'pockagent'
      whenEnded?: (ended: ReplyEnded) => void
      carryOn?: boolean
      woke?: boolean
    },
  ): Promise<void> {
    const { store, emit } = this.deps
    // A PDF's or Office file's text is read once, here, and saved with it, for the model. Audio
    // was transcribed when you attached it.
    const saved = await Promise.all(
      attachments.map(async (a) => {
        if (a.kind === 'audio') return { ...a, text: a.audio?.transcript ?? '' }
        // Described when you asked, for models that can't see (describeImage).
        if (a.kind === 'image' && a.description) return { ...a, text: a.description }
        if (a.kind === 'pdf') {
          const { info, text } = await (this.deps.readPdf ?? readPdf)(a.name, a.data)
          return { ...a, pdf: info, text }
        }
        const format = a.kind === 'document' ? documentFormat(a.name) : null
        if (!format) return a
        const read = this.deps.readDocument ?? (async (...args: Parameters<typeof readZipped>) => readZipped(...args))
        const { info, text } = await read(a.name, format, a.data)
        // What it was exported from (Read with Pages, 8.11) isn't in the file itself.
        return { ...a, document: { ...info, ...(a.document?.from && { from: a.document.from }) }, text }
      }),
    )
    const last = (await store.listMessages(chatId)).at(-1)
    if (last?.comparedWith) await store.settleComparison(last.id)
    const message = await store.addMessage({
      chatId,
      role: 'user',
      parts: carryOn
        ? [{ type: 'text', text, by: 'pockagent', carryOn }]
        : woke
          ? [{ type: 'text', text, by: 'pockagent', woke }]
          : textParts(text, by),
      attachments: saved,
      format: format && { name: format.name, schema: format.schema, ...(format.action && { action: format.action }) },
    })
    emit({ type: 'message-added', message })

    // Until a model writes a title, the chat is named after its first message.
    const chat = await store.getChat(chatId)
    // Not after pockagent's own message (15.9): the chat isn't about rebasing.
    if (chat?.titleSource === 'pending' && chat.title === 'New chat' && !by) {
      const fallback = firstLine(text, 50) || attachments[0]?.name || 'New chat'
      await store.updateChat(chatId, { title: fallback })
    }
    // Carrying on in an archived chat brings it back to the list, where you can find it again, and
    // so does carrying on in a snoozed one: you're back on it.
    if (chat?.archivedAt) await store.setArchived(chatId, false)
    if (chat?.snoozedUntil && !by) await store.setSnoozed([chatId], null)
    this.runner.start(chatId, {
      quick,
      alongside,
      ...(editsOnly && { editsOnly }),
      ...(whenEnded && { whenEnded }),
      ...(carryOn && { carriesOn: true }),
    })
  }

  /**
   * Refuses to answer pockagent's message again, or carry on its reply (15.9): it belonged to a
   * rebase that's over, and sent again it would edit files outside one, in the chat's own mode.
   */
  private async notPockagents(chatId: string, message: Message): Promise<void> {
    const asked =
      message.role === 'assistant'
        ? (await this.deps.store.listMessages(chatId)).find((m) => m.id === message.parentId)
        : message
    if (byPockagent(asked))
      throw new Error(
        'That reply was pockagent’s conflict fix, which is over. Update the branch again to fix them again.',
      )
  }

  /** Keeps one of two replies side by side: the chat carries on from it, and the other is a version. */
  async keep(chatId: string, messageId: string): Promise<void> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for both replies, or stop them, first.')
    await this.deps.store.settleComparison(messageId)
    await this.deps.store.setLeaf(chatId, messageId)
    this.deps.emit({ type: 'messages-changed', chatId })
  }

  /**
   * Writes a reply again: the last one, or `messageId`, with the chat's model or `model` (Rerun
   * with model, which leaves the chat's own alone). The new one goes beside it as another
   * version, so the old one and anything after it stay a ‹ › away. A failed reply is replaced
   * instead (Retry), since there's nothing in it to go back to; one whose tools ran goes on from
   * them, so nothing runs twice (9.2), unless `fromStart`. With your message last, it's answered.
   * `asksFirst`: carrying on after a link-project note whose reply read outside text (Run.asksFirst).
   */
  async regenerate(
    chatId: string,
    messageId?: string,
    model?: ModelRef,
    fromStart = false,
    asksFirst = false,
  ): Promise<void> {
    if (this.runner.isRunning(chatId)) return
    const { store, emit } = this.deps
    const reply = messageId
      ? (await this.upTo(chatId, messageId))?.at(-1)
      : (await store.listMessages(chatId)).findLast((m) => m.role !== 'summary')
    if (!reply) return
    await this.notPockagents(chatId, reply)
    // Written again after a switch (15.11): as the first was, it doesn't move the chat again.
    const asked =
      reply.role === 'assistant' ? (await store.listMessages(chatId)).find((m) => m.id === reply.parentId) : reply
    const carriesOn = !!asked?.parts.some((p) => p.type === 'text' && p.carryOn) || undefined
    const started = await this.mayStart(chatId, model)
    try {
      if (reply.comparedWith) await store.settleComparison(reply.id)
      const failed = reply.role === 'assistant' && reply.status === 'error'
      if (failed && !fromStart && finishedTools(reply.parts).length > 0) {
        this.runner.start(chatId, { model, resuming: reply, carriesOn })
        return
      }
      if (failed) await store.deleteMessagesFrom(chatId, reply.id)
      else if (reply.role === 'assistant') await store.setLeaf(chatId, reply.parentId)
      emit({ type: 'messages-changed', chatId })
      this.runner.start(chatId, { model, carriesOn, ...(asksFirst && { asksFirst }) })
    } finally {
      started()
    }
  }

  /**
   * "Keep as reply" on a replay in the inspector: its reply goes beside the reply it replayed, as
   * another version with its own model, thinking level and usage, and the chat shows it.
   */
  async keepReplay(replay: RecordedRequest): Promise<void> {
    const { chatId, messageId } = replay.label
    if (replay.label.kind !== 'replay' || !messageId) throw new Error('Only a replay can be kept as a reply.')
    if (replay.error || replay.duration === undefined) throw new Error('Only a replay that finished can be kept.')
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, first.')
    const { store, emit } = this.deps
    const chat = await store.getChat(chatId)
    if (chat && isWorker(chat)) throw new Error(WORKER_CHAT_IS_READ_ONLY)
    const original = (await this.upTo(chatId, messageId))?.at(-1)
    if (!original) throw new Error('That reply is no longer on screen in its chat.')
    const { text, reasoning } = replyOf(replay)
    const parts: MessagePart[] = [
      ...(reasoning ? [{ type: 'reasoning' as const, text: reasoning }] : []),
      ...(text ? [{ type: 'text' as const, text }] : []),
    ]
    const added = await store.addMessage({
      chatId,
      role: 'assistant',
      parts,
      model: replay.model,
      usage: replay.usage ?? null,
      parentId: original.parentId,
    })
    const asked = recordedReasoning(replay.call)
    if (asked !== 'provider-default') {
      await store.updateMessage(added.id, {
        reasoning: { asked, sent: sentReasoning(replay.body)?.level ?? null },
      })
    }
    emit({ type: 'messages-changed', chatId })
  }

  /** Chats whose reply the Mac's sleep stopped (12.26), to carry on when it wakes. */
  private slept: string[] = []

  /**
   * The Mac is going to sleep (12.26): stops the replies that are streaming, cleanly, before the
   * connection drops under them, to carry on when it wakes. A tool waiting for your yes waits on.
   */
  async sleep(): Promise<void> {
    // Read after the wait: a second sleep meanwhile has added its own.
    const stopped = await this.runner.stopForSleep()
    this.slept = [...new Set([...this.slept, ...stopped])]
  }

  /** The Mac is awake and back online (12.26): carries on each reply its sleep stopped, by itself. */
  async wake(): Promise<void> {
    this.runner.woke()
    // Each stays slept (busy, for Carry on when done) till its reply has started again.
    for (const chatId of [...this.slept]) {
      await this.carryOn(chatId).catch(() => {})
      this.slept = this.slept.filter((id) => id !== chatId)
    }
  }

  /**
   * Carries on a reply the Mac's sleep stopped: from its finished tool calls (9.2's way, so none runs
   * twice), from the text it wrote (as Continue does), or, with neither, from the start.
   */
  private async carryOn(chatId: string): Promise<void> {
    if (this.runner.isRunning(chatId)) return
    const { store, emit } = this.deps
    const messages = await store.listMessages(chatId)
    const last = messages.at(-1)
    if (last?.role !== 'assistant') return
    // pockagent's conflict fix ended with the reply, and the rebase was put back.
    if (byPockagent(messages.find((m) => m.id === last.parentId))) return
    // A Continue that sleep stopped is cut off again, as it was: Continue once more.
    if (last.status === 'complete' && last.finishReason === 'length') return this.continueReply(chatId)
    if (last.status !== 'stopped' || last.finishReason !== 'slept') return
    // Its folder's branch is being updated (15.8): it stays stopped, with Retry, rather than start
    // under a rebase.
    if (this.heldFolder(await store.getChat(chatId))) return
    if (finishedTools(last.parts).length > 0) return void this.runner.start(chatId, { resuming: last })
    if (messageText(last).trim()) return void this.runner.start(chatId, { continuing: last })
    await store.deleteMessagesFrom(chatId, last.id)
    emit({ type: 'messages-changed', chatId })
    this.runner.start(chatId)
  }

  /** Asks the model to carry on with a reply that hit its output limit, adding to the same reply. */
  async continueReply(chatId: string): Promise<void> {
    if (this.runner.isRunning(chatId)) return
    const last = (await this.deps.store.listMessages(chatId)).at(-1)
    if (last?.role !== 'assistant' || last.finishReason !== 'length') return
    await this.notPockagents(chatId, last)
    const started = await this.mayStart(chatId)
    this.runner.start(chatId, { continuing: last })
    started()
  }

  /**
   * Edits one of your messages and asks again. The edit is a new message beside the old one (a
   * branch), with the same attachments, so the old one and everything after it stay, one ‹ › away.
   */
  async edit(chatId: string, messageId: string, text: string): Promise<void> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, before editing.')
    const { store, emit } = this.deps
    const original = (await store.listMessages(chatId)).find((m) => m.id === messageId)
    if (original?.role !== 'user' || byPockagent(original))
      throw new Error('Only your own messages on screen can be edited.')
    const started = await this.mayStart(chatId)
    try {
      await store.addMessage({
        chatId,
        role: 'user',
        parts: textParts(text),
        parentId: original.parentId,
        attachmentsFrom: original.id,
        // An edit asks for the same shape of reply as the message it replaces.
        format: original.format,
      })
      emit({ type: 'messages-changed', chatId })
      this.runner.start(chatId)
    } finally {
      started()
    }
  }

  /**
   * Deletes the version of a message on screen and everything below it on its branch (6.28), and
   * shows the version before it. Resolves to what Undo needs, and how many messages went with it.
   */
  async deleteVersion(chatId: string, messageId: string): Promise<{ deleted: DeletedVersion; below: number }> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, before deleting.')
    const message = (await this.deps.store.listMessages(chatId)).find((m) => m.id === messageId)
    if (!message) throw new Error('Only a version on screen can be deleted.')
    if (message.comparedWith) throw new Error('Keep one of the two replies first.')
    const deleted = await this.deps.store.deleteVersion(chatId, messageId)
    this.deps.emit({ type: 'messages-changed', chatId })
    return { deleted, below: deleted.messageIds.length - 1 }
  }

  /** Undo for deleteVersion: puts the version back and shows it. */
  async restoreVersion(chatId: string, deleted: DeletedVersion): Promise<void> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, before putting it back.')
    await this.deps.store.restoreVersion(chatId, deleted)
    this.deps.emit({ type: 'messages-changed', chatId })
  }

  /**
   * Sends a PDF already in a chat as its text from now on, or as the file again (6.22). Its text was
   * saved when it was sent, so nothing is read again. Every later request is smaller, but the first
   * one changes from that message on, so it misses the prompt cache there.
   */
  async sendPdfAsText(attachmentId: string, asText: boolean): Promise<void> {
    const changed = await this.deps.store.setPdfAsText(attachmentId, asText)
    if (!changed) throw new Error('That PDF is no longer in the chat.')
    this.deps.emit({ type: 'messages-changed', chatId: changed.chatId })
  }

  /**
   * Sends a Word or PowerPoint file already in a chat with or without its pictures from now on
   * (8.10). Like switching a PDF to text, the request changes from that message on, so the next
   * reply misses the prompt cache there.
   */
  async sendPictures(attachmentId: string, send: boolean): Promise<void> {
    const changed = await this.deps.store.setDocumentPictures(attachmentId, send)
    if (!changed) throw new Error('That file is no longer in the chat.')
    this.deps.emit({ type: 'messages-changed', chatId: changed.chatId })
  }

  /**
   * Sends a long document whole from now on, or has it searched again (9.18). Like sendPictures,
   * the next reply misses the prompt cache from that message on.
   */
  async sendWhole(attachmentId: string, whole: boolean): Promise<void> {
    const changed = await this.deps.store.setSendWhole(attachmentId, whole)
    if (!changed) throw new Error('That file is no longer in the chat.')
    this.deps.emit({ type: 'messages-changed', chatId: changed.chatId })
  }

  /** Bookmarks a message or an image in one (11.12), or takes it off. */
  async setBookmark(target: BookmarkTarget, on: boolean): Promise<void> {
    const changed = await this.deps.store.setBookmark(target, on)
    if (!changed)
      throw new Error(target.kind === 'image' ? 'That image is no longer in the chat.' : 'That message is gone.')
    this.deps.emit({ type: 'messages-changed', chatId: changed.chatId })
  }

  /**
   * Has a model that can see describe an image, for models that can't (6.29): the small model
   * beside your model for new chats, or the chat's, if it sees (pickDescriber). Its cost goes under
   * `chatId` ('' for a new chat). Resolves to the description.
   */
  async describeImage(chatId: string, image: { mediaType: string; data: Uint8Array }): Promise<string> {
    const { store, providers } = this.deps
    const chat = chatId ? await store.getChat(chatId) : null
    const describer = pickDescriber(await providers.listedModels(), [
      await providers.defaultModel(),
      chat?.model ?? null,
    ])
    const models = await providers.models()
    if (!describer) throw new Error('No connected model can see images, so none can describe this one.')
    const description = await describeImage(
      await providers.languageModel(describer, { kind: 'description', chatId }),
      image,
      leastThinking(models.find((m) => sameModel(m, describer))),
    )
    if (!description) throw new Error('The model didn’t describe it. Try again.')
    return description
  }

  /** Describes an image already in a chat (describeImage), and saves it to be sent in its place. */
  async describeSentImage(attachmentId: string): Promise<void> {
    const { store, emit } = this.deps
    const owner = await store.attachmentOwner(attachmentId)
    const image = owner?.kind === 'image' ? await store.getAttachmentData(attachmentId) : null
    if (!owner || !image) throw new Error('That image is no longer in the chat.')
    await store.setAttachmentText(attachmentId, await this.describeImage(owner.chatId, image))
    emit({ type: 'messages-changed', chatId: owner.chatId })
  }

  /** Shows the version of `messageId` before it (`step` -1) or after it (1), and its branch. */
  async switchBranch(chatId: string, messageId: string, step: 1 | -1): Promise<void> {
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, before switching.')
    const siblings = await this.deps.store.siblingsOf(messageId)
    const next = siblings[siblings.indexOf(messageId) + step]
    if (!next) return
    await this.deps.store.showBranch(chatId, next)
    this.deps.emit({ type: 'messages-changed', chatId })
  }

  /** Shows the branch a message is on, if it isn't the one on screen: for a search hit. */
  async reveal(chatId: string, messageId: string): Promise<void> {
    if (this.runner.isRunning(chatId)) return
    if ((await this.deps.store.listMessages(chatId, { compared: true })).some((m) => m.id === messageId)) return
    await this.deps.store.showBranch(chatId, messageId)
    this.deps.emit({ type: 'messages-changed', chatId })
  }

  /**
   * The messages on screen, plus the replies streaming in this chat so far, and a reply side by
   * side with another followed by that one.
   */
  async listMessages(chatId: string): Promise<Message[]> {
    return this.runner.withLiveParts(chatId, await this.deps.store.listMessages(chatId, { compared: true }))
  }

  /**
   * The messages on screen up to and including `messageId`, as its own request had them: a reply
   * side by side with the one on the branch takes that one's place. Null if it isn't on screen.
   */
  private async upTo(chatId: string, messageId: string): Promise<Message[] | null> {
    const { store } = this.deps
    const branch = await store.listMessages(chatId)
    const at = branch.findIndex((m) => m.id === messageId)
    if (at >= 0) return branch.slice(0, at + 1)
    const beside = branch.findIndex((m) => m.comparedWith === messageId)
    const other = (await store.listMessages(chatId, { compared: true })).find((m) => m.id === messageId)
    return beside >= 0 && other ? [...branch.slice(0, beside), other] : null
  }

  /**
   * How full the chat is for its model, or null when the model's limit isn't known. With pins, also
   * how much of it they and the rest of the system prompt take, which compaction can't shrink.
   */
  async contextSize(chatId: string): Promise<ContextSize | null> {
    const next = await this.nextRequest(chatId)
    if (!next?.limits) return null
    const measured = measureContext((await this.sizeOf(next)).tokens, next.limits)
    // A harness carrying on its session makes its own room (compaction.md): no bar warns of it.
    const size = this.runner.carriesOnNext(next.chat, next.messages) ? { ...measured, level: 'ok' as const } : measured
    const pins = await this.deps.store.listPins(chatId)
    if (pins.length === 0) return size
    const instructions = estimateTextTokens(next.context.instructions ?? '')
    return { ...size, pins: { tokens: estimateTextTokens(pinnedText(pins)), instructions } }
  }

  /** What Chat info needs from main: where the tokens of the chat's next request would go. */
  async info(chatId: string): Promise<ChatInfo | null> {
    const next = await this.nextRequest(chatId)
    if (!next) return null
    const { tokens, counted } = await this.sizeOf(next)
    return {
      breakdown: estimateBreakdown(next.context),
      size: { tokens, counted, limit: next.limits ? roomToSend(next.limits) : null },
      canCount: this.deps.providers.counting(next.chat.model.providerId).exact,
      noTools: this.runner.noTools(next.chat, next.chat.model),
      biggest: this.biggestMessages(next),
      memory: next.chat.usesMemory ? await this.memorySize() : null,
    }
  }

  /** How many facts your memory has, and roughly what they add to a request. */
  private async memorySize(): Promise<{ facts: number; tokens: number }> {
    const facts = await this.deps.store.listMemories()
    return { facts: facts.length, tokens: memoryTokens(facts) }
  }

  /**
   * The messages that take the most of the next request, each measured as that request sends it: a
   * reply as its text and tool calls, your message with its attachments, each PDF as the file or
   * its text the way the whole chat's PDFs share the model's page limit (6.23). Only those after the
   * latest summary are sent.
   */
  private biggestMessages({ context }: NextRequest, count = 3): ChatInfo['biggest'] {
    const sizes = new Map<string, number>()
    context.messages.forEach((message, i) => {
      const id = context.messageIds[i]!
      sizes.set(id, (sizes.get(id) ?? 0) + estimateTokens({ instructions: undefined, messages: [message] }))
    })
    return [...sizes]
      .map(([messageId, tokens]) => ({ messageId, tokens }))
      .filter((s) => s.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, count)
  }

  /**
   * Sends a reply's request again with another model, reasoning level or system prompt, for the
   * inspector, where the request recorder shows it as a Replay. Nothing is saved to the chat. The
   * record leaves attachments out, so the request is rebuilt from the messages before the reply,
   * as they were when it was sent. Resolves once the reply has finished; a failed call shows as
   * the replay's error.
   */
  async replay(of: Pick<RecordedRequest, 'id' | 'label' | 'startedAt'>, options: ReplayOptions): Promise<void> {
    const { chatId, messageId } = of.label
    if (!canReplay(of.label) || !messageId) throw new Error('Only a reply’s request can be sent again.')
    const chat = await this.deps.store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const messages = await this.upTo(chatId, messageId)
    if (!messages) throw new Error('That reply is no longer in the chat, so its request can’t be rebuilt.')
    // Compact saves its summary above your latest message, so one written after the request can
    // sit before the reply. The request didn't have it.
    const before = messages.slice(0, -1).filter((m) => m.role !== 'summary' || m.createdAt <= of.startedAt)
    const context = await this.runner.contextOf(chat, before)
    const run = randomUUID()
    const label: RequestLabel = { kind: 'replay', chatId, messageId, replays: of.id, run }
    const controller = new AbortController()
    this.replays.set(run, controller)
    try {
      const result = streamText({
        model: await this.deps.providers.languageModel(options.model, label),
        instructions: options.instructions.trim() || undefined,
        messages: context.messages,
        reasoning: options.reasoning,
        abortSignal: controller.signal,
        maxRetries: 0,
        onError: () => {}, // the recorder keeps the error with the replay
      })
      await result.consumeStream({ onError: () => {} })
    } finally {
      this.replays.delete(run)
    }
  }

  /** Stops a replay that's still running. The recorder marks it as stopped. */
  stopReplay(run: string): void {
    this.replays.get(run)?.abort()
  }

  /** The chat's next request, counted exactly by its provider. Null when the provider can't count. */
  async countTokens(chatId: string): Promise<number | null> {
    const next = await this.nextRequest(chatId)
    if (!next) throw new Error('That chat no longer exists.')
    // The tools' definitions are sent too, so they're counted (9.4).
    const { chat } = next
    const tools = toSdkTools(this.runner.toolsFor(chat.model, chat), this.runner.searchFor(chat, chat.model)?.tools)
    return this.deps.providers.countTokens(chat.model, { ...next.context, tools })
  }

  /** What the chat's next request would send, and its model's limits when they're known. */
  private async nextRequest(chatId: string): Promise<NextRequest | null> {
    const { store, providers } = this.deps
    const chat = await store.getChat(chatId)
    if (!chat) return null
    const model = (await providers.models()).find((m) => sameModel(m, chat.model))
    const messages = await store.listMessages(chatId)
    return { chat, messages, context: await this.runner.contextOf(chat, messages), limits: model?.limits }
  }

  private sizeOf({ chat, messages, context }: NextRequest): Promise<ChatSize> {
    return this.runner.sizeOf(chat, messages, chat.model, context)
  }

  /** A short summary of the chat so far, written by a small model. */
  async summarise(chatId: string): Promise<string> {
    const chat = await this.deps.store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    return (await this.summaryOf(chat)).text
  }

  /**
   * A few sentences on where you left off, for coming back to a long chat (6.20), written by a
   * small model. Shown in the note, never saved or sent on.
   */
  async recap(chatId: string): Promise<string> {
    const chat = await this.deps.store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    return (await this.summaryOf(chat, { recap: true })).text
  }

  /** The chat on screen summed up, folding in a compaction summary if it has one. */
  private async summaryOf(chat: Chat, options: { recap?: boolean } = {}): Promise<Summary> {
    const { store } = this.deps
    const chatId = chat.id
    const saved = await store.listMessages(chatId)
    // Your custom instructions steer replies, not what the chat was about, so they're left out.
    const { messages } = await buildContext({
      messages: saved,
      systemPrompt: '',
      loadAttachment: (id) => store.getAttachmentData(id),
    })
    if (messages.length === 0) throw new Error('There’s nothing to summarise yet.')
    // In a compacted chat, buildContext starts after the summary, so fold the summary in.
    const summary = saved[latestSummary(saved)]
    const previous = summary ? messageText(summary) : undefined
    return this.summariser.summarise({ chatId, chatModel: chat.model, messages, previous, ...options })
  }

  /**
   * A new chat with the messages on screen up to and including `messageId`, their attachments, and
   * the chat's settings and pins, so you can go another way from there. Resolves to the new chat.
   * The old one stays as it was.
   */
  async fork(chatId: string, messageId: string): Promise<Chat> {
    const { store } = this.deps
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const messages = await this.upTo(chatId, messageId)
    if (!messages) throw new Error('That message is no longer on screen in its chat.')
    const fork = await this.copyChat(chat, `Fork: ${chat.title}`)
    for (const m of messages) {
      if (m.status === 'streaming') continue
      // What it cost stays with the chat that paid for it.
      const copy = await store.addMessage({
        chatId: fork.id,
        role: m.role,
        parts: withoutWorkers(m.parts),
        model: m.model,
        status: m.status,
        attachmentsFrom: m.id,
        folder: m.folder,
      })
      await store.updateMessage(copy.id, {
        error: m.error,
        errorAction: m.errorAction,
        finishReason: m.finishReason,
        reasoning: m.reasoning,
      })
    }
    return (await store.getChat(fork.id))!
  }

  /**
   * Starts a new chat from a summary of this one (chunked if it's long: Summariser), with the
   * chat's settings and pins, and archives this one. For a chat that's grown expensive to carry on.
   */
  async moveToNewChat(chatId: string): Promise<Chat> {
    const { store } = this.deps
    if (this.runner.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, first.')
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const summary = await this.summaryOf(chat)
    // Carrying on, it still came from where this one did (start_chat); a fork says its own source.
    const moved = await this.copyChat(chat, chat.title, chat.startedFrom)
    await store.addMessage({
      chatId: moved.id,
      role: 'summary',
      parts: textParts(summary.text),
      model: summary.model,
      usage: summary.usage,
    })
    await store.setArchived(chatId, true)
    if (chat.pinned !== null) await this.movePin(chatId, moved.id)
    return (await store.getChat(moved.id))!
  }

  /** A bookmarked chat's place (`pinned`) goes to `to`, which carries on from it. */
  private async movePin(from: string, to: string): Promise<void> {
    const { store } = this.deps
    await store.setPinned(to, true)
    const order = (await store.listChats())
      .filter((c) => c.pinned !== null && c.id !== to)
      .sort((a, b) => a.pinned! - b.pinned!)
      .map((c) => (c.id === from ? to : c.id))
    await store.orderPinned(order)
    await store.setPinned(from, false)
  }

  /**
   * A new chat with `chat`'s model, level, system prompt, persona, folder, whether Claude Code
   * works in it, its mode and its own worktree (forked), tags, memory switch and pins.
   */
  private async copyChat(chat: Chat, title: string, startedFrom: string | null = null): Promise<Chat> {
    const { store } = this.deps
    const { systemPrompt, reasoning, personaId, folder, worksInFolder, harnessMode, tags } = chat
    const copy = await store.createChat(chat.model, {
      systemPrompt,
      reasoning,
      personaId,
      folder,
      worksInFolder,
      harnessMode,
      tags,
      startedFrom,
    })
    await store.updateChat(copy.id, { title, titleSource: 'user', usesMemory: chat.usesMemory })
    // In its own worktree, the copy gets one of its own with the same files, its replies' changes
    // and all; one wanted but not made yet, or one that can't be forked, is made on its first reply.
    if (chat.worktree) {
      const forked =
        chat.worktree !== 'new' ? await this.deps.worktrees?.fork(chat.worktree, copy.id).catch(() => null) : null
      await store.updateChat(copy.id, { worktree: forked ?? 'new' })
    }
    for (const pin of await store.listPins(chat.id)) {
      await store.addPin(copy.id, { name: pin.name, text: pin.text, messageId: null })
    }
    return copy
  }

  /**
   * Starts over (/clear), saved now: a new chat in the same place with nothing in the context. The
   * same project, model, thinking level, mode, persona, tools, tags and memory switch, and the same
   * choice of its own worktree. One made goes to the new chat, branch and all, so the work carries
   * on, and the old chat works in the project's folder, as if you'd left the worktree; one wanted
   * but not made yet is wanted by the new chat too. Not while something works in the worktree: a
   * reply, its being made again, or a merge waiting on its branch.
   */
  async startOver(chatId: string): Promise<Chat> {
    const { store, emit } = this.deps
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const tree = chat.worktree && chat.worktree !== 'new' ? chat.worktree : null
    if (tree && this.runner.isRunning(chatId))
      throw new Error('Wait for the reply, or stop it, before starting over: its worktree goes to the new chat.')
    if (tree && this.deps.worktrees?.isMaking(chatId))
      throw new Error('Wait for its worktree to be made before starting over.')
    const waiting = tree && this.deps.mergeWaiting?.(chatId)
    if (waiting)
      throw new Error(`pockagent is waiting to merge #${waiting} from this chat’s branch. Cancel that first.`)
    const fresh = await store.createChat(chat.model, {
      systemPrompt: chat.systemPrompt,
      reasoning: chat.reasoning,
      personaId: chat.personaId,
      folder: chat.folder,
      webSearch: chat.webSearch,
      mcpOff: chat.mcpOff,
      tools: chat.tools,
      worksInFolder: chat.worksInFolder,
      harnessMode: chat.harnessMode,
      temporary: chat.temporary,
      tags: chat.tags,
      ...(chat.worktree && { worktree: chat.worktree }),
    })
    if (!chat.usesMemory) await store.updateChat(fresh.id, { usesMemory: false })
    // Its session was in the worktree: its next reply starts one in the folder.
    if (tree) await store.updateChat(chatId, { worktree: null, harnessSession: null })
    if (tree && chat.temporary) this.handedOver.set(chatId, { to: fresh.id, path: tree.path })
    emit({ type: 'chats-changed' })
    return (await store.getChat(fresh.id))!
  }

  /**
   * Brings back a chat you deleted (Undo). A temporary chat that started over gets its worktree back
   * from the one it went to, while that's temporary, still has it and isn't replying: Undo opens
   * the old chat, which leaves the new one, and a temporary chat you leave is deleted, so the work
   * would go with it.
   */
  async restoreChat(chatId: string): Promise<void> {
    const { store, emit } = this.deps
    await store.restoreChat(chatId)
    const handed = this.handedOver.get(chatId)
    this.handedOver.delete(chatId)
    if (!handed || this.runner.isRunning(handed.to)) return
    const [chat, fresh] = await Promise.all([store.getChat(chatId), store.getChat(handed.to)])
    const tree = fresh?.temporary ? fresh.worktree : null
    if (!chat || chat.worktree || !tree || tree === 'new' || tree.path !== handed.path) return
    await store.updateChat(handed.to, { worktree: null, harnessSession: null })
    await store.updateChat(chatId, { worktree: tree })
    emit({ type: 'chats-changed' })
  }

  /** Summarises the chat's older messages now, rather than waiting until it nearly doesn't fit. */
  async compact(chatId: string, keep?: string): Promise<void> {
    await this.runner.compact(chatId, keep)
  }

  stop(chatId: string): void {
    this.runner.stop(chatId)
  }

  /** How many background tasks (9.14) are running, for the menu bar. */
  runningTasks(): number {
    return this.runner.runningTasks()
  }

  /** How many replies are running, background tasks (`runningTasks`) left out. */
  runningReplies(): number {
    return this.runner.running().length - this.runner.runningTasks()
  }

  /** Stops every reply, for quitting. */
  stopAll(): Promise<void> {
    return this.runner.stopAll()
  }

  isRunning(chatId: string): boolean {
    return this.runner.isRunning(chatId)
  }

  /** A reply running, or about to (past `mayStart`): what Update branch's hold waits for (15.8). */
  replyingOrStarting(chatId: string): boolean {
    return this.runner.isRunning(chatId) || this.starting.has(chatId)
  }

  /**
   * A reply running or about to, a summary, or a reply the Mac's sleep stopped that carries on when
   * it wakes: a message pockagent sends waits for it (Carry on when done).
   */
  busy(chatId: string): boolean {
    return this.replyingOrStarting(chatId) || isBusy(this.statuses.get(chatId)) || this.slept.includes(chatId)
  }

  /** What the chat is doing now (shared/chat-status.ts), or null. */
  status(chatId: string): ChatStatus | null {
    return this.statuses.get(chatId)
  }

  /** The chat on screen and those with a reply running, which Keep chats (7.3) mustn't erase. */
  inUse(): string[] {
    return [...new Set([...(this.viewing ? [this.viewing] : []), ...this.runner.running()])]
  }

  /**
   * Asks the chat's model `question` on the side (/btw), even mid-reply: it answers with the whole
   * chat in view, and nothing goes in the chat. Its answer comes as `aside` events under `id`,
   * which the window gives so it knows its own from the first. A new one stops the chat's last,
   * and closing one stops it, even before it starts. Past a spending limit, it doesn't start.
   */
  async askAside(chatId: string, id: string, question: string): Promise<void> {
    const { store, emit } = this.deps
    if (!question.trim()) throw new Error('Ask something after /btw.')
    // Kept before anything is awaited, so a close that comes meanwhile stops it.
    this.stopAside(chatId)
    const stop = new AbortController()
    const entry = { aside: { chatId, id, question: question.trim(), text: '', state: 'streaming' } as Aside, stop }
    this.asides.set(chatId, entry)
    const update = (patch: Partial<Aside>): void => {
      if (this.asides.get(chatId) !== entry) return
      entry.aside = { ...entry.aside, ...patch }
      emit({ type: 'aside', aside: entry.aside })
    }
    let chat: Chat | null
    try {
      chat = await store.getChat(chatId)
      if (!chat) throw new Error('That chat no longer exists.')
      if (!(await store.listMessages(chatId)).length) throw new Error('A side question is about a chat with messages.')
      const past = this.deps.spending && (await this.deps.spending.stops(chat.model.providerId))
      if (past) throw new Error(pastLimitMessage(past))
    } catch (error) {
      if (this.asides.get(chatId) === entry) this.asides.delete(chatId)
      throw error
    }
    if (stop.signal.aborted) return
    update({})
    void this.runner
      .askAside(chat, question, stop.signal, (text) => update({ text }))
      .then(
        async ({ text, wantedTool }) => {
          // Added, Claude Code or Codex would start its session over: it isn't offered.
          const now = await store.getChat(chatId)
          const keeps = !!now && this.runner.carriesOnNext(now, await store.listMessages(chatId))
          update({ text, state: 'done', ...(wantedTool && { wantedTool }), ...(keeps && { keepsSession: true }) })
        },
        (error: Error) => update({ state: 'failed', error: describeError(error) }),
      )
  }

  /** Stops the chat's side question (`id`, or whichever it is) and forgets it: its card was closed. */
  stopAside(chatId: string, id?: string): void {
    const entry = this.asides.get(chatId)
    if (!entry || (id && entry.aside.id !== id)) return
    entry.stop.abort()
    this.asides.delete(chatId)
  }

  /**
   * Adds a side question and its answer to the chat, as your message and a reply, so what follows
   * sees them. Only once it's answered, not during a reply, and not where Claude Code or Codex
   * carries on a session, which would start over from the chat for its next reply.
   */
  async addAside(chatId: string, id: string): Promise<void> {
    const { store, emit } = this.deps
    const entry = this.asides.get(chatId)
    if (entry?.aside.id !== id || entry.aside.state !== 'done' || !entry.aside.text)
      throw new Error('That side question isn’t answered.')
    if (this.runner.isRunning(chatId))
      throw new Error('Wait for the reply, or stop it, before adding this to the chat.')
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    if (this.runner.carriesOnNext(chat, await store.listMessages(chatId)))
      throw new Error('Added, Claude Code or Codex would start its session over. Copy the answer instead.')
    await store.addMessage({ chatId, role: 'user', parts: textParts(entry.aside.question) })
    await store.addMessage({
      chatId,
      role: 'assistant',
      parts: textParts(entry.aside.text),
      model: chat.model,
      status: 'complete',
    })
    this.asides.delete(chatId)
    emit({ type: 'messages-changed', chatId })
  }

  async deleteChat(chatId: string): Promise<void> {
    this.stopAside(chatId)
    this.requestsInFlight.forget(chatId)
    this.runner.stop(chatId)
    await this.deps.store.deleteChat(chatId)
    this.statuses.set(chatId, null)
  }

  setViewing(chatId: string | null): void {
    this.viewing = chatId
    this.statuses.setViewing(chatId)
    if (chatId) this.measure(chatId)
  }

  /** Measures the open chat again, after a change outside it that every request carries: your memory. */
  measureViewing(): void {
    if (this.viewing) this.measure(this.viewing)
  }

  /** Call when the window appears. */
  markSeen(): void {
    this.statuses.markSeen()
  }

  /**
   * A snoozed chat came back (core/chats/snoozes.ts): unread, as a new reply is, unless you're
   * looking at it or something's already showing. Says whether you weren't looking.
   */
  cameBack(chatId: string): boolean {
    if (this.statuses.isSeen(chatId)) return false
    if (!this.statuses.get(chatId)) this.statuses.set(chatId, { type: 'unread' })
    return true
  }

  getStatuses(): Record<string, ChatStatus> {
    return this.statuses.all()
  }
}
