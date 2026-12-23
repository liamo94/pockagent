import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { HARNESS_EDITS, HARNESS_EDITS_NAMES, type HarnessEdits, type Settings } from '@shared/settings'
import { pictureCost, type ImageMaker } from '@shared/made-images'
import type { EventKitKind, MacAccess, ToolInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { MenuButton } from './MenuButton'
import { Row, Section } from './SettingsParts'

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
      <Row label="Edits in a chat’s folder" hint={EDITS_HINTS[settings.harnessEdits]}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <MenuButton>{HARNESS_EDITS_NAMES[settings.harnessEdits]}</MenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={settings.harnessEdits}
              onValueChange={(edits) => update({ harnessEdits: edits as HarnessEdits })}
            >
              {HARNESS_EDITS.map((edits) => (
                <DropdownMenuRadioItem key={edits} value={edits}>
                  {HARNESS_EDITS_NAMES[edits]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
      <ImageModelRow picked={settings.imageModel} localOnly={settings.localOnly} update={update} />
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
            : 'Add an OpenAI, Gemini or xAI key in Settings → Keys, and models can make pictures when you ask'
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
const EDITS_HINTS: Record<HarnessEdits, string> = {
  'claude-code': 'When Claude Code or Codex works there: Claude Code’s own default mode decides, and Codex asks',
  ask: 'When Claude Code or Codex works there, each edit asks first',
  allow: 'When Claude Code or Codex works there, edits go without asking. Commands still ask, and Undo puts files back',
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
