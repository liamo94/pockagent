import { ChatToolsPage, ModelToolsPage } from './tool-pages'
import type { ComponentType } from 'react'
import type { PalettePage } from '@/lib/store'
import { ChatInfoPage } from '../ChatInfoPage'
import { ShortcutsPage } from '../ShortcutsPage'
import {
  AppearancePage,
  DensityPage,
  LinkPage,
  MessageFontPage,
  PinsPage,
  PromptList,
  RenamePage,
  ShapePage,
  ThemePage,
  WindowOpensPage,
  WindowPlacePage,
  WindowSizePage,
} from './chat-pages'
import { MessageActionsPage } from './actions'
import { ClipboardHistoryPage } from './clipboard-history-page'
import { ChatPage, FilteredChatsPage, FolderChatsPage, LinkChatPage, LinkedFromPage, RunningPage } from './chats'
import { FolderPage } from './folder-page'
import { HandoffPage } from './handoff-page'
import { OpenInPage } from './open-in-page'
import { GitHubPage } from './github-page'
import { AllBranchesPage, BranchPage } from './branch-page'
import { WorktreesPage } from './worktrees-page'
import { FilesPage } from './files-page'
import { AskModelPage, PinNotePage, RememberPage, TaskPage } from './argument-pages'
import { SettingChoicePage } from './settings-page'
import { ProjectsPage } from './project-page'
import { TagsPage } from './tags-page'
import { SnoozePage } from './snooze-page'
import { ExportPage } from './export-page'
import { SavedPage } from './saved-page'
import { BookmarksPage } from './bookmarks-page'
import { CostsPage } from './costs-page'
import { AlongsidePage, ModelPage, PersonaPage, ProviderPage, RerunPage, ThinkingPage } from './model-pages'

/** What every ⌘K list gets: the search, and `close`, which shuts ⌘K and then runs what was picked. */
export interface PageProps {
  query: string
  close: (then: () => void) => void
  /** Changes the search, as picking a filter suggestion does (11.3). */
  setQuery: (query: string) => void
  /**
   * For a page of two steps, like Export… (what, then where): the second step's placeholder, and
   * where Backspace on an empty search goes back to. Null on the first step.
   */
  setStep?: (step: PageStep | null) => void
  /** Highlights the row with this value, as after one is removed from under the highlight. */
  select?: (value: string) => void
}

export interface PageStep {
  placeholder: string
  back: () => void
}

interface Page {
  /** The search box's placeholder. */
  placeholder: string
  Body: ComponentType<PageProps>
  /** A hint at how to fill the page, shown when nothing is listed (12.5). */
  empty?: string
  /**
   * For a command that takes what you type (8.15e): the chip in the search box naming it, as Tab
   * shows it ("Rename chat ›").
   */
  chip?: string
  /** A long list to read down, like Keyboard shortcuts…: it takes the window's height, not 300 pt. */
  tall?: boolean
}

