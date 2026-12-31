import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  CheckIcon,
  ChevronDownIcon,
  ColumnsIcon,
  GlobeIcon,
  GlobeOffIcon,
  GitBranchIcon,
  HammerIcon,
  ListChecksIcon,
  PencilIcon,
  ShieldQuestionIcon,
  ZapIcon,
  KeyRoundIcon,
  LightbulbIcon,
  PlugIcon,
  StarIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react'
import { chatHas, groupBlocked, modelHas, TOOL_GROUPS } from '@shared/model-tools'
import { toAccelerator } from '@shared/shortcuts'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/api'
import { TOOLBAR_CHIP, TOOLBAR_GLYPH, TOOLBAR_ICON, TOOLBAR_ON } from './composer-toolbar'
import { runCommand, useShortcutHint } from '@/lib/commands'
import { toggleStar, useStar } from '@/lib/starred'
import { billingNote, formatLimits, modelName, sameModel } from '@/lib/format'
import {
  useCurrentChat,
  useCurrentMessages,
  useCurrentModel,
  useCurrentModelInfo,
  useCurrentPersona,
  useCurrentProvider,
  useCurrentProviderName,
  useCurrentReasoning,
  modelMenuRef,
  useDraft,
  useStore,
} from '@/lib/store'
import { setupSummary } from '@shared/worktrees'
import { cn } from '@/lib/utils'
import { modelFitNote, sendsImages } from '@shared/capabilities'
import { costTier, formatPrice, type CostTier } from '@shared/pricing'
import { personaSummary } from '@shared/personas'
import { canThink, levelToSend, thinkingLevels, thinkingName } from '@shared/reasoning'
import { providerKind } from '@shared/accounts'
import { isLocalAddress } from '@shared/local-only'
import { HARNESSES } from '@shared/needs-harness'
import { HARNESS_MODES, PLAIN_MODES, harnessModeName, plainMode } from '@shared/harness-mode'
import { HARNESS_EDITS_NAMES } from '@shared/settings'
import type { Chat, HarnessMode, ModelInfo, Persona, ProviderId, ProviderInfo, ReasoningLevel } from '@shared/types'
import { ProviderLogo, useProviderLogo } from './ProviderLogo'

// The cheap end in green, as something good (Review 2): in pockagent's red it read like Very expensive.
const TIER_STYLE: Record<CostTier | 'Your plan' | 'On this Mac', string> = {
  'Your plan': 'text-success',
  'On this Mac': 'text-success',
  Cheap: 'text-success',
  Mid: 'text-muted-foreground',
  Pricey: 'text-amber-600 dark:text-amber-400',
  'Very expensive': 'text-destructive',
}

/** What a model can use (12.22): web search, and how many of our tools, with a sentence saying so. */
function toolsOf(
  model: ModelInfo,
  provider: ProviderInfo,
  settings: Parameters<typeof modelHas>[2],
): { searches: boolean; tools: number; said: string } {
  const searchWhy = groupBlocked('search', provider, model)
  const searches = !searchWhy && modelHas('search', model, settings)
  const usable = TOOL_GROUPS.filter((g) => g.id !== 'search' && !groupBlocked(g.id, provider, model))
  const on = usable.filter((g) => modelHas(g.id, model, settings))
  const said = [
    searches ? 'Searches the web' : (searchWhy ?? 'Web search is off for it'),
    on.length > 0
      ? `Uses ${on.map((g) => inSentence(g.name)).join(', ')}`
      : usable.length === 0
        ? groupBlocked('code', provider, model)
        : 'No tools of ours: Settings → Tools turns some on',
  ].join('. ')
  return { searches, tools: on.length, said }
}

/**
 * What a model can use where you pick it (12.22): a globe when it searches the web, a wrench when it
 * gets tools, each dimmed when it doesn't, and on hover what it has, or why it can't.
 */
function ToolIcons({ model }: { model: ModelInfo }) {
  const provider = useStore((s) => s.providers.find((p) => p.id === model.providerId))
  const settings = useStore((s) => s.settings)
  if (!provider || !settings) return null
  const { searches, tools, said } = toolsOf(model, provider, settings)
  return (
    <span title={said} className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
      <span className="sr-only">{said}</span>
      <GlobeIcon aria-hidden className={cn('size-3!', !searches && 'opacity-30')} />
      <WrenchIcon aria-hidden className={cn('size-3!', tools === 0 && 'opacity-30')} />
    </span>
  )
}

/**
 * What a list of one provider's models says once, in its heading, rather than on every row: the
 * plan or the Mac it runs on (every model of a plan or local provider has it), and the tool icons
 * when every model has the same. "Your plan" and the same two icons on every row drowned out the
 * tick on the one in use (Liam's list, 21 Dec).
 */
export function sharedInGroup(
  models: ModelInfo[],
  provider: ProviderInfo | null | undefined,
  settings: Parameters<typeof modelHas>[2] | null,
): { billing: boolean; tools: ModelInfo | null } {
  const billing = provider?.billing === 'plan' || provider?.billing === 'local'
  if (!provider || !settings || models.length < 2) return { billing, tools: null }
  const said = new Set(models.map((m) => toolsOf(m, provider, settings).said))
  return { billing, tools: said.size === 1 ? models[0]! : null }
}

/** A provider's heading over its models: logo and name, then what all its models share. */
export function GroupHeading({
  provider,
  models,
  suffix = '',
}: {
  provider: ProviderInfo
  models: ModelInfo[]
  suffix?: string
}) {
  const settings = useStore((s) => s.settings)
  const shared = sharedInGroup(models, provider, settings)
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <ProviderLogo logo={provider.logo} className="size-3" />
      <span className="flex-1 truncate">
        {provider.name}
        {suffix}
      </span>
      {shared.tools && <ToolIcons model={shared.tools} />}
      {shared.billing && <span className="shrink-0 font-normal">{billingNote(provider)}</span>}
    </span>
  )
}

/** The tick on the one in use, which VoiceOver says too (12.32): a menu item has no checked state of its own. */
function InUse() {
  return (
    <>
      <CheckIcon aria-hidden className="size-3.5 shrink-0 text-foreground" />
      <span className="sr-only">, in use</span>
    </>
  )
}

