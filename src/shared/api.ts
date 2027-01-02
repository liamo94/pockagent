import type { ReviewKind } from './review'
import type { AudioService } from './dictation'
import type { ToolGroup } from './model-tools'
import type { ImageMaker } from './made-images'
import type { Comparison, Embedder } from './embeddings'
import type { KnowledgeFileInfo, KnowledgeStatus } from './knowledge'
import type { CameFrom } from './came-from'
import type { ChatFilter } from './chat-filter'
import type { Picks } from './frecency'
import type { HandoffAppId, HandoffChoice } from './handoff'
import type { OpenInAppId, OpenInChoice } from './open-in'
import type { BranchDetails, BranchDetailsList } from './branch-list'
import type { BranchPullRequests, BranchRef, BranchStatus, PullResult, SwitchResult, UpdateResult } from './git'
import type { FixIt, GitHubPlace, PullRequestCheck } from './github'
import type { MergeMethod, MergeRequest } from './merges'
import type { CarryOn } from './waiting'
import type { RunningWorker } from './hand-offs'
import type { ChatPart } from './markdown'
import type { McpServerInfo, McpServerInput } from './mcp'
import type { SkillInfo } from './skills'
import type { PluginInfo } from './plugins'
import type { CommandRun } from './shell-commands'
import type { WindowPlace } from './window-move'
import type { WindowSize } from './window-size'
import type {
  BackupChoice,
  Licence,
  ImportSummary,
  Bookmark,
  BookmarkTarget,
  VaultNote,
  ClipboardEntry,
  AppRef,
  AppEvent,
  AttachmentFile,
  AttachmentInput,
  Chat,
  ChatInfo,
  ChatLink,
  ChatSettings,
  DeletedVersion,
  DocumentInfo,
  Memory,
  MentionItem,
  Message,
  ModelInfo,
  ModelRef,
  NewChat,
  PdfInfo,
  Persona,
  PersonaPatch,
  Pin,
  ToolAnswer,
  ToolInfo,
  ToolRun,
  PinPatch,
  Project,
  ProjectPatch,
  ProviderId,
  ProviderInfo,
  ReasoningLevel,
  RecordedRequest,
  ReplayOptions,
  ReplyFormat,
  ActResult,
  EventKitKind,
  MacAccess,
  RequestSummary,
  SavedPrompt,
  SavedPromptPatch,
  SearchResult,
  Settings,
  TranscriptionLanguages,
  UsageEntry,
  UndoPlan,
  HarnessMode,
  RepoState,
  HarnessCommand,
} from './types'
import type { FileStamp, FolderListing } from './folders'
import type { PreviewKind } from './html-preview'
import type { SelectionChoice } from './selection-actions'
import type { Spending, SpendingLimit } from './spending'
import type { KeepChats } from './settings'
import type { UpdateStatus } from './updates'
import type { Crash } from './problems'
import type { WorktreeEntry } from './worktree-list'

/**
 * Everything the UI can ask of the main process. The preload script exposes this as
 * `window.pockagent`; `src/main/api/` implements it, one file per group. Keys never cross this boundary.
 */
