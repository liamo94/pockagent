import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CODEX_EDITS, HARNESS_EDITS, HARNESS_EDITS_NAMES, type HarnessEdits, type Settings } from '@shared/settings'
import { pictureCost, type ImageMaker } from '@shared/made-images'
import { embedderLabel, embeddingCost, type Comparison, type Embedder } from '@shared/embeddings'
import { sameModel } from '@shared/model-ref'
import { HARNESSES } from '@shared/needs-harness'
import { providerKind } from '@shared/accounts'
import type { HandOffCaps } from '@shared/hand-offs'
import type { EventKitKind, MacAccess, ModelRef, ProviderInfo, ToolInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { FieldError } from './ErrorBox'
import { MenuButton } from './MenuButton'
import { Row, Section } from './SettingsParts'
import { PromptModel } from './SavedPrompts'

/**
 * Settings → Tools (9.1): which tools run without asking. A tool that asks first can be allowed
 * everywhere here; "Allow in this chat" on its card allows it for one chat, and those are listed
 * to take back. Nothing is allowed everywhere until you say so.
 */
export function ToolSettings({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const [tools, setTools] = useState<ToolInfo[] | null>(null)
  useEffect(() => reportErrors(api.tools.list().then(setTools)), [])
  const chats = useStore((s) => s.chats).filter((chat) => chat.allowedTools.length > 0 && !chat.deletedAt)
  // An MCP server's tools are listed with their server (McpSettings).
  const asking = (tools ?? []).filter((tool) => tool.needsApproval && !tool.server)
  const always = settings.alwaysAllowedTools
  const setAlways = (name: string, on: boolean): void =>
    update({ alwaysAllowedTools: on ? [...always, name] : always.filter((tool) => tool !== name) })

  return (
    <Section title="Tools">
      <Row label="Tool log" hint="Every tool that ran, what it was given and returned, and who let it run">
        <Button size="md" variant="outline" onClick={() => runCommand('open-tool-log')}>
          Open
        </Button>
      </Row>
      <Row label="Web search" hint="The default for every model, about a cent a search. Models above can differ">
        <Switch checked={settings.webSearch} onCheckedChange={(webSearch) => update({ webSearch })} />
      </Row>
      <Row label="Run pages’ JavaScript" hint="An empty page loads again in a hidden, signed-out browser">
        <Switch checked={settings.pageScripts} onCheckedChange={(pageScripts) => update({ pageScripts })} />
      </Row>
      <ModeRow
        label="Claude Code in a project"
        modes={HARNESS_EDITS}
        picked={settings.harnessEdits}
        hint={CLAUDE_HINTS[settings.harnessEdits]}
        onPick={(harnessEdits) => update({ harnessEdits })}
      />
      <ModeRow
        label="Codex in a project"
        modes={CODEX_EDITS}
        picked={settings.codexEdits}
        hint={CODEX_HINTS[settings.codexEdits]}
        onPick={(codexEdits) => update({ codexEdits })}
      />
      <Row
        label="Ask before another model"
        hint="When a chat starts one on a model you named, as in “review it in a new chat with Codex”"
      >
        <Switch
          checked={settings.askBeforeOtherModel}
          onCheckedChange={(askBeforeOtherModel) => update({ askBeforeOtherModel })}
        />
      </Row>
      <Row
        label="Hand-off model"
        hint="What a chat’s workers run on when the chat doesn’t name a model. The model’s own cheap one keeps them cheap"
      >
        <PromptModel
          value={settings.handOffModel}
          onChange={(handOffModel) => update({ handOffModel })}
          none="The chat’s cheap one"
          only={(providerId) => !HARNESSES.includes(providerKind(providerId))}
        />
      </Row>
      <HandOffCapsRow caps={settings.handOffCaps} update={update} />
      <Row
        label="Tidy worktrees when done"
        hint="Marking a chat done removes its own worktree when nothing is only there, and its branch once merged"
      >
        <Switch checked={settings.tidyWorktrees} onCheckedChange={(tidyWorktrees) => update({ tidyWorktrees })} />
      </Row>
      <ImageModelRow picked={settings.imageModel} localOnly={settings.localOnly} update={update} />
      <EmbeddingRows picked={settings.embeddingModel} localOnly={settings.localOnly} update={update} />
      <MacSwitch kind="events" on={settings.macCalendar} update={update} />
      <MacSwitch kind="reminders" on={settings.macReminders} update={update} />
      {tools && asking.length === 0 && (
        <Row
          label="No tools ask first yet"
          hint="A tool that sends something out or changes something asks before it runs"
        />
      )}
      {asking.map((tool) => {
        // Named for people (12.20); the model's name for it is the row's tooltip, and the tool log's.
        const title = tool.forPeople?.title ?? tool.name
        const about = tool.forPeople?.about ?? tool.description
        // One allowed a piece at a time (a shortcut, 9.10) has a switch for each, never one for all.
        return tool.scopes ? (
          tool.scopes.length === 0 ? (
            <Row key={tool.name} label={title} title={tool.name} hint={`${about}. None to allow yet`} />
          ) : (
            tool.scopes.map((scope) => {
              // As the chat's allowances are kept: "run_shortcut:Morning".
              const allowance = `${tool.name}:${scope}`
              return (
                <Row
                  key={allowance}
                  label={`${title}: ${scope}`}
                  title={tool.name}
                  hint="Asks first. On, it runs in every chat without asking"
                >
                  <Switch
                    aria-label={`Always allow ${title}: ${scope}`}
                    checked={always.includes(allowance)}
                    onCheckedChange={(on) => setAlways(allowance, on)}
                  />
                </Row>
              )
            })
          )
        ) : (
          <Row key={tool.name} label={title} title={tool.name} hint={`${about}. Asks first unless on`}>
            <Switch
              aria-label={`Always allow ${title}`}
              checked={always.includes(tool.name)}
              onCheckedChange={(on) => setAlways(tool.name, on)}
            />
          </Row>
        )
      })}
      {chats.flatMap((chat) =>
        chat.allowedTools.map((tool) => (
          <Row key={`${chat.id}:${tool}`} label={chat.title} hint={`Allowed in this chat: ${tool.replace(':', ' · ')}`}>
            <Button size="md" variant="outline" onClick={() => reportErrors(api.tools.disallowInChat(chat.id, tool))}>
              Remove
            </Button>
          </Row>
        )),
      )}
    </Section>
  )
}

/**
 * Which image model makes pictures (14.6): one for each connected provider that has one, the first
 * of them unless you pick. With none, it says which keys bring one; models get the tool only then.
 */
/** The choices for each cap on workers: at once in a reply, in a reply in all, at once across the app. */
const CAP_CHOICES: Record<
  Exclude<keyof HandOffCaps, 'harness'>,
  { choices: number[]; words: (n: number) => string }
> = {
  atOnce: { choices: [1, 2, 3, 4, 6, 8], words: (n) => `${n} at once` },
  perReply: { choices: [5, 10, 20, 50], words: (n) => `${n} a reply` },
  app: { choices: [2, 4, 8, 12, 16], words: (n) => `${n} in all` },
}

/** Of a reply's workers at once, how many may be Claude Code or Codex. */
const HARNESS_CHOICES = [1, 2, 3, 4]

/**
 * The caps on workers (agreed with Liam, 1 January 2027), in one place: past the first and last,
 * more wait their turn; past the middle, the model is told to do the rest itself. Below them, how
 * many of those at once may be Claude Code or Codex, which wait their turn too.
 */
function HandOffCapsRow({ caps, update }: { caps: HandOffCaps; update: (patch: Partial<Settings>) => void }) {
  const harnessShown = HARNESS_CHOICES.includes(caps.harness)
    ? HARNESS_CHOICES
    : [...HARNESS_CHOICES, caps.harness].sort((a, b) => a - b)
  return (
    <>
      <Row
        label="Workers"
        hint="How many of a chat’s workers run at once, how many one reply may start, and how many run across the app. More wait their turn"
      >
        <div className="flex gap-1">
          {(Object.keys(CAP_CHOICES) as (keyof typeof CAP_CHOICES)[]).map((key) => {
            const { choices, words } = CAP_CHOICES[key]
            const shown = choices.includes(caps[key]) ? choices : [...choices, caps[key]].sort((a, b) => a - b)
            return (
              <DropdownMenu key={key}>
                <DropdownMenuTrigger asChild>
                  <MenuButton>{words(caps[key])}</MenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup
                    value={String(caps[key])}
                    onValueChange={(n) => update({ handOffCaps: { ...caps, [key]: Number(n) } })}
                  >
                    {shown.map((n) => (
                      <DropdownMenuRadioItem key={n} value={String(n)}>
                        {words(n)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          })}
        </div>
      </Row>
      <Row
        label="Claude Code or Codex workers"
        hint="How many of a reply’s workers at once may run on Claude Code or Codex. Each is a program of its own, working in a copy of the folder. More wait their turn"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <MenuButton>{caps.harness} at once</MenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={String(caps.harness)}
              onValueChange={(n) => update({ handOffCaps: { ...caps, harness: Number(n) } })}
            >
              {harnessShown.map((n) => (
                <DropdownMenuRadioItem key={n} value={String(n)}>
                  {n} at once
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
    </>
  )
}

function ImageModelRow({
  picked,
  localOnly,
  update,
}: {
  picked: string | null
  /** Local only (Settings → Privacy): no image model runs here, whatever keys you have. */
  localOnly: boolean
  update: (patch: Partial<Settings>) => void
}) {
  const [makers, setMakers] = useState<ImageMaker[] | null>(null)
  // Again when a key is added or removed.
  const providers = useStore((s) => s.providers)
  useEffect(() => reportErrors(api.images.makers().then(setMakers)), [providers, localOnly])
  if (!makers) return null
  if (makers.length === 0) {
    return (
      <Row
        label="Make images"
        hint={
          localOnly
            ? 'Off while Local only is on: every image model is on the web'
            : 'Add an OpenAI, Gemini or SpaceXSI key in Settings → Keys, and models can make pictures when you ask'
        }
      />
    )
  }
  const current = makers.find((m) => m.providerId === picked) ?? makers[0]!
  const label = (maker: ImageMaker): string => `${maker.name} · ${maker.provider}`
  const cost = pictureCost(current.price)
  const hint = `${cost[0]!.toUpperCase()}${cost.slice(1)}, only when you ask for one. Models above can differ`
  return (
    <Row label="Make images" hint={hint}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MenuButton>{label(current)}</MenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={current.providerId}
            onValueChange={(providerId) => update({ imageModel: providerId })}
          >
            {makers.map((maker) => (
              <DropdownMenuRadioItem key={maker.providerId} value={maker.providerId}>
                {label(maker)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Row>
  )
}

/** A model's key in the menu: its provider, then its ID, which may have slashes of its own. */
const refKey = (ref: ModelRef): string => `${ref.providerId}/${ref.modelId}`
const AUTOMATIC = 'automatic'

/**
 * Which embedding model searches by meaning (14.8), and Try it, which shows what it does: how
 * alike two texts are to it. Automatic is the first there is, the Mac's first.
 */
function EmbeddingRows({
  picked,
  localOnly,
  update,
}: {
  picked: ModelRef | null
  /** Local only (Settings → Privacy): only the Mac's are listed. */
  localOnly: boolean
  update: (patch: Partial<Settings>) => void
}) {
  const [embedders, setEmbedders] = useState<Embedder[] | null>(null)
  // Again when a key is added or removed, or a local app connected.
  const providers = useStore((s) => s.providers)
  useEffect(() => reportErrors(api.embeddings.models().then(setEmbedders)), [providers, localOnly])
  if (!embedders) return null
  if (embedders.length === 0 && !picked) {
    return (
      <Row
        label="Search by meaning"
        hint={
          localOnly
            ? 'Pull an embedding model in Ollama or LM Studio (nomic-embed-text, say): Local only keeps it on this Mac'
            : 'Add an OpenAI or Gemini key in Settings → Keys, or pull an embedding model in Ollama or LM Studio'
        }
      />
    )
  }
  const found = picked ? embedders.find((e) => sameModel(e.ref, picked)) : embedders[0]
  const button = !picked ? 'Automatic' : found ? embedderLabel(found) : picked.modelId
  const hint = found
    ? `Finds passages by what they mean, not only their words: ${embeddingCost(found)}`
    : missingHint(providers.find((p) => p.id === picked?.providerId))
  return (
    <>
      <Row label="Search by meaning" hint={hint}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <MenuButton>{button}</MenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={picked ? refKey(picked) : AUTOMATIC}
              onValueChange={(value) => {
                const embedder = embedders.find((e) => refKey(e.ref) === value)
                update({ embeddingModel: embedder ? embedder.ref : null })
              }}
            >
              <DropdownMenuRadioItem value={AUTOMATIC}>
                Automatic{embedders[0] ? ` (${embedders[0].name})` : ''}
              </DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {embedders.map((embedder) => (
                <DropdownMenuRadioItem key={refKey(embedder.ref)} value={refKey(embedder.ref)}>
                  {embedderLabel(embedder)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
      {found && <TryEmbeddings />}
    </>
  )
}

/** Why a picked embedding model isn't there: its app isn't running, or its key or login is gone. */
function missingHint(provider: ProviderInfo | undefined): string {
  if (!provider) return 'Its provider is gone: pick another'
  if (provider.auth === 'local')
    return `${provider.name} isn’t running or doesn’t have it now: open it, or pick another`
  if (provider.connected) return `${provider.name} doesn’t offer it now: pick another`
  return `${provider.name} isn’t connected: add it again in Settings → Keys, or pick another`
}

/**
 * Two texts and how alike the embedding model finds them (14.8): the cosine of their vectors, 1 for
 * the same meaning. For seeing what embeddings do; a provider's two tiny calls are priced as any.
 */
function TryEmbeddings() {
  const [open, setOpen] = useState(false)
  const [a, setA] = useState('Quarterly revenue rose 12 percent')
  const [b, setB] = useState('How much income did we make?')
  const [result, setResult] = useState<Comparison | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const compare = (): void => {
    if (!a.trim() || !b.trim() || busy) return
    setBusy(true)
    setError(null)
    api.embeddings
      .compare(a, b)
      .then(setResult, (e: Error) => {
        setResult(null)
        setError(e.message)
      })
      .finally(() => setBusy(false))
  }
  if (!open) {
    return (
      <Row label="Try it" hint="How alike two texts are to the model, from 1 for the same meaning">
        <Button size="md" variant="outline" onClick={() => setOpen(true)}>
          Compare…
        </Button>
      </Row>
    )
  }
  return (
    <Row label="Try it" hint="How alike two texts are to the model, from 1 for the same meaning" below>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          compare()
        }}
      >
        <Input aria-label="First text" value={a} onChange={(e) => setA(e.target.value)} autoFocus />
        <Input aria-label="Second text" value={b} onChange={(e) => setB(e.target.value)} />
        <div className="flex items-center gap-3">
          <Button size="md" type="submit" disabled={busy || !a.trim() || !b.trim()}>
            Compare
          </Button>
          {/* There from the start, so VoiceOver reads each result as it comes (Review). */}
          <span role="status" className="text-sm">
            {result && (
              <>
                <span className="font-medium tabular-nums">{result.similarity.toFixed(2)}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {result.model}, {result.dimensions} numbers a text. What counts as close depends on the model
                </span>
              </>
            )}
          </span>
        </div>
        {error && <FieldError>{error}</FieldError>}
      </form>
    </Row>
  )
}

const MAC = {
  events: {
    label: 'Calendar',
    privacy: 'Calendars',
    hint: 'Models read your calendar without asking, and add events after asking. Turning it on asks macOS',
  },
  reminders: {
    label: 'Reminders',
    privacy: 'Reminders',
    hint: 'Models read your reminders without asking, and add reminders after asking. Turning it on asks macOS',
  },
} as const

/** What each choice of Edits does, under its row. */
/**
 * The mode a chat on Default works in while Claude Code or Codex works in its folder (Liam's list),
 * one row each: what the mode chip's Default follows. A chat picks its own there.
 */
function ModeRow<T extends HarnessEdits>({
  label,
  modes,
  picked,
  hint,
  onPick,
}: {
  label: string
  modes: readonly T[]
  picked: T
  hint: string
  onPick: (mode: T) => void
}) {
  return (
    <Row label={label} hint={`For chats on Default. ${hint}`}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <MenuButton>{HARNESS_EDITS_NAMES[picked]}</MenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={picked} onValueChange={(mode) => onPick(mode as T)}>
            {modes.map((mode) => (
              <DropdownMenuRadioItem key={mode} value={mode}>
                {HARNESS_EDITS_NAMES[mode]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Row>
  )
}

const UNDO = 'Undo puts files back'
const CLAUDE_HINTS: Record<HarnessEdits, string> = {
  'claude-code': 'Claude Code’s own default mode decides: Edits where it lets edits go, else Ask',
  ask: 'Each edit and command asks first',
  allow: `Edits in the project go without asking. Commands still ask, and ${UNDO}`,
  full: `Nothing asks, even after it reads a page, except your ask rules and its safety checks. ${UNDO}. Chats with no project read pages without asking`,
}
const CODEX_HINTS: Record<(typeof CODEX_EDITS)[number], string> = {
  ask: CLAUDE_HINTS.ask,
  allow: CLAUDE_HINTS.allow,
  full: `Nothing asks, and it runs outside its sandbox, so commands reach the network. ${UNDO}`,
}

/**
 * Calendar or Reminders (9.10): off until you turn it on, which is when macOS asks (in the helper's
 * name, "pockagent"). Only then do models get its tools. Turning it off leaves macOS's answer as it is.
 */
function MacSwitch({
  kind,
  on,
  update,
}: {
  kind: EventKitKind
  on: boolean
  update: (patch: Partial<Settings>) => void
}) {
  const [access, setAccess] = useState<MacAccess | null>(null)
  const [asking, setAsking] = useState(false)
  useEffect(() => reportErrors(api.tools.macAccess().then((all) => setAccess(all[kind]))), [kind])
  const { label, privacy, hint } = MAC[kind]
  const blocked = `macOS doesn’t allow it: System Settings → Privacy & Security → ${privacy}`
  const setOn = (next: boolean): void => {
    if (!next) return update(kind === 'events' ? { macCalendar: false } : { macReminders: false })
    setAsking(true)
    reportErrors(
      api.tools
        .allowMac(kind)
        .then((now) => {
          setAccess(now)
          if (now !== 'allowed') toast.error(`${label} stays off. ${blocked}, then turn it on here.`)
        })
        .finally(() => setAsking(false)),
    )
  }
  return (
    <Row label={label} hint={on && access && access !== 'allowed' ? blocked : hint}>
      <Switch aria-label={label} checked={on} disabled={asking || access === null} onCheckedChange={setOn} />
    </Row>
  )
}