/**
 * A model's star (Liam: "Starred models"): filled, with its keys (⌥⌘2), once starred; hollow on the
 * row you point at or highlight, else hidden, so the list stays quiet. Clicking it stars or unstars
 * without picking the model; ⌘K's actions (⌘↩) do it from the keyboard.
 */
function StarButton({ model }: { model: ModelInfo }) {
  const star = useStar(model)
  // Pressing it mustn't reach the row: Radix picks on pointer up, cmdk on click.
  const stop = (e: React.SyntheticEvent): void => {
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <span className="flex shrink-0 items-center gap-1">
      {/* The row says it to VoiceOver; the button is for the pointer, out of a menu item's way (⌘↩ in ⌘K stars from the keyboard). */}
      {star && <span className="sr-only">, starred{star.keys ? `, ${star.keys}` : ''}</span>}
      {star?.keys && (
        <kbd aria-hidden className="font-sans text-2xs text-muted-foreground">
          {star.keys}
        </kbd>
      )}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        data-star={star ? 'on' : 'off'}
        title={
          star
            ? `Starred${star.keys ? `: ${star.keys} switches to it` : ''}. Click to unstar.`
            : 'Star it, to switch to it from the keyboard'
        }
        onPointerDown={stop}
        onPointerUp={stop}
        onClick={(e) => {
          stop(e)
          toggleStar(model)
        }}
        className={cn(
          'flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground',
          !star && 'opacity-0 in-data-highlighted:opacity-100 in-data-[selected=true]:opacity-100',
        )}
      >
        <StarIcon
          className={cn('size-3!', star && 'fill-amber-400 text-amber-500 dark:fill-amber-300 dark:text-amber-300')}
        />
      </button>
    </span>
  )
}

/** A tool group's name inside a sentence: "memory", but "Mac tools" and "MCP servers" keep their capitals. */
const inSentence = (name: string): string =>
  /^(Mac\b|[A-Z]{2})/.test(name) ? name : name[0]!.toLowerCase() + name.slice(1)

/**
 * A model with its cost label and what it's good for. Hover shows the exact price, and `note` what
 * it can't do with the open chat (modelFitNote), marked with ⚠ so you know to look. `unlisted`: the
 * chat is on it, but you've left it out of the pickers (7.24). The one in use has its name in
 * medium, as the open chat's title is in the sidebar, beside the tick.
 */
