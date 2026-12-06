import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { toast } from 'sonner'
import { COMMANDS, GLOBAL_COMMANDS } from '@shared/commands'
import { EDITOR_IDS, EDITORS, type EditorId } from '@shared/editors'
import { chatNumberPrefix, chatNumberShortcuts, shortcutClash } from '@shared/shortcuts'
import type { Appearance, CliProviderInfo, KeyProviderInfo, Settings, UsageEntry } from '@shared/types'
import { formatCost } from '@shared/usage-display'
import { rangeStart, usageReport } from '@shared/usage-report'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { formatShortcut, formatTokens, modelName, sameModel } from '@/lib/format'
import { useRecording, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { AddKeyForm } from './AddKeyForm'
import { ConnectCliProvider } from './ConnectCliProvider'
import { ModelRow } from './ModelPicker'
import { ShortcutRecorder } from './ShortcutRecorder'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
      <div className="flex flex-col divide-y rounded-xl border bg-card">{children}</div>
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
      <div className="min-w-0">
        <div>{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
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
      <Button size="sm" variant="outline" onClick={() => runCommand('open-usage')}>
        Open usage
      </Button>
    </Row>
  )
}

/** For things that are hard to undo: the first click asks, the second does it. */
function ConfirmButton({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), 3000)
    return () => clearTimeout(timer)
  }, [asking])
  return (
    <Button
      size="sm"
      variant={asking ? 'destructive' : 'ghost'}
      className={cn(!asking && 'text-destructive')}
      onBlur={() => setAsking(false)}
      onClick={() => (asking ? onConfirm() : setAsking(true))}
    >
      {asking ? confirm : label}
    </Button>
  )
}

function SystemPrompt({ value, onSave }: { value: string; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <div className="px-3.5 py-2.5">
      <div className="mb-1.5">Custom instructions</div>
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onSave(draft)}
        placeholder="e.g. Be concise. I write TypeScript and use macOS."
        className="min-h-20 text-sm"
      />
      <p className="mt-1.5 text-xs text-muted-foreground">Sent with every chat.</p>
    </div>
  )
}

