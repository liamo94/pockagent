import { existsSync, unwatchFile, watchFile } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, crashReporter, dialog, nativeTheme, net, powerMonitor, session, shell, systemPreferences } from 'electron'
import { keepConnectionsOpen } from '@core/ai/latency'
import { ModelCatalogue } from '@core/ai/models/catalogue'
import { RequestRecorder } from '@core/ai/recorder'
import { Reader } from '@core/ai/speech'
import { chooseTranscription, Transcriber } from '@core/ai/transcription'
import { serviceTranscription } from '@core/ai/transcription-services'
import type { AudioService } from '@shared/dictation'
import { eventKitWith } from '@core/ai/harness/helper/event-kit'
import { helperAt, streamingHelperAt } from '@core/ai/harness/helper/helper'
import { macTranscription } from '@core/ai/harness/helper/mac-transcription'
import { recognizeWith } from '@core/ai/harness/helper/recognize-text'
import { shrinkWith } from '@core/ai/harness/helper/shrink-pictures'
import { PictureReader } from '@core/ai/context/office-pictures'
import { ScanReader } from '@core/ai/context/scans'
import { allowanceOf, Approvals } from '@core/ai/tools/approval'
import { fetchPage } from '@core/ai/tools/fetch-page'
import { automationAccess, cameFrom } from '@core/came-from'
import type { CameFrom } from '@shared/came-from'
import { lookOf } from '@shared/custom-themes'
import { isWorker } from '@shared/hand-offs'
import { setLocale } from '@shared/locale'
import { parseDeepLink, SCHEME } from '@shared/deep-link'
import { updateSaid as gitUpdateSaid } from '@shared/git'
import { CliRequests } from '@core/cli/cli-requests'
import { socketPath } from '@core/cli/socket'
import { isWebUrl } from '@shared/pages'
import type { AppRef } from '@shared/types'
import { openTools } from '@core/ai/tools/open-on-mac'
import { findPython, inWorker } from '@core/ai/tools/run-code'
import { calendarTools, reminderTools } from '@core/ai/tools/mac-calendar'
import createCodeWorker from '@core/ai/tools/code-worker?nodeWorker'
import { shortcutTools } from '@core/ai/tools/shortcuts'
import { mockTool } from '@core/ai/tools/mock-tool'
import { chatTools } from '@core/ai/tools/chat-tools'
import { clearSecretsNow, sweepSecrets } from '@core/ai/tools/request-secret'
import { makeImageTool } from '@core/ai/tools/make-image'
import { ToolRegistry, type Tool } from '@core/ai/tools/tool'
import { oauthName, secretHeaderName, secretName } from '@core/ai/mcp/config'
import { OAuth, type OAuthState } from '@core/ai/mcp/oauth'
import { McpServers } from '@core/ai/mcp/servers'
import { ClaudeCodeServers } from '@core/ai/mcp/claude-code'
import { McpSetup } from '@core/ai/mcp/setup'
import { namedSkillAttachments, SkillLibrary } from '@core/ai/skills/library'
import { isClaudeCodeServer, isPluginServer } from '@shared/mcp'
import { PluginLibrary } from '@core/ai/plugins/library'
import { Snapshots } from '@core/ai/harness/snapshot'
import { pickNamedModel, type NamedModel } from '@shared/named-model'
import { HandOffGate } from '@core/ai/tools/hand-off'
import { Worktrees } from '@core/folders/worktrees'
import { WorktreeTidy } from '@core/folders/worktree-tidy'
import { PR_WATCH_TICK_MS, PullRequestWatch } from '@core/folders/pr-watch'
import { ConflictFixer } from '@core/folders/conflict-fixer'
import { FolderHolds, updateHold } from '@core/folders/folder-holds'
import { runGit } from '@core/folders/run-git'
import { underWay, updateBranch, UpdateLater, type UpdateOptions } from '@core/folders/update-branch'
import { MERGE_WATCH_TICK_MS, MergeWatch } from '@core/folders/merge-watch'
import { CARRY_ON_FREE_MS, CARRY_ON_TICK_MS, CarryOnWatch, carryOnWords, readOutsideBy } from '@core/chats/carry-on'
import { Snoozes } from '@core/chats/snoozes'
import { isBusy, needsYou, waitsInBackground } from '@shared/chat-status'
import { lastPush, mergeGitHub } from '@core/folders/merge-github'
import {
  askGh,
  branchPullRequestAnswer,
  branchPullRequests,
  githubPlace,
  pullRequestAbout,
  pullRequestChecks,
  repoDefaultBranch,
} from '@core/folders/github'
import { askGitHubForDefaultBranches } from '@core/folders/default-branch'
import { mergeActive, mergeIn, type MergeRequest } from '@shared/merges'
import { planSwitch, startOn } from '@core/folders/chat-switch'
import { readPullRequest } from '@core/folders/pull-request-read'
import { preparerFor } from '@core/folders/worktree-setup'
import { branchStatus } from '@core/folders/branches'
import { SpendingGate, SpendingWatcher, type KeyLimit } from '@core/ai/spending-limit'
import { DEV_PROVIDERS, providers as allProviders } from '@core/ai/models/providers'
import { ProviderRegistry } from '@core/ai/models/registry'
import { ChatService } from '@core/chats/chat-service'
import { QuickChats } from '@core/chats/quick-chats'
import { chatAsMarkdown } from '@core/chats/export'
import { Scheduler } from '@core/chats/scheduler'
import { CommandRegistry } from '@core/commands/registry'
import { formatDiagnostics } from '@core/diagnostics'
import { CrashNotices, WindowReloads, dumpTimes, removeOldDumps, windowCrashed } from '@core/problems/crashes'
import { REPORT_LOG_LINES, reportUrl } from '@core/problems/report'
import { EventLog, errorSummary, log, openLog, windowError } from '@core/problems/log'
import { AppState, splitLegacySettings } from '@core/settings/app-state'
import { SettingsStore } from '@core/settings/settings-store'
import { ChatsLocked, replaceKey, setAside, unlockChats, type Keychain } from '@core/storage/database-key'
import { finishRestore } from '@core/storage/backups'
import { SqliteChatStore } from '@core/storage/sqlite-chat-store'
import { EmbeddingStore } from '@core/storage/embedding-store'
import { KnowledgeIndex } from '@core/ai/knowledge/knowledge-index'
import { ProjectKnowledge } from '@core/ai/knowledge/project-knowledge'
import { noEmbedderWhy } from '@core/ai/embeddings'
import { readPdf } from '@core/ai/context/pdf'
import { WithTemporaryChats } from '@core/storage/with-temporary-chats'
import { clearAudioFiles } from '@core/lib/audio-files'
import { today } from '@shared/placeholders'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'
import { keepChatsFor, resolveSettings } from '@shared/settings'
import { guardNetwork } from './local-only'
import { chipOffer } from '@shared/clipboard-chip'
import type { AppEvent, Chat, ChatWorktree, Settings, UsageEntry } from '@shared/types'
import { messageText } from '@shared/message-parts'
import { branchWatched, filesFolder, inOwnWorktree, toMake } from '@shared/worktrees'
import { justUpdated, restartWaitsFor } from '@shared/updates'
import { Updates } from '@core/updates/updates'
import { createApi } from './api'
import { clearEditorCopies, harnessDefaultMode } from './api/chats'
import { findCommand } from './api/handoff'
import { macAccent } from './api/settings'
import type { AppContext } from './app-context'
import { clearCopies } from './attachment-copies'
import { checkAttachments, registerSchemes, serveAttachments } from './attachments'
import { PreviewPages } from './previews'
import { DocumentReader } from '@core/ai/context/document-reader'
import { macDocuments } from '@core/ai/context/mac-documents'
import createOfficeWorker from '@core/ai/context/office-worker?nodeWorker'
import { ClipboardOffers } from './clipboard'
import { serveSystemFonts } from './fonts'
import { registerHotkeys } from './hotkeys'
import { serveApi } from './ipc'
import { KeyVault } from './keys'
import { setAppMenu } from './menu'
import { keychain } from './database-key'
import { Backups } from './backups'
import {
  notifyChecks,
  notifyMerge,
  notifyNeedsYou,
  notifyReply,
  notifySnoozeOver,
  notifySpending,
  notifyStepLimit,
} from './notifications'
import { platform } from './platform'
import { TrayIcon } from './tray'
import { chatWait, chatWaits, quotedTitle } from '@shared/waiting'
import { quickActions } from './quick-actions'
import { pageRenderer } from './rendered-page'
import { ClipboardHistory } from './clipboard-history'
import { CommandLine, lastCliChat } from './cli-server'
import { askToUnlock, askWhenChatsWontOpen, relaunch } from './unlock-window'
import { ChatWindow } from './window'
import { clearInstalledUpdate, githubReleases, noUpdates } from './updates'
import { devServerUrl } from './dev-server'

/**
 * Starts the app: builds each piece, connects them, and hands the result to the UI. The logic
 * lives in core/ (Electron-free) and main/api/ (what the UI can ask for); this file only wires.
 */

registerSchemes()

/** How old model lists can get before opening the window fetches them again. */
const MODEL_REFRESH_INTERVAL = 6 * 60 * 60 * 1000

/** How often deleted chats past their 30 days are removed. The app can stay open for weeks. */
const PURGE_INTERVAL = 24 * 60 * 60 * 1000

// For development: run against a separate data folder, e.g. a copy of your chats.
if (process.env.POCKAGENT_DATA_DIR) app.setPath('userData', process.env.POCKAGENT_DATA_DIR)
// `pnpm dev` loads the UI from Vite's server, and Chromium would keep each version of each module it
// served in the data folder's Cache and Code Cache, which no release reads: 1.5 GB after a few weeks
// (memory review). A release loads its page from the app, so it never fills them.
if (devServerUrl()) app.commandLine.appendSwitch('disable-http-cache')

// Crash reports (13.9): a crash leaves a minidump in the data folder's Crashpad/, and nothing is
// uploaded. Started this early so a crash while starting up is caught too.
crashReporter.start({ uploadToServer: false })

// The log (14.5): events only, kept in the data folder for Report a problem. Opened this early so
// a failure while starting up is in it too.
const eventLog = new EventLog(join(app.getPath('userData'), 'logs', 'pockagent.log'))
openLog(eventLog)
// A monitor, not a handler, so an uncaught exception still does what it did before.
process.on('uncaughtExceptionMonitor', (error) => log.error(`Uncaught in main: ${errorSummary(error, true)}`))
process.on('unhandledRejection', (reason) => {
  log.error(`Unhandled rejection in main: ${errorSummary(reason, true)}`)
  console.error(reason)
})
// Chromium's helpers (the GPU's, a utility's) can go away and come back with the app still up.
app.on('child-process-gone', (_event, { type, reason, exitCode }) => {
  if (reason !== 'clean-exit') log.warn(`A ${type} process went away (${reason}, exit code ${exitCode})`)
})

