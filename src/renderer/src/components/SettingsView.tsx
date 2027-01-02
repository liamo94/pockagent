import { ChevronDownIcon, MinusIcon, PlusIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { isExtraKey } from '@shared/accounts'
import { quickModelFor } from '@shared/command-context'
import { shortPath } from '@shared/folders'
import {
  CLICK_AWAY_NAMES,
  DENSITY_NAMES,
  MESSAGE_FONT_NAMES,
  nextTextSize,
  type Density,
  type MessageFont,
} from '@shared/appearance'
import { COMMANDS, GLOBAL_COMMANDS, WINDOW_OPENS_NAMES, type NumberedFamily } from '@shared/commands'
import { CLIPBOARD_CHIP, CLIPBOARD_CHIP_IDS, type ClipboardChip } from '@shared/clipboard-chip'
import { EDITOR_IDS, EDITORS, type EditorId } from '@shared/editors'
import { isTerminal, TERMINAL_NAMES, yourTerminal, type TerminalId } from '@shared/terminals'
import { findPersona } from '@shared/personas'
import {
  ARCHIVE_CHATS,
  ARCHIVE_CHATS_NAMES,
  CACHE_TTL_NAMES,
  CACHE_TTLS,
  KEEP_CHATS,
  KEEP_CHATS_NAMES,
  keepChatsFor,
  type ArchiveChats,
  type CacheTtl,
  type KeepChats,
} from '@shared/settings'
import { settingEntry } from '@shared/setting-entries'
import { SETTINGS_PAGES, type SettingsPageId } from '@shared/settings-pages'
import { THINKING_LEVELS, thinkingName } from '@shared/reasoning'
import { numberedFamily, numberedTitle, numberPrefix, numberShortcuts, shortcutClash } from '@shared/shortcuts'
import type {
  Appearance,
  CliProviderInfo,
  LocalProviderInfo,
  KeyProviderInfo,
  ProviderId,
  ReasoningLevel,
  Settings,
  TranscriptionLanguages,
  WindowOpens,
  ClickAwayChoice,
  UsageEntry,
  BackupChoice,
} from '@shared/types'
import { formatCost } from '@shared/usage-display'
import { rangeStart, usageReport } from '@shared/usage-report'
import mangleIcon from '@/assets/mangle.png'
import agentPathIcon from '@/assets/agent-path.png'
import { Button } from '@/components/ui/button'
import { SnoozeTimes } from './SnoozeTimes'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ModelToolSettings } from './ModelToolSettings'
import { ToolSettings } from './ToolSettings'
import { McpSettings } from './McpSettings'
import { SkillSettings } from './SkillSettings'
import { PluginSettings } from './PluginSettings'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { formatShortcut, formatTokens, modelName, sameModel, timeAgo } from '@/lib/format'
import { listOr } from '@shared/format'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useRecording, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { AddKeyForm } from './AddKeyForm'
import { AddLoginForm } from './AddLoginForm'
import { KeyRow } from './KeyRow'
import { ConnectCliProvider } from './ConnectCliProvider'
import { ConnectLocalProvider, LocalProviderRow } from './LocalProvider'
import { ModelRow } from './ModelPicker'
import { PromptModel, SavedPrompts } from './SavedPrompts'
import { exportEverything, pickImport, restoreBackup } from '@/lib/data'
import { MemorySettings } from './Memory'
import { LicencesDialog } from './LicencesDialog'
import { newPersona, Personas, ThinkingChoice } from './Personas'
import { Projects } from './Projects'
import { TagsSettings } from './TagsSettings'
import { VaultSettings } from './VaultSettings'
import { useRecoveryCodeSaved } from './RecoveryCode'
import { SaveSecretsBar } from './SecretsBar'
import { DictationSettings } from './DictationSettings'
import { UpdateSettings } from './UpdateSettings'
import { MenuButton } from './MenuButton'
import { ReaderSettings } from './ReaderSettings'
import { Segmented } from './Segmented'
import { ConfirmButton, ConnectedBadge, Row, Section } from './SettingsParts'
import { PageTile } from './SettingsPageTile'
import { SettingsSearchField, SettingsSearchResults, useSettingsSearch } from './SettingsSearch'
import { ThemeRows } from './ThemePicker'
import { ShortcutRecorder } from './ShortcutRecorder'
import { SpendingLimitRow } from './SpendingLimitRow'
import { Mascot } from './Mascot'
import { ProviderLogo } from './ProviderLogo'
import { unlisted } from '@shared/hand-offs'

/** Mangle, the menu bar app pockagent is modelled on, on the App Store. Links open in your browser (main/window.ts). */
const MANGLE_URL = 'https://apps.apple.com/gb/app/mangle/id6760836195'
/** Agent Path, the VS Code extension that sends code to pockagent, on the Marketplace. */
const AGENT_PATH_URL = 'https://marketplace.visualstudio.com/items?itemName=liamoco.agent-path'
/** Mangle is a Mac app, so only a Mac is told about it. Electron's user agent says Macintosh on every Mac. */
const ON_MAC = navigator.userAgent.includes('Macintosh')
/** pockagent's website (13.10), linked at the foot of General. */
const WEBSITE_URL = 'https://pockagent.com'
/** What's new in each version (13.2), CHANGELOG.md on GitHub. */
const CHANGELOG_URL = 'https://github.com/liamo94/pockagent/blob/main/CHANGELOG.md'
/** pockagent's code, issues and releases (Liam, 26 December 2026: a link to it somewhere). */
const GITHUB_URL = 'https://github.com/liamo94/pockagent'

