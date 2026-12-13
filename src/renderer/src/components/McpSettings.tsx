import { useEffect, useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import {
  joinArgs,
  parseServersJson,
  splitArgs,
  type McpServerConfig,
  type McpServerInfo,
  type McpServerInput,
} from '@shared/mcp'
import type { Settings } from '@shared/settings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ConfirmButton, Row, Section } from './SettingsParts'

/**
 * Settings → MCP servers (9.6): the servers you've added, how each is doing and its tools, and a
 * form to add one (or paste Claude Code's JSON). Opening it starts the servers that are on, to
 * list their tools. See docs/concepts/mcp.md.
 */
export function McpSettings({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const [servers, setServers] = useState<McpServerInfo[] | null>(null)
  const [editing, setEditing] = useState<McpServerConfig | 'new' | null>(null)

  useEffect(() => {
    let current = true
    const load = (start: boolean): void => reportErrors(api.mcp.list(start).then((list) => current && setServers(list)))
    load(true)
    const stop = api.onEvent((event) => {
      if (event.type === 'mcp-changed') load(false)
    })
    return () => {
      current = false
      stop()
    }
  }, [])

  const always = settings.alwaysAllowedTools
  const setAlways = (name: string, on: boolean): void =>
    update({ alwaysAllowedTools: on ? [...always, name] : always.filter((tool) => tool !== name) })

  return (
    <Section title="MCP servers">
      <Row
        label="MCP servers"
        hint="Programs on this Mac that give the model more tools, started when a chat first needs them. Each tool asks before it runs"
      >
        {editing === null && (
          <Button size="sm" variant="outline" onClick={() => setEditing('new')}>
            Add server
          </Button>
        )}
      </Row>
      {settings.localOnly && (
        <Row label="Local only is on" hint="MCP servers' tools are left out: a server can reach the internet itself" />
      )}
      {editing === 'new' && <ServerForm onDone={() => setEditing(null)} />}
      {(servers ?? []).map((server) =>
        editing !== 'new' && editing?.id === server.config.id ? (
          <ServerForm key={server.config.id} server={server.config} onDone={() => setEditing(null)} />
        ) : (
          <ServerRow
            key={server.config.id}
            server={server}
            onEdit={() => setEditing(server.config)}
            always={always}
            setAlways={setAlways}
          />
        ),
      )}
    </Section>
  )
}

const STATE: Record<McpServerInfo['state'], string> = {
  running: 'Running',
  starting: 'Starting…',
  stopped: 'Starts when a chat needs it',
  error: 'Couldn’t run',
}

function ServerRow({
  server,
  onEdit,
  always,
  setAlways,
}: {
  server: McpServerInfo
  onEdit: () => void
  always: string[]
  setAlways: (name: string, on: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const { config, state, tools } = server
  const summary = !config.enabled
    ? 'Off'
    : state === 'running'
      ? `Running · ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'} · about ${server.tokens.toLocaleString('en-US')} tokens a request`
      : STATE[state]
  return (
    <div data-mcp-server={config.id} className="flex flex-col gap-2 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 text-left"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          disabled={tools.length === 0}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground',
              open && 'rotate-90',
              tools.length === 0 && 'opacity-0',
            )}
          />
          <span
            aria-hidden
            className={cn(
              'size-2 shrink-0 rounded-full',
              !config.enabled || state === 'stopped'
                ? 'bg-muted-foreground/40'
                : state === 'running'
                  ? 'bg-teal'
                  : state === 'starting'
                    ? 'bg-amber-500'
                    : 'bg-destructive',
            )}
          />
          <span className="truncate">{config.name}</span>
        </button>
        <Switch
          aria-label={`${config.name} on`}
          checked={config.enabled}
          onCheckedChange={(on) => reportErrors(api.mcp.setEnabled(config.id, on))}
        />
      </div>
      <div className="flex flex-col gap-0.5 pl-8 text-xs text-muted-foreground">
        <span>{summary}</span>
        <span className="truncate font-mono" title={[config.command, ...config.args].join(' ')}>
          {[config.command, ...config.args].join(' ')}
        </span>
      </div>
      <div className="-my-1 flex flex-wrap items-center gap-1 pl-6">
        {config.enabled && state !== 'stopped' && (
          <Button size="sm" variant="ghost" className="h-7" onClick={() => reportErrors(api.mcp.restart(config.id))}>
            Restart
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-7" onClick={onEdit}>
          Edit
        </Button>
        <ConfirmButton label="Remove" confirm="Remove it?" onConfirm={() => reportErrors(api.mcp.remove(config.id))} />
      </div>
      {config.enabled && server.error && (
        <pre className="selectable max-h-32 overflow-auto rounded-md bg-destructive/5 px-2 py-1.5 text-xs whitespace-pre-wrap text-destructive">
          {server.error}
        </pre>
      )}
      {open && (
        <div className="flex flex-col divide-y rounded-md border">
          <div className="flex justify-between px-2.5 py-1 text-[11px] text-muted-foreground">
            <span>Its tools ask before they run</span>
            <span>Always allow</span>
          </div>
          {tools.map((tool) => (
            <div key={tool.name} className="flex items-center justify-between gap-3 px-2.5 py-1.5 text-xs">
              <div className="min-w-0">
                <div>
                  {tool.title} <span className="font-mono text-muted-foreground">{tool.name}</span>
                </div>
                {tool.description && <div className="line-clamp-2 text-muted-foreground">{tool.description}</div>}
              </div>
              <Switch
                aria-label={`Always allow ${tool.name}`}
                title="On: runs in every chat without asking"
                checked={always.includes(tool.name)}
                onCheckedChange={(on) => setAlways(tool.name, on)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Hidden secret values, shown as this in the form; sent back as is, it keeps the saved value. */
const KEPT = '••••••'

/** A server's environment as the form's lines: `KEY=value`, with saved secrets hidden. */
const envLines = (server?: McpServerConfig): string =>
  server
    ? [
        ...Object.entries(server.env).map(([key, value]) => `${key}=${value}`),
        ...server.secretEnv.map((key) => `${key}=${KEPT}`),
      ].join('\n')
    : ''

/** The form's lines back as variables: a hidden one is null, to keep what's saved. */
function parseEnv(text: string): Record<string, string | null> {
  const env: Record<string, string | null> = {}
  for (const line of text.split('\n')) {
    const at = line.indexOf('=')
    if (!line.trim()) continue
    if (at <= 0) throw new Error(`“${line.trim()}” needs to be NAME=value.`)
    const value = line.slice(at + 1)
    env[line.slice(0, at).trim()] = value === KEPT ? null : value
  }
  return env
}

/** Adds a server, or changes one: its fields, or for a new one, JSON pasted from Claude Code. */
function ServerForm({ server, onDone }: { server?: McpServerConfig; onDone: () => void }) {
  const [pasting, setPasting] = useState(false)
  const [name, setName] = useState(server?.name ?? '')
  const [command, setCommand] = useState(server?.command ?? '')
  const [args, setArgs] = useState(server ? joinArgs(server.args) : '')
  const [cwd, setCwd] = useState(server?.cwd ?? '')
  const [env, setEnv] = useState(envLines(server))
  const [json, setJson] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    setError(null)
    setSaving(true)
    try {
      if (pasting) {
        for (const parsed of parseServersJson(json)) {
          await api.mcp.save({ ...parsed, enabled: true })
        }
      } else {
        const input: McpServerInput = {
          ...(server && { id: server.id }),
          name,
          command,
          args: splitArgs(args),
          env: parseEnv(env),
          cwd: cwd.trim() || null,
          enabled: server?.enabled ?? true,
        }
        await api.mcp.save(input)
      }
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-2 bg-muted/30 px-3.5 py-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {!server && (
        <div className="flex gap-3 text-xs">
          <button
            type="button"
            className={cn(!pasting ? 'font-medium' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => setPasting(false)}
          >
            Fill in
          </button>
          <button
            type="button"
            className={cn(pasting ? 'font-medium' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => setPasting(true)}
          >
            Paste JSON
          </button>
        </div>
      )}
      {pasting ? (
        <>
          <Textarea
            autoFocus
            aria-label="Servers as JSON"
            value={json}
            onChange={(e) => setJson(e.target.value)}
            placeholder={
              '{\n  "mcpServers": {\n    "github": { "command": "npx", "args": ["-y", "…"], "env": { … } }\n  }\n}'
            }
            className="min-h-32 font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            As in Claude Code’s .mcp.json or Claude Desktop’s config. Values that look like keys or tokens are kept in
            the Keychain.
          </p>
        </>
      ) : (
        <>
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="GitHub" />
          </Field>
          <Field label="Command">
            <Input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npx, uvx, or a full path"
              className="font-mono text-xs"
            />
          </Field>
          <Field label="Arguments">
            <Input
              value={args}
              onChange={(e) => setArgs(e.target.value)}
              placeholder="-y @modelcontextprotocol/server-github"
              className="font-mono text-xs"
            />
          </Field>
          <Field label="Environment" hint="NAME=value, one a line. Keys and tokens are kept in the Keychain">
            <Textarea
              value={env}
              onChange={(e) => setEnv(e.target.value)}
              placeholder="GITHUB_TOKEN=…"
              className="min-h-14 font-mono text-xs"
            />
          </Field>
          <Field label="Folder" hint="Where it starts. Your home folder if empty">
            <Input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="~" className="font-mono text-xs" />
          </Field>
        </>
      )}
      {error && <p className="text-xs whitespace-pre-wrap text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {server ? 'Save' : 'Add'}
        </Button>
      </div>
    </form>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium">
        {label}
        {hint && <span className="font-normal text-muted-foreground"> · {hint}</span>}
      </span>
      {children}
    </label>
  )
}