// pockagent:// links (10.5): one can launch the app, so they're caught from the start and held
// until it's ready to follow them.
const heldLinks: string[] = []
let followLink: ((link: string) => void) | null = null
/**
 * Quitting from the menu or ⌘Q. Once the chats are open, it asks first while background tasks run
 * (`quitAsking`): quitting stops them. A quit macOS starts (logging out, `kill`) doesn't ask.
 */
let quit: () => void = () => app.quit()
app.on('open-url', (event, link) => {
  event.preventDefault()
  if (followLink) followLink(link)
  else heldLinks.push(link)
})

// One copy at a time; opening it again just shows the window.
if (!app.requestSingleInstanceLock()) app.quit()
else
  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      log.error(`Couldn’t start: ${errorSummary(error, true)}`)
      // Anything that stops it starting says so and quits. Otherwise pockagent would run on with no
      // window or menu bar icon, holding the lock that stops it opening again.
      dialog.showErrorBox('pockagent couldn’t start', error instanceof Error ? error.message : String(error))
      app.exit(1)
    })

async function start(): Promise<void> {
  app.dock?.hide() // menu bar only, like Mangle
  // Dates and numbers in your Mac's first language. Chromium's own locale is always English: the
  // app carries only its English strings (13.15).
  setLocale(app.getPreferredSystemLanguages()[0])
  setAppMenu(() => quit())

  // Opening pockagent again while the chats are being unlocked brings the question forward, rather
  // than doing nothing until the window exists (pre-release review). The window's own comes later.
  app.on('second-instance', () => app.focus({ steal: true }))
  const dataDir = app.getPath('userData')
  log.info(
    `Started pockagent ${app.getVersion()}${app.isPackaged ? '' : ' (development)'} on ${macosName()} (${process.arch})`,
  )
  // A backup you chose to restore (11.7) goes in place now, before the settings and chats open.
  let restored: { aside: string | null; error?: string }
  try {
    restored = { aside: finishRestore(dataDir) }
  } catch (error) {
    restored = { aside: null, error: (error as Error).message }
  }
  splitLegacySettings(join(dataDir, 'settings.json'), join(dataDir, 'state.json'))
  const settings = new SettingsStore(join(dataDir, 'settings.json'))
  const state = new AppState(join(dataDir, 'state.json'))
  // Did the app crash last time (13.9)? Then the window says so once it's open.
  const crashes = new CrashNotices(state, () => dumpTimes(app.getPath('crashDumps')))
  crashes.launched()
  if (crashes.current()) log.warn('It quit unexpectedly last time')
  // A dump holds memory as it was, chats and keys too: kept a week, for a report (pre-release review).
  removeOldDumps(app.getPath('crashDumps'))
  // A secret you gave a command (request_secret) that a crash left in its file goes now.
  void sweepSecrets()
  // Before anything goes online: while local-only mode is on, nothing reaches the internet (7.6).
  guardNetwork(() => settings.settings.localOnly)
  // Connections to providers stay open a minute between requests, not Node's 4 s (12.15).
  keepConnectionsOpen()
  // Chats are encrypted (7.4), with a key the Keychain keeps. A plain file from before is
  // encrypted once, here. When the key can't be had, a window asks for the recovery code (7.17)
  // and this tries again; anything else leaves the chats as they are and says why.
  const chatsPath = join(dataDir, 'chats.sqlite')
  let saved: SqliteChatStore | null = null
  let databaseKey = ''
  // A menu bar app: closing a window never quits it. Only the unlock window could be the last one.
  app.on('window-all-closed', () => {})
  while (!saved) {
    let keys: Keychain | null = null
    try {
      keys = await keychain()
      try {
        databaseKey = await unlockChats(dataDir, keys)
      } catch (error) {
        if (!(error instanceof ChatsLocked)) throw error
        nativeTheme.themeSource = settings.settings.appearance
        const goOn = await askToUnlock({
          locked: error,
          dataDir,
          keychain: keys,
          // A theme of yours is drawn from the theme it starts from; its own colours need settings open.
          theme: lookOf(settings.settings.theme, 'theme', settings.settings.customThemes).base,
          // The code came from somewhere you keep it; a fresh start has a new key, not yet saved.
          onUnlocked: (withCode) => state.setRecoveryCodeSaved(withCode),
        })
        if (!goOn) return app.quit()
        continue
      }
      saved = new SqliteChatStore(chatsPath, Date.now, { key: databaseKey })
    } catch (error) {
      // A code can't fix these: the Keychain isn't there, the file is locked or damaged.
      const choice = await askWhenChatsWontOpen({
        message: error instanceof Error ? error.message : String(error),
        chatsPath,
        canStartFresh: keys !== null && existsSync(chatsPath),
      })
      if (choice === 'quit') return app.quit()
      if (choice === 'retry') return relaunch()
      if (choice === 'fresh') {
        setAside(dataDir)
        // A new key, whose code you haven't seen.
        state.setRecoveryCodeSaved(false)
      }
    }
  }
  // For New recovery code (7.20), which rekeys it in place.
  const chatsFile = saved
  // Temporary chats (7.2) live in a second database in memory, never on disk.
  const store = new WithTemporaryChats(saved, new SqliteChatStore(':memory:', Date.now, { temporary: true }))
  // A damaged page in chats.sqlite stops these, though the file opened. The app opens anyway and
  // says so, so you can restore a backup (Settings → Data) rather than find it won't start.
  let damaged: Error | null = null
  await store.recoverInterrupted().catch((error: Error) => (damaged = error))
  // What you deleted, and with Keep chats set (7.3), chats unused for longer than that: apart from
  // the one on screen and any with a reply running (ChatService says, once it's made).
  let inUse = (): string[] => []
  const purge = (): Promise<void> => store.purgeDeleted(keepChatsFor(settings.settings.keepChats), inUse())
  let keeping = settings.settings.keepChats
  // The embedding model and local-only mode, as knowledge folders were last embedded with (14.9).
  let embedderPrefs: string | null = null
  let limitPrefs: string | null = null
  let localOnly = settings.settings.localOnly
  // What auto-update (13.4) last heard of the settings that steer it, so a change can say what changed.
  let updatePrefs = updatePrefsOf(settings.settings)
  // A reply, task or recording started or ended: a restart to update waiting for them looks again.
  let onRunningChanged = (): void => {}
  await purge().catch((error: Error) => (damaged ??= error))
  // Said once, at launch: a damaged file fails each time.
  const purgeTimer = setInterval(() => void purge().catch(() => {}), PURGE_INTERVAL)
  const clipboard = new ClipboardOffers()
  const previews = new PreviewPages()
  // Documents only macOS reads (8.11) go through textutil, Spotlight and the iWork apps.
  const documents = new DocumentReader(
    () => createOfficeWorker({}),
    process.platform === 'darwin' ? macDocuments() : null,
  )

  const chatWindow = new ChatWindow(state)
  // Everything the window is sent, and the command-line tool's replies (10.8), which follow it too.
  const listeners = new Set<(event: AppEvent) => void>()
  const emit = (event: AppEvent): void => {
    chatWindow.send(event)
    for (const listener of listeners) listener(event)
  }
  // `pnpm dev` loads the UI from the dev server. Until you choose, it records requests and the installed app doesn't.
  const dev = !!devServerUrl()
  // With the cache off (above), V8 still keeps compiled modules: let each `pnpm dev` start afresh.
  if (dev) void session.defaultSession.clearCodeCaches({})
  const recordsRequests = (s: Settings): boolean => !!resolveSettings(s, dev).recordRequests
  // A streaming reply changes its request with every word, so the inspector hears at most four times a second.
  let requestsTimer: NodeJS.Timeout | null = null
  const recorder = new RequestRecorder(recordsRequests(settings.settings), () => {
    requestsTimer ??= setTimeout(() => {
      requestsTimer = null
      emit({ type: 'requests-changed' })
    }, 250)
  })
  const commands = new CommandRegistry(
    {
      'toggle-window': () => chatWindow.toggle(),
      'focus-window': () => chatWindow.bringForward(),
      'toggle-expanded': () => chatWindow.toggleExpanded(),
      'toggle-pinned': () => chatWindow.togglePinned(),
      'grow-window': () => chatWindow.step(1),
      'shrink-window': () => chatWindow.step(-1),
      'move-window-left': () => chatWindow.nudge('left'),
      'move-window-right': () => chatWindow.nudge('right'),
      'move-window-up': () => chatWindow.nudge('up'),
      'move-window-down': () => chatWindow.nudge('down'),
      'snap-window-left': () => chatWindow.snap('left'),
      'snap-window-right': () => chatWindow.snap('right'),
      'snap-window-up': () => chatWindow.snap('up'),
      'snap-window-down': () => chatWindow.snap('down'),
      'hide-window': () => chatWindow.hide(true),
      ...quickActions(chatWindow, emit),
      'open-data-folder': () => void shell.openPath(dataDir),
      'report-problem': () => reportProblem(),
      'copy-diagnostics': async () => {
        await clipboard.writeText(await diagnostics())
        emit({ type: 'toast', kind: 'info', message: 'Diagnostics copied. Nothing private is included.' })
      },
      'copy-last-request': async () => {
        // The reply's request, not the title or summary written around it.
        const last = recorder.list().findLast((r) => r.label.kind === 'reply' || r.label.kind === 'continue')
        if (!last) {
          throw new Error(
            recorder.on ? 'Nothing recorded yet. Send a message first.' : 'Turn on Record requests in Settings first.',
          )
        }
        await clipboard.writeText(JSON.stringify(last, null, 2))
        emit({ type: 'toast', kind: 'info', message: 'Copied the last reply’s request as JSON.' })
      },
    },
    (id) => {
      chatWindow.show()
      emit({ type: 'run-command', id })
    },
    (error) => emit({ type: 'toast', kind: 'error', message: error.message }),
  )

  // Each key's own limit (8.16a), for the keys you have now.
  const keyLimits = (): KeyLimit[] =>
    Object.entries(settings.settings.accounts).flatMap(([providerId, account]) =>
      account.limit && !account.removed ? [{ providerId, name: providers.name(providerId), limit: account.limit }] : [],
    )
  // Past a limit (14.4), what costs money waits: a send asks first, tasks and scheduled prompts stop.
  const spendingGate = new SpendingGate({
    limit: () => settings.settings.spendingLimit,
    keyLimits,
    listUsage: (since) => store.listUsage(since),
    charges: (providerId) => providers.charges(providerId),
    keptGoing: (providerId) => state.spendingKeptGoing(providerId),
    setKeptGoing: (period, providerId) => {
      state.setSpendingKeptGoing(period, providerId)
      // Kept going from a chat: a knowledge folder paused at that limit carries on too.
      limitsChanged()
    },
  })
  /** Your limits may allow more now: what paused at one checks again (knowledge folders). */
  let limitsChanged = (): void => {}
  // Warns as spending nears or passes your limit: a toast with the window showing, else a notification.
  const spending = new SpendingWatcher({
    limit: () => settings.settings.spendingLimit,
    keyLimits,
    listUsage: (since) => store.listUsage(since),
    warned: (providerId) => state.spendingWarned(providerId),
    setWarned: (warned, providerId) => state.setSpendingWarned(warned, providerId),
    warn: (now) => {
      if (chatWindow.isVisible()) emit({ type: 'spending-warning', spending: now })
      else notifySpending(now, () => commands.runAndReport('open-usage'))
    },
  })
  // Every call's usage, kept for the usage dashboard. A failed write loses one entry, not the reply.
  const logUsage = (entry: UsageEntry): void =>
    void store.logUsage(entry).then(
      () => {
        emit({ type: 'usage-changed' })
        void spending.check().catch(() => {})
      },
      () => {},
    )
  // The Swift helper (native/helper): built into out/helper, and shipped beside the app's resources.
  const helper = app.isPackaged
    ? join(process.resourcesPath, 'helper', 'pockagent-helper')
    : join(app.getAppPath(), 'out', 'helper', 'pockagent-helper')
  const runHelper = helperAt(helper)
  // Clicking away keeps a drag from Finder (Liam's list): the helper says when one starts.
  if (process.platform === 'darwin') chatWindow.watchDragsWith(runHelper)
  // Your calendar and reminders (9.10), through EventKit in the helper, which macOS asks about.
  const eventKit = process.platform === 'darwin' ? eventKitWith(runHelper) : null
  // What you copy, while clipboard history is on (10.3).
  const clipboardHistory = new ClipboardHistory({
    run: process.platform === 'darwin' ? runHelper : null,
    clipboard,
    store,
  })
  clipboardHistory.apply(settings.settings.clipboardHistory)
  // What the app you opened pockagent from offers (10.1). Only `asking` lets macOS ask.
  const readCameFrom = (asking = false, app?: AppRef): Promise<CameFrom | null> =>
    cameFrom(
      {
        app: () => (app ? Promise.resolve(app) : platform.frontmostApp()),
        access: (bundleId) =>
          process.platform === 'darwin' ? automationAccess(runHelper, bundleId) : Promise.resolve('denied'),
        tab: (bundleId, waitForYou) => platform.browserTab(bundleId, waitForYou),
        finderSelection: (waitForYou) => platform.finderSelection(waitForYou),
      },
      { asking, reachable: (url) => isWebUrl(url) && (!settings.settings.localOnly || isLocalAddress(url)) },
    ).catch(() => null)
  // Scanned PDF pages, read by Vision through the helper (8.9).
  const scans = new ScanReader(process.platform === 'darwin' ? recognizeWith(runHelper) : null)
  // Word's and PowerPoint's pictures, taken out in the worker and shrunk by the helper (8.10).
  const pictures = new PictureReader({
    unpack: (data, paths) => documents.pictures(data, paths),
    shrink: process.platform === 'darwin' ? shrinkWith(runHelper) : null,
  })
  const definitions = [...allProviders({ helper }), ...(app.isPackaged ? [] : DEV_PROVIDERS)]
  const catalogueIds = Object.fromEntries(definitions.flatMap((p) => (p.catalogueId ? [[p.id, p.catalogueId]] : [])))
  const providers = new ProviderRegistry(
    definitions,
    new KeyVault(join(dataDir, 'keys.json')),
    settings,
    state,
    new ModelCatalogue(join(dataDir, 'models.json'), catalogueIds),
    recorder,
    () => {
      emit({ type: 'providers-changed' })
      checkImageModels()
    },
    logUsage,
  )
  // Making pictures (14.6): the tool is only offered while a connected provider has an image model,
  // checked again whenever keys or local-only mode change.
  let makesImages = false
  function checkImageModels(): void {
    void providers.imageModels().then(
      (choices) => (makesImages = choices.length > 0),
      () => (makesImages = false),
    )
  }
  checkImageModels()
  const imageTool = makeImageTool({
    choose: () => providers.imageModel(settings.settings.imageModel),
    save: (messageId, picture) => store.addAttachment(messageId, picture),
    log: logUsage,
    picture: async (id) => {
      const [owner, stored] = await Promise.all([store.attachmentOwner(id), store.getAttachmentData(id)])
      return owner && stored
        ? { chatId: owner.chatId, kind: owner.kind, mediaType: stored.mediaType, data: stored.data }
        : null
    },
    stops: (providerId) => spendingGate.stops(providerId),
  })

  // embeddings.sqlite (14.8), with the chats' key, opened the first time something embeds.
  let embeddingStore: EmbeddingStore | null = null
  const embeddingsFile = join(dataDir, 'embeddings.sqlite')
  const embeddings = (): EmbeddingStore => (embeddingStore ??= new EmbeddingStore(embeddingsFile, databaseKey))
  // Projects' knowledge folders (14.9): read and embedded one at a time, searched from their chats,
  // and watched so what changes in them is indexed (14.10).
  const knowledge = new KnowledgeIndex({
    store: embeddings,
    hasStore: () => embeddingStore !== null || existsSync(embeddingsFile),
    readPdf: (name, data) => readPdf(name, data),
    readDocument: (name, format, data) => documents.read(name, format, data),
    embedder: async () => {
      const { embeddingModel, localOnly } = settings.settings
      const choice = await providers.embeddingModel(embeddingModel)
      return choice
        ? { choice, provider: providers.name(choice.ref.providerId) }
        : { choice: null, why: noEmbedderWhy(embeddingModel, localOnly, (id) => providers.name(id)) }
    },
    stops: (providerId) => spendingGate.stops(providerId),
    log: logUsage,
    onStatus: (status) => emit({ type: 'knowledge-changed', status }),
    // Stop lasts past a relaunch, so it's a way to stop spending (end-of-phase review of Phase 14).
    stopped: {
      has: (folder) => state.knowledgeStopped().includes(folder),
      set: (folder, stopped) => state.setKnowledgeStopped(folder, stopped),
    },
  })
  limitsChanged = () => void knowledge.limitsChanged().catch(() => {})
  const projectKnowledge = new ProjectKnowledge(knowledge)
  const syncKnowledge = (): void =>
    void store.listProjects().then(
      (projects) => projectKnowledge.sync(projects),
      () => {},
    )
  // Every change to projects says so (the API, Import), so the folders follow it.
  listeners.add((event) => event.type === 'projects-changed' && syncKnowledge())
  syncKnowledge()

  const tray = new TrayIcon({
    toggleWindow: (bounds) => chatWindow.toggle({ type: 'tray', bounds }),
    showWindow: (bounds) => chatWindow.show({ type: 'tray', bounds }),
    openChat: (chatId) => openChat(chatId),
    runCommand: (id) => commands.runAndReport(id),
    recentChats: () => store.listChats(),
    shortcut: (id) => settings.settings.shortcuts[id] || settings.settings.windowShortcuts[id] || '',
    restartToUpdate: () => updates.restart(),
    showAbout: () => {
      // There's no Dock icon, so pockagent comes forward first or the panel opens behind the app you're in.
      app.focus({ steal: true })
      app.showAboutPanel()
    },
    localOnly: () => settings.settings.localOnly,
    setLocalOnly: (localOnly) => {
      const next = settings.update({ localOnly })
      applySettings(next)
      emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
    },
    quit: () => quit(),
  })
  chatWindow.placeBy(
    () => settings.settings.windowOpens,
    () => tray.bounds(),
  )
  chatWindow.clickAwayBy((expanded) =>
    expanded ? settings.settings.clickAwayExpanded : settings.settings.clickAwaySmall,
  )

  // Tools the model can use (Phase 9), and your answers when one asks first (9.1): fetching a
  // page (9.4), which asks per site. Mock's tool is for trying them in development; only Mock's
  // models are given it. The provider's own web search isn't one of these: it runs on its side.
  const tools = new ToolRegistry()
  tools.register(fetchPage({ localOnly: () => settings.settings.localOnly, render: pageRenderer(settings) }))
  // The Mac's own (9.10): your shortcuts, and opening a link or an app. Each asks first.
  for (const tool of shortcutTools()) tools.register(tool)
  for (const tool of openTools({
    openLink: (url) => shell.openExternal(url),
    localOnly: () => settings.settings.localOnly,
  }))
    tools.register(tool)
  if (!app.isPackaged) tools.register(mockTool)
  // Calendar and Reminders (9.10): only once you've turned them on in Settings → Tools, which is when
  // macOS asks. Off a Mac there are none.
  const calendar = eventKit ? calendarTools({ eventKit }) : []
  const reminders = eventKit ? reminderTools({ eventKit }) : []
  tools.addSource(() => [
    ...(settings.settings.macCalendar ? calendar : []),
    ...(settings.settings.macReminders ? reminders : []),
  ])
  // MCP servers you've added: on this Mac (9.6), started when a chat first needs them, or on the web
  // (9.7), signed in to in your browser. Their tools join the registry while they run. Local-only
  // mode leaves out all but web servers on your own network: one on this Mac can reach anywhere.
  const mcpSecrets = new KeyVault(join(dataDir, 'mcp-secrets.json'))
  // The keys of transcription services you bring (12.25), apart from chat providers'.
  const audioKeys = new KeyVault(join(dataDir, 'audio-keys.json'))
  /** A service's transcription model, with its key; in local-only mode only your own server, on this Mac. */
  const serviceModel = async (service: AudioService, fetch?: typeof globalThis.fetch) => {
    const custom = settings.settings.customTranscription
    if (settings.settings.localOnly && (service !== 'custom' || !isLocalAddress(custom.url))) return null
    return serviceTranscription(service, { key: await audioKeys.get(service), ...custom }, fetch)
  }
  const secretsOf = async (names: string[], key: (name: string) => string): Promise<Record<string, string>> =>
    Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await mcpSecrets.get(key(name))) ?? ''])))
  // Claude Code's servers (9.24), read from ~/.claude.json and folders' .mcp.json, never written.
  const claudeCode = new ClaudeCodeServers({ home: () => homedir() })
  // Plugins (9.9): yours in the data folder, and Claude Code's enabled ones. Their skills join skills,
  // their MCP servers join MCP, and their commands the / menu.
  const plugins = new PluginLibrary({
    ownDir: join(dataDir, 'plugins'),
    home: () => homedir(),
    off: (id) => settings.settings.plugins.off.includes(id),
  })
  const mcpSetup = new McpSetup({
    settings: () => settings.settings,
    claudeCode,
    pluginServers: () => plugins.enabled().flatMap((p) => p.servers.map((s) => ({ config: s.config, plugin: p.name }))),
  })
  const mcp = new McpServers({
    configs: () => mcpSetup.configs(),
    secrets: async (serverId) => {
      if (isClaudeCodeServer(serverId)) return claudeCode.secrets(serverId)
      if (isPluginServer(serverId)) {
        const found = plugins
          .enabled()
          .flatMap((p) => p.servers)
          .find((s) => s.config.id === serverId)
        return found?.secrets ?? { env: {}, headers: {} }
      }
      const config = settings.settings.mcpServers.find((c) => c.id === serverId)
      return {
        env: await secretsOf(config?.secretEnv ?? [], (name) => secretName(serverId, name)),
        headers: await secretsOf(config?.secretHeaders ?? [], (name) => secretHeaderName(serverId, name)),
      }
    },
    auth: (config) =>
      new OAuth({
        serverUrl: config.url!,
        serverName: config.name,
        load: async () => {
          const saved = await mcpSecrets.get(oauthName(config.id))
          return saved ? (JSON.parse(saved) as OAuthState) : null
        },
        save: async (state) =>
          state ? mcpSecrets.set(oauthName(config.id), JSON.stringify(state)) : mcpSecrets.remove(oauthName(config.id)),
        openBrowser: (url) => void shell.openExternal(url),
      }),
    onChange: () => emit({ type: 'mcp-changed' }),
    version: app.getVersion(),
  })
  tools.addSource(() => mcp.tools().filter((tool) => !tool.server || mcpSetup.reachable(tool.server)))
  // Skills (9.8): yours in the data folder, Claude Code's in ~/.claude/skills, and a linked
  // folder's in its .claude/skills. The model loads one with the `skill` tool when it needs it.
  const skills = new SkillLibrary({
    ownDir: join(dataDir, 'skills'),
    home: () => homedir(),
    enabled: (id) => !settings.settings.skills.off.includes(id),
    pluginDirs: () => plugins.enabled().flatMap((p) => (p.skillsDir ? [{ dir: p.skillsDir, plugin: p.name }] : [])),
  })
  // A change to Claude Code's files reaches pockagent without a restart: they're checked every few
  // seconds (Claude Code replaces ~/.claude.json whole, which a file watch would lose).
  const watchedMcpFiles = new Set<string>()
  const watchClaudeCode = (): void => {
    for (const file of claudeCode.files()) {
      if (watchedMcpFiles.has(file)) continue
      watchedMcpFiles.add(file)
      watchFile(file, { interval: 3000 }, (now, before) => {
        if (now.mtimeMs !== before.mtimeMs) void mcp.sync()
      })
    }
  }
  watchClaudeCode()
  // Claude Code's changes in a folder, and Undo (9.16): git snapshots in the repo, copies outside git here.
  const snapshots = new Snapshots({ dir: join(dataDir, 'snapshots') })
  // Chats' own worktrees, beside the snapshots.
  const worktrees = new Worktrees(join(dataDir, 'worktrees'), () => store.worktreeTops())
  const approvals = new Approvals({
    allowed: async (chatId, tool, scope) => {
      const always = settings.settings.alwaysAllowedTools
      if (always.includes(tool) || (!!scope && always.includes(allowanceOf(tool, scope)))) return 'everywhere'
      const allowed = (await store.getChat(chatId))?.allowedTools ?? []
      return allowed.includes(tool) || (!!scope && allowed.includes(allowanceOf(tool, scope))) ? 'chat' : false
    },
    allowInChat: async (chatId, tool, scope) => {
      const chat = await store.getChat(chatId)
      const allowance = allowanceOf(tool, scope)
      if (chat && !chat.allowedTools.includes(allowance))
        await store.updateChat(chatId, { allowedTools: [...chat.allowedTools, allowance] })
    },
  })

  /**
   * The pull request a chat's tool acts on: `pr`, or the one its branch chip shows (its own
   * worktree's branch, else its folder's), in the repo of its project. `doing` finishes "so
   * pockagent can't …". Rejects, saying why, when there isn't one.
   */
  const chatPullRequest = async (
    chatId: string,
    pr: number | undefined,
    doing: 'merge' | 'wait on its checks',
  ): Promise<{ folder: string; repo: string; number: number }> => {
    const chat = await store.getChat(chatId)
    if (chat && inOwnWorktree(chat) && toMake(chat.worktree))
      throw new Error('This chat’s own worktree isn’t made yet, so its branch has no pull request.')
    const folder = chat && filesFolder(chat)
    if (!folder)
      throw new Error(
        `This chat has no project, so there’s no pull request to ${doing === 'merge' ? 'merge' : 'wait on'}.`,
      )
    const place = await githubPlace(folder)
    if (!place) throw new Error('This chat’s project isn’t a repo on GitHub.')
    if (pr !== undefined) return { folder, repo: place.name, number: pr }
    // The default branch's own pull request (main → release) is never "this branch's": the chat
    // works on main, and merging main somewhere is asked for by number (group B review).
    if (place.branch && place.branch === place.base)
      throw new Error(
        `This chat is on ${place.branch}, the default branch, so it has no pull request of its own. Name the pull request’s number.`,
      )
    const gh = await ghPath()
    if (!gh) throw new Error(`GitHub’s gh isn’t installed, so pockagent can’t ${doing}.`)
    const answer = await branchPullRequestAnswer(folder, gh)
    if (!answer.ok) throw new Error(`Couldn’t ask GitHub: ${answer.message}`)
    if (answer.value?.pr.state !== 'OPEN')
      throw new Error(`${place.branch ?? 'This branch'} has no open pull request. Open one first.`)
    // `gh` may have found it on another repo (an upstream remote): pockagent works in its own.
    if (answer.value.pr.fork || !answer.value.pr.url.toLowerCase().includes(`/${place.name.toLowerCase()}/pull/`))
      throw new Error(
        `#${answer.value.pr.number} is in another repo than ${place.name}, so pockagent can’t ${doing} from here.`,
      )
    return { folder, repo: place.name, number: answer.value.pr.number }
  }
  // Carry on when done: made once the chats are, as it sends in them; a status change before then
  // has nothing to free.
  let carryOns: CarryOnWatch | null = null
  let snoozes: Snoozes | null = null
  // Chats a tool was waiting in at the last status change: only a new wait unsnoozes one.
  let neededYou = new Set<string>()
  // Where the chats a wait is on (start_chat's tellMeWhenDone), and the chats waiting, were at the
  // last status change: the waits on chats are looked at only when that changes, not at every step.
  let chatsWaitKey = ''
  /** Ready waits about to go as their chat frees (`CARRY_ON_FREE_MS`): cleared at quit. */
  const freeTimers = new Set<ReturnType<typeof setTimeout>>()

  const folderHolds = new FolderHolds()
  // The model a name picks, among the models the pickers list, newest chats' models first for "last
  // used": start_chat's `model` and hand_off's.
  const pickModel = async (name: string, chat: Chat): Promise<NamedModel> =>
    pickNamedModel(
      name,
      (await providers.list()).filter((p) => p.connected),
      {
        current: chat.model,
        // Not workers': they're on the cheap model, and newest.
        recent: (await store.listChats())
          .filter((c) => !isWorker(c))
          .toSorted((a, b) => b.lastActiveAt - a.lastActiveAt)
          .map((c) => c.model),
        defaultModel: settings.settings.defaultModel ?? null,
      },
    )
  const chats = new ChatService({
    store,
    providers,
    settings,
    emit,
    spending: spendingGate,
    // hand_off's workers (Agents that hand off work, step 2), under Settings' caps.
    handOffs: new HandOffGate(() => settings.settings.handOffCaps),
    pickModel,
    folderHeld: (folder, pass) => folderHolds.why(folder, pass),
    mergeWaiting: (chatId: string): number | null =>
      merges.list().find((r: MergeRequest) => r.chatId === chatId && mergeActive(r))?.pr ?? null,
    pullRequestBase: async (folder) => {
      const gh = await ghPath()
      const answer = gh ? await branchPullRequestAnswer(folder, gh).catch(() => null) : null
      return answer?.ok ? (answer.value?.pr.base ?? null) : null
    },
    tools,
    approve: approvals.approve,
    prepareTools: (chat) => {
      const ids = mcpSetup.usedBy(chat)
      watchClaudeCode()
      return mcp.ensure(ids)
    },
    mcpFor: (chat) => mcpSetup.usedBy(chat),
    skillsFor: (chat) => skills.usable(chat.folder),
    readSkillFile: (skill, file) => skills.readFile(skill, file),
    remembers: true,
    // Starting a chat from this one, marking chats done, finding and reading them: ⌘K's commands, as tools.
    chatTools: (chat, run): Tool[] =>
      chatTools(
        chat,
        {
          getChat: (id) => store.getChat(id),
          listChats: () => store.listChats(),
          search: (query) => store.search(query),
          setArchived: async (id, done) => {
            await store.setArchived(id, done)
            if (!done) return void snoozes?.check().catch(() => {})
            // As Mark done by hand: the chat's wait to carry on goes, its merges don't; a chat waiting
            // on this one hears of it.
            carryOns?.cancel(id)
            void carryOns?.lookAtChats().catch(() => {})
            tidy.soon()
          },
          setTitle: async (id, title) => void (await store.updateChat(id, { title, titleSource: 'user' })),
          summarise: (id): Promise<string> => chats.summarise(id),
          fullText: async (id) => (await chatAsMarkdown(store, await providers.models(), id)).markdown,
          startTask: (text, start, files) => quick.task(text, start, files),
          pickModel,
          changes: (folder) => worktrees.changes(folder),
          canHaveWorktree: (folder) => worktrees.canHave(folder),
          defaultMode: (model, folder) => harnessDefaultMode({ settings, state, store }, model, folder, null),
          asksBeforeOtherModel: () => settings.settings.askBeforeOtherModel,
          // The pull request the chat's branch chip shows: its own worktree's branch, else its folder's.
          mergeWhenGreen: async (chatId, pr, withBelow) => {
            const { folder, repo, number } = await chatPullRequest(chatId, pr, 'merge')
            const request = await merges.request(chatId, folder, repo, number, { agreed: withBelow })
            return { request, along: merges.list().filter((r) => r.addedFor === request.id && mergeActive(r)) }
          },
          // With no number, the latest asked: a chain's top, whose cancel takes the rest with it.
          cancelMerge: async (chatId, pr) => {
            const waiting = merges
              .list()
              .findLast((r) => r.chatId === chatId && mergeActive(r) && (pr === undefined || r.pr === pr))
            return waiting ? merges.cancel(waiting.id) : []
          },
          // use_worktree (15.11): checked against the repo and GitHub when asked, applied by the
          // runner once the reply ends.
          planSwitch: async (chat, ask) => {
            const tree = chat.worktree && chat.worktree !== 'new' && !chat.worktree.removedAt ? chat.worktree : null
            const gh = await ghPath()
            return planSwitch(chat.folder!, chat.id, ask, tree?.top ?? null, {
              ...(gh && { gh: (cwd, args) => askGh(gh, cwd, args) }),
              fetch: true,
            })
          },
          mergeWaiting: (chatId) => merges.list().find((r) => r.chatId === chatId && mergeActive(r))?.pr ?? null,
          uncommitted: async (folder) => (await branchStatus(folder))?.changed ?? 0,
          carryOnWhenDone: async (chatId, ask, then) => {
            if (!carryOns) throw new Error('pockagent is still starting. Try again in a moment.')
            if (ask.minutes !== undefined) {
              const wait = carryOns.ask(chatId, { kind: 'time', minutes: ask.minutes }, then)
              return `in ${Math.round(((wait.on as { at: number }).at - wait.askedAt) / 60_000)} minutes`
            }
            const { folder, repo, number } = await chatPullRequest(chatId, ask.pr, 'wait on its checks')
            const url = `https://github.com/${repo}/pull/${number}`
            // The commit it waits on: one just pushed, which GitHub may not show yet, else GitHub's.
            const view = await mergeGh.view(folder, repo, number)
            if (!view.ok) throw new Error(`Couldn’t ask GitHub about #${number}: ${view.message}`)
            const head = (await lastPush(folder, view.value.branch)) ?? view.value.head
            carryOns.ask(chatId, { kind: 'checks', folder, repo, pr: number, url, head, was: view.value.head }, then)
            return `once #${number}’s checks finish (${url})`
          },
          cancelCarryOn: (chatId) => !!carryOns?.cancel(chatId),
          // start_chat's tellMeWhenDone: joins a wait on chats the chat has, or replaces its wait.
          waitForChat: (chatId, started, then) => {
            if (!carryOns) throw new Error('pockagent is still starting. Try again in a moment.')
            const had = carryOns.list().find((w) => w.chatId === chatId)
            const others = had?.on.kind === 'chats' ? had.on.chats.filter((c) => c.id !== started.chatId).length : 0
            carryOns.ask(chatId, { kind: 'chat', ...started }, then)
            void carryOns.lookAtChats().catch(() => {})
            return { others, ...(had && had.on.kind !== 'chats' && { replaced: carryOnWords(had) }) }
          },
          waitingOnChats: (chatId) => {
            const wait = carryOns?.list().find((w) => w.chatId === chatId)
            return wait?.on.kind === 'chats' ? wait.on.chats.map((c) => quotedTitle(c.title)) : []
          },
          chatState: async (chatId) => {
            const status = chats.status(chatId)
            const wait = chatWait(chatId, merges.list(), carryOns?.list())
            if (needsYou(status) || wait?.needsYou) return 'needs-you'
            // A reply running says so, though the chat has a wait too (one it just asked for).
            if (isBusy(status) && !waitsInBackground(status)) return 'replying'
            if (waitsInBackground(status) || wait) return 'waiting'
            if (status?.type === 'error') return 'failed'
            const last = (await store.listMessages(chatId)).findLast((m) => m.role === 'assistant')
            return last?.status === 'error' ? 'failed' : undefined
          },
          readPullRequest: async (folder, pr, diff) => {
            const gh = await ghPath()
            if (!gh) throw new Error('GitHub’s gh isn’t installed, so pockagent can’t read the pull request.')
            return readPullRequest(folder, pr, diff, (cwd, args, options) => askGh(gh, cwd, args, options))
          },
        },
        run,
      ),
    imageTool: () => (makesImages ? imageTool : null),
    knowledgeTools: (chat) => projectKnowledge.toolsFor(chat),
    // Code in a sandbox (9.11): JavaScript always, in a worker thread each run; Python when the Mac has it.
    runsCode: { python: findPython(), javascript: inWorker(() => createCodeWorker({})) },
    folderServers: (chat) => mcpSetup.folderQuestion(chat),
    // Claude Code working in a folder (9.12) gets its own servers for it, as pockagent's answers
    // about the folder have them (9.24), under their own names, as in your terminal.
    snapshots,
    worktrees,
    harnessMcp: (chat) =>
      Object.fromEntries(
        mcpSetup
          .usedBy(chat)
          .filter(isClaudeCodeServer)
          .flatMap((id) => {
            const config = mcpSetup.configs().find((c) => c.id === id)
            if (!config) return []
            const secrets = claudeCode.secrets(id)
            return [
              [
                config.name,
                config.type === 'http'
                  ? { type: 'http', url: config.url, headers: { ...config.headers, ...secrets.headers } }
                  : {
                      type: 'stdio',
                      command: config.command,
                      args: config.args,
                      env: { ...config.env, ...secrets.env },
                    },
              ],
            ]
          }),
      ),
    answerFolderServers: async (folder, allow) => {
      const now = settings.settings.claudeCodeMcp
      settings.update({
        claudeCodeMcp: { ...now, folders: { ...now.folders, [folder]: allow ? 'allowed' : 'denied' } },
      })
      await mcp.sync()
    },
    signIn: (serverId, signal) => mcp.signIn(serverId, signal),
    onNeedsYou: (chatId, tool) => {
      if (!settings.settings.notifications) return
      void store.getChat(chatId).then((chat) => chat && notifyNeedsYou(chat, tool, () => openChat(chat.id)))
    },
    isWindowVisible: () => chatWindow.isVisible(),
    readDocument: (name, format, data) => documents.read(name, format, data),
    readPdf: (name, data) => scans.read(name, data),
    loadPictures: (id, data, paths) => pictures.read(id, data, paths),
    onStatusesChanged: (statuses) => {
      tray.setStatuses(statuses)
      onRunningChanged()
      // A snoozed chat that comes to need you (a tool starts waiting for your answer) comes back
      // early. Only as the wait starts: one you snoozed while it waited stays snoozed.
      const needing = new Set(Object.keys(statuses).filter((chatId) => needsYou(statuses[chatId])))
      for (const chatId of needing)
        if (!neededYou.has(chatId) && snoozes?.isSnoozed(chatId)) void snoozes.bringBack(chatId).catch(() => {})
      neededYou = needing
      // A wait that settled while a reply ran goes once it ends, after a moment, so a message of
      // yours queued in the composer goes first.
      for (const wait of carryOns?.list() ?? [])
        // A stuck one (its folder held, a spending limit) is left to the minute's look.
        if (wait.ready && !wait.stuck && !isBusy(statuses[wait.chatId])) {
          const timer = setTimeout(() => {
            freeTimers.delete(timer)
            void carryOns?.free(wait.chatId).catch(() => {})
          }, CARRY_ON_FREE_MS)
          freeTimers.add(timer)
        }
      const key = (carryOns?.list() ?? [])
        .flatMap((w) =>
          w.on.kind !== 'chats'
            ? []
            : // Not the waiting chat's own: one settled while it replied goes by `free`, after the
              // moment a message you queued needs to go first.
              w.on.chats
                .filter((c) => c.state !== 'ended')
                .map((c) => `${c.id}:${needsYou(statuses[c.id]) ? 'you' : isBusy(statuses[c.id])}`),
        )
        .join(' ')
      if (key !== chatsWaitKey) {
        chatsWaitKey = key
        void carryOns?.lookAtChats().catch(() => {})
      }
    },
    // How many background tasks are running, beside the menu bar icon (9.14).
    onTasksChanged: () => {
      tray.setRunningTasks(chats.runningTasks())
      onRunningChanged()
    },
    onStepLimit: (chatId, steps) => {
      if (!settings.settings.notifications) return
      void store.getChat(chatId).then((chat) => chat && notifyStepLimit(chat, steps, () => openChat(chat.id)))
    },
    onUnseenReply: (chat, message) => {
      if (settings.settings.notifications) notifyReply(chat, message, () => openChat(chat.id))
    },
  })
  inUse = () => chats.inUse()

  // Tidying done chats' own worktrees (15.3): once Undo has gone after one is marked done, then
  // every ten minutes for one kept or in use, and what the purge left, hourly.
  // GitHub's gh, looked up once found: it starts your login shell, which can take seconds. Not
  // found, it's looked for again next time (end-of-phase review of Phase 15): a login shell slow
  // once at login mustn't hide it for the whole session.
  let ghFound: Promise<string | null> | null = null
  const ghPath = async (): Promise<string | null> => {
    ghFound ??= findCommand('gh')
    const found = await ghFound
    if (!found) ghFound = null
    return found
  }
  // The default branch as GitHub says it, once a repo an hour, for everything that asks what merged.
  askGitHubForDefaultBranches(async (folder, repo) => {
    const gh = await ghPath()
    return gh ? repoDefaultBranch(folder, gh, repo) : null
  })
  const branchPrs = async (tree: ChatWorktree) => {
    const gh = await ghPath()
    return gh ? branchPullRequests(tree.repo, gh, tree.branch) : null
  }
  const tidy = new WorktreeTidy({
    worktrees,
    listChats: () => store.listChats(),
    getChat: (chatId) => store.getChat(chatId),
    worktreeTops: () => store.worktreeTops(),
    saveWorktree: (chatId, worktree) => store.updateChat(chatId, { worktree }),
    pullRequests: branchPrs,
    busy: (chatId) => chats.inUse().includes(chatId),
    replying: (chatId) => chats.isRunning(chatId),
    enabled: () => settings.settings.tidyWorktrees,
    // A merge waiting for green works there (end-of-phase review): made below, asked only later.
    merging: (top) => mergeIn(top, merges.list())?.pr ?? null,
  })
  // At launch too: chats marked done before it quit.
  tidy.soon()
  const tidyTimer = setInterval(() => void tidy.run().catch(() => {}), 10 * 60_000)
  // Merged, so mark it done? (15.3b): a chat's branch's pull request, asked when the window shows,
  // on waking, and every few minutes while one is open.
  const prWatch = new PullRequestWatch({
    listChats: () => store.listChats(),
    savePr: async (chatId, top, pr, branch) => {
      const tree = branchWatched((await store.getChat(chatId))?.worktree)
      // Moved to another branch while GitHub was asked (15.11): the answer was the old branch's.
      if (tree?.top !== top || (branch && tree.branch !== branch)) return
      // Seen or closed while GitHub was asked: kept, when it's still the same notice.
      const now = tree.pr?.checksNotice
      const next = pr.checksNotice
      const same = now && next && now.head === next.head && now.checks === next.checks
      const checksNotice = same
        ? { ...next, seen: next.seen || now.seen, dismissed: next.dismissed || now.dismissed }
        : next
      await store.updateChat(chatId, { worktree: { ...tree, pr: { ...pr, ...(checksNotice && { checksNotice }) } } })
    },
    pullRequests: branchPrs,
    checks: async (tree, pr) => {
      const gh = await ghPath()
      return gh ? pullRequestChecks(tree.repo, gh, pr) : null
    },
    noticed: (chatId, pr, notice) => {
      // On screen, the line and the row's mark say it.
      if (!settings.settings.notifications || chatWindow.isVisible()) return
      void store.getChat(chatId).then((chat) => chat && notifyChecks(chat, pr.number, notice, () => openChat(chat.id)))
    },
    problem: (problem) =>
      emit({
        type: 'toast',
        kind: 'info',
        message:
          problem === 'signed-out'
            ? 'GitHub’s gh is signed out, so pockagent can’t see when a chat’s pull request merges. Run gh auth login in Terminal.'
            : 'GitHub’s gh isn’t there any more, so pockagent can’t see when a chat’s pull request merges.',
      }),
  })
  const prTimer = setInterval(() => void prWatch.tick().catch(() => {}), PR_WATCH_TICK_MS)
  // Conflicts, fixed by the chat's agent (15.9). A rebase left half done by quitting meanwhile is
  // put back now, before any reply can start there.
  const conflictFixer = new ConflictFixer({
    store,
    send: (chatId, text, attachments, options) => chats.send(chatId, text, attachments, options),
    stop: (chatId) => chats.stop(chatId),
    pass: (folder) => folderHolds.letOne(folder),
    emit,
    state,
    signs: async (folder) => (await runGit(folder, ['config', '--bool', 'commit.gpgsign']).catch(() => '')) === 'true',
  })
  // Before anything can send (15.9 review): a reply mustn't start in a rebase left half done.
  await conflictFixer
    .recover()
    .catch((error) => log.warn(`Couldn’t put back a rebase left half done: ${errorSummary(error)}`))
  // Merge when green (15.6): every minute while a merge waits, when the window shows and on waking;
  // at launch too, to pick up what waited when pockagent quit.
  const merges = new MergeWatch({
    gh: mergeGitHub(ghPath),
    load: () => state.merges(),
    save: (list) => state.setMerges(list),
    method: (repo) => state.mergeMethod(repo),
    setMethod: (repo, method) => state.setMergeMethod(repo, method),
    changed: (list) => {
      emit({ type: 'merges-changed', merges: list })
      // A chat waiting on one shows in the menu bar's Active list.
      tray.setWaits(chatWaits(list, carryOns?.list()))
    },
    // Update branch for a merge that fell behind (15.8b): only in the chat's own worktree, which
    // pockagent made, not a project folder that may be your own checkout, on the pull request's
    // branch and pushing to it (15.8 review); not with commit signing, which would ask for a
    // passphrase or Touch ID for each commit, out of nowhere.
    updater: {
      may: async (chatId, folder, branch) => {
        const tree = (await store.getChat(chatId))?.worktree
        if (!tree || tree === 'new' || tree.removedAt || tree.path !== folder) return false
        const read = (args: string[]): Promise<string> => runGit(folder, args).catch(() => '')
        const here = await read(['branch', '--show-current'])
        if (here !== branch || (await read(['config', '--get', `branch.${here}.merge`])) !== `refs/heads/${branch}`)
          return false
        return (await read(['config', '--bool', 'commit.gpgsign'])) !== 'true'
      },
      // Its conflicts can go to the chat's agent (15.9b): a chat that can fix them is working there.
      fixes: async (folder) => !!(await conflictFixer.chatFor(folder)),
      update: async (request, branch, stillWanted, fix, past) => {
        // Another update of the folder under way (Update branch, its agent maybe fixing conflicts
        // for minutes): next pass, not a reason to stop for good (15.9 review).
        if (folderHolds.why(request.folder)) throw new UpdateLater(`pockagent is already updating ${branch}.`)
        const doing = await underWay(request.folder).catch(() => null)
        if (doing) throw new UpdateLater(`There’s ${doing} under way in its worktree.`)
        const here = await runGit(request.folder, ['branch', '--show-current']).catch(() => '')
        if (here !== branch) throw new Error(`its worktree is on ${here || 'no branch'}, not ${branch}.`)
        const hold = updateHold(
          { chats: () => store.listChats(), isRunning: (id) => chats.replyingOrStarting(id), holds: folderHolds },
          request.folder,
          branch,
        )
        // Only the commit it merges, only to the pull request's branch, and put back if the push
        // fails or it's cancelled first: nobody has an Undo for this one.
        const update = (fixing?: UpdateOptions['fix']) =>
          updateBranch(request.folder, request.base, {
            hold,
            expect: request.head,
            upstream: branch,
            stillWanted,
            putBackIfPushFails: true,
            ...(fixing && { fix: fixing }),
            ...(past && { past }),
          })
        if (!fix) return update()
        // Its conflicts go to the chat's agent (15.9b), told what the pull request is for.
        return conflictFixer.updating(
          request.folder,
          {
            branch,
            about: async () => {
              const gh = await ghPath()
              return gh ? pullRequestAbout(request.folder, gh, request.pr) : null
            },
            link: request.url,
            said: gitUpdateSaid,
          },
          update,
        )
      },
    },
    // A check it waits for failed: a chat with a worktree of its own hears from its checks notice;
    // one on its folder's branch has only the card, so it's told here, with the window hidden.
    failed: (request) => {
      if (!settings.settings.notifications || chatWindow.isVisible() || !request.failed?.length) return
      void store.getChat(request.chatId).then((chat) => {
        if (!chat || branchWatched(chat.worktree)) return
        const notice = { head: request.head, checks: 'failing' as const, failed: request.failed!, link: request.url }
        notifyChecks(chat, request.pr, notice, () => openChat(chat.id))
      })
    },
    ended: (request) => {
      // Merged: the merged watch asks now, so "#N merged. Mark done?" comes with it.
      if (request.status === 'merged') void prWatch.run().catch(() => {})
      if (!settings.settings.notifications || chatWindow.isVisible()) return
      void store.getChat(request.chatId).then((chat) => chat && notifyMerge(chat, request, () => openChat(chat.id)))
    },
    problem: (problem) =>
      emit({
        type: 'toast',
        kind: 'info',
        message:
          problem === 'signed-out'
            ? 'GitHub’s gh is signed out, so pockagent can’t merge pull requests when they’re green. Run gh auth login in Terminal.'
            : 'GitHub’s gh isn’t there any more, so pockagent can’t merge pull requests when they’re green.',
      }),
  })
  // Carry on when done: a new turn by pockagent once a pull request's checks finish or the minutes
  // are up, looked at every minute, picked up after a restart from state.json.
  const mergeGh = mergeGitHub(ghPath)
  const carryOnWatch = new CarryOnWatch({
    gh: {
      view: async (folder, repo, pr) => {
        const view = await mergeGh.view(folder, repo, pr)
        return view.ok ? { ok: true, value: { state: view.value.state, head: view.value.head } } : view
      },
      checks: (folder, repo, pr) => mergeGh.checks(folder, repo, pr),
    },
    load: () => state.carryOns(),
    save: (list) => state.setCarryOns(list),
    changed: (list) => {
      emit({ type: 'carry-ons-changed', carryOns: list })
      tray.setWaits(chatWaits(merges.list(), list))
    },
    busy: (chatId) => chats.busy(chatId),
    exists: async (chatId) => {
      const chat = await store.getChat(chatId)
      return !!chat && chat.deletedAt === null && !chat.archivedAt
    },
    send: (chatId, text, files = []) => chats.send(chatId, text, files, { by: 'pockagent', woke: true }),
    // A chat a wait is on (start_chat's tellMeWhenDone): busy wins over marked done, so one marked
    // done mid-reply ends with that reply.
    look: async (chatId) => {
      const chat = await store.getChat(chatId)
      if (!chat || chat.deletedAt !== null) return { state: 'deleted' }
      const { title } = chat
      const done = !!chat.archivedAt
      if (chats.busy(chatId)) return { state: needsYou(chats.status(chatId)) ? 'needs-you' : 'busy', title, done }
      if (carryOns?.list().some((w) => w.chatId === chatId)) return { state: 'waits', title, done }
      const last = (await store.listMessages(chatId)).at(-1)
      return {
        state: 'idle',
        title,
        done,
        reply: last?.role === 'assistant' ? { id: last.id, status: last.status } : null,
      }
    },
    lastReply: async (chatId, messageId) => {
      const messages = await store.listMessages(chatId)
      const reply =
        (messageId && messages.find((m) => m.id === messageId)) || messages.findLast((m) => m.role === 'assistant')
      if (!reply) return null
      // Outside text read by then, in this reply or an earlier one, as the runner counts it.
      const chat = await store.getChat(chatId)
      const foreign = !!chat?.worktree && chat.worktree !== 'new' && !!chat.worktree.foreign
      const upTo = messages.slice(0, messages.indexOf(reply) + 1)
      const outside = readOutsideBy(upTo, (name) => tools.list().find((t) => t.name === name), foreign)
      return { text: messageText(reply), status: reply.status, error: reply.error, outside }
    },
    failed: (chatId, message) =>
      emit({ type: 'toast', kind: 'error', message: `Couldn’t carry on by itself: ${message}`, chatId }),
  })
  carryOns = carryOnWatch
  // Snoozed chats come back on time, at the top of the list, unread, with a notification unless
  // you're in pockagent.
  const snoozeWatch = new Snoozes({
    snoozed: () => store.snoozedChats(),
    wake: (ids) => store.setSnoozed(ids, null),
    woke: (ids) => {
      for (const chatId of ids) {
        const unseen = chats.cameBack(chatId)
        if (!unseen || !settings.settings.notifications || chatWindow.isInUse()) continue
        void store
          .getChat(chatId)
          .then((chat) => chat && notifySnoozeOver(chat, () => openChat(chat.id)))
          .catch(() => {})
      }
    },
  })
  snoozes = snoozeWatch
  void snoozeWatch.check().catch(() => {})
  powerMonitor.on('resume', () => void snoozeWatch.check().catch(() => {}))
  tray.setWaits(chatWaits(merges.list(), carryOnWatch.list()))
  const carryOnTimer = setInterval(() => void carryOns?.tick().catch(() => {}), CARRY_ON_TICK_MS)
  void whenOnline().then(() => carryOns?.tick().catch(() => {}))
  const mergeTimer = setInterval(() => void merges.tick().catch(() => {}), MERGE_WATCH_TICK_MS)
  void whenOnline().then(() => merges.tick().catch(() => {}))
  powerMonitor.on(
    'resume',
    () =>
      void whenOnline().then(() => {
        void prWatch.shown().catch(() => {})
        void merges.tick().catch(() => {})
        void carryOns?.tick().catch(() => {})
      }),
  )

  // Auto-update (13.4): GitHub's releases, checked at launch and once a day, downloaded quietly,
  // and installed by Restart to update or by quitting. A development build never updates.
  const recordings = new Set<string>()
  // Not a build tried on another data folder: the cache is the installed app's, which may be running.
  if (app.isPackaged && !process.env.POCKAGENT_DATA_DIR) clearInstalledUpdate()
  // The log says when an update fails or is ready, once each time, not at each change of its progress.
  let updateSaid: string | null = null
  const updates = new Updates({
    feed: app.isPackaged ? githubReleases(() => chatWindow.prepareToQuit()) : noUpdates,
    installed: app.isPackaged,
    prefs: () => updatePrefsOf(settings.settings),
    running: () =>
      restartWaitsFor({ replies: chats.runningReplies(), tasks: chats.runningTasks(), recordings: recordings.size }),
    checkedAt: { get: () => state.updatesCheckedAt(), set: (at) => state.setUpdatesCheckedAt(at) },
    onChange: (status) => {
      if (status.kind !== updateSaid) {
        if (status.kind === 'failed') log.warn(`Update check failed: ${status.message}`)
        if (status.kind === 'ready') log.info(`Update ${status.version} downloaded`)
        updateSaid = status.kind
      }
      emit({ type: 'update-status', status })
      tray.setUpdate(status)
    },
  })
  onRunningChanged = () => updates.runningChanged()
  // A window that reloads or crashes mid-recording never says it stopped: its recordings go with it.
  const dropRecordings = (): void => {
    if (recordings.size === 0) return
    recordings.clear()
    updates.runningChanged()
  }
  chatWindow.win.webContents.on('did-navigate', dropRecordings)
  chatWindow.win.webContents.on('render-process-gone', dropRecordings)
  // A window that crashes would stay blank (13.9): it reloads, and says what happened once it's back.
  // One that keeps crashing as it loads asks you instead of looping.
  const reloads = new WindowReloads()
  // The window's errors nothing caught (14.5), which can leave it half-working. Nothing else it
  // prints goes in the log: a warning could quote a chat, and so could most errors' messages.
  chatWindow.win.webContents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    if (level !== 'error' || !message.startsWith('Uncaught')) return
    log.error(`In the window: ${windowError(message)} (${sourceId.split('/').pop()}:${lineNumber})`)
  })
  chatWindow.win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    if (reason === 'clean-exit') return
    log.warn(`The window went away (${reason}, exit code ${exitCode})`)
    if (windowCrashed(reason)) crashes.windowCrashed(reason)
    if (reloads.allowed()) chatWindow.loadPage()
    else {
      log.warn('The window kept going away, so it asked before loading again')
      void keepsCrashing()
    }
  })
  const keepsCrashing = async (): Promise<void> => {
    for (;;) {
      const { response } = await dialog.showMessageBox({
        type: 'error',
        message: 'pockagent’s window keeps crashing',
        detail: 'It crashed several times in a minute, so it hasn’t opened again. Report a problem to tell us.',
        buttons: ['Try Again', 'Report a Problem…', 'Quit pockagent'],
        defaultId: 0,
        cancelId: 2,
      })
      if (response === 1) {
        await reportProblem()
        continue
      }
      if (response === 2) return app.quit()
      reloads.reset()
      return chatWindow.loadPage()
    }
  }

  chatWindow.onShown((back) => {
    chats.markSeen()
    void prWatch.shown().catch(() => {})
    void merges.tick().catch(() => {})
    warnAboutShortcuts()
    void providers.refreshIfStale(MODEL_REFRESH_INTERVAL)
    // The UI focuses the composer on this event, so it goes out even if the clipboard can't be read.
    // With the chip off, the clipboard isn't read at all.
    const chip = settings.settings.clipboardChip
    void (chip === 'off' ? Promise.resolve(null) : clipboard.offer())
      .catch(() => null)
      .then((offer) => emit({ type: 'window-shown', clipboard: chipOffer(offer, chip), back }))
    // Back from a screenshot, the app in front is the one you were already in. Sent on its own, so
    // asking a busy app never holds up the window. Which app it is goes even with the chip off: a
    // persona for that app starts its new chats (10.2).
    if (!back)
      void platform
        .frontmostApp()
        .catch(() => null)
        .then(async (app) => {
          const offer = app && settings.settings.cameFromChip !== 'off' ? await readCameFrom(false, app) : null
          emit({ type: 'came-from', app, cameFrom: offer })
        })
  })

  function openChat(chatId: string): void {
    chatWindow.show()
    emit({ type: 'open-chat', chatId })
  }

  let registeredShortcuts = ''
  let shortcutWarning: string | null = null
  function applyShortcuts(shortcuts: Settings['shortcuts']): void {
    // Only when they change, or every settings change would repeat the warning below.
    const key = JSON.stringify(shortcuts)
    if (key === registeredShortcuts) return
    registeredShortcuts = key
    // Each says it was pressed, for the welcome's hotkey step (12.16).
    const handlers = Object.entries(commands.globalHandlers()).map(([id, run]) => [
      id,
      () => {
        emit({ type: 'hotkey', command: id })
        run()
      },
    ])
    const failed = registerHotkeys(shortcuts, Object.fromEntries(handlers))
    shortcutWarning =
      failed.length > 0 ? `Another app is using ${failed.join(' and ')}. Pick a different shortcut in Settings.` : null
    warnAboutShortcuts()
  }

  /** Waits until the window is on screen: at launch it's hidden, and a toast there would go unseen. */
  function warnAboutShortcuts(): void {
    if (!shortcutWarning || !chatWindow.isVisible()) return
    emit({ type: 'toast', kind: 'error', message: shortcutWarning })
    shortcutWarning = null
  }

  function applySettings(next: Settings): void {
    nativeTheme.themeSource = next.appearance
    checkImageModels()
    // Another embedding model, or local-only mode, changes how knowledge folders are searched: each
    // is embedded again with the model there is now (asking first if it's a provider's).
    const embedder = JSON.stringify([next.embeddingModel, next.localOnly])
    if (embedderPrefs !== null && embedder !== embedderPrefs)
      for (const folder of projectKnowledge.folders()) void knowledge.index(folder, true)
    embedderPrefs = embedder
    // A limit raised or taken off: a knowledge folder paused at it carries on.
    const limits = JSON.stringify([next.spendingLimit, Object.values(next.accounts).map((a) => a.limit ?? null)])
    if (limitPrefs !== null && limits !== limitPrefs) limitsChanged()
    limitPrefs = limits
    if (app.isPackaged && app.getLoginItemSettings().openAtLogin !== next.launchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin })
    }
    applyShortcuts(next.shortcuts)
    recorder.setEnabled(recordsRequests(next))
    clipboardHistory.apply(next.clipboardHistory)
    void commandLine
      .apply(next.commandLine)
      .catch((error: Error) =>
        emit({ type: 'toast', kind: 'error', message: `The command-line tool couldn’t start: ${error.message}` }),
      )
    // A shorter Keep chats applies at once: Settings asked first.
    if (next.keepChats !== keeping) {
      keeping = next.keepChats
      void purge().catch(() => {})
    }
    const before = updatePrefs
    updatePrefs = updatePrefsOf(next)
    if (JSON.stringify(before) !== JSON.stringify(updatePrefs)) updates.settingsChanged()
    // Local-only mode changes which models the pickers list, so they hear at once.
    if (next.localOnly !== localOnly) {
      localOnly = next.localOnly
      void providers.refreshModels()
      // MCP servers that could reach the internet stop (all but web ones on your network).
      if (localOnly)
        void Promise.all(
          mcp
            .enabledIds()
            .filter((id) => !mcpSetup.reachable(id))
            .map((id) => mcp.stop(id)),
        )
    }
  }

  const quick = new QuickChats({
    store,
    chats,
    providers,
    settings,
    emit,
    clipboardText: () => clipboard.text(),
    date: () => today(new Date(), app.getLocale()),
    readDocument: (name, format, data) => documents.read(name, format, data),
    spending: spendingGate,
    worktrees,
    namedSkills: (text) => namedSkillAttachments(skills.list(null), text),
    // start_chat on a branch or pull request (15.11): made as use_worktree makes one.
    worktreeOn: async (chatId, folder, ask) => {
      const gh = await ghPath()
      return startOn(folder, chatId, ask, {
        ...(gh && { gh: (cwd: string, args: string[]) => askGh(gh, cwd, args) }),
        dir: worktrees.dir,
        prepare: preparerFor({ id: chatId, folder }, () => store.listProjects()),
      })
    },
  })
  // The command-line tool (10.8): a socket and `pockagent` in ~/.local/bin while it's on.
  const commandLine = new CommandLine({
    socket: socketPath(dataDir, app.getPath('temp')),
    install: {
      dir: process.env.POCKAGENT_CLI_DIR || join(app.getPath('home'), '.local', 'bin'),
      // `pnpm dev` with it on would otherwise point your `pockagent` at the dev build and its data.
      name: app.isPackaged ? 'pockagent' : 'pockagent-dev',
      node: process.execPath,
      script: join(app.getAppPath(), 'out', 'main', 'cli.js'),
    },
    requests: new CliRequests({
      chats,
      quick,
      store,
      providers,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      openChat: (chatId) => (chatId ? openChat(chatId) : chatWindow.show()),
      checkAttachments,
      shrink: process.platform === 'darwin' ? shrinkWith(runHelper) : null,
      lastChat: lastCliChat(join(dataDir, 'cli.json')),
      answer: (chatId, toolCallId, answer) => approvals.answer(chatId, toolCallId, answer),
    }),
  })
  // Saved prompts on a schedule (9.15): checked each minute, on waking and now, each due one run once.
  const scheduler = new Scheduler({
    store,
    run: (prompt, due) => quick.scheduled(prompt, due),
    onError: (prompt, error) =>
      emit({
        type: 'toast',
        kind: 'error',
        message: `“${prompt.name}” couldn’t run on its schedule. ${error.message}`,
      }),
  })
  const scheduleTimer = setInterval(() => void scheduler.check(), 60_000)
  // Backups (11.7): a day after the newest, looked at soon after launch and each hour.
  const backups = new Backups({ dataDir, key: () => databaseKey, settings, emit })
  backups.start()
  if (restored.error) emit({ type: 'toast', kind: 'error', message: restored.error })
  if (damaged) emit({ type: 'toast', kind: 'error', message: startupProblem(damaged) })
  if (restored.aside) {
    emit({
      type: 'toast',
      kind: 'info',
      message: `Restored your backup. The chats you had are in pockagent’s data folder as ${restored.aside}.`,
    })
  }
  powerMonitor.on('resume', () => void scheduler.check())
  // The Mac's sleep (12.26): a reply streaming stops cleanly first, rather than failing when the
  // connection drops, and carries on by itself once the Mac is awake and back online.
  powerMonitor.on('suspend', () => void chats.sleep())
  powerMonitor.on('resume', () => void whenOnline().then(() => chats.wake()))
  // Settings → Appearance → Accent colour: Mac follows a change in System Settings at once.
  systemPreferences.subscribeNotification('AppleColorPreferencesChangedNotification', () =>
    emit({ type: 'mac-accent', colour: macAccent() }),
  )
  setTimeout(() => void scheduler.check(), 5_000)

  // What Copy diagnostics copies and Report a problem fills in: the setup, nothing private.
  const diagnostics = async (): Promise<string> =>
    formatDiagnostics({
      appVersion: app.getVersion(),
      packaged: app.isPackaged,
      versions: process.versions,
      os: macosName(),
      arch: process.arch,
      dataDir,
      homeDir: app.getPath('home'),
      providers: await providers.list(),
      settings: settings.settings,
      chatCount: (await store.listChats()).filter((c) => !isWorker(c)).length,
    })
  // Report a problem (13.9): GitHub's bug form in your browser, filled in for you to read and send.
  const reportProblem = async (): Promise<void> => {
    const url = reportUrl({
      version: app.getVersion(),
      macos: macosName(),
      diagnostics: await diagnostics(),
      crash: crashes.current(),
      log: log.lastLines(REPORT_LOG_LINES),
    })
    if (crashes.current()) crashes.dismiss()
    await shell.openExternal(url)
  }

  const ctx: AppContext = {
    store,
    chats,
    quick,
    folderHolds,
    conflictFixer,
    spending: spendingGate,
    providers,
    audioKeys,
    streamHelper: process.platform === 'darwin' ? streamingHelperAt(helper) : null,
    reader: new Reader({ model: () => providers.speechModel(), log: logUsage }),
    transcriber: new Transcriber({
      model: (name, watch, chatId) =>
        chooseTranscription(name, {
          prefer: settings.settings.transcriber,
          // In local-only mode a language the Mac hasn't got can't download (7.6).
          mac:
            process.platform === 'darwin'
              ? macTranscription(
                  runHelper,
                  settings.settings.transcriptionLanguage,
                  !settings.settings.localOnly,
                  watch.downloading,
                )
              : null,
          // The chat's key first (8.16a); a new chat starts on your default model.
          provider: async () =>
            providers.transcriptionModel(
              watch.fetch,
              ((chatId ? await store.getChat(chatId) : null)?.model ?? settings.settings.defaultModel)?.providerId,
            ),
          service: (service) => serviceModel(service, watch.fetch),
          localOnly: settings.settings.localOnly,
        }),
      shrink: (data, name) => platform.shrinkAudio(data, name),
      measure: (data, name) => platform.audioSeconds(data, name),
      // Who said what goes to Google (8.14), the chat's key first, so not in local-only mode.
      speakers: async (chatId) => {
        if (settings.settings.localOnly) throw new Error(`${LOCAL_ONLY}, so who said what can’t go to Google.`)
        return providers.speakersModel(
          undefined,
          ((chatId ? await store.getChat(chatId) : null)?.model ?? settings.settings.defaultModel)?.providerId,
        )
      },
      split: (data, name, seconds) => platform.splitAudio(data, name, seconds),
      record: (model, info) => recorder.wrapTranscription(model, info),
      log: logUsage,
    }),
    settings,
    embeddings,
    knowledge,
    projectKnowledge,
    logUsage,
    databaseKey: () => databaseKey,
    replaceDatabaseKey: async () => {
      databaseKey = await replaceKey(dataDir, await keychain(), (key) => {
        chatsFile.rekey(key)
        // Embeddings can be made again: one that won't take the new key starts afresh when next opened.
        // One not opened yet this launch is opened (with the old key, still `databaseKey` here) and
        // rekeyed too, or the new key wouldn't open it and what a provider was paid for would go (Review).
        try {
          if (embeddingStore || existsSync(embeddingsFile)) embeddings().rekey(key)
        } catch {
          embeddingStore?.close()
          embeddingStore = null
        }
      })
      // Older backups only open with the old code now: a fresh one opens with the new.
      if (settings.settings.backupFolder) void backups.backUpNow().catch(() => {})
    },
    databaseSize: () => chatsFile.size(),
    dataDir,
    backups,
    helper: runHelper,
    eventKit,
    cameFrom: readCameFrom,
    clipboardHistory,
    commandLine,
    scans,
    pictures,
    tools,
    approvals,
    mcp,
    mcpSecrets,
    mcpSetup,
    claudeCode,
    skills,
    plugins,
    snapshots,
    worktrees,
    tidy,
    merges,
    carryOns: carryOnWatch,
    snoozes: snoozeWatch,
    state,
    commands,
    clipboard,
    previews,
    documents,
    chatWindow,
    recorder,
    dev,
    emit,
    applySettings,
    updates,
    recordings,
    crashes,
    reportProblem,
    logFile: eventLog.file,
  }
  serveAttachments(store)
  serveSystemFonts()
  previews.serve()
  // Copies opened, and audio being transcribed, before a crash or a forced quit. And chats copied
  // for an editor or handed to another app last time (8.8).
  clearCopies()
  clearAudioFiles()
  clearEditorCopies()
  serveApi(createApi(ctx), chatWindow.win.webContents)

  applySettings(settings.settings)
  void providers.refreshModels()
  tray.setUpdate(updates.current())
  updates.start()
  // The first launch on a newer version says so (13.4). The event waits until the window's UI is listening.
  const lastVersion = state.lastVersion()
  if (lastVersion && justUpdated(lastVersion, app.getVersion()))
    emit({ type: 'updated', version: app.getVersion(), from: lastVersion })
  state.setLastVersion(app.getVersion())

  // Opening the app yourself shows the window; starting at login stays quietly in the menu bar.
  if (!app.getLoginItemSettings().wasOpenedAtLogin) {
    chatWindow.win.webContents.once('did-finish-load', () => chatWindow.show())
  }

  app.on('second-instance', () => chatWindow.show())
  // pockagent:// links (10.5) fill in a new chat or the quick box, or open a chat; never send.
  // Installed, the app is the scheme's handler; in development only when asked, since it changes
  // which app macOS opens these links with.
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME)
  else if (process.env.POCKAGENT_URL_SCHEME)
    app.setAsDefaultProtocolClient(SCHEME, process.execPath, [app.getAppPath()])
  followLink = (raw) => {
    const link = parseDeepLink(raw)
    if (!link) return
    if (link.kind === 'quick') {
      emit({ type: 'quick-ask' })
      emit({ type: 'deep-link', link })
      chatWindow.showQuick()
      return
    }
    chatWindow.show()
    emit({ type: 'deep-link', link })
  }
  for (const link of heldLinks.splice(0)) followLink(link)
  app.on('activate', () => chatWindow.show()) // clicking the app icon while it's already running
  quit = () => void quitAsking(chats.runningTasks(), chatWindow)
  // Quitting waits (up to 2 seconds) for LM Studio to unload the model pockagent loaded (7.11).
  let released = false
  app.on('before-quit', (event) => {
    chatWindow.prepareToQuit()
    if (released) return
    event.preventDefault()
    // MCP servers stop with the app (9.6), and so do replies running, with Claude Code or Codex
    // at work in a folder (9.12), so neither carries on alone.
    // A conflict fix's reply stopped, its update then puts the rebase back (or pushes) before the
    // app goes, else the next launch has to (15.9 review); not for ever, should a push hang. Its
    // waiting merge stays waiting, to update again at the next launch.
    merges.quit()
    const fixes = chats
      .stopAll()
      .then(() => Promise.race([conflictFixer.idle(), new Promise((done) => setTimeout(done, 15_000))]))
    void Promise.all([providers.release(), mcp.stopAll(), fixes]).finally(() => {
      released = true
      // On a later turn, not now (13.12). A quit macOS starts (`kill`, ⌘Q, logging out) emits this
      // event from native code, which runs promise callbacks as the event returns, before Electron
      // has stored that the first quit was stopped. With nothing to wait for, a quit here would
      // finish inside that one, and the stored "stopped" would cancel it: the window closes but
      // the app keeps running.
      setImmediate(() => app.quit())
    })
  })
  app.on('will-quit', () => {
    log.info('Quit')
    // Quit as it should: the next launch isn't after a crash (13.9).
    crashes.quitting()
    updates.stop()
    clipboardHistory.stop()
    clearSecretsNow()
    void commandLine.close()
    for (const file of watchedMcpFiles) unwatchFile(file)
    projectKnowledge.close()
    knowledge.close()
    clearInterval(purgeTimer)
    clearInterval(tidyTimer)
    clearInterval(prTimer)
    clearInterval(mergeTimer)
    clearInterval(carryOnTimer)
    carryOnWatch.stop()
    snoozeWatch.stop()
    for (const timer of freeTimers) clearTimeout(timer)
    tidy.stop()
    clearInterval(scheduleTimer)
    backups.stop()
    store.close()
    embeddingStore?.close()
    clearCopies()
    clearAudioFiles()
  })
}

