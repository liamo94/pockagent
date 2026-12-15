import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { PluginInfo } from '@shared/plugins'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { FieldError } from './ErrorBox'
import { ConfirmButton, Row, Section } from './SettingsParts'

/** An IPC error's own sentence, without Electron's prefix. */
const said = (error: unknown): string =>
  (error as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Settings → Plugins (9.9): plugins in Claude Code's format, yours (from a folder or git) and
 * Claude Code's enabled ones. Adding one shows what it brings first, and your yes covers it: its
 * commands join /, its skills join Skills, its MCP servers join MCP servers.
 */
export function PluginSettings() {
  const [plugins, setPlugins] = useState<PluginInfo[] | null>(null)
  const [gitUrl, setGitUrl] = useState('')
  const [askingGit, setAskingGit] = useState(false)
  const [looking, setLooking] = useState(false)
  const [preview, setPreview] = useState<{ token: string; plugin: PluginInfo } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    const load = (): void => reportErrors(api.plugins.list().then((list) => current && setPlugins(list)))
    load()
    const stop = api.onEvent((event) => {
      if (event.type === 'plugins-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [])

  const look = (url?: string): void => {
    setError(null)
    setLooking(true)
    api.plugins
      .preview(url)
      .then((found) => found && setPreview(found))
      .catch((e: unknown) => setError(said(e)))
      .finally(() => setLooking(false))
  }
  const add = (): void => {
    if (!preview) return
    api.plugins
      .add(preview.token)
      .then((name) => {
        toast(`Added the ${name} plugin.`)
        setPreview(null)
        setAskingGit(false)
        setGitUrl('')
      })
      .catch((e: unknown) => setError(said(e)))
  }
  const cancel = (): void => {
    if (preview) reportErrors(api.plugins.cancel(preview.token))
    setPreview(null)
  }

  return (
    <Section title="Plugins">
      <Row
        label="Plugins"
        hint="Bundles of commands, skills and MCP servers, in Claude Code’s format. Claude Code’s enabled plugins show here too"
      >
        {!preview && (
          <div className="flex gap-1.5">
            <Button size="md" variant="outline" disabled={looking} onClick={() => look()}>
              From a folder…
            </Button>
            <Button size="md" variant="outline" disabled={looking} onClick={() => setAskingGit(!askingGit)}>
              From git…
            </Button>
          </div>
        )}
      </Row>
      {askingGit && !preview && (
        <form
          className="flex gap-1.5 px-3.5 py-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            look(gitUrl)
          }}
        >
          <Input
            autoFocus
            aria-label="Plugin’s git address"
            value={gitUrl}
            onChange={(e) => setGitUrl(e.target.value)}
            placeholder="https://github.com/owner/plugin"
            className="h-control-md font-mono text-xs"
          />
          <Button type="submit" size="md" disabled={looking || !gitUrl.trim()}>
            {looking ? 'Cloning…' : 'Look'}
          </Button>
        </form>
      )}
      {error && <FieldError className="px-3.5 py-2">{error}</FieldError>}
      {preview && <Preview plugin={preview.plugin} onAdd={add} onCancel={cancel} />}
      {(plugins ?? []).map((plugin) => (
        <PluginRow key={plugin.id} plugin={plugin} />
      ))}
    </Section>
  )
}

/** What a plugin adds, in a line. */
function adds(plugin: PluginInfo): string {
  const parts = [
    plugin.commands.length > 0 && `${plugin.commands.length} ${plugin.commands.length === 1 ? 'command' : 'commands'}`,
    plugin.skills.length > 0 && `${plugin.skills.length} ${plugin.skills.length === 1 ? 'skill' : 'skills'}`,
    plugin.mcpServers.length > 0 &&
      `${plugin.mcpServers.length} MCP ${plugin.mcpServers.length === 1 ? 'server' : 'servers'}`,
  ].filter(Boolean)
  return parts.length ? `Adds ${parts.join(', ')}` : 'Adds nothing pockagent uses'
}

/** A plugin you're about to add: everything it brings, then your yes. */
function Preview({ plugin, onAdd, onCancel }: { plugin: PluginInfo; onAdd: () => void; onCancel: () => void }) {
  return (
    <div
      role="group"
      aria-label={`Add ${plugin.name}?`}
      className="flex flex-col gap-2 bg-muted/30 px-3.5 py-3 text-sm"
    >
      <div>
        <span className="font-medium">{plugin.name}</span>
        {plugin.version && <span className="text-xs text-muted-foreground"> {plugin.version}</span>}
        {plugin.description && <div className="text-xs text-muted-foreground">{plugin.description}</div>}
      </div>
      <ul className="flex flex-col gap-1 text-xs">
        {plugin.commands.length > 0 && <li>Commands in /: {plugin.commands.map((c) => `/${c.name}`).join(', ')}</li>}
        {plugin.skills.length > 0 && <li>Skills: {plugin.skills.join(', ')}</li>}
        {plugin.mcpServers.map((server) => (
          <li key={server.name}>
            MCP server {server.name}, {server.web ? 'on the web, at' : 'which runs a program on this Mac:'}{' '}
            <span className="font-mono break-all text-muted-foreground">{server.runs}</span>
          </li>
        ))}
        {plugin.unused.length > 0 && (
          <li className="text-muted-foreground">Not used here (Claude Code’s): {plugin.unused.join(', ')}</li>
        )}
      </ul>
      <p className="text-xs text-muted-foreground">
        Adding it is your yes to all of this. Its tools still ask before they run.
      </p>
      <div className="flex justify-end gap-2">
        <Button size="md" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="md" onClick={onAdd}>
          Add plugin
        </Button>
      </div>
    </div>
  )
}

function PluginRow({ plugin }: { plugin: PluginInfo }) {
  const [updating, setUpdating] = useState(false)
  const update = (): void => {
    setUpdating(true)
    api.plugins
      .update(plugin.id)
      .then((what) => toast(what))
      .catch((e: unknown) => toast.error(said(e)))
      .finally(() => setUpdating(false))
  }
  return (
    <div data-plugin={plugin.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0">
        <div>
          {plugin.name}
          {plugin.version && <span className="text-xs text-muted-foreground"> {plugin.version}</span>}
          <span className="text-xs text-muted-foreground">
            {' '}
            · {plugin.source === 'claude-code' ? 'Claude Code' : plugin.git ? 'From git' : 'Yours'}
          </span>
        </div>
        {plugin.description && <div className="line-clamp-2 text-xs text-muted-foreground">{plugin.description}</div>}
        <div className="text-2xs text-muted-foreground/80">
          {adds(plugin)}
          {plugin.unused.length > 0 && ` · not used here: ${plugin.unused.join(', ')}`}
        </div>
        <div className="mt-1 flex gap-1">
          {plugin.git && (
            <Button size="sm" variant="ghost" disabled={updating} onClick={update}>
              {updating ? 'Updating…' : 'Update'}
            </Button>
          )}
          {plugin.source === 'pockagent' && (
            <ConfirmButton
              label="Remove"
              confirm="Remove it?"
              onConfirm={() => reportErrors(api.plugins.remove(plugin.id))}
            />
          )}
        </div>
      </div>
      <Switch
        aria-label={`${plugin.name} on`}
        checked={plugin.enabled}
        title={plugin.source === 'claude-code' ? 'On here while Claude Code has it on' : undefined}
        onCheckedChange={(on) => reportErrors(api.plugins.setEnabled(plugin.id, on))}
      />
    </div>
  )
}
