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
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ErrorBox, FieldError } from './ErrorBox'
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
    <Section
      title="MCP servers"
      about="Programs that give models more tools. Each tool asks before it runs"
      action={
        editing === null && (
          <Button size="md" variant="outline" onClick={() => setEditing('new')}>
            Add server
          </Button>
        )
      }
    >
      {settings.localOnly && (
        <Row
          label="Local only is on"
          hint="Only web servers on your own network are used. The rest are left out: a server can reach the internet itself"
        />
      )}
      {editing === 'new' && <ServerForm onDone={() => setEditing(null)} />}
      {/* None yet: what one is, with an example, as the other sections' empty rows say (12.29). */}
      {servers && servers.length === 0 && editing === null && (
        <Row
          label="No servers yet"
          hint="A server adds tools, like GitHub’s for your repositories or a database’s for its tables. Add server takes its command or web address"
        />
      )}
      {(servers ?? [])
        .filter((server) => !server.claudeCode && !server.plugin)
        .map((server) =>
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
      {(servers ?? []).some((server) => server.claudeCode) && (
        <Row
          label="From Claude Code"
          hint="Read from ~/.claude.json and folders’ .mcp.json, never changed. A folder’s go to chats linked to it. Copy one to edit it here"
        />
      )}
      {(servers ?? [])
        .filter((server) => server.claudeCode)
        .map((server) => (
          <ServerRow key={server.config.id} server={server} always={always} setAlways={setAlways} />
        ))}
      {(servers ?? []).some((server) => server.plugin) && (
        <Row label="From plugins" hint="Each comes with a plugin that’s on (Settings → Plugins), read from it" />
      )}
      {(servers ?? [])
        .filter((server) => server.plugin)
        .map((server) => (
          <ServerRow key={server.config.id} server={server} always={always} setAlways={setAlways} />
        ))}
    </Section>
  )
}

/** Where one of Claude Code's servers comes from, in a few words, with your home folder as `~`. */
const claudeCodeFrom = (from: NonNullable<McpServerInfo['claudeCode']>, home: string): string => {
  if (from.scope === 'user') return 'Claude Code · every chat'
  const folder =
    from.folder && home && from.folder.startsWith(home) ? `~${from.folder.slice(home.length)}` : from.folder
  return `Claude Code · ${from.scope === 'project' ? '.mcp.json in ' : ''}${folder ?? ''}`
}

const STATE: Record<McpServerInfo['state'], string> = {
  running: 'Running',
  starting: 'Starting…',
  stopped: 'Starts when a chat needs it',
  error: 'Couldn’t run',
  'sign-in': 'Needs you to sign in',
}

/** How a server was reached, for its row. */
const TRANSPORT: Record<NonNullable<McpServerInfo['transport']>, string> = {
  stdio: 'on this Mac',
  'streamable-http': 'Streamable HTTP',
  sse: 'older HTTP+SSE',
}