export function SettingsView() {
  const settings = useStore((s) => s.settings)
  const providers = useStore((s) => s.providers)
  const defaultModel = useStore((s) => s.defaultModel)
  const setView = useStore((s) => s.setView)
  const adding = useStore((s) => s.addingKey)
  const setAdding = useStore((s) => s.setAddingKey)
  const recording = useRecording()
  if (!settings) return null

  const update = (patch: Partial<Settings>): void => void api.settings.update(patch)
  const setShortcut = (kind: 'shortcuts' | 'windowShortcuts', commandId: string, keys: string): void => {
    const taken = shortcutClash(keys, commandId, settings)
    if (taken) toast.error(`${formatShortcut(keys)} is already the shortcut for ${taken}.`)
    else update({ [kind]: { ...settings[kind], [commandId]: keys } })
  }
  // ⌘1 to ⌘9 are one row: the keys you press for the first set all nine.
  const chatPrefix = chatNumberPrefix(settings.windowShortcuts)
  const setChatNumbers = (keys: string): void => {
    const all = chatNumberShortcuts(keys)
    if (!all) return void toast.error('Press the keys for chat 1, like ⌘1. The other eight follow on.')
    const windowShortcuts = { ...settings.windowShortcuts, ...all }
    for (const [id, chatKeys] of Object.entries(all)) {
      const taken = shortcutClash(chatKeys, id, { ...settings, windowShortcuts })
      if (taken) return void toast.error(`${formatShortcut(chatKeys)} is already the shortcut for ${taken}.`)
    }
    update({ windowShortcuts })
  }
  const withKeys = providers.filter((p) => p.connected)
  const withoutKeys = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key' && !p.connected)
  const cliToConnect = providers.filter((p): p is CliProviderInfo => p.auth === 'cli' && !p.connected)

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-xl flex-col gap-6 p-4">
        <button
          type="button"
          onClick={() => setView('chat')}
          className="flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" /> Back to chat
        </button>

        <Section title="Providers">
          {withKeys.map((p) => (
            <Row key={p.id} label={p.name} hint={`${p.status} · ${p.models.length} models`}>
              <ConfirmButton
                label={p.auth === 'api-key' ? 'Remove' : 'Disconnect'}
                confirm={p.auth === 'api-key' ? 'Remove key?' : 'Disconnect?'}
                onConfirm={() => void api.providers.disconnect(p.id)}
              />
            </Row>
          ))}
          {cliToConnect.map((p) => (
            <div key={p.id} className="px-3.5 py-3">
              <p className="mb-1 font-medium">{p.name}</p>
              <ConnectCliProvider provider={p} />
            </div>
          ))}
          {withoutKeys.length > 0 &&
            (adding || withKeys.length === 0 ? (
              <div className="px-3.5 py-3">
                <AddKeyForm providers={withoutKeys} onAdded={() => setAdding(false)} />
              </div>
            ) : (
              <Row label="Add another key" hint={`Unlocks ${withoutKeys.map((p) => p.name).join(' and ')} models`}>
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                  Add key
                </Button>
              </Row>
            ))}
        </Section>

        <Section title="Chat">
          <Row label="Default model" hint="New chats start with this">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" disabled={withKeys.length === 0}>
                  {modelName(
                    withKeys.flatMap((p) => p.models),
                    defaultModel,
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[50vh] w-80 overflow-y-auto">
                {withKeys.map((p) => (
                  <div key={p.id}>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">{p.name}</DropdownMenuLabel>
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
          {/* Keyed so it resets if the saved prompt changes elsewhere. */}
          <SystemPrompt
            key={settings.systemPrompt}
            value={settings.systemPrompt}
            onSave={(systemPrompt) => update({ systemPrompt })}
          />
        </Section>

        <Section title="Usage">
          <MonthUsage />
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
          {COMMANDS.filter((command) => !('inWindow' in command)).map((command) =>
            command.id === 'go-to-chat-1' && chatPrefix !== null ? (
              <Row key={command.id} label="Go to chat 1–9">
                <ShortcutRecorder
                  value={chatPrefix && `${chatPrefix}1`}
                  to={chatPrefix && `${chatPrefix}9`}
                  inWindow
                  onChange={setChatNumbers}
                />
              </Row>
            ) : command.id.startsWith('go-to-chat-') && chatPrefix !== null ? null : (
              <Row key={command.id} label={command.title}>
                <ShortcutRecorder
                  value={settings.windowShortcuts[command.id] ?? ''}
                  inWindow
                  onChange={(keys) =>
                    // While the nine don't follow on, keys for chat 1 that end in 1 (⌃1) join them up again.
                    command.id === 'go-to-chat-1' && keys.endsWith('+1')
                      ? setChatNumbers(keys)
                      : setShortcut('windowShortcuts', command.id, keys)
                  }
                />
              </Row>
            ),
          )}
        </Section>

        <Section title="Appearance">
          <Row label="Appearance">
            <div className="flex gap-0.5 rounded-lg bg-muted p-0.5">
              {(['system', 'light', 'dark'] as Appearance[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => update({ appearance: a })}
                  className={cn(
                    'rounded-md px-2.5 py-0.5 text-xs capitalize text-muted-foreground',
                    settings.appearance === a && 'bg-card text-foreground shadow-sm',
                  )}
                >
                  {a}
                </button>
              ))}
            </div>
          </Row>
        </Section>

        <Section title="General">
          <Row label="Notifications" hint="When a reply finishes while pockagent is hidden">
            <Switch checked={settings.notifications} onCheckedChange={(notifications) => update({ notifications })} />
          </Row>
          <Row label="Launch at login" hint="Only applies to the installed app">
            <Switch checked={settings.launchAtLogin} onCheckedChange={(launchAtLogin) => update({ launchAtLogin })} />
          </Row>
          <Row label="Editor" hint="Where “Open chat in editor” opens a chat">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline">
                  {EDITORS[settings.editor].name}
                </Button>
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
        </Section>

        <Section title="Developer">
          <Row
            label="Record requests"
            hint="Keeps the last 50 requests to the model in memory, to see what was sent. Forgotten when you quit or turn this off."
          >
            <Switch checked={recording} onCheckedChange={(recordRequests) => update({ recordRequests })} />
          </Row>
        </Section>
      </div>
    </div>
  )
}
