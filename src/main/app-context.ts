import type { SpendingGate } from '@core/ai/spending-limit'
import type { CrashNotices } from '@core/problems/crashes'
import type { Updates } from '@core/updates/updates'
import type { StreamHelper } from '@core/ai/dictation'
import type { Reader } from '@core/ai/speech'
import type { Backups } from './backups'
import type { ClipboardHistory } from './clipboard-history'
import type { CommandLine } from './cli-server'
import type { CameFrom } from '@shared/came-from'
import type { EventKit } from '@core/ai/harness/helper/event-kit'
import type { RunHelper } from '@core/ai/harness/helper/helper'
import type { ScanReader } from '@core/ai/context/scans'
import type { Approvals } from '@core/ai/tools/approval'
import type { McpServers } from '@core/ai/mcp/servers'
import type { McpSetup } from '@core/ai/mcp/setup'
import type { ClaudeCodeServers } from '@core/ai/mcp/claude-code'
import type { SkillLibrary } from '@core/ai/skills/library'
import type { Snapshots } from '@core/ai/harness/snapshot'
import type { Worktrees } from '@core/folders/worktrees'
import type { ConflictFixer } from '@core/folders/conflict-fixer'
import type { FolderHolds } from '@core/folders/folder-holds'
import type { MergeWatch } from '@core/folders/merge-watch'
import type { CarryOnWatch } from '@core/chats/carry-on'
import type { Snoozes } from '@core/chats/snoozes'
import type { WorktreeTidy } from '@core/folders/worktree-tidy'
import type { PluginLibrary } from '@core/ai/plugins/library'
import type { ToolRegistry } from '@core/ai/tools/tool'
import type { PictureReader } from '@core/ai/context/office-pictures'
import type { ProviderRegistry } from '@core/ai/models/registry'
import type { RequestRecorder } from '@core/ai/recorder'
import type { Transcriber } from '@core/ai/transcription'
import type { ChatService } from '@core/chats/chat-service'
import type { QuickChats } from '@core/chats/quick-chats'
import type { CommandRegistry } from '@core/commands/registry'
import type { AppState } from '@core/settings/app-state'
import type { SettingsStore } from '@core/settings/settings-store'
import type { ChatStore } from '@core/storage/chat-store'
import type { EmbeddingStore } from '@core/storage/embedding-store'
import type { KnowledgeIndex } from '@core/ai/knowledge/knowledge-index'
import type { ProjectKnowledge } from '@core/ai/knowledge/project-knowledge'
import type { LogUsage } from '@core/ai/usage-meter'
import type { AppEvent, Settings } from '@shared/types'
import type { DocumentReader } from '@core/ai/context/document-reader'
import type { ClipboardOffers } from './clipboard'
import type { KeyVault } from './keys'
import type { PreviewPages } from './previews'
import type { ChatWindow } from './window'