/** ⌘K's lists, which a command opens (`openPalette(page)`). A new one is an entry here. */
export const PAGES: Record<PalettePage, Page> = {
  provider: { placeholder: 'Choose a provider…', Body: ProviderPage },
  model: { placeholder: 'Choose a model…', Body: ModelPage },
  thinking: { placeholder: 'Choose how hard it thinks…', Body: ThinkingPage },
  rerun: { placeholder: 'Rerun the reply with…', Body: RerunPage },
  shape: { placeholder: 'Ask for a reply shaped as…', Body: ShapePage },
  alongside: { placeholder: 'Answer side by side with…', Body: AlongsidePage },
  persona: { placeholder: 'Choose a persona…', Body: PersonaPage },
  pins: { placeholder: 'Search what’s pinned…', Body: PinsPage },
  chat: { placeholder: 'Search chats…', Body: ChatPage },
  running: { placeholder: 'Search what’s running…', Body: RunningPage },
  rename: { placeholder: 'New name…', Body: RenamePage, chip: 'Rename chat' },
  tags: { placeholder: 'Search tags, or type a new one…', Body: TagsPage, empty: 'Type a name for a new tag.' },
  snooze: {
    placeholder: 'Snooze until… (“tomorrow 9am”, “friday”, “in 2 hours”)',
    Body: SnoozePage,
    empty: 'Type a time, like “tomorrow 9am”, “friday 3pm”, “in 2 hours” or “12 jan”.',
  },
  export: { placeholder: 'Export what?', Body: ExportPage },
  bookmarks: {
    placeholder: 'Search bookmarks…',
    Body: BookmarksPage,
    empty: 'No bookmarks yet. Bookmark a chat or a message from its ⋯ menu.',
  },
  saved: {
    placeholder: 'Search your vault…',
    Body: SavedPage,
    empty: 'Nothing saved yet. Export… → Save to your vault saves a note.',
  },
  costs: {
    placeholder: 'Search this month’s chats by cost…',
    Body: CostsPage,
    empty: 'Nothing spent this month.',
  },
  appearance: { placeholder: 'Choose an appearance…', Body: AppearancePage },
  theme: { placeholder: 'Choose a theme…', Body: ThemePage },
  'window-size': { placeholder: 'Choose a size…', Body: WindowSizePage },
  'window-place': { placeholder: 'Move the window to…', Body: WindowPlacePage },
  'window-opens': { placeholder: 'Where should it open?', Body: WindowOpensPage },
  'message-font': { placeholder: 'Choose a font for messages…', Body: MessageFontPage },
  density: { placeholder: 'Choose a density…', Body: DensityPage },
  'chat-tools': { placeholder: 'Turn a tool on or off for this chat…', Body: ChatToolsPage },
  'model-tools': { placeholder: 'Turn a tool on or off for this model…', Body: ModelToolsPage },
  shortcuts: { placeholder: 'Search shortcuts…', Body: ShortcutsPage, tall: true },
  info: { placeholder: 'Search chat info…', Body: ChatInfoPage },
  prompt: { placeholder: 'Run a saved prompt…', Body: PromptList },
  'clipboard-history': {
    placeholder: 'Search what you copied…',
    Body: ClipboardHistoryPage,
    empty: 'Nothing copied this week yet.',
  },
  link: {
    placeholder: 'Paste or type a link…',
    Body: LinkPage,
    empty: 'A link to a web page, like example.com/post.',
    chip: 'Attach page',
  },
  message: { placeholder: 'Search actions…', Body: MessageActionsPage },
  folder: { placeholder: 'Search projects, or type a folder’s path…', Body: FolderPage, chip: 'Link project' },
  'link-chat': { placeholder: 'Link a chat into this one…', Body: LinkChatPage },
  'linked-from': { placeholder: 'Search chats that link here…', Body: LinkedFromPage },
  projects: {
    placeholder: 'Start a new chat in…',
    Body: ProjectsPage,
    empty: 'No projects yet. Link one to a chat first.',
  },
  'folder-chats': {
    placeholder: 'Show the chats in…',
    Body: FolderChatsPage,
    empty: 'No chats are in a project yet.',
  },
  'filtered-chats': { placeholder: 'Search these chats…', Body: FilteredChatsPage },
  continue: { placeholder: 'Continue this chat on…', Body: HandoffPage },
  'open-in': { placeholder: 'Open the project in…', Body: OpenInPage },
  github: { placeholder: 'Open on GitHub…', Body: GitHubPage },
  branches: { placeholder: 'Switch to a branch, or name a new one…', Body: BranchPage },
  'all-branches': { placeholder: 'Search the repo’s branches…', Body: AllBranchesPage },
  worktrees: { placeholder: 'Search the repo’s worktrees…', Body: WorktreesPage },
  files: { placeholder: 'Search the project’s files…', Body: FilesPage, empty: 'No files match.' },
  remember: {
    placeholder: 'A fact to remember…',
    Body: RememberPage,
    chip: 'Remember',
    empty: 'Type what to remember.',
  },
  'pin-note': { placeholder: 'A note to pin…', Body: PinNotePage, chip: 'Pin note', empty: 'Type a note to pin.' },
  task: {
    placeholder: 'What should it do?',
    Body: TaskPage,
    chip: 'In the background',
    empty: 'Type what it should do. It runs in a new chat, and you’re told when it’s done.',
  },
  ask: { placeholder: 'Your question…', Body: AskModelPage, empty: 'Type a question.' },
  setting: { placeholder: 'Choose…', Body: SettingChoicePage },
}