/** "macOS 26.2.0", for diagnostics and the bug form. */
function macosName(): string {
  return `${process.platform === 'darwin' ? 'macOS' : process.platform} ${process.getSystemVersion()}`
}

/**
 * Resolves once the Mac is online, checking each second, or after `most` ms anyway (12.26): Wi-Fi
 * takes a moment to come back after sleep, and a reply sent before it would fail.
 */
async function whenOnline(most = 60_000): Promise<void> {
  const until = Date.now() + most
  while (!net.isOnline() && Date.now() < until) await new Promise((done) => setTimeout(done, 1000))
  // Online isn't always reachable at once: a moment more.
  await new Promise((done) => setTimeout(done, 1500))
}

/**
 * What to say when tidying the chats at launch failed. Only SQLite's own word for a damaged file
 * says to restore a backup, which loses chats newer than it: another program writing to the file,
 * or a full disk, passes once that's settled (pre-release review).
 */
function startupProblem(error: Error): string {
  const code = (error as { code?: string }).code ?? ''
  return ['SQLITE_CORRUPT', 'SQLITE_NOTADB'].some((damaged) => code.startsWith(damaged))
    ? `Some of your chats can’t be read: chats.sqlite may be damaged (${error.message}). Restore a backup in Settings → Data.`
    : `pockagent couldn’t tidy your chats at launch (${error.message}). If another app has chats.sqlite open, quit it and restart pockagent.`
}