export interface PockagentApi {
  chats: {
    list(): Promise<Chat[]>
    /**
     * Left out, the model is the default and the level is Settings' for new chats. `systemPrompt`
     * is the chat's own (see Chat); null uses your custom instructions.
     */
    create(start?: NewChat): Promise<Chat>
    /** Saves a temporary chat for good, under the same ID (7.2). */
    keep(chatId: string): Promise<void>
    /** How many chats a shorter Keep chats would erase now (7.3). */
    countUnused(keep: KeepChats): Promise<number>
    rename(chatId: string, title: string): Promise<void>
    setModel(chatId: string, model: ModelRef): Promise<void>
    /** How many chats are on a key or login, archived ones too (12.8): what removing it would leave behind. */
    countOn(providerId: ProviderId): Promise<number>
    /** Moves every chat on one key to another of the same provider, each on the same model (12.8). */
    moveAll(from: ProviderId, to: ProviderId): Promise<number>
    /** Links the chat to a folder (8.1), its working folder, or unlinks it with null. */
    setFolder(chatId: string, folder: string | null): Promise<void>
    /**
     * What linking `chatId` into another chat sends (8.4): a summary by the small summary model
     * (one call, logged under that chat), or its full text as Markdown. With its title now.
     */
    linkText(chatId: string, form: Exclude<ChatLink['form'], 'reply'>): Promise<{ title: string; text: string }>
    /** The chats whose messages link `chatId` in, most recently first (8.4). */
    linkedFrom(chatId: string): Promise<{ id: string; title: string }[]>
    /**
     * Gives the chat its own system prompt, or null to go back to your custom instructions. It's
     * no longer the persona's, so the chat stops showing one.
     */
    setSystemPrompt(chatId: string, systemPrompt: string | null): Promise<void>
    /**
     * A new chat with the messages on screen up to and including `messageId`, and the chat's
     * settings and pins. Resolves to it; the old chat stays as it was.
     */
    fork(chatId: string, messageId: string): Promise<Chat>
    /** A new chat that starts from a summary of this one, which is archived. Resolves to the new chat. */
    moveToNewChat(chatId: string): Promise<Chat>
    /** Whether the chat is sent your memory (shared/memory.ts). */
    setUsesMemory(chatId: string, usesMemory: boolean): Promise<void>
    /** Whether the chat's model may search the web with its provider's own search (9.4). */
    setWebSearch(chatId: string, webSearch: boolean): Promise<void>
    /**
     * Turns a tool group on or off for one chat (12.22), or `null` back to its model's. Search is
     * the Web toggle's `webSearch`.
     */
    setTool(chatId: string, group: ToolGroup, on: boolean | null): Promise<void>
    /**
     * Starts over (/clear) in a new chat, saved now, with the chat's settings and nothing in the
     * context. Its own worktree goes to the new chat, branch and all, and the old one works in the
     * project's folder. Resolves to the new chat. The window uses this only where a new chat's
     * draft can't be the same (a worktree, memory off, tags), so leaving straight away leaves no
     * empty chat.
     */
    startOver(chatId: string): Promise<Chat>
    /** Claude Code works in the chat's folder with its tools on, or doesn't (9.12). */
    setWorksInFolder(chatId: string, worksInFolder: boolean): Promise<void>
    /** Its mode while the harness works in its folder; null for Settings' default. */
    setHarnessMode(chatId: string, mode: HarnessMode | null): Promise<void>
    /**
     * Works in its own worktree from its next reply (on), or back in the folder (off), removing the
     * worktree it had: refused while that has changes not committed, unless `force`.
     */
    setOwnWorktree(chatId: string, on: boolean, force?: boolean): Promise<void>
    /**
     * Back on a use_worktree chip (15.11): the chat where it was before reply `messageId` moved it,
     * refused while it replies or with changes not committed.
     */
    switchBack(chatId: string, messageId: string): Promise<void>
    /**
     * Where the chat's files are (15.1): its own worktree, made now if it's wanted and not made yet,
     * else its folder. Null with no folder. Rejects, saying why, when the worktree can't be made.
     */
    filesFolder(chatId: string): Promise<string | null>
    /**
     * Removes a done chat's worktree that was kept (15.3), with what kept it: its changes and
     * ignored files go, its branch and stashes stay. Made again on the chat's next use.
     */
    removeKeptWorktree(chatId: string): Promise<void>
    /** Not now, on "#518 merged. Mark done?" (15.3b): it doesn't ask again for that pull request. */
    notNowMerged(chatId: string): Promise<void>
    /**
     * The chat's checks notice (15.5): `seen` once it's opened, so the row's mark goes; `dismissed`
     * by its ×, so the line above the composer goes too.
     */
    checksNotice(chatId: string, change: 'seen' | 'dismissed'): Promise<void>
    /**
     * Claude Code's own `/` commands for working in `folder` with `model` (its built-in prompts like
     * /init and /code-review, and yours and the folder's); none for another provider.
     */
    harnessCommands(model: ModelRef, folder: string): Promise<HarnessCommand[]>
    /**
     * The mode a chat without its own works in, with `model` in `folder`: Ask, Edits or Full access,
     * as Settings → Tools' row for its harness says, and with Claude Code's left as Claude Code has
     * it, as Claude Code's settings say there, in `chatId`'s own worktree if it has one. With no
     * folder, Full access or Ask (a chat with no project). For the mode button, which shows it
     * rather than "Default".
     */
    harnessDefaultMode(model: ModelRef, folder: string | null, chatId: string | null): Promise<'ask' | 'edits' | 'full'>
    /** The Claude Code model a chat would continue in (9.17), or null when it isn't connected. */
    harnessModel(): Promise<Pick<ModelInfo, 'providerId' | 'modelId' | 'name'> | null>
    /** Moves the chat to Claude Code working in its folder and sends your last message again (9.17). */
    continueInClaudeCode(chatId: string): Promise<void>
    /**
     * Sends your last message again after you linked the project a reply's note offered
     * (shared/link-project.ts), in Claude Code when `inHarness` (the chat's model can't change
     * files). The reply asks before each change if the chat had read outside text first.
     */
    continueAfterLink(chatId: string, inHarness: boolean): Promise<void>
    /** Turns an MCP server off or on for one chat (9.6). */
    setMcpOff(chatId: string, serverId: string, off: boolean): Promise<void>
    /** Sets several of a chat's settings at once: a persona's (shared/personas.ts), or Undo's. */
    configure(chatId: string, settings: ChatSettings): Promise<void>
    /** How hard the chat's model thinks first (shared/reasoning.ts). */
    setReasoning(chatId: string, reasoning: ReasoningLevel): Promise<void>
    delete(chatId: string): Promise<void>
    /** Undoes delete. */
    restore(chatId: string): Promise<void>
    /** Moves a chat out of the list without deleting it. Sending a message in it brings it back. */
    archive(chatId: string): Promise<void>
    unarchive(chatId: string): Promise<void>
    /**
     * Archives or unarchives several chats at once: archiving by itself (11.13) and its Undo. `at`
     * is when they were done, for an Undo that puts one back as it was; else now.
     */
    setArchived(chatIds: string[], archived: boolean, at?: number): Promise<void>
    /**
     * Snoozes these chats until `until` (ms since the epoch), out of the list until then; null
     * brings them back now, at the top (shared/snooze.ts), or where they were with `top` false
     * (Undo).
     */
    snooze(chatIds: string[], until: number | null, top?: boolean): Promise<void>
    /**
     * Bookmarks a chat, at the end of Bookmarks' chats (⌘B), or takes its bookmark off. Named for the
     * Pinned section they replaced.
     */
    pin(chatId: string): Promise<void>
    unpin(chatId: string): Promise<void>
    /** Puts the bookmarked chats in this order, after a drag or ⌥↑ and ⌥↓ in Bookmarks. */
    orderPinned(chatIds: string[]): Promise<void>
    /** Adds a tag to these chats (11.2), and takes it off; several at once for Undo. */
    tag(chatIds: string[], tag: string): Promise<void>
    untag(chatIds: string[], tag: string): Promise<void>
    /** Calls a tag something else on every chat with it (Settings → Tags). */
    renameTag(from: string, to: string): Promise<void>
    /** Takes a tag off every chat. Resolves to the chats it was on, for Undo. */
    deleteTag(tag: string): Promise<string[]>
    search(query: string): Promise<SearchResult[]>
    /** The project or folder the sidebar shows the chats of (8.7), or null for all. */
    filter(): Promise<ChatFilter | null>
    /** Sets the sidebar's filter, kept until you clear it (null). */
    setFilter(filter: ChatFilter | null): Promise<void>
    /**
     * Saves the chat, or part of it (11.10), as a Markdown file where you choose. Resolves to its
     * name, or null if you cancel.
     */
    export(chatId: string, part?: ChatPart): Promise<string | null>
    /**
     * Writes the chat, or part of it, to a Markdown file and opens it in your editor. Resolves to an
     * error message or null.
     */
    openInEditor(chatId: string, part?: ChatPart): Promise<string | null>
    /** The chat, or part of it, as Markdown, to copy (11.10). */
    markdown(chatId: string, part: ChatPart): Promise<string>
    /**
     * Writes several chats as Markdown files, one each, into a folder you choose (11.8). Resolves
     * to the folder's name and how many it wrote, or null if you cancel.
     */
    exportMarkdownFiles(chatIds: string[]): Promise<{ folder: string; written: number } | null>
    /** Tells main which chat is on screen, so it can clear unread and error dots. */
    viewing(chatId: string | null): void
    /** Where the tokens of the chat's next request would go, for Chat info. Null for a chat that's gone. */
    info(chatId: string): Promise<ChatInfo | null>
    /** The chat's next request, counted exactly by its provider (free). Null when the provider can't count. */
    countTokens(chatId: string): Promise<number | null>
  }
  messages: {
    list(chatId: string): Promise<Message[]>
    /** What you've sent lately, across chats, newest first, for ↑ in the composer. */
    history(): Promise<string[]>
    /**
     * `alongside`: a second model answers too, side by side. `format`: the shape the reply has to
     * fit, from a saved prompt (ChatService.send).
     */
    send(
      chatId: string,
      text: string,
      attachments: AttachmentInput[],
      alongside?: ModelRef,
      format?: ReplyFormat | null,
    ): Promise<void>
    /** Keeps one of two replies side by side; the other stays as a version of it. */
    keep(chatId: string, messageId: string): Promise<void>
    stop(chatId: string): Promise<void>
    /**
     * Writes the last reply, or `messageId`, again as another version beside it, with `model` if
     * given (the chat keeps its own). A failed reply is replaced instead (Retry); one whose tools
     * ran goes on from them, so nothing runs twice (9.2), unless `fromStart` (Retry from the start).
     */
    regenerate(chatId: string, messageId?: string, model?: ModelRef, fromStart?: boolean): Promise<void>
    /**
     * Adds `text` to the chat's running reply, read by the model before its next step (9.5).
     * Resolves to false when no reply is running, so it goes as a message instead.
     */
    steer(chatId: string, text: string): Promise<boolean>
    /**
     * Stops one subagent a running reply's hand-off started (Claude Code's), by the hand-off's
     * call ID: the reply carries on. Resolves to false when there's none to stop.
     */
    stopSubagent(chatId: string, toolCallId: string): Promise<boolean>
    /**
     * The workers running now in every reply (hand_off's and Claude Code's subagents), for ⌘K's
     * Running page, each with its model, state, time and cost.
     */
    runningWorkers(): Promise<RunningWorker[]>
    /**
     * Answers a running reply's sign-in card (9.7): sign in to the server in your browser, then go
     * on with it, or go on without it.
     */
    answerSignIn(chatId: string, serverId: string, signIn: boolean): Promise<void>
    /** Answers a running reply's question about its folder's `.mcp.json` servers (9.24). */
    answerFolderServers(chatId: string, allow: boolean): Promise<void>
    /** Answers the running reply's step-limit question: keep going, or stop there (9.5). */
    keepGoing(chatId: string, yes: boolean): Promise<void>
    /**
     * Does a structured reply's action (9.22): opens its event in Calendar or its contact in
     * Contacts, each app's own Add dialog, adds its reminder, or runs its shortcut with the reply's
     * JSON. Resolves to what to tell you, and the reminder's ID for Undo.
     */
    act(chatId: string, messageId: string): Promise<ActResult>
    /** Takes back the reminder a card's Add to Reminders just added (its toast's Undo, 9.22). */
    undoReminder(reminderId: string): Promise<void>
    /** Edits one of your messages and asks again, as a new branch beside it (ChatService.edit). */
    edit(chatId: string, messageId: string, text: string): Promise<void>
    /** Shows the version of a message before (-1) or after (1) it, with its branch. */
    switchBranch(chatId: string, messageId: string, step: 1 | -1): Promise<void>
    /**
     * Deletes the version of a message on screen and everything below it, and shows the one before
     * it. Resolves to what Undo needs, and how many messages were below it.
     */
    deleteVersion(chatId: string, messageId: string): Promise<{ deleted: DeletedVersion; below: number }>
    /** Undo for deleteVersion. */
    restoreVersion(chatId: string, deleted: DeletedVersion): Promise<void>
    /** Shows the branch a message is on, when it isn't on screen (a search hit). */
    reveal(chatId: string, messageId: string): Promise<void>
    /** Carries on with a cut-off last reply, adding to it. */
    continueReply(chatId: string): Promise<void>
    /** A short summary of the chat so far, written by a small model. */
    summarise(chatId: string): Promise<string>
    /** A few sentences on where you left off, for coming back to a chat (6.20). Never saved. */
    recap(chatId: string): Promise<string>
    /**
     * Summarises the older messages now; the model is sent the summary in their place from then on.
     * `keep`: what the summary should keep, in your words (`/compact the API decisions`).
     */
    compact(chatId: string, keep?: string): Promise<void>
    /**
     * Asks the chat's model a side question (/btw), even mid-reply: it answers with the whole chat
     * in view, and nothing goes in the chat. The answer comes as `aside` events under `id`.
     */
    askAside(chatId: string, id: string, question: string): Promise<void>
    /** Stops the chat's side question `id`, when its card closes. */
    stopAside(chatId: string, id: string): Promise<void>
    /** Adds an answered side question to the chat, as your message and a reply. */
    addAside(chatId: string, id: string): Promise<void>
  }
  providers: {
    list(): Promise<ProviderInfo[]>
    /**
     * Tests the key with a small request, then saves it. Resolves to an error message or null. A
     * provider that has a key already takes it as another key called `name` (8.16a).
     */
    addKey(providerId: ProviderId, key: string, name?: string): Promise<string | null>
    /** Names a key, "Work" (8.16a); empty clears a first key's name. Resolves to an error message or null. */
    renameKey(providerId: ProviderId, name: string): Promise<string | null>
    /** Sets a key's own spending limit (8.16a), beside the overall one; null for none. */
    setKeyLimit(providerId: ProviderId, limit: SpendingLimit | null): Promise<void>
    /**
     * Connects a command-line provider (Claude Code): finds it and checks you're signed in. Or a
     * local app (Ollama), at `address` if given, else its usual one. Resolves to an error message or null.
     */
    connect(providerId: ProviderId, address?: string): Promise<string | null>
    /**
     * Adds another Claude Code login called `name` (8.16b), "Claude Code · Work", in its own config
     * folder: `folder` if given, else `~/.claude-work`. Signs in there in your browser first when it
     * isn't, sending the page as a `sign-in-page` event. Resolves to an error message or null.
     */
    addLogin(providerId: ProviderId, name: string, folder?: string): Promise<string | null>
    /** Stops signing in to a new login; addLogin then resolves. */
    stopSignIn(): Promise<void>
    /** Asks for a Claude Code config folder you've signed in to already, or null if you cancel. */
    pickLoginFolder(): Promise<string | null>
    /** Opens a local app that isn't running and waits for it to answer. Resolves to an error message or null. */
    start(providerId: ProviderId): Promise<string | null>
    /** Removes a key, or disconnects a command-line provider. */
    disconnect(providerId: ProviderId): Promise<void>
    refreshModels(): Promise<void>
    /**
     * Claude Code and Codex logins that are installed and signed in on this Mac, ready to connect
     * (12.16): the welcome recommends them. Connects nothing.
     */
    detect(): Promise<ProviderId[]>
    /**
     * Opens a connection to the model's provider before you ask (12.15): when the window opens,
     * and as you start typing. Does nothing when one is open already.
     */
    warm(model: ModelRef): Promise<void>
    /** The model new chats start with, or null when nothing is connected. */
    defaultModel(): Promise<ModelRef | null>
    /** Every model a provider has, for one whose pickers list only some (OpenRouter). */
    allModels(providerId: ProviderId): Promise<ModelInfo[]>
    /**
     * Every model the connected providers have, the ones the pickers leave out too (7.24): for
     * looking up a chat's model (its name, price, what it reads) when you've unticked it.
     */
    models(): Promise<ModelInfo[]>
    /** The models the pickers list for such a provider, by ID, or null to go back to its short list. */
    showModels(providerId: ProviderId, modelIds: string[] | null): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
    /** The Mac's accent colour (System Settings → Appearance), as `#rrggbb`. `mac-accent` says when it changes. */
    macAccent(): Promise<string>
  }
  attachments: {
    /**
     * Reads a PDF you're attaching: its pages and how much text they have. Throws for one that's
     * locked or broken. A PDF with scanned pages (`scanned`) starts having them read (8.9), which
     * readScan waits for.
     */
    describePdf(name: string, data: Uint8Array): Promise<PdfInfo>
    /**
     * A PDF's scanned pages read with Vision (8.9): resolves to what's in it then, and its text,
     * once they're read, sharing the reading describePdf started. `id` names it for the
     * `scan-progress` event. Throws a sentence to show you when they couldn't be read.
     */
    readScan(name: string, data: Uint8Array, id: string): Promise<{ info: PdfInfo; text: string }>
    /** Reads a Word, Excel or PowerPoint file you're attaching: what's in it. Throws for one that's broken or locked. */
    describeDocument(name: string, data: Uint8Array): Promise<DocumentInfo>
    /**
     * Transcribes an audio file you're attaching to `chatId` ('' for a new chat), whose usage it's
     * logged under. `seconds` is its length, if the UI could read it. `id` names it, for
     * stopTranscribing and the `transcription-downloading` event. Resolves to the attachment, which
     * may be a smaller copy of the file. Throws a sentence to show you.
     */
    transcribe(
      name: string,
      data: Uint8Array,
      seconds: number | null,
      chatId: string,
      id: string,
    ): Promise<AttachmentInput>
    /**
     * Transcribes a video's soundtrack (8.13): main takes the sound out on the Mac, from the video's
     * path (or its bytes when it has none, as a paste), says so with the `soundtrack-taken` event,
     * then transcribes it like `transcribe`. Resolves to the soundtrack as audio, named after the
     * video ("Call.m4a"), saying which video it's from. Throws a sentence to show you.
     */
    transcribeVideo(
      video: { path: string } | { data: Uint8Array },
      name: string,
      chatId: string,
      id: string,
    ): Promise<AttachmentInput>
    /**
     * Transcribes audio in the composer again, telling who said what (8.14): "Speaker 1: …" a line
     * per turn, by Gemini, for `chatId`. Stopped with stopTranscribing(`id`). Resolves to the audio
     * with its new transcript and how many speakers. Throws a sentence to show you.
     */
    labelSpeakers(
      name: string,
      data: Uint8Array,
      seconds: number | null,
      chatId: string,
      id: string,
    ): Promise<AttachmentInput>
    /** Stops transcribing the audio `transcribe` was given `id` for (7.22): its chip was removed. */
    stopTranscribing(id: string): Promise<void>
    /** What this Mac can transcribe, for Settings → Audio (7.7). Empty off a Mac. */
    transcriptionLanguages(): Promise<TranscriptionLanguages>
    /** What the model reads of a sent attachment: an audio file's transcript, a page's text. Null for one with none. */
    text(attachmentId: string): Promise<string | null>
    /** Sends a PDF already in a chat as its text from now on (true), or as the file again (false). */
    sendPdfAsText(attachmentId: string, asText: boolean): Promise<void>
    /**
     * A Word or PowerPoint file's pictures at `paths` (its DocumentInfo's), as they'd go to a model
     * (8.10), for What the model reads. Each null when it couldn't be read.
     */
    pictures(file: AttachmentFile, paths: string[]): Promise<({ mediaType: string; data: Uint8Array } | null)[]>
    /**
     * A document in the composer opened in its app (Pages, Numbers or Keynote) and exported as
     * Office's own format, for all of it rather than Spotlight's text (8.11). Resolves to the exported
     * file, to take its place. Throws a sentence to show you: no app, or not allowed to control it.
     */
    readWithApp(name: string, data: Uint8Array): Promise<AttachmentInput>
    /** Sends a Word or PowerPoint file already in a chat with its pictures from now on (true), or without (8.10). */
    sendPictures(attachmentId: string, send: boolean): Promise<void>
    /** Sends a long document already in a chat whole from now on (true), or has it searched (9.18). */
    sendWhole(attachmentId: string, whole: boolean): Promise<void>
    /**
     * Has a model that can see describe an image in the composer, for models that can't, its cost
     * under `chatId` ('' for a new chat). Resolves to the description. Throws a sentence to show you.
     */
    describeImage(mediaType: string, data: Uint8Array, chatId: string): Promise<string>
    /** The same for an image already in a chat; the description is saved with it. */
    describeSentImage(attachmentId: string): Promise<void>
    /**
     * Asks for files with macOS's open dialog, for ⌘K → Attach file…. Resolves to their paths, for
     * `folders.open` to read, or none if you cancel.
     */
    choose(): Promise<string[]>
    /**
     * A screenshot of a region or window you pick (⌘K → Attach screenshot), with the window out of
     * the way meanwhile. Null if you cancel. Throws a sentence to show you without Screen Recording access.
     */
    screenshot(): Promise<AttachmentInput | null>
    /**
     * Fetches a link you're attaching (core/ai/context/web-page.ts): a page as its text, or a link
     * to a file (a PDF, an image) as the file, for the UI to attach as it would any file.
     */
    fetchLink(
      url: string,
    ): Promise<{ page: AttachmentInput } | { file: { name: string; mediaType: string; data: Uint8Array } }>
    /**
     * Opens an attachment from a copy on disk: in Quick Look on the window ('look'), or in the app
     * macOS opens its kind with ('app'). Throws a sentence to show you.
     */
    open(file: AttachmentFile, how: 'look' | 'app'): Promise<void>
    /**
     * Saves an attachment, or a file the UI made (a diagram's SVG or PNG), where you choose.
     * Resolves to its name, or null if you cancel.
     */
    saveAs(file: AttachmentFile): Promise<string | null>
  }
  /**
   * Folders, attached as a file tree plus the files you tick (shared/folders.ts), or linked to a
   * chat as its working folder (8.1, core/folders/working-folder.ts).
   */
  folders: {
    /**
     * Asks for a folder with macOS's open dialog, opening in `from` (the chat's folder), and lists
     * it. Null if you cancel.
     */
    choose(from?: string | null): Promise<FolderListing | null>
    /**
     * Lists the folder at a path you dropped or typed after `@`, or reads the file there. A path
     * that doesn't start at `/` or `~` starts at the chat's folder `from`, or your home folder.
     * A video isn't read, just found, as its sound is taken out from its path (8.13). Null when
     * there's nothing there.
     */
    open(
      path: string,
      from?: string | null,
    ): Promise<
      | { folder: FolderListing }
      | { file: { name: string; data: Uint8Array; path: string } & FileStamp }
      | { video: { name: string; path: string } }
      | null
    >
    /** Reads files you ticked, by their paths in a folder `choose` or `open` listed. */
    read(
      folderId: string,
      paths: string[],
    ): Promise<(({ path: string; data: Uint8Array } & FileStamp) | { path: string; error: string })[]>
    /** Lists a folder `choose` or `open` listed again, under the same handle. Null once it's gone (8.12). */
    relist(folderId: string): Promise<FolderListing | null>
    /**
     * Whether files read before have changed (8.12): each one's stamp now, 'gone' when it's not
     * there, or 'unknown' when its folder's handle has been forgotten. A file in a folder goes by
     * its path there; one attached by `@path`, by its full path.
     */
    check(files: { folderId?: string; path: string }[]): Promise<(FileStamp | 'gone' | 'unknown')[]>
    /** Your home folder, which paths show as `~`. */
    home(): Promise<string>
    /**
     * Folders to link, most recently used first: your chats', and Claude Code's and Codex's. A git
     * worktree is listed as its repo, unless it's `keep`, the folder the chat on screen is linked to.
     */
    recent(keep?: string | null): Promise<string[]>
    /**
     * The folder a link-project note's name means, among the folders you've used and your projects
     * (shared/link-project.ts matchProject), or null.
     */
    matchProject(name: string): Promise<string | null>
    /**
     * Leaves a folder out of `recent` until it's used again (Liam's list: one linked by mistake), or
     * (`forget` false) puts it back, for Undo.
     */
    forget(path: string, forget?: boolean): Promise<void>
    /**
     * The full path of the folder you typed, from the chat's folder `from` (or your home folder)
     * as `cd` would go, or null if there's no folder there.
     */
    find(typed: string, from: string | null): Promise<string | null>
    /**
     * The folder `typed` names, as `find` goes, and the folders inside it, for browsing in Link
     * folder… (Liam's list). Null when there's no folder there.
     */
    browse(typed: string, from: string | null): Promise<{ path: string; folders: string[] } | null>
    /** Asks for a folder to link with macOS's open dialog. Null if you cancel. */
    pick(): Promise<string | null>
    /**
     * What the composer's `@` menu lists for what's typed after `@`, from the chat's folder (8.2).
     * Files only, unless `menu` asks for projects and other chats too, as the composer does.
     */
    mentions(query: string, from: string | null, menu?: { chatId: string | null }): Promise<MentionItem[]>
    /**
     * A text file's lines, for Link code (8.3), at a path from the chat's folder, named by its
     * path in that folder (or its own name outside it). Null when there's no file there.
     */
    code(path: string, from: string | null): Promise<{ name: string; lines: string[] } | null>
    /** The apps on this Mac Open folder in… can use (shared/open-in.ts), with their icons. */
    openInApps(): Promise<OpenInChoice[]>
    /** Opens `folder` in one of them. Rejects with what to tell you. */
    openIn(folder: string, appId: OpenInAppId): Promise<void>
    /** Where `folder` sits in its repo on GitHub, for Open on GitHub…. Null outside one. */
    github(folder: string): Promise<GitHubPlace | null>
    /**
     * The checked-out branch's latest pull request, from GitHub's `gh`, with the stack of open ones
     * it's in, or null (none, or no `gh`).
     */
    pullRequest(folder: string): Promise<BranchPullRequests | null>
    /**
     * Pull request `pr`'s checks, required ones marked (15.5), for a row in the stack's list: null
     * when `gh` couldn't say, or there's no `gh`.
     */
    pullRequestChecks(folder: string, pr: number): Promise<PullRequestCheck[] | null>
    /**
     * Fix it (15.7): pull request `pr`'s failed checks as a message for the chat, and a log to
     * attach as a page (outside text), each check with its link and its failing lines from GitHub
     * Actions, trimmed. Rejects when none failed, GitHub can't be asked, or the pull request isn't
     * the folder's branch, or is from the default branch.
     */
    fixItMessage(folder: string, pr: number): Promise<FixIt>
    /** The folder's branch, for the header's branch chip (shared/git.ts). Null outside a git repo. */
    branch(folder: string): Promise<BranchStatus | null>
    /** Its repo's branches, for Switch branch…: the current one, the rest, then ones only on a remote. */
    branches(folder: string): Promise<BranchRef[]>
    /**
     * Every worktree of the folder's repo, whoever made it, with 15.2's answer for each (15.4):
     * the repo's own checkout first. Null outside git. Asks GitHub about branches git can't settle.
     */
    worktrees(folder: string): Promise<WorktreeEntry[] | null>
    /**
     * What /code-review, /security-review or /init sends where pockagent writes the prompt
     * (core/ai/review.ts), with what you typed after it: the prompt and, `withDiff`, the changes to
     * review as a file. Those are the folder's changes not committed yet, or else the branch's
     * commits since `base` (its pull request's) or the default branch. `nothing` says why there's
     * nothing to review.
     */
    review(
      folder: string,
      kind: ReviewKind,
      typed: string,
      withDiff: boolean,
      base?: string | null,
    ): Promise<{ text: string; diff?: { name: string; text: string } } | { nothing: string }>
    /**
     * Removes a worktree of the folder's repo, looked at again first: only when nothing in it is
     * only there, unless `force` (Remove anyway), and then only if what would go is still `shown`
     * (its `keptLines`). Never one a chat is replying in or linked to. Its branch goes too once merged.
     */
    removeWorktree(folder: string, path: string, force?: boolean, shown?: string): Promise<{ branchDeleted: boolean }>
    /** Clean up merged (15.4): removes those of `paths` it still would, each looked at again. */
    cleanUpMerged(folder: string, paths: string[]): Promise<{ removed: number; branches: number; skipped: number }>
    /** Forgets worktrees whose folders were deleted by hand. How many. */
    pruneWorktrees(folder: string): Promise<number>
    /**
     * For Switch branch… and Branches… (15.4b): each branch's maker, last commit, ahead and behind,
     * pull request, merged and what deleting it loses. Slower than `branches`: one `gh` call.
     */
    branchDetails(folder: string): Promise<BranchDetailsList | null>
    /**
     * One branch's details, as `branchDetails` names it, asking GitHub about it alone when the
     * repo's pull requests were cut short and list none from it (`cut`). Null when it's gone.
     */
    branchDetail(folder: string, name: string): Promise<BranchDetails | null>
    /** The commits deleting a local branch would lose, newest first, and how many in all. */
    commitsOnlyOn(
      folder: string,
      name: string,
    ): Promise<{ total: number; commits: { hash: string; subject: string; at: number }[] }>
    /**
     * Deletes a local branch, looked at again first: not if it moved from `tip`, is checked out, is
     * the default branch, or has commits nothing else has unless `anyway`.
     */
    deleteBranch(folder: string, name: string, tip: string, anyway?: boolean): Promise<void>
    /** Deletes a merged branch's copy on the remote. Resolves to which: "origin/feature". */
    deleteRemoteBranch(folder: string, name: string): Promise<string>
    /** How many worktrees the repo has besides its own checkout, and how many merged: the folder chip's tip. */
    worktreeCount(folder: string): Promise<{ worktrees: number; merged: number } | null>
    /**
     * Switches the repo to a branch, your changes coming along. When they'd be lost, nothing changes
     * and it says which files (15.10b); once there, a stash of ours made on it is offered back.
     */
    switchBranch(folder: string, branch: Pick<BranchRef, 'name' | 'remote'>): Promise<SwitchResult>
    /** Stashes your changes (files not tracked too), then switches (15.10b). */
    stashAndSwitch(folder: string, branch: Pick<BranchRef, 'name' | 'remote'>): Promise<SwitchResult>
    /** Puts a stash of ours back here and drops it, only if it applies without a conflict (15.10b). */
    bringBack(folder: string, sha: string): Promise<{ files: number; unstaged: boolean }>
    /** Makes a branch where the repo is and switches to it. */
    newBranch(folder: string, name: string): Promise<void>
    /** Fetches the branch's remote, so the chip's "to pull" is up to date. */
    fetch(folder: string): Promise<void>
    /**
     * Pulls the branch's upstream by fast-forwarding. When both have moved on, changes nothing and
     * resolves to what a rebase would replay (15.10c), which `pullRebase` does by the offer's id.
     */
    pull(folder: string): Promise<PullResult>
    /**
     * Rebase, from Pull's offer `id` (15.10c): the branch's commits replayed onto its upstream,
     * nothing pushed; a conflict goes to the chat whose worktree it is, or puts everything back.
     * `undoUpdate` puts it back.
     */
    pullRebase(id: string): Promise<UpdateResult>
    /** Abort: stops the agent fixing a rebase's conflicts in `folder`, putting everything back. */
    abortRebase(folder: string): Promise<boolean>
    /**
     * Update branch (15.8): the folder's branch (only it, not the ones above or below it in a stack)
     * replayed on its pull request's base's latest, or on the default branch with no pull request,
     * and pushed over the old one if it was pushed. Rejects, saying why, when it isn't safe: the
     * default branch, changes not committed, someone else's commits on the remote.
     */
    updateBranch(folder: string): Promise<UpdateResult>
    /** Puts back update `id`: the branch where it was, here and on the remote. Resolves to whether it pushed. */
    undoUpdate(id: string): Promise<{ pushed: boolean }>
    /**
     * Find file in folder…: a file at a path from the chat's folder `from`, opened in the editor
     * Settings picks ('editor') or in Quick Look on the window ('look'). Rejects with what to say.
     */
    openFile(path: string, from: string | null, how: 'editor' | 'look'): Promise<void>
    /**
     * A link to code in a reply (shared/code-links.ts): the file at `path`, from the chat's folder
     * `from` when it isn't absolute, opened at `line` in the editor Settings picks. The window goes
     * away for the editor, as for any link, unless it's pinned. Rejects with what to say.
     */
    openCode(path: string, from: string | null, line: number | null, column: number | null): Promise<void>
  }
  clipboard: {
    /** Reads the clipboard as an attachment, or null when it's empty. */
    take(): Promise<AttachmentInput | null>
    /** The link on the clipboard, when that's all it holds, or null. */
    link(): Promise<string | null>
    /** The clipboard's text, for a saved prompt's `{{clipboard}}`, or null when it's private. */
    text(): Promise<string | null>
    /**
     * Puts text on the clipboard, without offering it back as an attachment next time. With `html`,
     * a formatted version goes too, and the app it's pasted into picks (shared/formatted.ts).
     */
    write(text: string, html?: string): Promise<void>
    /** Puts a PNG on the clipboard (Copy as image on a diagram), without offering it back either. */
    writeImage(png: Uint8Array): Promise<void>
    dismiss(): void
    /** Clipboard history (10.3), newest first, while it's on; empty when off. */
    history(): Promise<ClipboardEntry[]>
    /** Something from clipboard history as an attachment, as the clipboard chip would attach it. */
    fromHistory(id: string): Promise<AttachmentInput | null>
    clearHistory(): Promise<void>
  }
  /** The command-line tool (10.8). */
  commandLine: {
    /** Where `pockagent` is, and whether a new terminal finds it; null while it's off. */
    status(): Promise<{ command: string; onPath: boolean } | null>
    /**
     * Puts its folder on PATH in your shell's login profile (CLI review): the file written, or null
     * for a shell it doesn't know, with the line to add yourself.
     */
    addToPath(): Promise<{ file: string | null; line: string }>
  }
  /** Voice input (10.4). */
  voice: {
    /** Whether pockagent may use the microphone, asking macOS the first time. */
    allowMicrophone(): Promise<boolean>
    /** The last four characters of each transcription service's key (12.25), or null without one. */
    serviceKeys(): Promise<Record<AudioService, string | null>>
    /** Saves a service's key, or removes it with null. */
    setServiceKey(service: AudioService, key: string | null): Promise<void>
    /** Starts macOS Dictation in the focused field (12.25): your own dictation, from ⌘⇧D. */
    startSystemDictation(): Promise<void>
    /**
     * Starts listening as you speak (12.25) with the transcriber Settings has, as `id`: its words come
     * as `heard` events. Resolves to the sample rate of the 16-bit mono PCM to send, or null when
     * the transcriber writes the words only when you stop (record, then transcribe).
     */
    listen(id: string, chatId?: string): Promise<{ rate: number } | null>
    /** Another piece of sound for `id`. */
    hear(id: string, pcm: Uint8Array): Promise<void>
    /** No more sound: resolves to everything said, once the last words settle. */
    stopListening(id: string): Promise<string>
    /** Throws `id`'s listening away. */
    cancelListening(id: string): Promise<void>
  }
  /** Reading aloud with OpenAI's voice (12.25); this Mac's voices are read in the window. */
  speech: {
    /** `text` as speech (a WAV), in the voice and speed Settings → Audio has, logged under `chatId`. */
    say(text: string, chatId?: string): Promise<{ audio: Uint8Array; mediaType: string }>
  }
  /** What the app you opened pockagent from offers (10.1). */
  cameFrom: {
    /**
     * Reads the app you came from again, letting macOS ask whether pockagent may (Show its tab,
     * Show selected files). Resolves to what it offers now.
     */
    allow(): Promise<CameFrom | null>
  }
  window: {
    /** The UI is listening for events. Main holds events until then, so none sent at launch are lost. */
    ready(): void
    /**
     * Puts the text on the clipboard, hides the window and pastes into the previous app. With
     * `html`, a formatted version goes too, as with `clipboard.write`.
     */
    pasteBack(text: string, html?: string): Promise<void>
    /** The compact answer view's height, to fit what it shows. */
    setQuickHeight(height: number): void
    /** Grows the compact answer view back into the usual window, to carry on as a chat. */
    leaveQuick(): void
    /**
     * Dragging the window by the chat's title, which can't be a drag area: that would swallow the
     * double-click that renames it. `startDrag` once the pointer has moved, then `drag` as it moves:
     * main follows the cursor from where it was then, so the window keeps its place under it.
     */
    startDrag(): void
    drag(): void
    /**
     * Opens a link from a reply (shared/links.ts): a web page in your browser, mailto in your mail
     * app, a file shown in Finder, another scheme in its app. Script and data links never open.
     */
    openLink(url: string): Promise<void>
    /** The app macOS would open a link with, like "Visual Studio Code", or '' if none. */
    linkApp(url: string): Promise<string>
    /** A size from ⌘K (12.17): Small, Medium or Large, or a share of the screen. */
    resize(size: WindowSize): void
    /** ⌘K's "Move window…": an edge, a corner or the middle of the screen it's on. */
    move(place: WindowPlace): void
    /** Whether pasting back can press ⌘V in another app (macOS: Accessibility access). */
    canPaste(): Promise<boolean>
    /** Shows macOS's prompt to allow pasting back, for the welcome's last step (12.16). */
    allowPaste(): Promise<void>
  }
  /** The chats the compact answer view starts. Each resolves to the new chat once its reply has started. */
  quick: {
    /** A quick answer (⌃⌥Q): a new chat with your question, and a short reply. `files`: ⌃⌥S's screenshot. */
    ask(question: string, start: NewChat, files?: AttachmentInput[]): Promise<string>
    /** Acting on selected text (⌃⌥A): main writes the message from what you picked. */
    act(text: string, choice: SelectionChoice, start: NewChat): Promise<string>
    /** A follow-up in a quick answer's chat (12.31), on `model` if you picked another for it. */
    followUp(chatId: string, question: string, model?: ModelRef): Promise<void>
    /**
     * A background task (9.14): `text` in a new chat that runs without opening and pings you when
     * it's done, its reply held to `format` (a reply shape) if given. Resolves to the chat.
     */
    task(text: string, start: NewChat, files?: AttachmentInput[], format?: ReplyFormat | null): Promise<string>
  }
  /** `!` commands in the composer (8.5, core/shell/shell-command.ts). */
  shell: {
    /** Your login shell's name, `zsh`, for the confirmation. */
    shell(): Promise<string>
    /** The folders you've allowed commands to run in. */
    allowed(): Promise<string[]>
    /**
     * Asks you, in main's own dialog on the window, whether commands may run in `folder` (your home
     * folder for null), and remembers a yes. Resolves to true once it's allowed. Only main can allow
     * a folder, so a script in the window can't (Review 2 of Phase 8).
     */
    ask(folder: string | null): Promise<boolean>
    /** Takes back commands in `folder` (Settings' Remove). Resolves to the folders now. */
    forget(folder: string): Promise<string[]>
    /**
     * Runs `command` in `folder` (your home folder for null) in your login shell, once you've
     * allowed that folder. `id` names the run, for `stop`. Resolves to what it printed and how it ended.
     * For chat `chatId` linked to `folder`, it runs where the chat's files are: its own worktree
     * (made now if it's wanted), as allowed as the folder it was made from (15.1).
     */
    run(command: string, folder: string | null, id: string, chatId?: string | null): Promise<CommandRun>
    /** Stops the run `id`, as removing its chip does. */
    stop(id: string): Promise<void>
  }
  commands: {
    /** Runs a command (shared/commands.ts) in main. */
    run(id: string): Promise<void>
    /** What you've picked in ⌘K, and how much lately (shared/frecency.ts). */
    picks(): Promise<Picks>
    /** Notes that you picked `key` in ⌘K (`pickKey`). Resolves to the new picks. */
    picked(key: string): Promise<Picks>
  }
  inspector: {
    /**
     * The requests recorded so far (core/ai/recorder.ts), oldest first, without what each sent and
     * got back. Empty while recording is off.
     */
    list(): Promise<RequestSummary[]>
    /** One recorded request in full, or null once it's no longer kept. */
    get(id: string): Promise<RecordedRequest | null>
    /**
     * Sends a reply's request again with these changes. It's recorded as a Replay and saved nowhere
     * else. Resolves once the replay has finished.
     */
    replay(id: string, options: ReplayOptions): Promise<void>
    /** Stops a running replay, named by its label's `run`. */
    stopReplay(run: string): Promise<void>
    /** Saves a finished replay's reply beside the reply it replayed, as another version. */
    keepReplay(id: string): Promise<void>
  }
  usage: {
    /** Every model call's usage logged from `since` on, oldest first (core/ai/usage-meter.ts). */
    list(since: number): Promise<UsageEntry[]>
    /**
     * The spending limit a call on `model` is past and you haven't kept going past (14.4), or null
     * when it can go: the composer asks before sending.
     */
    stops(model: ModelRef): Promise<Spending | null>
    /** Keeps going past it until its day or month ends: sends, tasks and scheduled prompts go again. */
    keepGoing(model: ModelRef): Promise<void>
  }
  /** Saved prompts (Settings → Saved prompts). Each change sends `prompts-changed`. */
  prompts: {
    /** Your saved prompts, by name. */
    list(): Promise<SavedPrompt[]>
    create(name: string): Promise<SavedPrompt>
    update(id: string, patch: SavedPromptPatch): Promise<void>
    delete(id: string): Promise<void>
    addAttachment(promptId: string, attachment: AttachmentInput): Promise<void>
    removeAttachment(id: string): Promise<void>
    /** Describes a saved image for models that can't see (6.37), as adding one does. */
    describeAttachment(id: string): Promise<void>
    /** A prompt's files with their contents, to attach when it runs. */
    files(promptId: string): Promise<AttachmentInput[]>
  }
  /** Personas: a system prompt with the model and level it suits (shared/personas.ts). */
  personas: {
    /** Yours, by name. */
    list(): Promise<Persona[]>
    create(name: string): Promise<Persona>
    update(id: string, patch: PersonaPatch): Promise<void>
    delete(id: string): Promise<void>
    /** The apps on this Mac, by name, to give a persona (10.2). */
    installedApps(): Promise<AppRef[]>
  }
  /** Continue on… (8.8): hands a chat to another app (shared/handoff.ts). */
  handoff: {
    /**
     * The apps on this Mac it can go to, the one you used last first, claude and codex named by
     * your terminal.
     */
    apps(): Promise<HandoffChoice[]>
    /**
     * Hands the chat to `app`: a summary (one small call to the summary model) and your last
     * message, or the whole chat. Opens it there ready to send, or copies it when the app can't
     * take it in a link. Resolves to whether it was copied, and the app's name for the toast
     * ("claude in Ghostty"). Throws a sentence to show you.
     */
    send(chatId: string, app: HandoffAppId, whole: boolean): Promise<{ copied: boolean; name: string }>
  }
  /** Bookmarks (11.12): messages, or images in them, you marked to find again. */
  bookmarks: {
    /** Every bookmark in chats that aren't deleted, newest first. */
    list(): Promise<Bookmark[]>
    /** Bookmarks a message or an image, or takes it off. */
    set(target: BookmarkTarget, on: boolean): Promise<void>
  }
  /** Export everything and import it again (11.4, core/storage/export-file.ts). */
  data: {
    /**
     * Saves your chats and setup as a zip where you choose, or only the chats `chatIds` names
     * (11.8). Resolves to its name and how many chats it has, or null if you cancel.
     */
    export(chatIds?: string[]): Promise<{ file: string; chats: number } | null>
    /**
     * Asks for an export to import and says what importing it would add, without adding anything
     * yet. Null if you cancel. Throws a sentence for a file it can't read.
     */
    pickImport(): Promise<ImportSummary | null>
    /** Imports the export pickImport read. */
    import(): Promise<void>
    /** Forgets the export pickImport read. */
    cancelImport(): Promise<void>
    /** Takes the last import back. */
    undoImport(): Promise<void>
  }
  /** Backups (11.7, core/storage/backups.ts): your chats and settings, copied once a day. */
  backups: {
    /** The newest backup in the folder Settings picks, or null. */
    last(): Promise<BackupChoice | null>
    /** Asks for the folder to back up to, keeps it in Settings, and backs up at once. Null if you cancel. */
    pickFolder(): Promise<string | null>
    /** Backs up now. Throws a sentence if it can't. */
    backUpNow(): Promise<BackupChoice>
    /** The backups in the folder Settings picks, newest first. */
    list(): Promise<BackupChoice[]>
    /** Asks for a backup, or a folder of them, elsewhere (another Mac's). Null if you cancel. */
    choose(): Promise<BackupChoice[] | null>
    /**
     * Restores a backup: pockagent restarts with its chats and settings, setting aside the ones it
     * has. `code` is its recovery code, for one that needs it. Throws a sentence if it can't.
     */
    restore(path: string, code?: string): Promise<void>
  }
  /** The vault (11.11, core/vault/vault.ts): a folder of notes saved from Export…. */
  vault: {
    /** Asks for the vault's folder and keeps it in Settings. Resolves to it, or null if you cancel. */
    pick(): Promise<string | null>
    /**
     * Saves the chat, or part of it, as a new note in the vault, asking for the folder first if
     * there isn't one. Resolves to the file's name, or null if you cancel.
     */
    save(chatId: string, part: ChatPart): Promise<string | null>
    /** The notes pockagent saved there, newest first, with every word of `query` in them. */
    search(query: string): Promise<VaultNote[]>
    /** Opens a note in the editor Settings picks. Resolves to an error message or null. */
    open(fileName: string): Promise<string | null>
    /** Shows a note in Finder, or opens the vault's folder. */
    reveal(fileName?: string): Promise<void>
  }
  /** Projects (8.6): folders with instructions and notes for every chat in them (shared/projects.ts). */
  projects: {
    /** Yours, by name. */
    list(): Promise<Project[]>
    /** Makes `folder` a project, named after it unless `name` is given. */
    create(folder: string, name?: string): Promise<Project>
    update(id: string, patch: ProjectPatch): Promise<void>
    /** Its chats keep their folder; they stop getting its instructions. */
    delete(id: string): Promise<void>
    /**
     * A chat or new chat was linked to `folder`: the project it's now in, or null. A folder Claude
     * Code or Codex works in becomes a project here by itself.
     */
    linked(folder: string): Promise<Project | null>
    /**
     * Whether its folder is still there, which of CLAUDE.md and AGENTS.md it has, and whether it's
     * in a git repo with a commit, so its chats can have their own worktrees (15.1).
     */
    check(id: string): Promise<{ missing: boolean; agentFiles: string[]; git: boolean }>
  }
  /** Facts sent with every chat that uses memory (shared/memory.ts). */
  memory: {
    /** Oldest first. */
    list(): Promise<Memory[]>
    add(text: string): Promise<Memory>
    update(id: string, text: string): Promise<void>
    delete(id: string): Promise<void>
  }
  /** Text pinned to a chat, sent with every request (shared/pins.ts). */
  pins: {
    /** What's pinned to the chat, oldest first. */
    list(chatId: string): Promise<Pin[]>
    add(chatId: string, pin: Pick<Pin, 'name' | 'text' | 'messageId'>): Promise<Pin>
    update(id: string, patch: PinPatch): Promise<void>
    delete(id: string): Promise<void>
  }
  /** Tools the model can use, and your answers when one asks first (9.1, core/ai/tools/). */
  tools: {
    /** Every tool there is, for Settings → Tools. */
    list(): Promise<ToolInfo[]>
    /**
     * Answers a tool call waiting for you. Resolves to false when it isn't waiting any more (the
     * reply was stopped, or it was answered already).
     */
    answer(chatId: string, toolCallId: string, answer: ToolAnswer): Promise<boolean>
    /** Stops `name` running without asking in `chatId` (Settings → Tools' Remove). */
    disallowInChat(chatId: string, name: string): Promise<void>
    /** The tool log (9.3), newest first: one chat's or all, one tool's or all. */
    log(filter?: { chatId?: string; toolName?: string }): Promise<ToolRun[]>
    /** What macOS lets pockagent do with your calendar and reminders (9.10), without asking. */
    macAccess(): Promise<Record<EventKitKind, MacAccess>>
    /**
     * Asks macOS for `kind` (the first time it shows its prompt), and turns its tools on if it says
     * yes. Resolves to what macOS allows now.
     */
    allowMac(kind: EventKitKind): Promise<MacAccess>
  }
  /** Plugins (9.9, core/ai/plugins/): yours, added from a folder or git, and Claude Code's. */
  plugins: {
    list(): Promise<PluginInfo[]>
    /**
     * Asks for a plugin's folder, or clones `gitUrl`, and says what it would add, to show before you
     * add it. Null if you cancelled the folder dialog.
     */
    preview(gitUrl?: string): Promise<{ token: string; plugin: PluginInfo } | null>
    /** Adds the plugin you looked at. Resolves to its name. */
    add(token: string): Promise<string>
    /** Lets go of a plugin you decided not to add. */
    cancel(token: string): Promise<void>
    /** Pulls a git plugin's updates: what changed. */
    update(pluginId: string): Promise<string>
    remove(pluginId: string): Promise<void>
    setEnabled(pluginId: string, enabled: boolean): Promise<void>
  }
  /** What Claude Code changed in a reply, and Undo (9.16, core/ai/harness/snapshot.ts). */
  /** Merge when green (15.6, core/folders/merge-watch.ts). */
  merges: {
    /** Every merge asked for, waiting or ended this month. `merges-changed` says when it changes. */
    list(): Promise<MergeRequest[]>
    /**
     * Merges pull request `pr`, from the chat's files `folder`, once its checks pass. `below`: the
     * ones below it the menu named ("Merge #3 and #4 when green"), which may merge with it or
     * first; any other that would is refused, naming it. Rejects, saying why, when GitHub can't be
     * asked or it isn't open. Asking again while one waits returns it.
     */
    request(chatId: string, folder: string, pr: number, below: number[]): Promise<MergeRequest>
    cancel(id: string): Promise<void>
    /** The merge method picked on the card, kept for the repo. */
    setMethod(id: string, method: MergeMethod): Promise<void>
  }
  /** Carry on when done (core/chats/carry-on.ts): the waits models asked for. */
  carryOns: {
    /** One a chat at most. `carry-ons-changed` says when they change. */
    list(): Promise<CarryOn[]>
    /** Stop waiting: the chat won't carry on by itself. */
    cancel(id: string): Promise<void>
    /**
     * Undo of a chat start_chat started: it's no longer waited on, so deleting it doesn't wake the
     * chat that started it (a wait left on nothing goes).
     */
    forget(chatId: string): Promise<void>
  }
  changes: {
    /** One file's changes in the reply, as a unified diff. */
    diff(chatId: string, messageId: string, path: string): Promise<string>
    /** What Undo would do: files it puts back, files you changed since (left alone), later replies undone too. */
    plan(chatId: string, messageId: string): Promise<UndoPlan>
    /** Puts the reply's files back as they were before it, as the plan says. */
    undo(chatId: string, messageId: string): Promise<UndoPlan>
    /** Opens one of the reply's files in your editor. Resolves to an error message or null. */
    open(chatId: string, messageId: string, path: string): Promise<string | null>
    /**
     * Where the reply worked, if that's gone since: `worktree`, the chat's own worktree was
     * removed; `folder`, the folder itself. Null while it's there. Undo, Review and Commit need it.
     */
    gone(chatId: string, messageId: string): Promise<'worktree' | 'folder' | null>
    /** Where the reply's repo stands: its branch, remote and which of the reply's files aren't committed. Null outside git. */
    repo(chatId: string, messageId: string): Promise<RepoState | null>
    /** A commit message for the reply's changes, written by a small model from its diff. */
    commitMessage(chatId: string, messageId: string): Promise<string>
    /** Commits the reply's files with `message`, nothing else. Resolves to the commit's short hash. */
    commit(chatId: string, messageId: string, message: string): Promise<string>
    /** Pushes the repo's branch to its remote. Resolves to where: "origin/pockagent/abc". */
    push(chatId: string, messageId: string): Promise<string>
    /** Opens a pull request for the branch with `gh` (pushing it first), titled from `message`, and opens it. */
    pullRequest(chatId: string, messageId: string, message: string): Promise<string>
  }
  /** Skills (9.8, core/ai/skills/): yours, Claude Code's and a linked folder's. */
  skills: {
    /** Every skill for chats linked to `folder` (or none), on or off. */
    list(folder?: string | null): Promise<SkillInfo[]>
    /** Asks for a folder with a SKILL.md and copies it into your skills. Null if you cancelled. */
    add(): Promise<string | null>
    remove(skillId: string): Promise<void>
    setEnabled(skillId: string, enabled: boolean): Promise<void>
    /**
     * A skill as an attachment, for the `$` and / menus: that message goes with it loaded. A Codex
     * skill's id is from `harness`, for the same folder.
     */
    attachment(skillId: string, folder?: string | null): Promise<AttachmentInput>
    /**
     * Codex's own skills for working in `folder` with `model` (its app-server's `skills/list`), for
     * the `$` menu in a Codex chat; none for another provider. Each is on, with source `codex`.
     */
    harness(model: ModelRef, folder: string): Promise<SkillInfo[]>
  }
  /** MCP servers on this Mac (9.6, core/ai/mcp/), for Settings → Tools. */
  mcp: {
    /** Every server, how it's doing and its tools. With `start`, servers that are on start first, to list them. */
    list(start?: boolean): Promise<McpServerInfo[]>
    /** Adds a server, or changes one, keeping its secret values in the Keychain. */
    save(server: McpServerInput): Promise<void>
    remove(serverId: string): Promise<void>
    setEnabled(serverId: string, enabled: boolean): Promise<void>
    /** Stops a server and starts it again. */
    restart(serverId: string): Promise<void>
    /** Signs in to a web server in your browser (9.7), and connects. Rejects with why it didn't work. */
    signIn(serverId: string): Promise<void>
    signOut(serverId: string): Promise<void>
    /** Makes your own editable copy of one of Claude Code's servers, and turns Claude Code's off here (9.24). */
    copyFromClaudeCode(serverId: string): Promise<void>
    /** Whether to use a folder's `.mcp.json` servers in chats linked to it (9.24). */
    answerFolder(folder: string, allow: boolean): Promise<void>
  }
  /** Images in replies (shared/reply-images.ts). */
  images: {
    /**
     * Fetches an image a reply shows from the web, once you click to load it: as a signed-out
     * visitor, images only, up to 10 MB. Throws a sentence to show you.
     */
    fetch(url: string): Promise<{ mediaType: string; data: Uint8Array }>
    /**
     * The image models the make_image tool can use (14.6), one for each connected provider that
     * has one, in the order they're tried, for Settings → Tools. Empty in local-only mode.
     */
    makers(): Promise<ImageMaker[]>
    /** A picture kept in a chat, by its attachment's ID (a made one's Save, 14.6). Null if it's gone or not a picture. */
    kept(attachmentId: string): Promise<{ mediaType: string; data: Uint8Array } | null>
  }
  /** Projects' knowledge folders (14.9): what's indexed, and indexing them (core/ai/knowledge/). */
  knowledge: {
    /** What a project's knowledge folder has, and what indexing is doing; 'knowledge-changed' says when it changes. */
    status(folder: string): Promise<KnowledgeStatus>
    /** Reads what changed in it and embeds what isn't yet, in the background. */
    index(folder: string): Promise<void>
    /** What's indexed of it, file by file, as last read (14.10). */
    contents(folder: string): Promise<KnowledgeFileInfo[]>
    /** Your answer to the cost question: embed it with the provider, or search it by keyword only. */
    answer(folder: string, yes: boolean): Promise<void>
    /** Stops indexing it; what's done stays. */
    stop(folder: string): Promise<void>
  }
  /** Embeddings (14.8): text as vectors, for searching by meaning (core/ai/embeddings.ts). */
  embeddings: {
    /**
     * The embedding models you can pick, in the order Automatic tries them, for Settings → Tools:
     * the Mac's first. Only the Mac's in local-only mode.
     */
    models(): Promise<Embedder[]>
    /**
     * How alike two texts are to the embedding model Settings picked, for its Try it. A provider's
     * call is logged and priced, as any. Throws a sentence to show.
     */
    compare(a: string, b: string): Promise<Comparison>
  }
  /** Previews of HTML and SVG code blocks in replies (shared/html-preview.ts). */
  previews: {
    /**
     * Makes a page that previews `code`, served by main on its own origin, and resolves to its
     * address for a sandboxed frame. `web` lets it load from the internet, and `scripts` runs its
     * scripts.
     */
    open(kind: PreviewKind, code: string, web: boolean, scripts: boolean): Promise<string>
  }
  /** The recovery code (7.17): the database key written out, to unlock the chats elsewhere. */
  privacy: {
    /** The code, `K7QM-3XPA-…`. Showing it counts as saving it. */
    recoveryCode(): Promise<string>
    /** Copies the code, marked concealed so clipboard managers leave it out of their history. */
    copyRecoveryCode(): Promise<void>
    /** Whether the code has been shown or copied since this key was made, for Settings' nudge. */
    recoveryCodeSaved(): Promise<boolean>
    /** Whether the chat window asks you to save the code: not saved, a few chats in, not put off. */
    recoveryNudge(): Promise<boolean>
    /** Puts that card off for a week. */
    recoveryNudgeLater(): Promise<void>
    /**
     * Encrypts the chats with a new key (7.20) and returns its code. The old code stops opening
     * them, though it still opens a backup from before.
     */
    newRecoveryCode(): Promise<string>
    /**
     * How big the chats are, in bytes, attachments included: newRecoveryCode rewrites all of it,
     * and main does nothing else meanwhile.
     */
    chatsSize(): Promise<number>
  }
  /** Auto-update (13.4, core/updates/updates.ts). Changes come as `update-status` events. */
  updates: {
    status(): Promise<UpdateStatus>
    /** Check for updates now, downloading a newer version if there's one. */
    check(): Promise<UpdateStatus>
    /** Restart to update: at once, or once what's running has finished (its `waitingFor`). */
    restart(): Promise<UpdateStatus>
    /** Calls off a restart that's waiting: the update installs when you quit instead. */
    cancelRestart(): Promise<void>
    /** A microphone button (`id`) is recording or writing out what was said, so a restart waits for it. */
    recording(id: string, on: boolean): void
  }
  /** Crash reports and Report a problem (13.9, core/problems/). */
  problems: {
    /** The crash to tell you about, if any: the app's last time, or the window's just now. */
    crash(): Promise<Crash | null>
    /** Opens GitHub's bug form in your browser, filled in, for you to read and send. After a crash, it says so. */
    report(): Promise<void>
    /** Shows the log file (14.5) in Finder: what Report a problem includes the last lines of. */
    showLog(): Promise<void>
  }
  /** Other people's licences (13.5b, core/licences/collect.ts), for Settings → About → Licences. */
  licences: {
    /** Every library the app carries, one per name and version, sorted by name. */
    list(): Promise<Licence[]>
    /** Opens Chromium's licences, the page Electron ships beside the app, in your browser. False when there's none (a dev build). */
    openChromium(): Promise<boolean>
  }
  /**
   * The window that opens instead of the app when the chats can't be unlocked at launch
   * (main/unlock-window.ts). Only that window has it, and the app's window doesn't.
   */
  unlock: {
    problem(): Promise<LockedProblem>
    /** Unlocks the chats with your recovery code; the app then opens as usual. Throws a sentence to show you. */
    recover(code: string): Promise<void>
    /** Moves the chats aside and opens the app with none. Resolves to the name they were given. */
    startFresh(): Promise<string>
    quit(): Promise<void>
    /** Closes the window and unlocks as at launch again: after saying no to the Keychain's question, say. */
    retry(): Promise<void>
    /** Shows the chats' file in Finder. */
    reveal(): Promise<void>
  }
  onEvent(listener: (event: AppEvent) => void): () => void
  /** Where a file or folder you dropped is on disk. Runs in the preload script, without main. */
  pathForFile(file: File): string
  /** Your Mac's first language, for dates and numbers (13.15): see shared/locale.ts. */
  locale: string | undefined
}