/** Another app of Liam's, with its icon, at the end of General until its × hides it for good. */
function AppCard({
  name,
  href,
  icon,
  blurb,
  onDismiss,
}: {
  name: string
  href: string
  icon: string
  blurb: string
  onDismiss: () => void
}) {
  return (
    <div className="relative flex items-center gap-3 rounded-xl border bg-card p-3 pr-9">
      <img src={icon} alt="" className="size-9 shrink-0 rounded-[22%]" />
      <div className="min-w-0 text-sm">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-medium underline-offset-2 after:absolute after:inset-0 after:rounded-xl hover:underline"
        >
          {name}
        </a>
        <p className="text-xs text-muted-foreground">{blurb}</p>
      </div>
      <button
        type="button"
        aria-label={`Hide ${name}`}
        title="Hide"
        className="absolute top-2 right-2 z-10 rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={onDismiss}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/** This month's spend, from the usage log, with the way to the dashboard. */
function MonthUsage() {
  const [entries, setEntries] = useState<UsageEntry[] | null>(null)
  useEffect(() => {
    void api.usage.list(rangeStart('month')).then(setEntries)
  }, [])
  const report = entries && usageReport(entries, 'month')
  const total = report?.total
  const tokens = total ? formatTokens(total.inputTokens + total.outputTokens) : '…'
  return (
    <Row
      label={`This month: ${total ? `${total.cost !== null ? formatCost(total.cost) : 'nothing spent'} · ${tokens} tokens` : '…'}`}
      hint={
        total?.apiCost
          ? `Your plan covered about ${formatCost(total.apiCost)} more at API prices. Every model call counts, titles too.`
          : 'Every model call counts, titles too.'
      }
    >
      <Button size="md" variant="outline" onClick={() => runCommand('open-usage')}>
        Open usage
      </Button>
    </Row>
  )
}

function SystemPrompt({ value, onSave }: { value: string; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('your custom instructions', { field })
  return (
    <div data-setting="Custom instructions" className="px-3.5 py-2.5">
      <div className="mb-1.5">Custom instructions</div>
      <Textarea
        ref={field}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && secrets.attempt(draft, onSave)}
        placeholder="e.g. Be concise. I write TypeScript and use macOS."
        className="min-h-20 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} className="mt-1.5" />
      <p className="mt-1.5 text-xs text-muted-foreground">Sent with every chat.</p>
    </div>
  )
}

/** Settings → Privacy: the folders you've allowed `!` commands to run in (8.5), each with Remove. */
function CommandFolders() {
  const home = useStore((s) => s.home)
  const [folders, setFolders] = useState<string[]>([])
  useEffect(() => {
    void api.shell.allowed().then(setFolders, () => {})
  }, [])
  const hint = 'What you type after ! in a message runs in your login shell, in the chat’s project folder'
  if (folders.length === 0)
    return <Row label="Folders that can run ! commands" hint={`None yet. ${hint}; the first time in a folder asks`} />
  return (
    <>
      <Row label="Folders that can run ! commands" hint={hint} />
      {folders.map((folder) => (
        <Row key={folder} label={shortPath(folder, home)}>
          <Button
            size="md"
            variant="destructive-outline"
            aria-label={`Remove ${shortPath(folder, home)}`}
            title={`Remove ${shortPath(folder, home)}`}
            onClick={() => reportErrors(api.shell.forget(folder).then(setFolders))}
          >
            Remove
          </Button>
        </Row>
      ))}
    </>
  )
}

/**
 * Settings → Privacy → Keep chats (7.3): erase chats this long after their last message, apart from
 * bookmarked ones. A shorter time that would erase chats now says how many and asks first, since
 * they can't come back.
 */
/** What clicking into another app does to the small or the expanded window (Liam's list). */
function ClickAwayRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint: string
  value: ClickAwayChoice
  onChange: (value: ClickAwayChoice) => void
}) {
  return (
    <Row label={label} hint={hint}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MenuButton>{CLICK_AWAY_NAMES[value]}</MenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as ClickAwayChoice)}>
            {Object.entries(CLICK_AWAY_NAMES).map(([id, name]) => (
              <DropdownMenuRadioItem key={id} value={id}>
                {name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Row>
  )
}

function KeepChatsRow({ keep, onChange }: { keep: KeepChats; onChange: (keep: KeepChats) => void }) {
  const [asking, setAsking] = useState<{ keep: KeepChats; count: number } | null>(null)
  const pick = async (next: KeepChats): Promise<void> => {
    const now = keepChatsFor(keep)
    const then = keepChatsFor(next)
    // Longer, or forever, erases nothing that wouldn't go anyway.
    if (then === null || (now !== null && then >= now)) return onChange(next)
    const count = await api.chats.countUnused(next)
    if (count === 0) onChange(next)
    else setAsking({ keep: next, count })
  }
  const chats = (n: number): string => `${n} ${n === 1 ? 'chat' : 'chats'}`
  return (
    <Row label="Keep chats" hint="Erases chats with no message for this long. Bookmarked ones stay">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MenuButton>{KEEP_CHATS_NAMES[keep]}</MenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={keep} onValueChange={(next) => reportErrors(pick(next as KeepChats))}>
            {KEEP_CHATS.map((k) => (
              <DropdownMenuRadioItem key={k} value={k}>
                {KEEP_CHATS_NAMES[k]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!asking} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Erase {chats(asking?.count ?? 0)}?</DialogTitle>
            <DialogDescription>
              {asking?.count === 1 ? 'It hasn’t' : 'They haven’t'} had a message in{' '}
              {KEEP_CHATS_NAMES[asking?.keep ?? 'forever'].toLowerCase()}, so{' '}
              {asking?.count === 1 ? 'it goes' : 'they go'} now, for good, with {asking?.count === 1 ? 'its' : 'their'}{' '}
              attachments. Export a chat first to keep a copy.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row justify-end">
            <Button variant="outline" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onChange(asking!.keep)
                setAsking(null)
              }}
            >
              Erase {chats(asking?.count ?? 0)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Row>
  )
}

/**
 * Settings → Audio (7.7): who transcribes audio you attach, and the language this Mac listens for.
 * It can't tell the language itself, so it uses the Mac's unless you pick one.
 */
function AudioRows({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const [languages, setLanguages] = useState<TranscriptionLanguages | null>(null)
  useEffect(() => {
    let current = true
    // Without the helper there's no list, and no Language row.
    api.attachments.transcriptionLanguages().then(
      (l) => current && setLanguages(l),
      () => {},
    )
    return () => {
      current = false
    }
  }, [])
  const nameOf = (id: string | null): string =>
    languages?.languages.find((l) => l.id === id)?.name ?? id ?? 'your Mac’s language'
  const chosen = settings.transcriptionLanguage
  return (
    <>
      <DictationSettings settings={settings} update={update} />
      {settings.transcriber === 'mac' && languages && languages.languages.length > 0 && (
        <Row label="Language" hint="The language this Mac listens for">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{nameOf(chosen ?? languages.current)}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[50vh] overflow-y-auto">
              <DropdownMenuRadioGroup
                value={chosen ?? ''}
                onValueChange={(id) => update({ transcriptionLanguage: id || null })}
              >
                <DropdownMenuRadioItem value="">Your Mac’s language</DropdownMenuRadioItem>
                <DropdownMenuSeparator />
                {languages.languages.map((l) => (
                  <DropdownMenuRadioItem key={l.id} value={l.id}>
                    <span className="flex-1">{l.name}</span>
                    {!l.installed && <span className="text-xs text-muted-foreground">Downloads</span>}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
      )}
    </>
  )
}

/**
 * Settings → Privacy → Recovery code (7.17). Says it isn't saved yet until you've shown or copied
 * it once, since without it a new Mac can't read your chats.
 */
function RecoveryCodeRow() {
  const show = useStore((s) => s.setRecoveryCodeOpen)
  return (
    <Row label="Recovery code" hint="Unlocks your chats on a new Mac, or if the Keychain loses their key">
      <Button size="md" variant="outline" onClick={() => show('show')}>
        Show…
      </Button>
    </Row>
  )
}

/**
 * Until the recovery code is saved (12.20), the top of Privacy says so in amber: without it, a new
 * Mac can't read your chats. Once shown or copied, only its row is left.
 */
function RecoveryWarning() {
  const saved = useRecoveryCodeSaved()
  const show = useStore((s) => s.setRecoveryCodeOpen)
  if (saved !== false) return null
  return (
    <div
      role="note"
      className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3"
    >
      <TriangleAlertIcon className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">Save your recovery code</div>
        <div className="text-xs text-muted-foreground">Without it, a new Mac can’t read your chats</div>
      </div>
      <Button size="md" variant="outline" onClick={() => show('show')}>
        Show code…
      </Button>
    </div>
  )
}

/** How long a row ⌘K jumped to stays highlighted. */
const SHOWN_MS = 1600
const SHOWN = ['ring-2', 'ring-inset', 'ring-brand/50']
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select, [tabindex="0"]'

/**
 * Backups (11.7): off until you choose a folder, then a copy of your chats and settings once a day,
 * the newest 7 kept, with when the last was made and Back up now.
 */
function BackupsRow() {
  const folder = useStore((s) => s.settings?.backupFolder ?? null)
  const home = useStore((s) => s.home)
  // The newest backup in the folder, as last read: for that folder only.
  const [read, setRead] = useState<{ folder: string; backup: BackupChoice | null } | null>(null)
  const last = folder && read?.folder === folder ? read.backup : null
  const [busy, setBusy] = useState(false)
  const reread = (from: string): Promise<void> => api.backups.last().then((backup) => setRead({ folder: from, backup }))
  useEffect(() => {
    if (folder) void reread(folder).catch(() => {})
  }, [folder])
  const run = (job: Promise<unknown>): void => {
    setBusy(true)
    job
      .then(() => {
        const now = useStore.getState().settings?.backupFolder
        return now ? reread(now) : undefined
      })
      .catch((error: Error) => toast.error(error.message))
      .finally(() => setBusy(false))
  }
  return (
    <Row
      label="Backups"
      // Off, it's one button, beside its hint like every other row's (12.20).
      below={!!folder}
      hint={
        folder
          ? `${shortPath(folder, home)}. Once a day, the newest 7 kept, still encrypted: another Mac needs your recovery code. Not your API keys. ${last ? `Last backed up ${timeAgo(last.madeAt).toLowerCase()}` : 'None yet'}`
          : 'Off. Choose a folder, iCloud Drive say, for a copy each day'
      }
    >
      <div className="flex shrink-0 gap-2">
        {folder && (
          <Button size="md" variant="outline" disabled={busy} onClick={() => run(api.backups.backUpNow())}>
            {busy ? 'Backing up…' : 'Back up now'}
          </Button>
        )}
        <Button
          size="md"
          variant="outline"
          aria-label={folder ? 'Change the backup folder…' : 'Choose a backup folder…'}
          title={folder ? 'Change the backup folder…' : 'Choose a backup folder…'}
          disabled={busy}
          onClick={() => run(api.backups.pickFolder())}
        >
          {folder ? 'Change…' : 'Choose…'}
        </Button>
        {folder && (
          <Button
            size="md"
            variant="outline"
            aria-label="Turn off backups, keeping the ones made"
            title="Turn off backups, keeping the ones made"
            disabled={busy}
            onClick={() => reportErrors(api.settings.update({ backupFolder: null }))}
          >
            Turn off
          </Button>
        )}
      </div>
    </Row>
  )
}

/**
 * Delete all chats (11.8): done and bookmarked ones too, asked once, then with Undo. They're
 * deleted as one chat is, so the purge erases them later. Prompts, personas, projects and memory
 * stay.
 */
function DeleteAllRow() {
  const chats = useStore((s) => s.chats).filter((c) => !unlisted(c) && !c.deletedAt)
  if (chats.length === 0) return null
  return (
    <Row label="Delete all chats" hint="Done and bookmarked ones too, with Undo. Prompts and personas stay">
      <ConfirmButton
        label="Delete all…"
        confirm={`Delete all ${chats.length} chat${chats.length === 1 ? '' : 's'}?`}
        onConfirm={() => useStore.getState().deleteChats(chats)}
      />
    </Row>
  )
}

/** The first of a set of nine, for the toast asking you to press its keys. */
const FIRST_OF: Record<NumberedFamily, string> = {
  'go-to-chat': 'bookmarked chat 1, like ⌘1',
  'starred-model': 'starred model 1, like ⌥⌘1',
}

export function SettingsView() {
  const settings = useStore((s) => s.settings)
  const page = useStore((s) => s.settingsPage)
  // Opened from ⌘K at a setting (8.15f): scrolled to its row, or its section, and highlighted.
  const settingToShow = useStore((s) => s.settingToShow)
  // Where focus goes when a card's × takes the card, and the button with it, away.
  const websiteLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (!settingToShow || !settings) return
    useStore.getState().showSetting(null)
    const entry = settingEntry(settingToShow)
    const section = entry?.section
    const label = entry?.label ?? settingToShow
    // Its row in its own section first: a shortcut's row can share a label with another setting.
    const inSection = section ? `[data-section="${CSS.escape(section)}"] ` : ''
    const row =
      document.querySelector(`${inSection}[data-setting="${CSS.escape(label)}"]`) ??
      document.querySelector(`[data-setting="${CSS.escape(label)}"]`) ??
      (section ? document.querySelector(`[data-section="${CSS.escape(section)}"]`) : null)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    // The keyboard goes with it, to the row's switch, menu or field.
    row.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true })
    row.classList.add(...SHOWN)
    setTimeout(() => row.classList.remove(...SHOWN), SHOWN_MS)
  }, [settingToShow, settings])
  const providers = useStore((s) => s.providers)
  const defaultModel = useStore((s) => s.defaultModel)
  const personas = useStore((s) => s.personas)
  const adding = useStore((s) => s.addingKey)
  const setAdding = useStore((s) => s.setAddingKey)
  // The provider another login is being added for (8.16b).
  const [addingLogin, setAddingLogin] = useState<ProviderId | null>(null)
  const recording = useRecording()
  // ⌃⌥S's screenshot goes to a model that can see it, when the quick-answer one can't.
  const swap = useStore(useShallow((s) => quickModelFor(s, null, true)))
  const models = useStore((s) => s.models)
  if (!settings) return null
  const screenshotSwap = swap.insteadOf
    ? ` ${modelName(models, swap.insteadOf)} can’t see images, so screenshots go to ${modelName(models, swap.model)}.`
    : ''

  const update = (patch: Partial<Settings>): void => void api.settings.update(patch)
  const setShortcut = (kind: 'shortcuts' | 'windowShortcuts', commandId: string, keys: string): void => {
    const taken = shortcutClash(keys, commandId, settings)
    if (taken) toast.error(`${formatShortcut(keys)} is already the shortcut for ${taken}.`)
    else update({ [kind]: { ...settings[kind], [commandId]: keys } })
  }
  // ⌘1 to ⌘9 (and ⌥⌘1 to ⌥⌘9) are one row: the keys you press for the first set all nine.
  const setNumbers = (family: NumberedFamily, keys: string): void => {
    const all = numberShortcuts(keys, family)
    if (!all) return void toast.error(`Press the keys for ${FIRST_OF[family]}. The other eight follow on.`)
    const windowShortcuts = { ...settings.windowShortcuts, ...all }
    for (const [id, oneKeys] of Object.entries(all)) {
      const taken = shortcutClash(oneKeys, id, { ...settings, windowShortcuts })
      if (taken) return void toast.error(`${formatShortcut(oneKeys)} is already the shortcut for ${taken}.`)
    }
    update({ windowShortcuts })
  }
  const withKeys = providers.filter((p) => p.connected)
  const withoutKeys = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key' && !p.connected)
  // Each provider once, as a key for it can always be added (8.16a): the first, or another.
  const keyKinds = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key' && !isExtraKey(p.id))
  const cliToConnect = providers.filter((p): p is CliProviderInfo => p.auth === 'cli' && !p.connected)
  // Another Claude Code login (8.16b), from its first once that's connected.
  const loginKinds = providers.filter(
    (p): p is CliProviderInfo => p.auth === 'cli' && !!p.logins && p.connected && !isExtraKey(p.id),
  )
  const localToConnect = providers.filter((p): p is LocalProviderInfo => p.auth === 'local' && !p.connected)

  return (
    <SettingsPages>
      {/* What's connected first, each marked so; then every way to add one (12.29). */}
      <Section title="Providers" heading="Connected">
        {withKeys.map((p) =>
          p.auth === 'local' ? (
            <LocalProviderRow key={p.id} provider={p} />
          ) : p.auth === 'api-key' || p.logins ? (
            <KeyRow key={p.id} provider={p} />
          ) : (
            <Row
              key={p.id}
              label={p.name}
              icon={<ProviderLogo logo={p.logo} className="size-4" />}
              badge={<ConnectedBadge />}
              hint={`${p.status} · ${p.models.length} models`}
            >
              <ConfirmButton
                label="Disconnect"
                confirm="Disconnect?"
                onConfirm={() => void api.providers.disconnect(p.id)}
              />
            </Row>
          ),
        )}
      </Section>
      <Section title="Add a provider">
        {/* The main way to add Anthropic, OpenAI or Gemini, so first (12.20). */}
        {keyKinds.length > 0 &&
          (adding || withKeys.length === 0 ? (
            <div className="px-3.5 py-3">
              <AddKeyForm providers={keyKinds} onAdded={() => setAdding(false)} />
            </div>
          ) : (
            <Row
              label="Add another key"
              hint={
                withoutKeys.length > 0
                  ? `${listOr(withoutKeys.map((p) => p.name))}, or a second key for one`
                  : 'A second key for a provider, like a work one'
              }
            >
              <Button size="md" variant="outline" onClick={() => setAdding(true)}>
                Add key
              </Button>
            </Row>
          ))}
        {loginKinds.map((p) =>
          addingLogin === p.id ? (
            <div key={p.id} className="px-3.5 py-3">
              <AddLoginForm provider={p} onDone={() => setAddingLogin(null)} />
            </div>
          ) : (
            <Row key={p.id} label={`Add another ${p.kindName} login`} hint="A second Claude account, like a work one">
              <Button size="md" variant="outline" onClick={() => setAddingLogin(p.id)}>
                Add login
              </Button>
            </Row>
          ),
        )}
        {/* What each says sits under its name, past the logo, as in the other rows (12.29). */}
        {cliToConnect.map((p) => (
          <div key={p.id} className="px-3.5 py-3">
            <p className="mb-1 flex items-center gap-2.5">
              <ProviderLogo logo={p.logo} className="size-4" />
              {p.name}
            </p>
            <div className="pl-6.5">
              <ConnectCliProvider provider={p} />
            </div>
          </div>
        ))}
        {localToConnect.map((p) => (
          <div key={p.id} className="px-3.5 py-3">
            <p className="mb-1 flex items-center gap-2.5">
              <ProviderLogo logo={p.logo} className="size-4" />
              {p.name}
            </p>
            <div className="pl-6.5">
              <ConnectLocalProvider provider={p} />
            </div>
          </div>
        ))}
      </Section>

      <Section title="Chat">
        <Row label="Default model" hint="New chats start with this">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton disabled={withKeys.length === 0}>{modelName(models, defaultModel)}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[50vh] w-80 overflow-y-auto">
              {withKeys.map((p) => (
                <div key={p.id}>
                  <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ProviderLogo logo={p.logo} className="size-3" />
                    {p.name}
                  </DropdownMenuLabel>
                  {p.models.map((m) => (
                    <DropdownMenuItem
                      key={m.modelId}
                      onSelect={() => update({ defaultModel: { providerId: m.providerId, modelId: m.modelId } })}
                    >
                      <ModelRow model={m} selected={sameModel(m, defaultModel)} />
                    </DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row label="Persona" hint="New chats start with its system prompt, model and thinking">
          {/* None yet: a way to make one, not a greyed-out menu (12.29). */}
          {personas.length === 0 ? (
            <Button size="md" variant="outline" onClick={newPersona}>
              <PlusIcon /> New persona…
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <MenuButton>{findPersona(personas, settings.newChatPersona)?.name ?? 'None'}</MenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[50vh] overflow-y-auto">
                <DropdownMenuRadioGroup
                  value={findPersona(personas, settings.newChatPersona)?.id ?? ''}
                  onValueChange={(id) => update({ newChatPersona: id || null })}
                >
                  <DropdownMenuRadioItem value="">None</DropdownMenuRadioItem>
                  {personas.map((p) => (
                    <DropdownMenuRadioItem key={p.id} value={p.id}>
                      {p.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </Row>
        <Row label="Thinking" hint="New chats start with this, for models that can think">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{thinkingName(settings.newChatThinking)}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.newChatThinking}
                onValueChange={(level) => update({ newChatThinking: level as ReasoningLevel })}
              >
                {THINKING_LEVELS.map((level) => (
                  <DropdownMenuRadioItem key={level} value={level}>
                    {thinkingName(level)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row label="Prompt cache" hint="How long Anthropic keeps a chat cheap to read again">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{CACHE_TTL_NAMES[settings.cacheTtl]}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.cacheTtl}
                onValueChange={(ttl) => update({ cacheTtl: ttl as CacheTtl })}
              >
                {CACHE_TTLS.map((ttl) => (
                  <DropdownMenuRadioItem key={ttl} value={ttl}>
                    {CACHE_TTL_NAMES[ttl]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        {/* A row each, so each menu says what it's for (12.20). */}
        <Row
          label="Quick answers"
          hint={`The model for Quick answer, Ask about a screenshot and Act on selected text.${screenshotSwap}`}
        >
          <PromptModel
            value={settings.quickModel}
            onChange={(quickModel) => update({ quickModel })}
            none="Same as new chats"
          />
        </Row>
        <Row label="Quick answers’ thinking" hint="Off keeps them quick">
          <ThinkingChoice
            value={settings.quickThinking}
            onChange={(quickThinking) => update({ quickThinking })}
            none="Same as new chats"
          />
        </Row>
        <Row
          label="Move old chats to Done"
          hint="Chats with no message for this long move to Done. Bookmarked ones stay"
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{ARCHIVE_CHATS_NAMES[settings.archiveChats]}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.archiveChats}
                onValueChange={(archive) => update({ archiveChats: archive as ArchiveChats })}
              >
                {ARCHIVE_CHATS.map((archive) => (
                  <DropdownMenuRadioItem key={archive} value={archive}>
                    {ARCHIVE_CHATS_NAMES[archive]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <SnoozeTimes times={settings.snoozeTimes} update={update} />
        <Row label="Translate into" hint="For Translate, when you act on selected text">
          <Input
            key={settings.translateTo}
            defaultValue={settings.translateTo}
            aria-label="Translate into"
            onBlur={(e) => e.target.value.trim() !== settings.translateTo && update({ translateTo: e.target.value })}
            className="h-control-md w-36"
          />
        </Row>
        {/* Keyed so it resets if the saved prompt changes elsewhere. */}
        <SystemPrompt
          key={settings.systemPrompt}
          value={settings.systemPrompt}
          onSave={(systemPrompt) => update({ systemPrompt })}
        />
      </Section>

      <MemorySettings />

      <Personas />
      <Projects />
      <TagsSettings />
      <VaultSettings />

      <SavedPrompts />

      <Section title="Audio">
        <AudioRows settings={settings} update={update} />
        <ReaderSettings settings={settings} update={update} />
        <Row label="Read replies to what you say" hint="Reads the reply aloud when you asked by voice">
          <Switch
            checked={settings.readSpokenReplies}
            onCheckedChange={(readSpokenReplies) => update({ readSpokenReplies })}
          />
        </Row>
      </Section>

      <Section title="Usage">
        <MonthUsage />
        <SpendingLimitRow />
      </Section>

      <Section title="Shortcuts anywhere">
        {GLOBAL_COMMANDS.map((command) => (
          <Row key={command.id} label={command.title}>
            <ShortcutRecorder
              value={settings.shortcuts[command.id] ?? ''}
              onChange={(keys) => setShortcut('shortcuts', command.id, keys)}
            />
          </Row>
        ))}
      </Section>

      <Section title="Shortcuts in pockagent">
        {COMMANDS.filter((command) => !('inWindow' in command)).map((command) => {
          const numbered = numberedFamily(command.id)
          const prefix = numbered && numberPrefix(settings.windowShortcuts, numbered.family)
          if (numbered && prefix !== null)
            return numbered.n !== 1 ? null : (
              <Row key={command.id} label={numberedTitle(numbered.family)}>
                <ShortcutRecorder
                  value={prefix && `${prefix}1`}
                  to={prefix && `${prefix}9`}
                  inWindow
                  onChange={(keys) => setNumbers(numbered.family, keys)}
                />
              </Row>
            )
          return (
            <Row key={command.id} label={command.title}>
              <ShortcutRecorder
                value={settings.windowShortcuts[command.id] ?? ''}
                inWindow
                onChange={(keys) =>
                  // While the nine don't follow on, keys for the first that end in 1 (⌃1) join them up again.
                  numbered?.n === 1 && keys.endsWith('+1')
                    ? setNumbers(numbered.family, keys)
                    : setShortcut('windowShortcuts', command.id, keys)
                }
              />
            </Row>
          )
        })}
      </Section>

      <Section title="Appearance">
        <Row label="Appearance">
          <Segmented<Appearance>
            label="Appearance"
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={settings.appearance}
            onChange={(appearance) => update({ appearance })}
          />
        </Row>
        <ThemeRows settings={settings} update={update} />
        <Row label="Text size" hint="⌘+ and ⌘− anywhere in the window, ⌘0 back to 100%">
          <TextSizeStepper value={settings.textSize} onChange={(textSize) => update({ textSize })} />
        </Row>
        <Row label="Message font" hint="For messages and what you type">
          <Segmented<MessageFont>
            label="Message font"
            options={Object.entries(MESSAGE_FONT_NAMES).map(([value, label]) => ({
              value: value as MessageFont,
              label,
            }))}
            value={settings.messageFont}
            onChange={(messageFont) => update({ messageFont })}
          />
        </Row>
        <Row label="Density" hint="Compact fits more rows and messages on screen">
          <Segmented<Density>
            label="Density"
            options={Object.entries(DENSITY_NAMES).map(([value, label]) => ({ value: value as Density, label }))}
            value={settings.density}
            onChange={(density) => update({ density })}
          />
        </Row>
        <Row label="Window opens" hint="Where a shortcut opens it. The menu bar icon always opens it under itself">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{WINDOW_OPENS_NAMES[settings.windowOpens]}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.windowOpens}
                onValueChange={(windowOpens) => update({ windowOpens: windowOpens as WindowOpens })}
              >
                {Object.entries(WINDOW_OPENS_NAMES).map(([id, name]) => (
                  <DropdownMenuRadioItem key={id} value={id}>
                    {name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <ClickAwayRow
          label="Small window, when you click away"
          hint="Into another app. Behind or hidden, a drag brings it back"
          value={settings.clickAwaySmall}
          onChange={(clickAwaySmall) => update({ clickAwaySmall })}
        />
        <ClickAwayRow
          label="Expanded window, when you click away"
          hint="Pinning keeps either on top; Esc or the shortcut hides it"
          value={settings.clickAwayExpanded}
          onChange={(clickAwayExpanded) => update({ clickAwayExpanded })}
        />
        <Row label="Wrap long lines in code" hint="Or press Wrap on any code block that scrolls sideways">
          <Switch checked={settings.wrapCode} onCheckedChange={(wrapCode) => update({ wrapCode })} />
        </Row>
      </Section>

      <ModelToolSettings settings={settings} update={update} />
      <ToolSettings settings={settings} update={update} />
      <McpSettings settings={settings} update={update} />
      <SkillSettings />
      <PluginSettings />

      {page === 'privacy' && <RecoveryWarning />}
      <Section title="Privacy">
        <Row label="Local only" hint="Only models on this Mac or your network; nothing goes online">
          <Switch checked={settings.localOnly} onCheckedChange={(localOnly) => update({ localOnly })} />
        </Row>
        <Row label="Check for secrets" hint="Offers to mask keys and passwords before they’re sent or saved">
          <Switch checked={settings.checkSecrets} onCheckedChange={(checkSecrets) => update({ checkSecrets })} />
        </Row>
        <KeepChatsRow keep={settings.keepChats} onChange={(keepChats) => update({ keepChats })} />
        <Row label="Clipboard history" hint="What you copy, for a week, in ⌘K → Clipboard history. Never passwords">
          <div className="flex items-center gap-2">
            {settings.clipboardHistory && (
              <ConfirmButton
                label="Clear"
                confirm="Clear clipboard history?"
                onConfirm={() =>
                  reportErrors(api.clipboard.clearHistory().then(() => toast('Clipboard history cleared.')))
                }
              />
            )}
            <Switch
              checked={settings.clipboardHistory}
              onCheckedChange={(clipboardHistory) => update({ clipboardHistory })}
            />
          </div>
        </Row>
        <RecoveryCodeRow />
        <CommandFolders />
      </Section>

      <Section title="Data">
        <Row label="Export everything" hint="Everything but your keys and settings, as one zip. It isn’t encrypted">
          <Button
            size="md"
            variant="outline"
            aria-label="Export everything…"
            title="Export everything…"
            onClick={exportEverything}
          >
            Export…
          </Button>
        </Row>
        <Row label="Import" hint="Adds the chats and setup from a pockagent export">
          <Button
            size="md"
            variant="outline"
            aria-label="Import a pockagent export…"
            title="Import a pockagent export…"
            onClick={pickImport}
          >
            Import…
          </Button>
        </Row>
        <BackupsRow />
        <Row label="Restore from a backup" hint="Your chats and settings become a backup’s. Yours are set aside">
          <Button
            size="md"
            variant="outline"
            aria-label="Restore from a backup…"
            title="Restore from a backup…"
            onClick={restoreBackup}
          >
            Restore…
          </Button>
        </Row>
        <DeleteAllRow />
      </Section>

      <Section title="General">
        <Row
          label="Notifications"
          hint="When a reply finishes, or a tool waits for your answer, in a chat you aren't looking at"
        >
          <Switch checked={settings.notifications} onCheckedChange={(notifications) => update({ notifications })} />
        </Row>
        <Row label="Clipboard chip" hint="What the composer offers from your clipboard when the window opens">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{CLIPBOARD_CHIP[settings.clipboardChip]}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.clipboardChip}
                onValueChange={(clipboardChip) => update({ clipboardChip: clipboardChip as ClipboardChip })}
              >
                {CLIPBOARD_CHIP_IDS.map((id) => (
                  <DropdownMenuRadioItem key={id} value={id}>
                    {CLIPBOARD_CHIP[id]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row
          label="App you came from"
          hint="What ⌘K and the suggestions offer from the app you opened pockagent from: its tab, Finder's selection, or its name"
        >
          <Switch
            checked={settings.cameFromChip === 'show'}
            onCheckedChange={(on) => update({ cameFromChip: on ? 'show' : 'off' })}
          />
        </Row>
        <Row label="Suggestions in an empty chat" hint="Ideas from the page, files or what you copied. Nothing is sent">
          <Switch checked={settings.suggestions} onCheckedChange={(suggestions) => update({ suggestions })} />
        </Row>
        <CommandLineRow on={settings.commandLine} onChange={(commandLine) => update({ commandLine })} />
        <Row label="Launch at login" hint="Only applies to the installed app">
          <Switch checked={settings.launchAtLogin} onCheckedChange={(launchAtLogin) => update({ launchAtLogin })} />
        </Row>
        <Row label="Editor" hint="Where links to code in replies, Find file and Open chat in editor open files">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton>{EDITORS[settings.editor].name}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={settings.editor}
                onValueChange={(editor) => update({ editor: editor as EditorId })}
              >
                {EDITOR_IDS.map((id) => (
                  <DropdownMenuRadioItem key={id} value={id}>
                    {EDITORS[id].name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <TerminalRow picked={settings.terminal} onChange={(terminal) => update({ terminal })} />
      </Section>

      <Section title="Developer">
        <Row label="Record requests" hint="Keeps the last 50 requests in memory, for the inspector">
          <Switch checked={recording} onCheckedChange={(recordRequests) => update({ recordRequests })} />
        </Row>
      </Section>

      <Section title="About">
        <div className="flex flex-col items-center gap-1 px-4 py-5 text-center">
          <Mascot className="mb-2 w-14" />
          <p className="text-sm font-semibold">pockagent</p>
          {/* A dev build says so: its version is the next release's, not out yet. */}
          <p className="text-xs text-muted-foreground tabular-nums">
            Version {__APP_VERSION__}
            {import.meta.env.DEV && ' (development)'}
          </p>
        </div>
        <UpdateSettings settings={settings} update={update} />
        <Row label="What’s new" hint="Every version’s changes, newest first">
          <Button variant="outline" size="sm" asChild>
            <a href={CHANGELOG_URL} target="_blank" rel="noreferrer">
              Open
            </a>
          </Button>
        </Row>
        <Row label="pockagent on GitHub" hint="Its code, open issues and every release">
          <Button variant="outline" size="sm" asChild>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer">
              Open
            </a>
          </Button>
        </Row>
        {/* Always here, for anyone who hid the card at General's foot. */}
        <Row label="VS Code extension" hint="Agent Path sends the lines you’ve selected to pockagent">
          <Button variant="outline" size="sm" asChild>
            <a href={AGENT_PATH_URL} target="_blank" rel="noreferrer">
              Open
            </a>
          </Button>
        </Row>
        <Row
          label="Report a problem"
          hint="Opens a GitHub issue, filled in with your setup and the log’s last lines, for you to read and send"
        >
          <Button variant="outline" size="sm" onClick={() => reportErrors(api.problems.report())}>
            Report…
          </Button>
        </Row>
        <Row label="Log" hint="What pockagent did, kept on your Mac: events and errors, not your chats or keys">
          <Button variant="outline" size="sm" onClick={() => reportErrors(api.problems.showLog())}>
            Show in Finder
          </Button>
        </Row>
        <LicencesRow />
      </Section>

      {page === 'general' && ON_MAC && settings.mangleCard && (
        <AppCard
          name="Mangle"
          href={MANGLE_URL}
          icon={mangleIcon}
          blurb="If you like pockagent, you’ll love Mangle"
          onDismiss={() => {
            update({ mangleCard: false })
            websiteLink.current?.focus()
          }}
        />
      )}
      {page === 'general' && settings.agentPathCard && (
        <AppCard
          name="Agent Path for VS Code"
          href={AGENT_PATH_URL}
          icon={agentPathIcon}
          blurb="Send the lines you’ve selected in VS Code to pockagent"
          onDismiss={() => {
            update({ agentPathCard: false })
            websiteLink.current?.focus()
          }}
        />
      )}
      {page === 'general' && (
        <p className="pb-2 text-center text-xs text-muted-foreground">
          <a
            ref={websiteLink}
            href={WEBSITE_URL}
            target="_blank"
            rel="noreferrer"
            className="underline-offset-2 hover:underline"
          >
            pockagent.com
          </a>
          <span aria-hidden> · </span>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
            GitHub
          </a>
        </p>
      )}
    </SettingsPages>
  )
}

/** Settings → About → Licences (13.5b): ours, and the libraries'. */
function LicencesRow() {
  const [open, setOpen] = useState(false)
  return (
    <Row label="Licences" hint="pockagent’s code is MIT. The libraries it’s built on have their own">
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Show
      </Button>
      <LicencesDialog open={open} onOpenChange={setOpen} />
    </Row>
  )
}

/**
 * Settings' frame (12.20): one page at a time, like System Settings. In the expanded window the
 * pages are listed on the left, ↑ and ↓ moving between them; in the small window a menu at the top
 * picks one. Each page starts at its top.
 */
function SettingsPages({ children }: { children: ReactNode }) {
  const page = useStore((s) => s.settingsPage)
  const setPage = useStore((s) => s.setSettingsPage)
  const expanded = useStore((s) => s.expanded)
  const scroller = useRef<HTMLDivElement>(null)
  const current = SETTINGS_PAGES.find((p) => p.id === page)!
  const { search, setInput } = useSettingsSearch()
  // What the search found shows in place of the page, which stays mounted (hidden) so a form
  // half filled in keeps what's in it.
  const searching = search.query.trim() !== ''
  // Where the page was scrolled to, kept while it's showing: once it's hidden it has no height.
  const pageScroll = useRef(0)
  // Results start at the top; emptying the search puts the page back where it was.
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: searching ? 0 : pageScroll.current })
  }, [searching])
  // After that, so going to another page from the results starts it at its top.
  useLayoutEffect(() => {
    pageScroll.current = 0
    scroller.current?.scrollTo({ top: 0 })
  }, [page])
  const step = (e: KeyboardEvent<HTMLElement>): void => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const at = SETTINGS_PAGES.findIndex((p) => p.id === page)
    const next = SETTINGS_PAGES[(at + by + SETTINGS_PAGES.length) % SETTINGS_PAGES.length]!
    setPage(next.id)
    // Focus follows, so the list reads as one control with VoiceOver.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-settings-page="${next.id}"]`)?.focus())
  }
  return (
    // min-w-0: a skill's one line (12.29) mustn't widen the page past the window.
    <div className="flex min-h-0 min-w-0 flex-1">
      {expanded && (
        <div className="flex w-48 shrink-0 flex-col gap-2 border-r p-2">
          {/* Outside the nav, whose ↑ and ↓ move between pages. */}
          <SettingsSearchField search={search} inputRef={setInput} />
          <nav aria-label="Settings pages" className="flex flex-col gap-0.5" onKeyDown={step}>
            {SETTINGS_PAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                data-settings-page={p.id}
                aria-current={p.id === page ? 'page' : undefined}
                tabIndex={p.id === page ? 0 : -1}
                onClick={() => setPage(p.id)}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted active:bg-pressed compact:py-1',
                  p.id === page && 'bg-accent text-accent-foreground hover:bg-accent',
                )}
              >
                <PageTile id={p.id} />
                {p.title}
              </button>
            ))}
          </nav>
        </div>
      )}
      {/* Relative, so a row's hidden VoiceOver line (sr-only, absolute) is placed in here and not
          against the window, which made the whole window scroll on Privacy. */}
      <div
        ref={scroller}
        onScroll={(e) => {
          if (!searching) pageScroll.current = e.currentTarget.scrollTop
        }}
        className="relative min-w-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex max-w-xl flex-col gap-6 p-4">
          {!expanded && <SettingsSearchField search={search} inputRef={setInput} className="-mb-2" />}
          {searching && <SettingsSearchResults search={search} />}
          <div className={searching ? 'hidden' : 'contents'}>
            {/* The page's tile, title and what's on it (12.29). In the small window the title is
                also the menu of pages, so it isn't said twice. */}
            <header className="flex items-center gap-3">
              <PageTile id={page} large />
              <div className="min-w-0">
                <h1 className="text-lg leading-tight font-semibold">
                  {expanded ? (
                    current.title
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Settings page: ${current.title}`}
                          className="-mx-1 inline-flex items-center gap-1 rounded-md px-1 hover:bg-muted active:bg-pressed"
                        >
                          {current.title}
                          <ChevronDownIcon className="size-4 text-muted-foreground" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuRadioGroup value={page} onValueChange={(next) => setPage(next as SettingsPageId)}>
                          {SETTINGS_PAGES.map((p) => (
                            <DropdownMenuRadioItem key={p.id} value={p.id}>
                              {p.title}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </h1>
                <p className="text-xs text-muted-foreground">{current.about}</p>
              </div>
            </header>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Your terminal (shared/terminals.ts): the ones on this Mac, with the first you have ticked until
 * you pick one. Blank until main has said which you have, rather than guessing wrong for a moment.
 */
function TerminalRow({ picked, onChange }: { picked: TerminalId | null; onChange: (id: TerminalId) => void }) {
  const [installed, setInstalled] = useState<TerminalId[] | null>(null)
  useEffect(() => {
    reportErrors(
      api.folders.openInApps().then((apps) => setInstalled(apps.map((a) => a.id).filter((id) => isTerminal(id)))),
    )
  }, [])
  const current = yourTerminal(picked, installed ?? (picked ? [picked] : []))
  return (
    <Row
      label="Terminal"
      hint="Where Continue on… opens claude and codex, and first for Open in terminal. Ghostty and iTerm open a tab when they’re already open"
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MenuButton>{installed || picked ? TERMINAL_NAMES[current] : '\u00a0'}</MenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={current} onValueChange={(id) => isTerminal(id) && onChange(id)}>
            {(installed ?? [current]).map((id) => (
              <DropdownMenuRadioItem key={id} value={id}>
                {TERMINAL_NAMES[id]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Row>
  )
}

/**
 * Settings → General → Command-line tool (10.8): installs `pockagent` in ~/.local/bin and opens the
 * socket it talks to. Says where it is, and the line for your shell when a new terminal won't find it.
 */
function CommandLineRow({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const [status, setStatus] = useState<{ command: string; onPath: boolean } | null>(null)
  useEffect(() => {
    if (!on) return
    // A moment for the command to be installed after switching on.
    const timer = setTimeout(() => reportErrors(api.commandLine.status().then(setStatus)), 300)
    return () => clearTimeout(timer)
  }, [on])
  const shown = on ? status : null
  const hint = !shown
    ? 'pockagent ask "…" in a terminal asks the app, and piped text goes with it. Agent Path’s Ask pockagent… in VS Code uses it too. Off, nothing listens'
    : shown.onPath
      ? `Installed at ${shown.command}. Try pockagent --help in a new terminal`
      : `Installed at ${shown.command}, which a new terminal won't find yet. Add to PATH puts its folder in your shell's profile`
  // Add to PATH (CLI review): writes the line, then checks again as a new terminal would.
  const addToPath = () =>
    reportErrors(
      api.commandLine.addToPath().then(async ({ file, line }) => {
        if (!file) {
          toast(`Add this to your shell's profile: ${line}`)
          return
        }
        const next = await api.commandLine.status()
        setStatus(next)
        toast(next?.onPath ? `Added to ${file}. New terminals will find pockagent.` : `Added to ${file}.`)
      }),
    )
  return (
    <Row label="Command-line tool" hint={hint}>
      <div className="flex items-center gap-2">
        {shown && !shown.onPath && (
          <Button variant="outline" size="sm" onClick={addToPath}>
            Add to PATH
          </Button>
        )}
        <Switch checked={on} onCheckedChange={onChange} />
      </div>
    </Row>
  )
}

/** The text size (12.18): − and + step through the sizes ⌘− and ⌘+ do, the size between them. */
function TextSizeStepper({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  const smaller = nextTextSize(value, -1)
  const bigger = nextTextSize(value, 1)
  return (
    <div role="group" aria-label="Text size" className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Smaller text"
        title="Smaller text (⌘−)"
        disabled={smaller === null}
        onClick={() => smaller !== null && onChange(smaller)}
      >
        <MinusIcon />
      </Button>
      <span aria-live="polite" className="w-12 text-center tabular-nums">
        {value}%
      </span>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Bigger text"
        title="Bigger text (⌘+)"
        disabled={bigger === null}
        onClick={() => bigger !== null && onChange(bigger)}
      >
        <PlusIcon />
      </Button>
    </div>
  )
}
