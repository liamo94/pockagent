import { randomUUID } from 'node:crypto'
import { cp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { serverIdOf, type McpServerConfig } from '@shared/mcp'
import { parseCommandFile, type PluginCommand, type PluginInfo, type PluginSource } from '@shared/plugins'
import { readOnlyServer, safeParse, type ShownServer } from '../mcp/claude-code'
import { checkGitUrl, runGit, type Git } from './git'

/**
 * Plugins (9.9), in Claude Code's format: a folder with `.claude-plugin/plugin.json`, and
 * `commands/`, `skills/` and MCP servers (`.mcp.json`, or `mcpServers` in plugin.json) beside it.
 * Yours are added in Settings, from a folder or a git address, into pockagent's own plugins folder;
 * Claude Code's are the ones installed and enabled there, read and never changed. pockagent uses a
 * plugin's commands, skills and MCP servers; its agents, hooks and language servers are Claude
 * Code's. See docs/concepts/skills.md.
 */

/** A plugin as read: what it adds, and its MCP servers ready to run. */
export interface Plugin extends PluginInfo {
  /** Its skills folder, if it has one. */
  skillsDir: string | null
  servers: {
    config: McpServerConfig
    secrets: { env: Record<string, string>; headers: Record<string, string> }
    /** What Settings shows: secret `${VAR}`s unfilled. */
    shown: ShownServer
  }[]
}

/** Where pockagent notes how a plugin it added came (its git address), inside the plugin's folder. */
const NOTE = '.pockagent-plugin.json'
/** Plugins being added: cloned or looked at, before you say yes. */
const INCOMING = '.incoming'

export class PluginLibrary {
  /** Plugins waiting for your yes, by token: where they are, and the git address they came from. */
  private staged = new Map<string, { dir: string; git?: string; copy: boolean }>()

  constructor(
    private readonly deps: {
      /** pockagent's own plugins folder. */
      ownDir: string
      /** Your home folder, read each time, where Claude Code keeps its plugins (`~/.claude`). */
      home: () => string
      /** Whether you turned a plugin off here. */
      off: (id: string) => boolean
      env?: Record<string, string | undefined>
      git?: Git
    },
  ) {}

  /** Every plugin: yours, then Claude Code's. */
  list(): Plugin[] {
    return [...this.own(), ...this.claudeCode()]
  }

  /** The plugins that are on. */
  enabled(): Plugin[] {
    return this.list().filter((p) => p.enabled)
  }

  /** Looks at a folder to add, and what it would add, before you say yes. */
  stageFolder(dir: string): { token: string; plugin: Plugin } {
    const plugin = this.read(dir, 'pockagent', `pockagent:${basename(dir)}`)
    if (!plugin)
      throw new Error(`${basename(dir)} isn’t a plugin: it has no .claude-plugin/plugin.json, commands or skills.`)
    const token = randomUUID()
    this.staged.set(token, { dir, copy: true })
    return { token, plugin }
  }

  /** Clones a git address into a waiting place, and says what it would add, before you say yes. */
  async stageGit(url: string): Promise<{ token: string; plugin: Plugin }> {
    checkGitUrl(url)
    const token = randomUUID()
    const dir = join(this.deps.ownDir, INCOMING, token)
    await mkdir(join(this.deps.ownDir, INCOMING), { recursive: true })
    await (this.deps.git ?? runGit)(['clone', '--depth', '1', '--', url.trim(), dir], this.deps.ownDir)
    const plugin = this.read(dir, 'pockagent', `pockagent:${basename(dir)}`)
    if (!plugin) {
      await rm(dir, { recursive: true, force: true })
      throw new Error('That repository isn’t a plugin: it has no .claude-plugin/plugin.json, commands or skills.')
    }
    this.staged.set(token, { dir, git: url.trim(), copy: false })
    return { token, plugin }
  }

  /** Adds a plugin you looked at: copied (a folder) or moved (a clone) into your plugins. Resolves to its name. */
  async add(token: string): Promise<string> {
    const staged = this.staged.get(token)
    if (!staged) throw new Error('That plugin isn’t waiting to be added any more.')
    const plugin = this.read(staged.dir, 'pockagent', 'staged')!
    const name = plugin.name.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'plugin'
    const to = join(this.deps.ownDir, name)
    if (existsSync(to)) throw new Error(`You have a plugin called ${plugin.name} already.`)
    if (staged.copy) {
      await cp(staged.dir, to, { recursive: true, filter: (path) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(path) })
    } else await rename(staged.dir, to)
    if (staged.git) await writeFile(join(to, NOTE), JSON.stringify({ git: staged.git }))
    this.staged.delete(token)
    return plugin.name
  }

  /** Lets go of a plugin you decided not to add. */
  async cancel(token: string): Promise<void> {
    const staged = this.staged.get(token)
    this.staged.delete(token)
    if (staged && !staged.copy) await rm(staged.dir, { recursive: true, force: true })
  }

  /** Pulls a git plugin's updates. Resolves to what changed, a line a commit, or that nothing did. */
  async update(id: string): Promise<string> {
    const plugin = this.own().find((p) => p.id === id)
    if (!plugin?.git) throw new Error('Only plugins you added from git can be updated here.')
    const git = this.deps.git ?? runGit
    const before = await git(['rev-parse', 'HEAD'], plugin.dir)
    // A shallow clone needs its history deepened as far as the new commits go.
    await git(['pull', '--ff-only'], plugin.dir)
    const after = await git(['rev-parse', 'HEAD'], plugin.dir)
    if (before === after) return 'It’s up to date.'
    const log = await git(['log', '--oneline', `${before}..${after}`], plugin.dir).catch(() => '')
    // Adding it said yes to the programs its servers ran then; one that now runs something else says so.
    const was = new Map(plugin.mcpServers.map((s) => [s.name, s.runs]))
    const now = this.own().find((p) => p.id === id)?.mcpServers ?? []
    const changed = now.filter((s) => was.get(s.name) !== s.runs)
    const servers = changed.length
      ? `\n\nIts MCP servers changed:\n${changed.map((s) => `${s.name}: ${s.runs}`).join('\n')}\nTurn the plugin off in Settings → Plugins if you don’t want them.`
      : ''
    return `${log ? `Updated:\n${log}` : 'Updated.'}${servers}`
  }

  /** Removes one of yours; Claude Code's are removed in Claude Code. */
  async remove(id: string): Promise<void> {
    const plugin = this.own().find((p) => p.id === id)
    if (!plugin) throw new Error('Only plugins you added here can be removed here.')
    await rm(plugin.dir, { recursive: true, force: true })
  }

  private own(): Plugin[] {
    let names: string[]
    try {
      names = readdirSync(this.deps.ownDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => d.name)
    } catch {
      return []
    }
    return names.flatMap((name) => {
      const plugin = this.read(join(this.deps.ownDir, name), 'pockagent', `pockagent:${name}`)
      return plugin ? [plugin] : []
    })
  }

  /** Claude Code's installed plugins, on where Claude Code has them enabled. */
  private claudeCode(): Plugin[] {
    const claude = join(this.deps.home(), '.claude')
    const installed = readJson<{ plugins?: Record<string, { installPath?: string }[]> }>(
      join(claude, 'plugins', 'installed_plugins.json'),
    )
    const enabled =
      readJson<{ enabledPlugins?: Record<string, boolean> }>(join(claude, 'settings.json'))?.enabledPlugins ?? {}
    return Object.entries(installed?.plugins ?? {}).flatMap(([key, entries]) => {
      const path = entries.find((e) => e.installPath && existsSync(e.installPath))?.installPath
      if (!path) return []
      const plugin = this.read(path, 'claude-code', `claude-code:${key}`, key.split('@')[0])
      if (!plugin) return []
      return [{ ...plugin, enabled: enabled[key] === true && plugin.enabled }]
    })
  }

  /** A plugin's folder read: its manifest and parts. Null when it has none of them. */
  private read(dir: string, source: PluginSource, id: string, fallbackName = basename(dir)): Plugin | null {
    const manifest = readJson<{
      name?: string
      version?: string
      description?: string
      mcpServers?: string | Record<string, unknown>
      hooks?: unknown
      agents?: unknown
      lspServers?: unknown
      outputStyles?: unknown
    }>(join(dir, '.claude-plugin', 'plugin.json'))
    const has = (path: string): boolean => existsSync(join(dir, path))
    if (!manifest && !has('commands') && !has('skills')) return null
    const name = manifest?.name?.trim() || fallbackName
    const commands = readCommands(join(dir, 'commands'))
    const skillsDir = has('skills') ? join(dir, 'skills') : null
    const skills = skillsDir ? listDirs(skillsDir).filter((s) => existsSync(join(skillsDir, s, 'SKILL.md'))) : []
    // Its MCP servers: in plugin.json, or a file it names, or .mcp.json beside it.
    const block =
      typeof manifest?.mcpServers === 'object'
        ? manifest.mcpServers
        : (readJson<{ mcpServers?: Record<string, unknown> }>(
            join(dir, typeof manifest?.mcpServers === 'string' ? manifest.mcpServers : '.mcp.json'),
          )?.mcpServers ?? {})
    const env = { ...(this.deps.env ?? process.env), CLAUDE_PLUGIN_ROOT: dir }
    const pluginSlug = serverIdOf(name, [])
    const servers = safeParse(block).map((parsed) =>
      readOnlyServer(parsed, `pl-${pluginSlug}-${serverIdOf(parsed.name, [])}`, dir, env),
    )
    const unused = [
      (has('agents') || manifest?.agents) && 'agents',
      (has('hooks') || manifest?.hooks) && 'hooks',
      (has('.lsp.json') || manifest?.lspServers) && 'language servers',
      (has('output-styles') || manifest?.outputStyles) && 'output styles',
    ].filter((part): part is string => !!part)
    const note = readJson<{ git?: string }>(join(dir, NOTE))
    return {
      id,
      name,
      version: manifest?.version ?? null,
      description: manifest?.description ?? '',
      source,
      dir,
      ...(note?.git && { git: note.git }),
      commands,
      skills,
      mcpServers: servers.map(({ config, shown }) => ({
        name: config.name,
        runs: config.type === 'http' ? (shown.url ?? '') : [shown.command, ...shown.args].join(' '),
        ...(config.type === 'http' && { web: true as const }),
      })),
      unused,
      enabled: !this.deps.off(id),
      skillsDir,
      servers,
    }
  }
}

/** A plugin's commands: each `.md` in its commands folder (and one level of subfolders, as `sub:name`). */
function readCommands(dir: string): PluginCommand[] {
  const commands: PluginCommand[] = []
  const walk = (at: string, prefix: string, depth: number): void => {
    let entries
    try {
      entries = readdirSync(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
      const path = join(at, entry.name)
      if (entry.isDirectory() && depth === 0) walk(path, `${prefix}${entry.name}:`, 1)
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        commands.push(parseCommandFile(`${prefix}${entry.name.slice(0, -3)}`, readFileSync(path, 'utf8')))
      }
    }
  }
  walk(dir, '', 0)
  return commands
}

const listDirs = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
  } catch {
    return []
  }
}

function readJson<T>(path: string): T | null {
  try {
    if (!statSync(path).isFile()) return null
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return null
  }
}