/** The settings auto-update (13.4) follows. */
function updatePrefsOf(settings: Settings): { auto: boolean; localOnly: boolean } {
  return { auto: settings.checkForUpdates, localOnly: settings.localOnly }
}

/**
 * Quit from the menu or ⌘Q: with background tasks running, asks first, since quitting stops them
 * and they don't carry on at the next launch (Review 4 of Phase 9).
 */
async function quitAsking(tasks: number, chatWindow: ChatWindow): Promise<void> {
  if (tasks === 0) return app.quit()
  // ⌘Q again while it asks: the one question.
  if (askingToQuit) return askingToQuit
  askingToQuit = askToQuit(tasks, chatWindow).finally(() => (askingToQuit = null))
  return askingToQuit
}
let askingToQuit: Promise<void> | null = null

async function askToQuit(tasks: number, chatWindow: ChatWindow): Promise<void> {
  // There's no Dock icon: pockagent comes forward, or the question opens behind the app you're in.
  app.focus({ steal: true })
  const response = await chatWindow.whileAsking(() =>
    dialog.showMessageBox({
      type: 'warning',
      message: tasks === 1 ? 'A background task is still running' : `${tasks} background tasks are still running`,
      detail: `Quitting stops ${tasks === 1 ? 'it' : 'them'} where ${tasks === 1 ? 'it is' : 'they are'}.`,
      buttons: ['Quit Anyway', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    }),
  )
  if (response.response === 0) app.quit()
}