/** Why the chats couldn't be unlocked, for the unlock window. */
export interface LockedProblem {
  reason: 'unreadable' | 'missing' | 'wrong'
  /** What went wrong, as a sentence. */
  message: string
  chatsPath: string
  /** Settings' theme, for the window to match the app. */
  theme: string
}

/** What the app's window can call. */
export type ApiGroups = Omit<PockagentApi, 'onEvent' | 'pathForFile' | 'locale' | 'unlock'>
/** What the unlock window can call. */
export type UnlockApi = PockagentApi['unlock']

/**
 * Every method name, so the preload script can build the bridge. Typecheck fails if one in
 * PockagentApi is missing here, or one here isn't in PockagentApi.
 */
export const API_METHODS = {
  chats: {
    list: true,
    create: true,
    keep: true,
    countUnused: true,
    rename: true,
    setModel: true,
    countOn: true,
    moveAll: true,
    setFolder: true,
    linkText: true,
    linkedFrom: true,
    setSystemPrompt: true,
    setReasoning: true,
    configure: true,
    setUsesMemory: true,
    setWebSearch: true,
    setTool: true,
    startOver: true,
    setWorksInFolder: true,
    setHarnessMode: true,
    setOwnWorktree: true,
    switchBack: true,
    removeKeptWorktree: true,
    notNowMerged: true,
    checksNotice: true,
    filesFolder: true,
    harnessCommands: true,
    harnessDefaultMode: true,
    harnessModel: true,
    continueInClaudeCode: true,
    continueAfterLink: true,
    setMcpOff: true,
    fork: true,
    moveToNewChat: true,
    delete: true,
    restore: true,
    archive: true,
    unarchive: true,
    setArchived: true,
    snooze: true,
    pin: true,
    unpin: true,
    orderPinned: true,
    tag: true,
    untag: true,
    renameTag: true,
    deleteTag: true,
    search: true,
    filter: true,
    setFilter: true,
    export: true,
    openInEditor: true,
    markdown: true,
    exportMarkdownFiles: true,
    viewing: true,
    info: true,
    countTokens: true,
  },
  messages: {
    list: true,
    history: true,
    send: true,
    stop: true,
    regenerate: true,
    steer: true,
    stopSubagent: true,
    runningWorkers: true,
    keepGoing: true,
    act: true,
    undoReminder: true,
    answerSignIn: true,
    answerFolderServers: true,
    edit: true,
    keep: true,
    switchBranch: true,
    deleteVersion: true,
    restoreVersion: true,
    reveal: true,
    continueReply: true,
    summarise: true,
    recap: true,
    compact: true,
    askAside: true,
    stopAside: true,
    addAside: true,
  },
  providers: {
    list: true,
    addKey: true,
    renameKey: true,
    setKeyLimit: true,
    connect: true,
    addLogin: true,
    stopSignIn: true,
    pickLoginFolder: true,
    start: true,
    disconnect: true,
    refreshModels: true,
    detect: true,
    warm: true,
    defaultModel: true,
    allModels: true,
    models: true,
    showModels: true,
  },
  settings: { get: true, update: true, macAccent: true },
  attachments: {
    describePdf: true,
    readScan: true,
    describeDocument: true,
    transcribe: true,
    transcribeVideo: true,
    labelSpeakers: true,
    stopTranscribing: true,
    transcriptionLanguages: true,
    text: true,
    sendPdfAsText: true,
    pictures: true,
    readWithApp: true,
    sendPictures: true,
    sendWhole: true,
    describeImage: true,
    describeSentImage: true,
    fetchLink: true,
    open: true,
    saveAs: true,
    choose: true,
    screenshot: true,
  },
  folders: {
    choose: true,
    open: true,
    read: true,
    home: true,
    recent: true,
    matchProject: true,
    forget: true,
    find: true,
    browse: true,
    pick: true,
    mentions: true,
    code: true,
    openInApps: true,
    openIn: true,
    github: true,
    pullRequest: true,
    pullRequestChecks: true,
    fixItMessage: true,
    branch: true,
    branches: true,
    worktrees: true,
    review: true,
    removeWorktree: true,
    cleanUpMerged: true,
    pruneWorktrees: true,
    branchDetails: true,
    branchDetail: true,
    commitsOnlyOn: true,
    deleteBranch: true,
    deleteRemoteBranch: true,
    worktreeCount: true,
    switchBranch: true,
    stashAndSwitch: true,
    bringBack: true,
    newBranch: true,
    fetch: true,
    pull: true,
    pullRebase: true,
    abortRebase: true,
    updateBranch: true,
    undoUpdate: true,
    openFile: true,
    openCode: true,
    relist: true,
    check: true,
  },
  clipboard: {
    take: true,
    link: true,
    text: true,
    write: true,
    writeImage: true,
    dismiss: true,
    history: true,
    fromHistory: true,
    clearHistory: true,
  },
  cameFrom: { allow: true },
  voice: {
    allowMicrophone: true,
    serviceKeys: true,
    setServiceKey: true,
    startSystemDictation: true,
    listen: true,
    hear: true,
    stopListening: true,
    cancelListening: true,
  },
  speech: { say: true },
  commandLine: { status: true, addToPath: true },
  window: {
    ready: true,
    pasteBack: true,
    setQuickHeight: true,
    leaveQuick: true,
    startDrag: true,
    drag: true,
    openLink: true,
    linkApp: true,
    resize: true,
    move: true,
    canPaste: true,
    allowPaste: true,
  },
  quick: { ask: true, act: true, followUp: true, task: true },
  commands: { run: true, picks: true, picked: true },
  shell: { shell: true, allowed: true, ask: true, forget: true, run: true, stop: true },
  inspector: { list: true, get: true, replay: true, stopReplay: true, keepReplay: true },
  usage: { list: true, stops: true, keepGoing: true },
  memory: {
    list: true,
    add: true,
    update: true,
    delete: true,
  },
  pins: {
    list: true,
    add: true,
    update: true,
    delete: true,
  },
  personas: {
    list: true,
    create: true,
    update: true,
    delete: true,
    installedApps: true,
  },
  handoff: { apps: true, send: true },
  data: { export: true, pickImport: true, import: true, cancelImport: true, undoImport: true },
  backups: { last: true, pickFolder: true, backUpNow: true, list: true, choose: true, restore: true },
  vault: { pick: true, save: true, search: true, open: true, reveal: true },
  bookmarks: { list: true, set: true },
  projects: {
    list: true,
    create: true,
    update: true,
    delete: true,
    linked: true,
    check: true,
  },
  prompts: {
    list: true,
    create: true,
    update: true,
    delete: true,
    addAttachment: true,
    removeAttachment: true,
    describeAttachment: true,
    files: true,
  },
  tools: { list: true, answer: true, disallowInChat: true, log: true, macAccess: true, allowMac: true },
  merges: { list: true, request: true, cancel: true, setMethod: true },
  carryOns: { list: true, cancel: true, forget: true },
  changes: {
    diff: true,
    plan: true,
    undo: true,
    open: true,
    gone: true,
    repo: true,
    commitMessage: true,
    commit: true,
    push: true,
    pullRequest: true,
  },
  skills: { list: true, add: true, remove: true, setEnabled: true, attachment: true, harness: true },
  plugins: { list: true, preview: true, add: true, cancel: true, update: true, remove: true, setEnabled: true },
  mcp: {
    list: true,
    save: true,
    remove: true,
    setEnabled: true,
    restart: true,
    signIn: true,
    signOut: true,
    copyFromClaudeCode: true,
    answerFolder: true,
  },
  images: { fetch: true, makers: true, kept: true },
  knowledge: { status: true, index: true, contents: true, answer: true, stop: true },
  embeddings: { models: true, compare: true },
  previews: { open: true },
  privacy: {
    recoveryCode: true,
    copyRecoveryCode: true,
    recoveryCodeSaved: true,
    recoveryNudge: true,
    recoveryNudgeLater: true,
    newRecoveryCode: true,
    chatsSize: true,
  },
  updates: { status: true, check: true, restart: true, cancelRestart: true, recording: true },
  licences: { list: true, openChromium: true },
  problems: { crash: true, report: true, showLog: true },
  unlock: { problem: true, recover: true, startFresh: true, quit: true, retry: true, reveal: true },
} satisfies { [G in keyof ApiGroups | 'unlock']: Record<keyof PockagentApi[G], true> }

/** IPC channel names, shared so the two sides can't drift apart. */
export const IPC = {
  invoke: 'pockagent:invoke',
  event: 'pockagent:event',
} as const