function ServerRow({
  server,
  onEdit,
  always,
  setAlways,
}: {
  server: McpServerInfo
  /** Yours only: Claude Code's can't be edited here. */
  onEdit?: () => void
  always: string[]
  setAlways: (name: string, on: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const { config, state, tools } = server
  const web = config.type === 'http'
  const where = web ? (config.url ?? '') : [config.command, ...config.args].join(' ')
  const from = server.claudeCode
  const home = useStore((s) => s.home)
  const summary = from?.waiting
    ? 'Waiting for your yes for this folder'
    : !config.enabled
      ? 'Off'
      : state === 'running'
        ? [
            `Running · ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'} · about ${server.tokens.toLocaleString('en-US')} tokens a request`,
            web && server.transport ? TRANSPORT[server.transport] : '',
            server.signedIn ? 'signed in' : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : STATE[state]
  const signIn = (): void => {
    setSigningIn(true)
    setSignInError(null)
    api.mcp
      .signIn(config.id)
      .catch((e: Error) => setSignInError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
      .finally(() => setSigningIn(false))
  }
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
                  ? 'bg-success'
                  : state === 'starting' || state === 'sign-in'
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
        {from && (
          <span className="truncate" title={from.folder}>
            {claudeCodeFrom(from, home)}
          </span>
        )}
        {server.plugin && <span className="truncate">Plugin · {server.plugin}</span>}
        <span className="truncate font-mono" title={where}>
          {where}
        </span>
      </div>
      <div className="-my-1 flex flex-wrap items-center gap-1 pl-6">
        {web && config.enabled && !server.signedIn && (state === 'sign-in' || signingIn) && (
          <Button size="sm" disabled={signingIn} onClick={signIn}>
            {signingIn ? 'Finish in your browser…' : 'Sign in'}
          </Button>
        )}
        {web && server.signedIn && (
          <Button size="sm" variant="ghost" onClick={() => reportErrors(api.mcp.signOut(config.id))}>
            Sign out
          </Button>
        )}
        {config.enabled && state !== 'stopped' && (
          <Button size="sm" variant="ghost" onClick={() => reportErrors(api.mcp.restart(config.id))}>
            Restart
          </Button>
        )}
        {from?.waiting && from.folder && (
          <>
            <Button size="sm" onClick={() => reportErrors(api.mcp.answerFolder(from.folder!, true))}>
              Use this folder’s servers
            </Button>
            <Button size="sm" variant="ghost" onClick={() => reportErrors(api.mcp.answerFolder(from.folder!, false))}>
              Not in this folder
            </Button>
          </>
        )}
        {onEdit ? (
          <>
            <Button size="sm" variant="ghost" onClick={onEdit}>
              Edit
            </Button>
            <ConfirmButton
              label="Remove"
              confirm="Remove it?"
              onConfirm={() => reportErrors(api.mcp.remove(config.id))}
            />
          </>
        ) : (
          from && (
            <Button
              size="sm"
              variant="ghost"
              title="Makes your own copy to edit here, and turns Claude Code’s off in pockagent"
              onClick={() => reportErrors(api.mcp.copyFromClaudeCode(config.id))}
            >
              Copy to pockagent
            </Button>
          )
        )}
      </div>
      {signInError && <FieldError className="pl-8">{signInError}</FieldError>}
      {config.enabled && server.error && (
        <ErrorBox className="text-xs">
          <pre className="max-h-32 overflow-auto font-sans whitespace-pre-wrap">{server.error}</pre>
        </ErrorBox>
      )}
      {open && (
        <div className="flex flex-col divide-y rounded-md border">
          <div className="flex justify-between px-2.5 py-1 text-2xs text-muted-foreground">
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

/** Values as the form's lines, `KEY=value` or `Name: value`, with saved secrets hidden. */
const linesOf = (plain: Record<string, string>, secret: string[], between: string): string =>
  [
    ...Object.entries(plain).map(([key, value]) => `${key}${between}${value}`),
    ...secret.map((key) => `${key}${between}${KEPT}`),
  ].join('\n')

/** The form's lines back as values: a hidden one is null, to keep what's saved. */
function parseLines(text: string, between: '=' | ':', example: string): Record<string, string | null> {
  const values: Record<string, string | null> = {}
  for (const line of text.split('\n')) {
    const at = line.indexOf(between)
    if (!line.trim()) continue
    if (at <= 0) throw new Error(`“${line.trim()}” needs to be ${example}.`)
    const value = line.slice(at + 1).trim()
    values[line.slice(0, at).trim()] = value === KEPT ? null : value
  }
  return values
}

/** Adds a server, or changes one: its fields, or for a new one, JSON pasted from Claude Code. */
function ServerForm({ server, onDone }: { server?: McpServerConfig; onDone: () => void }) {
  const [pasting, setPasting] = useState(false)
  const [type, setType] = useState<'stdio' | 'http'>(server?.type ?? 'stdio')
  const [name, setName] = useState(server?.name ?? '')
  const [command, setCommand] = useState(server?.command ?? '')
  const [args, setArgs] = useState(server ? joinArgs(server.args) : '')
  const [cwd, setCwd] = useState(server?.cwd ?? '')
  const [env, setEnv] = useState(server ? linesOf(server.env, server.secretEnv, '=') : '')
  const [url, setUrl] = useState(server?.url ?? '')
  const [headers, setHeaders] = useState(server ? linesOf(server.headers, server.secretHeaders, ': ') : '')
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
          type,
          command,
          args: splitArgs(args),
          env: type === 'stdio' ? parseLines(env, '=', 'NAME=value') : {},
          cwd: cwd.trim() || null,
          url: url.trim() || null,
          headers: type === 'http' ? parseLines(headers, ':', 'Name: value') : {},
          enabled: server?.enabled ?? true,
        }
        await api.mcp.save(input)
      }
      onDone()
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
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
            As in Claude Code’s .mcp.json or Claude Desktop’s config, servers on the web (`"url"`) too. Values that look
            like keys or tokens are kept in the Keychain.
          </p>
        </>
      ) : (
        <>
          <div className="flex gap-3 text-xs" role="radiogroup" aria-label="Where it runs">
            {(['stdio', 'http'] as const).map((kind) => (
              <label key={kind} className="flex cursor-pointer items-center gap-1.5">
                <input type="radio" name="where" checked={type === kind} onChange={() => setType(kind)} />
                {kind === 'stdio' ? 'On this Mac' : 'On the web'}
              </label>
            ))}
          </div>
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="GitHub" />
          </Field>
          {type === 'http' ? (
            <>
              <Field label="Address">
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  className="font-mono text-xs"
                />
              </Field>
              <Field
                label="Headers"
                hint="Name: value, one a line, for a server that takes a key. Kept in the Keychain"
              >
                <Textarea
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                  placeholder="Authorization: Bearer …"
                  className="min-h-14 font-mono text-xs"
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                A server that wants you to sign in asks once it’s added: Sign in opens your browser.
              </p>
            </>
          ) : (
            <>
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
                <Input
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  placeholder="~"
                  className="font-mono text-xs"
                />
              </Field>
            </>
          )}
        </>
      )}
      {error && <FieldError>{error}</FieldError>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="md" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="md" disabled={saving}>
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