export function ModelRow({
  model,
  selected,
  note,
  unlisted = false,
  brief = false,
  tier: showTier = true,
  tools = true,
  star = false,
}: {
  model: ModelInfo
  selected: boolean
  note?: string | null
  unlisted?: boolean
  /** Leave out its description: ⌘K's preview beside the list shows it. */
  brief?: boolean
  /** Leave out the cost label, when the list's heading says it for every model (sharedInGroup). */
  tier?: boolean
  /** Leave out the tool icons, when the heading shows them for every model. */
  tools?: boolean
  /** Show its star, to star it for ⌥⌘1 to ⌥⌘9: in the model menu and ⌘K's model list. */
  star?: boolean
}) {
  const tier = !showTier
    ? null
    : model.billing === 'plan'
      ? 'Your plan'
      : model.billing === 'local'
        ? 'On this Mac'
        : model.price && costTier(model.price)
  return (
    <div
      className="flex min-w-0 flex-1 flex-col gap-0.5"
      title={[
        note,
        model.billing === 'plan'
          ? 'Counts against your Claude plan’s usage limits'
          : model.billing === 'local'
            ? 'Runs on this Mac: free, and nothing leaves it'
            : model.price && formatPrice(model.price),
        model.limits && formatLimits(model.limits),
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <div className="flex items-center gap-2">
        <span className={cn('flex-1 truncate', selected && 'font-medium text-foreground')}>{model.name}</span>
        {note && <TriangleAlertIcon aria-label={note} className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />}
        {tools && <ToolIcons model={model} />}
        {tier && <span className={cn('shrink-0 text-2xs', TIER_STYLE[tier])}>{tier}</span>}
        {star && <StarButton model={model} />}
        {selected && <InUse />}
      </div>
      {unlisted && <span className="text-2xs text-muted-foreground">Not in your list</span>}
      {model.about && !brief && <span className="line-clamp-2 text-2xs text-muted-foreground">{model.about}</span>}
    </div>
  )
}

function PickerButton({
  label,
  title,
  icon,
  children,
}: {
  label: string
  title?: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <DropdownMenuTrigger asChild>
      <button type="button" aria-label={label} title={title} className={cn(TOOLBAR_CHIP, 'max-w-44')}>
        {icon}
        {children && <span className="truncate">{children}</span>}
        <ChevronDownIcon className="size-3 shrink-0 opacity-60" />
      </button>
    </DropdownMenuTrigger>
  )
}

/** A persona with what it sets, or None. */
export function PersonaRow({ persona, selected }: { persona: Persona | null; selected: boolean }) {
  const models = useStore((s) => s.models)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate">{persona?.name ?? 'None'}</span>
        {selected && <InUse />}
      </div>
      <span className="line-clamp-2 text-2xs text-muted-foreground">
        {persona ? personaSummary(persona, models) : 'Your custom instructions, and the chat’s model and level'}
      </span>
    </div>
  )
}

/**
 * The chat's persona, only when it has one: you pick one in ⌘K, or a new chat starts with
 * Settings'. The list has None first.
 */
export function PersonaPicker() {
  const personas = useStore((s) => s.personas)
  const setPersona = useStore((s) => s.setPersona)
  const current = useCurrentPersona()
  if (!current) return null

  return (
    <DropdownMenu>
      <PickerButton label="Persona">{current.name}</PickerButton>
      <DropdownMenuContent side="top" align="start" className="max-h-[60vh] w-72 overflow-y-auto">
        <DropdownMenuItem onSelect={() => void setPersona(null)}>
          <PersonaRow persona={null} selected={false} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {personas.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => void setPersona(p.id)}>
            <PersonaRow persona={p} selected={p.id === current.id} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What each thinking level means, under its name in the picker. */
const THINKING_ABOUT: Partial<Record<ReasoningLevel, string>> = {
  'provider-default': 'Whatever the model does by default',
  none: 'Answers straight away',
  // Only when it's the level sent, which the row then shows (thinkingLevels).
  minimal: 'Barely, for quick answers',
  low: 'A little, for simple questions',
  medium: 'For most questions',
  high: 'For maths, code and anything with steps. Slower, and thinking is billed as output',
  xhigh: 'More than High: as much as this model takes. Slower, and thinking is billed as output',
  max: 'As much as the model can. Slowest and dearest',
}

/** A thinking level with what it means. */
export function ThinkingRow({ level, selected }: { level: ReasoningLevel; selected: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate">{thinkingName(level)}</span>
        {selected && <InUse />}
      </div>
      <span className="text-2xs text-muted-foreground">{THINKING_ABOUT[level]}</span>
    </div>
  )
}

/**
 * How hard the chat's model thinks, as a row of levels at the foot of the model menu (Liam: one
 * picker for both). Only for a model that can think: the level stays saved while the chat uses one
 * that can't, and applies again when it's back. Each level is a choice of its own, so VoiceOver
 * says which is picked; ↑ and ↓ reach them, and ← and → there pick the one beside. The menu stays
 * open, to pick a model too. One line, as a macOS segmented control with "Thinking" before it (Liam
 * didn't like the bulb and the sunken black pill): what a level is for is its tooltip, on pointing
 * or Tab. From the keyboard (⇧⌘M) the keys show under it. `elsewhere`: another provider's tab is
 * open, whose models these levels aren't for until you pick one; the tooltips say so.
 */
function ThinkingLevels({
  model,
  elsewhere,
  keyed,
  tabs,
}: {
  model: ModelInfo
  elsewhere: boolean
  keyed: boolean
  /** More than one provider's tab, so ← and → do something. */
  tabs: boolean
}) {
  const setReasoning = useStore((s) => s.setReasoning)
  const known = useStore((s) => s.models)
  // A level the model doesn't list (Off from another model, on Claude Code) shows as the one sent.
  const level = levelToSend(useCurrentReasoning(), model)
  const levels = thinkingLevels(model, level)
  const group = useRef<HTMLDivElement>(null)
  const pick = (option: ReasoningLevel, focus = false): void => {
    void setReasoning(option)
    if (focus) group.current?.querySelector<HTMLElement>(`[data-level="${option}"]`)?.focus()
  }
  const note = elsewhere ? `\n\nFor ${modelName(known, model)}, this chat’s model. A model you pick here keeps it.` : ''
  return (
    <div className="@container/thinking shrink-0 border-t pt-1 pb-0.5">
      <div className="flex items-center gap-2 px-1.5">
        {/* The word where there's room, else the lightbulb it replaced: in the narrowest window,
            or with seven levels, the word left Medium and Default cut off. */}
        <span
          aria-hidden
          className={cn(
            'hidden shrink-0 text-xs text-muted-foreground',
            levels.length <= 6 && '@[24rem]/thinking:inline',
          )}
        >
          Thinking
        </span>
        <LightbulbIcon
          aria-hidden
          className={cn('size-3.5 shrink-0 text-muted-foreground', levels.length <= 6 && '@[24rem]/thinking:hidden')}
        />
        {/* Dimmed on another provider's tab: these levels are for the chat's model, not the ones
            shown (the tooltips say so). */}
        <div
          ref={group}
          role="group"
          aria-label="Thinking"
          className={cn('flex flex-1 rounded-md bg-muted p-0.5 transition-opacity', elsewhere && 'opacity-60')}
        >
          {levels.map((option, at) => (
            <DropdownMenuItem
              key={option}
              role="menuitemradio"
              aria-checked={option === level}
              data-level={option}
              title={`${THINKING_ABOUT[option]}${note}`}
              onSelect={(e) => {
                e.preventDefault()
                pick(option)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                // Not the provider tabs' ← and →.
                e.preventDefault()
                e.stopPropagation()
                const next = levels[at + (e.key === 'ArrowLeft' ? -1 : 1)]
                if (next) pick(next, true)
              }}
              className={cn(
                // No side padding (the text is centred): at the narrowest window Medium only just fits.
                'flex-1 justify-center truncate rounded-sm px-0 py-0.5 text-xs whitespace-nowrap',
                option === level
                  ? // Raised: lighter than the track in dark too, where --background is darker.
                    'bg-background font-medium text-foreground shadow-xs focus:bg-background focus:ring-1 focus:ring-ring/60 dark:bg-foreground/15 dark:focus:bg-foreground/15'
                  : // Only the word brightens: a box or ring (pointing focuses it) read as a second pick.
                    'text-muted-foreground hover:text-foreground focus:bg-transparent focus:text-foreground',
              )}
            >
              {thinkingName(option)}
            </DropdownMenuItem>
          ))}
        </div>
      </div>
      {/* From the keyboard (⇧⌘M), the keys that work here, for as long as the menu is open. */}
      {keyed && <KeysHint tabs={tabs} />}
    </div>
  )
}

/**
 * The model menu's keys, under the levels while you use it from the keyboard: labels and keycaps
 * as ⌘K's footer has them. Tab (to the levels) and ↩ work too, left out for room: they're the keys
 * you'd try anyway.
 */
function KeysHint({ tabs }: { tabs: boolean }) {
  const hint = (label: string, keys: string): ReactNode => (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="text-foreground">{label}</span>
      <kbd className="rounded-sm border bg-muted px-1 font-sans text-2xs">{keys}</kbd>
    </span>
  )
  const divider = <span aria-hidden className="h-3 w-px bg-border" />
  return (
    <div
      aria-hidden
      className="flex items-center justify-between gap-2 px-1.5 pt-1.5 pb-0.5 text-2xs text-muted-foreground"
    >
      {hint('Model', '↑↓')}
      {divider}
      {tabs && hint('Provider', '←→')}
      {tabs && divider}
      {hint('Thinking', '⇧←→')}
    </div>
  )
}

/**
 * Web search turned off for this chat (9.4), as a struck-through globe: click to turn it back on.
 * Only then (Liam's list): search is on by default and the model decides, so a globe on every chat
 * took room to say nothing. ⌘K's "Turn web search off for this chat" turns it off, and Settings →
 * Tools sets the default; off there, no chat shows it. Only where the provider has a search of its
 * own and the Mac isn't in local-only mode.
 */
export function WebToggle() {
  const provider = useCurrentProvider()
  const chat = useCurrentChat()
  const draft = useStore((s) => s.draftWebSearch)
  const settings = useStore((s) => s.settings)
  const setWebSearch = useStore((s) => s.setWebSearch)
  if (!provider?.webSearch || !settings || settings.localOnly) return null
  if ((chat ? chat.webSearch : draft) !== false) return null
  return (
    <button
      type="button"
      aria-pressed={false}
      aria-label="Web search"
      title="Web search is off for this chat. Click to let the model search again."
      onClick={() =>
        // The globe goes as search comes back on, so a toast says it did (Liam's list), and the
        // keyboard goes to the composer rather than nowhere.
        void setWebSearch(true).then(() => {
          toast('Web search is on for this chat.')
          useStore.getState().focusComposer()
        })
      }
      // An icon, so the model's and provider's names keep their room in a narrow window. A globe
      // with a slash through it (Liam's list): a line drawn over the globe merged with its meridians.
      className={TOOLBAR_ICON}
    >
      <GlobeOffIcon className={TOOLBAR_GLYPH} />
    </button>
  )
}

/**
 * Claude Code working in the chat's folder (9.12): with its own tools on, it reads, edits files
 * and runs commands there, asking before anything that changes something. Shown for Claude Code
 * models in a chat linked to a folder; off, it's plain chat.
 */
export function WorkToggle() {
  const provider = useCurrentProvider()
  const chat = useCurrentChat()
  const draft = useStore((s) => s.draftWorksInFolder)
  const draftFolder = useStore((s) => s.draftFolder)
  const setWorksInFolder = useStore((s) => s.setWorksInFolder)
  const folder = chat ? chat.folder : draftFolder
  if (!provider || !HARNESSES.includes(providerKind(provider.id)) || !folder) return null
  const on = chat ? chat.worksInFolder : draft
  const name = folder.split('/').filter(Boolean).at(-1) ?? folder
  const harness = providerKind(provider.id) === 'codex' ? 'Codex' : 'Claude Code'
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Work in ${name}`}
      title={
        on
          ? `${harness} works in ${name} with its own tools: it reads files, edits them and runs commands there, asking first as the mode beside this says. Click to make it plain chat.`
          : `${harness} only chats here. Click to let it work in ${name} with its own tools, asking first as its mode says.`
      }
      onClick={() => void setWorksInFolder(!on)}
      className={cn('relative', TOOLBAR_ICON, on ? TOOLBAR_ON : 'text-muted-foreground/60')}
    >
      <HammerIcon className={TOOLBAR_GLYPH} />
      {!on && <span aria-hidden className="absolute h-px w-4 rotate-45 bg-current" />}
    </button>
  )
}

const MODE_ICONS: Record<HarnessMode, typeof HammerIcon> = {
  ask: ShieldQuestionIcon,
  edits: PencilIcon,
  plan: ListChecksIcon,
  full: ZapIcon,
}

/**
 * The chat's mode while Claude Code or Codex works in its folder, beside the hammer: Ask, Edits, Plan
 * or Full access, as their own modes are. A chat without its own (Default) shows the one it works in,
 * as Settings → Tools' row for its harness gives it there (`harnessDefaultMode`), muted so a mode
 * you picked stands out. Shown while it works, and in a Claude Code chat with no project, where only
 * Ask and Full access mean anything: whether its page reading asks per site (PLAIN_MODES).
 */
export function ModeChip() {
  const provider = useCurrentProvider()
  const model = useCurrentModel()
  const chat = useCurrentChat()
  const draftOn = useStore((s) => s.draftWorksInFolder)
  const draftFolder = useStore((s) => s.draftFolder)
  const draftMode = useStore((s) => s.draftHarnessMode)
  const settings = useStore((s) => s.settings)
  const setHarnessMode = useStore((s) => s.setHarnessMode)
  const showSetting = useStore((s) => s.showSetting)
  const folder = chat ? chat.folder : draftFolder
  const on = chat ? chat.worksInFolder : draftOn
  const kind = provider ? providerKind(provider.id) : null
  // No project: Claude Code's plain chat, when it reads pages (as the runner's harnessWeb has it).
  // Codex's only searches: nothing to ask.
  const plain = !folder
  const readsPages =
    kind === 'claude-code' && !!settings && !!model && !settings.localOnly && chatHas('pages', model, settings, chat)
  const shown = !!kind && HARNESSES.includes(kind) && (plain ? readsPages : on)
  // Codex and Claude Code each have their row in Settings → Tools.
  const codex = !!provider && providerKind(provider.id) === 'codex'
  const row = codex ? 'Codex in a project' : 'Claude Code in a project'
  const picked = settings ? (codex ? settings.codexEdits : settings.harnessEdits) : 'claude-code'
  // Kept with the chat, folder and worktree it's for, so another chat's never shows. Until known,
  // the row's own mode; As in Claude Code reads its settings, so Ask till then.
  const key = `${chat?.id}\n${model?.providerId}\n${folder}\n${chat?.worktree && chat.worktree !== 'new' ? chat.worktree.path : ''}`
  const [known, setKnown] = useState<{ key: string; mode: 'ask' | 'edits' | 'full' } | null>(null)
  const fallback =
    known?.key === key ? known.mode : picked === 'full' ? 'full' : picked === 'allow' && !plain ? 'edits' : 'ask'
  // Asked again when the menu opens, so a change to Claude Code's own settings shows.
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!shown || !model) return
    let current = true
    api.chats
      .harnessDefaultMode(model, folder ?? null, chat?.id ?? null)
      // Not known: the row's own mode stands (`fallback`), not a guess that says less than it does.
      .then((mode) => current && setKnown({ key, mode }))
      .catch(() => current && setKnown(null))
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, key, settings?.harnessEdits, settings?.codexEdits, asked])
  const picks = chat ? chat.harnessMode : draftMode
  const mode = picks && plain ? plainMode(picks) : picks
  const working = mode ?? fallback
  // ⌘K's mode commands and Next mode (⌥⇧⇥) go from what the chip shows.
  const setModeChip = useStore((s) => s.setModeChip)
  useEffect(() => {
    setModeChip(shown ? { plain, mode: working } : null)
    return () => setModeChip(null)
  }, [setModeChip, shown, plain, working])
  if (!shown) return null
  const modes = plain ? PLAIN_MODES : HARNESS_MODES
  const Icon = MODE_ICONS[working]
  const about = modes.find((m) => m.mode === working)!.about
  const from = settings ? HARNESS_EDITS_NAMES[picked] : null
  return (
    <DropdownMenu onOpenChange={(open) => open && setAsked((n) => n + 1)}>
      <DropdownMenuTrigger
        aria-label={`Mode: ${harnessModeName(working)}${mode ? '' : ' (Default)'}`}
        title={`${harnessModeName(working)}: ${about} Click to change.`}
        className={cn(TOOLBAR_CHIP, mode && TOOLBAR_ON)}
      >
        <Icon className={TOOLBAR_GLYPH} />
        <span>{harnessModeName(working)}</span>
        {chat?.worktree && <GitBranchIcon className={TOOLBAR_GLYPH} aria-label="in its own worktree" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          {folder ? `While it works in ${folder.split('/').filter(Boolean).at(-1)}` : 'When it reads the web'}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={mode ?? ''}
          onValueChange={(value) => void setHarnessMode((value || null) as HarnessMode | null)}
        >
          <DropdownMenuRadioItem value="" end className="items-start">
            <div className="flex flex-col">
              <span>Default</span>
              <span className="text-xs text-muted-foreground">
                {plain
                  ? `Settings → ${row}: ${from ?? harnessModeName(fallback)}, which sets chats with no project too${from && from !== harnessModeName(fallback) ? `, so ${harnessModeName(fallback)} here` : ''}.`
                  : !from || from === harnessModeName(fallback)
                    ? `Settings → ${row}: ${harnessModeName(fallback)}.`
                    : `Settings → ${row}: ${from}, so ${harnessModeName(fallback)} here.`}
              </span>
            </div>
          </DropdownMenuRadioItem>
          {modes.map((m) => (
            <DropdownMenuRadioItem
              key={m.mode}
              value={m.mode}
              // Edits or Plan, kept from a project, shows as Ask here: picking Ask saves it, though
              // the radio sees no change, so linking a project again doesn't bring Edits back.
              onSelect={() => plain && picks && picks !== m.mode && mode === m.mode && void setHarnessMode(m.mode)}
              end
              className="items-start"
            >
              <div className="flex flex-col">
                <span>{m.name}</span>
                <span className="text-xs text-muted-foreground">{m.about}</span>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {chat && folder && <WorktreeItem chatId={chat.id} worktree={chat.worktree} />}
        <DropdownMenuItem onSelect={() => showSetting(row)}>Default for new chats…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Its own worktree, in the mode menu: on, the next reply works in a checkout of the repo on a branch of
 * its own; off, back in the folder, the worktree removed (asking first when it has changes).
 */
function WorktreeItem({ chatId, worktree }: { chatId: string; worktree: Chat['worktree'] }) {
  const set = (on: boolean, force = false): void => {
    api.chats.setOwnWorktree(chatId, on, force).catch((error: Error) => {
      if (on || force) return toast.error(error.message)
      toast.error(error.message, {
        description: 'Commit them on its branch first, or remove it with them.',
        action: { label: 'Remove anyway', onClick: () => set(false, true) },
      })
    })
  }
  return (
    <DropdownMenuCheckboxItem checked={!!worktree} onCheckedChange={(on) => set(on)} end className="items-start">
      <div className="flex flex-col">
        <span>Its own worktree</span>
        <span className="text-xs text-muted-foreground">
          {worktree && worktree !== 'new' && worktree.removedAt
            ? `Removed when it was done; made again on ${worktree.branchDeleted ? 'a fresh ' : ''}${worktree.branch} on its next reply.`
            : worktree && worktree !== 'new'
              ? `On ${worktree.branch}, apart from the project${worktree.port ? `, port ${worktree.port}` : ''}.${worktree.setup ? ` ${setupSummary(worktree.setup).text}.` : ''} Off removes it; the branch stays.`
              : worktree
                ? 'Made on its next reply, on a branch of its own.'
                : 'Work on a branch of its own, so other chats in the project don’t see its changes.'}
        </span>
      </div>
    </DropdownMenuCheckboxItem>
  )
}

/**
 * The MCP servers the chat uses (9.6): every server that's on, yours and Claude Code's for its folder
 * (9.24), until you turn one off here for this chat. Shown once there's a server, where the model
 * takes tools; in local-only mode, only web servers on your network, the ones that run then.
 */
export function McpPicker() {
  const provider = useCurrentProvider()
  const chat = useCurrentChat()
  const draft = useStore((s) => s.draftMcpOff)
  const draftFolder = useStore((s) => s.draftFolder)
  const settings = useStore((s) => s.settings)
  const all = useStore((s) => s.mcpServers)
  const setMcpOff = useStore((s) => s.setMcpOff)
  const showSetting = useStore((s) => s.showSetting)
  const folder = chat ? chat.folder : draftFolder
  const servers = all
    .filter(
      (s) =>
        s.config.enabled &&
        (!s.claudeCode || s.claudeCode.scope === 'user' || s.claudeCode.folder === folder) &&
        (!settings?.localOnly || (s.config.type === 'http' && !!s.config.url && isLocalAddress(s.config.url))),
    )
    .map((s) => s.config)
  if (!settings || servers.length === 0 || provider?.clientTools === false) return null
  const off = chat ? chat.mcpOff : draft
  const on = servers.filter((server) => !off.includes(server.id)).length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="MCP servers"
        title={`MCP servers: ${on} of ${servers.length} on in this chat. Their tools ask before they run.`}
        className={cn('relative', TOOLBAR_ICON, on > 0 ? TOOLBAR_ON : 'text-muted-foreground/60')}
      >
        <PlugIcon className={TOOLBAR_GLYPH} />
        {on === 0 && <span aria-hidden className="absolute h-px w-4 rotate-45 bg-current" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64">
        <DropdownMenuLabel className="text-xs text-muted-foreground">MCP servers in this chat</DropdownMenuLabel>
        {servers.map((server) => (
          <DropdownMenuCheckboxItem
            key={server.id}
            checked={!off.includes(server.id)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(checked) => void setMcpOff(server.id, !checked)}
          >
            {server.name}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => showSetting('MCP servers')}>Manage servers…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * What each model can't do with the open chat, for the model lists that switch it: can't see its
 * images (sent or in the composer), or too small for it, so it'd be summarised.
 */
export function useModelFit(): (model: ModelInfo) => string | null {
  const chatId = useStore((s) => s.currentChatId)
  const tokens = useStore((s) =>
    s.contextSize && s.contextSize.chatId === chatId ? (s.contextSize.size?.tokens ?? null) : null,
  )
  const messages = useCurrentMessages()
  const { attachments } = useDraft(chatId)
  const images = sendsImages(messages) || attachments.some((a) => a.input.kind === 'image')
  return (model) => modelFitNote(model, { tokens, images })
}

/**
 * The model in use, marked as the sidebar marks the open chat: grey, a step past a hovered row, so
 * it isn't mistaken for the one you point at. A tick alone was easy to miss (Liam's list, 21 Dec).
 */
export const IN_USE_ROW = 'bg-foreground/12 focus:bg-foreground/16'

/**
 * The chat's model and thinking level in one menu (Liam: one picker for both). A tab for each
 * connected provider along the top, so Claude Code to Codex is one click (or ←/→), not a scroll to
 * the foot of a long list; the provider's models under it; the thinking levels at the foot, nearest
 * the button. A chat on a model you've since left out of the pickers (Settings → Choose models) has
 * it first, marked, so you see what it's on (7.24).
 */
export function ModelPicker() {
  const setModel = useStore((s) => s.setModel)
  const setReasoning = useStore((s) => s.setReasoning)
  const current = useCurrentModel()
  const currentInfo = useCurrentModelInfo()
  const provider = useCurrentProvider()
  const providers = useStore((s) => s.providers)
  const providerName = useCurrentProviderName()
  const logo = useProviderLogo(current?.providerId)
  const known = useStore((s) => s.models)
  const fit = useModelFit()
  const reasoning = levelToSend(useCurrentReasoning(), currentInfo ?? undefined)
  const thinks = canThink(currentInfo)
  // The providers with a tab: every connected one with models, in Settings' order so each keeps
  // its place.
  const tabs = providers.filter((p) => p.id === provider?.id || (p.connected && p.models.length > 0))
  // How many tabs share each logo: those keep their names on, to tell apart.
  const logoKey = (p: ProviderInfo): string => JSON.stringify(p.logo)
  const logoCount = new Map<string, number>()
  for (const p of tabs) logoCount.set(logoKey(p), (logoCount.get(logoKey(p)) ?? 0) + 1)
  // The provider whose models show: the chat's, till you pick another tab.
  const [viewing, setViewing] = useState<ProviderId | null>(null)
  const shown = tabs.find((p) => p.id === viewing) ?? provider ?? tabs[0] ?? null
  const listed = shown?.models ?? []
  const unlisted = useStore((s) =>
    shown?.id !== provider?.id || listed.some((m) => sameModel(m, current))
      ? undefined
      : s.models.find((m) => sameModel(m, current)),
  )
  const models = unlisted ? [unlisted, ...listed] : listed
  const missing = providers.filter((p) => !p.connected)
  const name = modelName(known, current)
  // A named key says which (12.10): two Anthropic keys would otherwise look the same.
  const keyName = provider && provider.auth !== 'local' ? provider.keyName : undefined
  // A removed Claude Code or Codex login (8.16b) is a login, not a key.
  const login = useStore((s) =>
    s.providers.some((p) => p.auth === 'cli' && p.id === providerKind(current?.providerId ?? '')),
  )
  // A chat on a removed key or login: its model first on every tab, marked as in use, with the way
  // to another key (7.24). Every model main knows, so it still has its name.
  const orphan = useStore((s) => (provider || !current ? undefined : s.models.find((m) => sameModel(m, current))))
  const openPalette = useStore((s) => s.openPalette)
  const settings = useStore((s) => s.settings)
  const shared = sharedInGroup(models, shown, settings)
  const shortcut = useShortcutHint('choose-model')
  const keys = settings?.windowShortcuts['choose-model']
  // Open from ⇧⌘M as well as a click. From the keyboard, it starts on the model in use, so ↑ and ↓
  // go from there; a click leaves the keyboard on the menu, as Radix does.
  const [open, setOpen] = useState(false)
  // For ⇧⌘M's toggle, set up once, to know which way it goes.
  const isOpen = useRef(false)
  useLayoutEffect(() => {
    isOpen.current = open
  }, [open])
  const fromKeys = useRef(false)
  // Opened from the keyboard (⇧⌘M): the keys show under the levels. Not from a key pressed later,
  // which would add the line and move the menu under the pointer. Set with `open`, never between.
  const [keyed, setKeyed] = useState(false)
  // Where the keyboard was when ⇧⌘M opened it, to go back to.
  const returnTo = useRef<Element | null>(null)
  const inUse = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Where the menu goes: over the composer and its width, as the @ and / menus are, rather than out
  // from the button (Liam: "change size/placement at different widths"). Measured as it opens,
  // before it's drawn, and again if the window changes size.
  const trigger = useRef<HTMLButtonElement>(null)
  const [place, setPlace] = useState<{ side: number; align: number; width: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const measure = (): void => {
      const button = trigger.current
      const box = button?.closest('[data-composer-box]')
      if (!button || !box) return setPlace(null)
      const at = button.getBoundingClientRect()
      const over = box.getBoundingClientRect()
      setPlace({ side: at.top - over.top + 8, align: over.left - at.left, width: over.width })
    }
    measure()
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [open])
  // The expanded window's composer (30rem or more, the reading width) has room for the providers
  // down the side, each named; the small window's (about 21 to 26rem) keeps them as a row of logos
  // on top.
  const wide = tabs.length > 1 && (place?.width ?? 0) >= 460
  // ← or → switched tabs: the keyboard goes to the new tab, if it was on one, else its models.
  const tabbed = useRef<'tab' | 'models' | null>(null)
  // The level ⇧← or ⇧→ last asked for, till the chat has it: setReasoning waits on main, so the
  // level at the last render is behind when keys come quickly.
  const stepping = useRef<ReasoningLevel | null>(null)
  useEffect(() => {
    if (stepping.current === reasoning) stepping.current = null
  }, [reasoning])
  useEffect(() => {
    const toggle = (): void => {
      // Back on the chat's provider, however the menu closed.
      setViewing(null)
      // With the menu, not a frame after, and kept as it closes: the keys line mustn't move it.
      if (!isOpen.current) setKeyed(true)
      setOpen((was) => {
        fromKeys.current = !was
        if (!was) returnTo.current = document.activeElement
        return !was
      })
    }
    modelMenuRef(toggle)
    return () => modelMenuRef(null)
  }, [])
  useEffect(() => {
    if (!open) return
    stepping.current = null
    // Open, the model in use in view, for a provider with a long list; from ⇧⌘M, the keyboard on it.
    // After Radix has put the keyboard on the menu itself.
    const frame = requestAnimationFrame(() => {
      inUse.current?.scrollIntoView({ block: 'nearest' })
      if (!fromKeys.current) return
      inUse.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [open])
  useEffect(() => {
    // Each tab's list from its top (or its model in use), clicked or ← and →.
    list.current?.scrollTo({ top: 0 })
    inUse.current?.scrollIntoView({ block: 'nearest' })
    const was = tabbed.current
    tabbed.current = null
    if (!was) return
    if (was === 'tab') {
      document.querySelector<HTMLElement>(`[data-provider-tab="${CSS.escape(shown?.id ?? '')}"]`)?.focus()
      return
    }
    const first = inUse.current ?? list.current?.querySelector<HTMLElement>('[role="menuitem"]')
    first?.scrollIntoView({ block: 'nearest' })
    first?.focus()
  }, [shown?.id])
  const switchTab = (by: number): void => {
    const at = tabs.findIndex((p) => p.id === shown?.id)
    const next = tabs[(at + by + tabs.length) % tabs.length]
    if (!next || next.id === shown?.id) return
    tabbed.current = document.activeElement?.closest('[data-provider-tab]') ? 'tab' : 'models'
    setViewing(next.id)
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        // Opened with a click: no keys line. Closing keeps it till the menu has gone.
        if (next) {
          fromKeys.current = false
          setKeyed(false)
        } else setViewing(null)
        setOpen(next)
      }}
    >
      {/* The provider, its model and the thinking level in one button (12.10, then Liam's one
          picker): the logo says which provider. Every model main knows, so a chat on a removed key
          still shows its name. */}
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Model: ${name} on ${providerName ?? 'a removed key'}${thinks ? `, thinking: ${thinkingName(reasoning)}` : ''}`}
          // ⇧⌘M opens it (Liam asked if there was a shortcut: the button didn't say).
          title={`${providerName ?? 'A removed key'} · ${name}${thinks ? ` · Thinking: ${thinkingName(reasoning)}` : ''}${shortcut}`}
          className={cn(TOOLBAR_CHIP, 'max-w-56')}
        >
          <ProviderLogo logo={logo} className={TOOLBAR_GLYPH} />
          <span className="truncate">{keyName ? `${name} · ${keyName}` : name}</span>
          {/* The level, unless it's the model's own (Default): a lightbulb button of its own said
              it till Liam's one picker. */}
          {thinks && reasoning !== 'provider-default' && (
            <span className="flex shrink-0 items-center gap-0.5">
              <LightbulbIcon aria-hidden className="size-3.5" />
              {thinkingName(reasoning)}
            </span>
          )}
          <ChevronDownIcon className="size-3 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        // The tabs and the thinking levels stay put; the models between them scroll. With tabs, one
        // height for every provider's list, so the menu doesn't grow and shrink as you switch (one
        // model, Apple Intelligence's, left it half as tall). Wide enough for a row of eight tabs,
        // two of them named.
        sideOffset={place?.side ?? 4}
        alignOffset={place?.align ?? 0}
        style={place ? { width: place.width } : undefined}
        className={cn(
          'flex flex-col overflow-y-hidden rounded-xl',
          !place && 'w-88',
          tabs.length > 1
            ? 'h-[min(60vh,var(--radix-dropdown-menu-content-available-height))]'
            : 'max-h-[min(60vh,var(--radix-dropdown-menu-content-available-height))]',
        )}
        // Opened from ⇧⌘M: back to where the keyboard was (the composer, if nowhere), not the button.
        // Not when an item opened ⌘K (Side by side with…), which has the keyboard now.
        onCloseAutoFocus={(e) => {
          if (!fromKeys.current) return
          e.preventDefault()
          if (useStore.getState().palette) return
          const back = returnTo.current
          if (back instanceof HTMLElement && back !== document.body && back.isConnected) back.focus()
          else useStore.getState().focusComposer()
        }}
        onKeyDown={(e) => {
          const arrow = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
          // ⇧⌘M again closes it: the window's shortcuts stand aside while a menu is open
          // (useShortcuts).
          if (keys && toAccelerator(e) === keys) {
            e.preventDefault()
            setViewing(null)
            setOpen(false)
          } else if (e.key === 'Tab' && thinks) {
            // Between the models and the thinking levels, so both are a key away after ⇧⌘M. (Radix
            // keeps Tab in a menu, doing nothing with it.)
            e.preventDefault()
            const menu = e.currentTarget
            const onLevel = (document.activeElement as HTMLElement | null)?.closest('[data-level]')
            const to = onLevel
              ? (inUse.current ?? list.current?.querySelector<HTMLElement>('[role="menuitem"]'))
              : menu.querySelector<HTMLElement>('[data-level][aria-checked="true"]')
            to?.focus()
            to?.scrollIntoView({ block: 'nearest' })
          } else if (arrow && e.shiftKey) {
            // ⇧← and ⇧→ step the level from anywhere in the menu, the keyboard staying put. Never
            // the tabs, for a model that can't think. From the level last asked for, so pressed
            // quickly or held, each press is a step.
            e.preventDefault()
            if (!thinks || !currentInfo) return
            const from = stepping.current ?? reasoning
            const levels = thinkingLevels(currentInfo, from)
            const next = levels[levels.indexOf(from) + arrow]
            if (!next) return
            stepping.current = next
            void setReasoning(next)
          } else if (arrow && tabs.length > 1) {
            e.preventDefault()
            switchTab(arrow)
          }
        }}
      >
        {/* The providers beside the models in the expanded window, above them in the small one. */}
        <div className={cn('flex min-h-0 flex-1', wide ? 'flex-row' : 'flex-col')}>
          {tabs.length > 1 && (
            // In the small window, logos, so a row holds them all; the heading under them names the
            // open one. Each tab keeps its width whichever is open, so none moves as you switch: the
            // open one's name beside its logo wrapped the row differently for each (Liam: "I HATE the
            // way the size of it is jumping around"). In the expanded window, a list down the side,
            // each named. Choices in the menu, so VoiceOver says each and which is open; picking one
            // only shows its models.
            <div
              role="group"
              aria-label="Providers"
              className={cn(
                'flex shrink-0 gap-0.5',
                wide ? 'w-40 flex-col overflow-y-auto border-r pr-1' : 'flex-wrap border-b px-0.5 pb-1',
              )}
            >
              {tabs.map((p) => {
                const open = p.id === shown?.id
                // Codex and an OpenAI key share a logo, so those have their names on, open or not.
                const named = wide || logoCount.get(logoKey(p))! > 1
                return (
                  <DropdownMenuItem
                    key={p.id}
                    role="menuitemradio"
                    aria-checked={open}
                    aria-label={`${p.name}${p.id === provider?.id ? ', this chat’s' : ''}`}
                    data-provider-tab={p.id}
                    title={`${p.name}${p.id === provider?.id ? ' (this chat’s)' : ''}. ← and → switch.`}
                    onSelect={(e) => {
                      e.preventDefault()
                      setViewing(p.id)
                    }}
                    className={cn(
                      'relative gap-1.5 py-0 text-xs',
                      // Not bolder when open: a named tab would widen, and the row shift.
                      wide ? 'h-8 shrink-0 px-2' : 'h-7 px-1.5',
                      open
                        ? 'bg-foreground/12 text-foreground focus:bg-foreground/16'
                        : 'text-muted-foreground focus:bg-muted focus:text-foreground',
                    )}
                  >
                    <ProviderLogo logo={p.logo} className={cn('size-4', !open && 'opacity-70')} />
                    {named && <span className={cn('truncate', wide ? 'flex-1' : 'max-w-32')}>{p.name}</span>}
                    {p.id === provider?.id && (
                      <span
                        aria-hidden
                        className={cn(
                          'size-1 shrink-0 rounded-full bg-foreground',
                          !named && 'absolute right-1 bottom-1',
                        )}
                      />
                    )}
                  </DropdownMenuItem>
                )
              })}
            </div>
          )}
          <div ref={list} className={cn('min-h-0 flex-1 overflow-x-hidden overflow-y-auto', wide ? 'pl-1' : 'pt-1')}>
            {!provider && current && (
              <>
                <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">
                  This chat’s {login ? 'login' : 'key'} was removed: pick another model.
                </DropdownMenuLabel>
                {orphan && (
                  <DropdownMenuItem ref={inUse} onSelect={() => void setModel(orphan)} className={IN_USE_ROW}>
                    <ModelRow model={orphan} selected note={fit(orphan)} />
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => openPalette('model')}>
                  <KeyRoundIcon className="size-3.5" />
                  Switch to another {login ? 'login' : 'key'}…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {shown ? (
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                <GroupHeading provider={shown} models={models} />
              </DropdownMenuLabel>
            ) : (
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Nothing connected: add a key first
              </DropdownMenuLabel>
            )}
            {models.map((model) => {
              const selected = sameModel(model, current)
              return (
                <DropdownMenuItem
                  key={model.modelId}
                  ref={selected ? inUse : undefined}
                  onSelect={() => void setModel(model)}
                  className={cn(selected && IN_USE_ROW)}
                >
                  <ModelRow
                    model={model}
                    selected={selected}
                    note={fit(model)}
                    unlisted={model === unlisted}
                    tier={!shared.billing}
                    tools={!shared.tools}
                    star
                  />
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => runCommand('side-by-side')}>
              <ColumnsIcon className="size-3.5" />
              Side by side with…
            </DropdownMenuItem>
            {missing.length > 0 && (
              <DropdownMenuItem onSelect={() => runCommand('open-settings')}>
                <KeyRoundIcon className="size-3.5" />
                <span className="truncate">Add {missing.map((p) => p.name).join(', ')}</span>
              </DropdownMenuItem>
            )}
          </div>
        </div>
        {thinks && currentInfo && (
          <ThinkingLevels
            model={currentInfo}
            elsewhere={shown?.id !== provider?.id}
            keyed={keyed}
            tabs={tabs.length > 1}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The second model answering each message too, side by side (6.9), until × turns it off. Only
 * there when one is picked (the model menu's Side by side with…, or ⌘K).
 */
export function AlongsidePicker() {
  const alongside = useStore((s) => s.alongside[s.currentChatId ?? ''] ?? null)
  const setAlongside = useStore((s) => s.setAlongside)
  const models = useStore((s) => s.models)
  if (!alongside) return null
  return (
    <div className="flex min-w-0 shrink items-center text-sm text-muted-foreground">
      <span className="text-muted-foreground/50">+</span>
      <button
        type="button"
        title="Each message also goes to this model, side by side. Click to pick another."
        onClick={() => runCommand('side-by-side')}
        className={cn(TOOLBAR_CHIP, 'block max-w-32 truncate leading-7')}
      >
        {modelName(models, alongside)}
      </button>
      <button
        type="button"
        aria-label="Stop answering side by side"
        title="Stop answering side by side"
        onClick={() => setAlongside(null)}
        className={cn(TOOLBAR_ICON, 'size-control-xs')}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}