/** Everything the app is made of, built once in index.ts and handed to the API handlers. */
export interface AppContext {
  store: ChatStore
  chats: ChatService
  quick: QuickChats
  /** Your spending limits (14.4): whether a model's calls wait, and keeping going past one. */
  spending: SpendingGate
  providers: ProviderRegistry
  /** Turns audio you attach into text (core/ai/transcription.ts). */
  transcriber: Transcriber
  /** Runs the helper's `listen`, sending it sound as it comes (12.25); null off a Mac. */
  streamHelper: StreamHelper | null
  /** The keys of transcription services you bring (12.25): ElevenLabs, Deepgram, Groq, your own server. */
  audioKeys: KeyVault
  /** Reads replies aloud with OpenAI's voice (core/ai/speech.ts, 12.25). */
  reader: Reader
  /** Runs pockagent's Swift helper (native/helper). */
  helper: RunHelper
  /** Your calendar and reminders through the helper (9.10); null off a Mac. */
  eventKit: EventKit | null
  /** What the app you opened pockagent from offers (10.1); `asking` lets macOS ask for access. */
  cameFrom: (asking?: boolean) => Promise<CameFrom | null>
  /** Reads PDFs' scanned pages with Vision, once each (core/ai/context/scans.ts, 8.9). */
  scans: ScanReader
  /** The tools the model can use (core/ai/tools/tool.ts). */
  tools: ToolRegistry
  /** Tool calls waiting for your answer, and the answers (core/ai/tools/approval.ts, 9.1). */
  approvals: Approvals
  /** MCP servers on this Mac and their tools (core/ai/mcp/servers.ts, 9.6). */
  mcp: McpServers
  /** MCP servers' secret environment values, in the Keychain (mcp-secrets.json). */
  mcpSecrets: KeyVault
  /** Which MCP servers there are, yours and Claude Code's, and which a chat uses (9.24). */
  mcpSetup: McpSetup
  /** Claude Code's MCP servers, read from its files (9.24). */
  claudeCode: ClaudeCodeServers
  /** Skills: yours, Claude Code's and a linked folder's (core/ai/skills/library.ts, 9.8). */
  skills: SkillLibrary
  /** Plugins: yours and Claude Code's (core/ai/plugins/library.ts, 9.9). */
  plugins: PluginLibrary
  /** Snapshots of folders Claude Code works in, for what it changed and Undo (9.16). */
  snapshots: Snapshots
  /** Chats' own worktrees (core/folders/worktrees.ts), in the data folder. */
  worktrees: Worktrees
  /** Tidying done chats' worktrees (15.3, core/folders/worktree-tidy.ts). */
  tidy: WorktreeTidy
  /** Merge when green (15.6, core/folders/merge-watch.ts). */
  merges: MergeWatch
  /** Carry on when done (core/chats/carry-on.ts). */
  carryOns: CarryOnWatch
  /** Brings snoozed chats back (core/chats/snoozes.ts). */
  snoozes: Snoozes
  /** Folders whose branch pockagent is updating (15.8): no reply starts there meanwhile. */
  folderHolds: FolderHolds
  /** The chat's agent fixing an update's conflicts (15.9, core/folders/conflict-fixer.ts). */
  conflictFixer: ConflictFixer
  /** Word's and PowerPoint's pictures, ready to send (8.10), for What the model reads too. */
  pictures: PictureReader
  settings: SettingsStore
  /** embeddings.sqlite (14.8), opened the first time it's needed. */
  embeddings: () => EmbeddingStore
  /** Projects' knowledge folders, read, embedded and searched (core/ai/knowledge/, 14.9). */
  knowledge: KnowledgeIndex
  /** Which projects have one, kept as they change. */
  projectKnowledge: ProjectKnowledge
  /** Logs a model call's tokens and cost, for Usage and spending limits (core/ai/usage-meter.ts). */
  logUsage: LogUsage
  /** The key chats.sqlite is encrypted with (core/storage/database-key.ts), for the recovery code. */
  databaseKey: () => string
  /** Encrypts chats.sqlite with a new key (7.20), so the old recovery code stops opening it. */
  replaceDatabaseKey: () => Promise<void>
  /** How big chats.sqlite is, in bytes, for how long replaceDatabaseKey takes. */
  databaseSize: () => number
  /** Where chats.sqlite, settings.json and the rest live (POCKAGENT_DATA_DIR, or Application Support). */
  dataDir: string
  /** Backups of the chats and settings (11.7, main/backups.ts). */
  backups: Backups
  /** Things the app remembers, like ⌘K's recent commands (state.json). */
  state: AppState
  commands: CommandRegistry
  clipboard: ClipboardOffers
  /** What you copied, while clipboard history is on (10.3). */
  clipboardHistory: ClipboardHistory
  /** The command-line tool's socket and command (10.8). */
  commandLine: CommandLine
  /** Reads Office files' text in a worker thread (core/ai/context/document-reader.ts). */
  documents: DocumentReader
  /** Pages that preview HTML and SVG code blocks (main/previews.ts). */
  previews: PreviewPages
  chatWindow: ChatWindow
  recorder: RequestRecorder
  /** Whether this is `pnpm dev` rather than a built app. Its UI comes from the dev server. */
  dev: boolean
  emit: (event: AppEvent) => void
  /** Applies settings that live outside the UI: theme, login item, global shortcuts. */
  applySettings: (settings: Settings) => void
  /** Auto-update (13.4). */
  updates: Updates
  /** The microphone buttons recording right now, by id: a restart to update waits for them. */
  recordings: Set<string>
  /** The crash to tell you about (13.9). */
  crashes: CrashNotices
  /** Report a problem (13.9): GitHub's bug form, filled in, in your browser. */
  reportProblem: () => Promise<void>
  /** The log file (14.5, core/problems/log.ts), for Show log. */
  logFile: string
}
