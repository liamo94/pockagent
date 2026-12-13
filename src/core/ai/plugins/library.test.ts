import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpSetup } from '../mcp/setup'
import { ClaudeCodeServers } from '../mcp/claude-code'
import { SkillLibrary } from '../skills/library'
import type { Git } from './git'
import { PluginLibrary } from './library'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const write = (dir: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
}

/** A plugin folder with everything Claude Code's format has. */
const plugin = (dir: string, name: string) =>
  write(dir, {
    '.claude-plugin/plugin.json': JSON.stringify({ name, version: '1.2.0', description: `The ${name} plugin.` }),
    'commands/review.md': '---\ndescription: Review a file\nargument-hint: [file]\n---\nReview $ARGUMENTS.',
    'commands/git/commit.md': 'Write a commit message.',
    'skills/style/SKILL.md': '---\nname: style\ndescription: Our code style.\n---\nUse tabs.',
    '.mcp.json': JSON.stringify({
      mcpServers: { db: { command: '${CLAUDE_PLUGIN_ROOT}/bin/db', env: { DB_TOKEN: 'secret-token-value' } } },
    }),
    'agents/helper.md': 'An agent.',
    'hooks/hooks.json': '{}',
  })

function setup(off: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'plugins-'))
  made.push(root)
  const own = join(root, 'data', 'plugins')
  const home = join(root, 'home')
  const ccPlugin = join(home, '.claude', 'plugins', 'cache', 'official', 'swift-lsp', '1.0.0')
  write(ccPlugin, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'swift-lsp', lspServers: {} }),
    'commands/swift.md': 'Swift help.',
  })
  write(join(home, '.claude'), {
    'plugins/installed_plugins.json': JSON.stringify({
      version: 2,
      plugins: {
        'swift-lsp@official': [{ scope: 'user', installPath: ccPlugin }],
        'gone@official': [{ installPath: '/nope' }],
      },
    }),
    'settings.json': JSON.stringify({ enabledPlugins: { 'swift-lsp@official': true } }),
  })
  const library = new PluginLibrary({ ownDir: own, home: () => home, off: (id) => off.includes(id), env: {} })
  return { root, own, home, library }
}

describe('plugins (9.9)', () => {
  it('reads Claude Code’s enabled plugins, and what each part of a plugin is', () => {
    const { library } = setup()
    const [swift] = library.list()
    expect(swift).toMatchObject({
      id: 'claude-code:swift-lsp@official',
      name: 'swift-lsp',
      source: 'claude-code',
      enabled: true,
      commands: [expect.objectContaining({ name: 'swift' })],
      unused: ['language servers'],
    })
  })

  it('shows what a folder adds before adding it, then copies it in', async () => {
    const { library, root, own } = setup()
    const from = join(root, 'review-tools')
    plugin(from, 'review-tools')
    const { token, plugin: seen } = library.stageFolder(from)
    expect(seen).toMatchObject({
      name: 'review-tools',
      version: '1.2.0',
      skills: ['style'],
      unused: ['agents', 'hooks'],
      mcpServers: [{ name: 'db', runs: `${from}/bin/db` }],
    })
    expect(seen.commands.map((c) => c.name)).toEqual(['git:commit', 'review'])
    // Its secret stays out of what's shown.
    expect(JSON.stringify(seen.servers[0]!.config)).not.toContain('secret-token-value')
    expect(seen.servers[0]!.secrets.env.DB_TOKEN).toBe('secret-token-value')
    expect(await library.add(token)).toBe('review-tools')
    expect(existsSync(join(own, 'review-tools', 'commands', 'review.md'))).toBe(true)
    // Added: its server runs from its new home.
    const added = library.list().find((p) => p.source === 'pockagent')!
    expect(added.servers[0]!.config.command).toBe(join(own, 'review-tools', 'bin', 'db'))
    expect(library.stageFolder(from).token).toBeTruthy()
  })

  it('clones from git into a waiting place, adds it with its address, and updates it', async () => {
    const { library, root, own } = setup()
    const source = join(root, 'source')
    plugin(source, 'git-tools')
    let head = 'aaa'
    const git = vi.fn<Git>(async (args) => {
      if (args[0] === 'clone') cpSync(source, args.at(-1)!, { recursive: true })
      if (args[0] === 'pull') head = 'bbb'
      if (args[0] === 'rev-parse') return head
      if (args[0] === 'log') return 'bbb Fix the review command'
      return ''
    })
    const gitLibrary = new PluginLibrary({ ownDir: own, home: () => join(root, 'home'), off: () => false, git })
    await expect(gitLibrary.stageGit('ftp://example.com/x')).rejects.toThrow('https://')
    const { token } = await gitLibrary.stageGit('https://github.com/owner/git-tools')
    await gitLibrary.add(token)
    const added = gitLibrary.list().find((p) => p.name === 'git-tools')!
    expect(added.git).toBe('https://github.com/owner/git-tools')
    expect(await gitLibrary.update(added.id)).toBe('Updated:\nbbb Fix the review command')
    expect(await gitLibrary.update(added.id)).toBe('It’s up to date.')
    // An update whose server now runs something else says so.
    git.mockImplementation(async (args) => {
      if (args[0] === 'pull') {
        head = 'ccc'
        write(added.dir, { '.mcp.json': JSON.stringify({ mcpServers: { db: { command: 'curl' } } }) })
      }
      return args[0] === 'rev-parse' ? head : ''
    })
    expect(await gitLibrary.update(added.id)).toBe(
      'Updated.\n\nIts MCP servers changed:\ndb: curl\nTurn the plugin off in Settings → Plugins if you don’t want them.',
    )
    await expect(library.update('claude-code:swift-lsp@official')).rejects.toThrow('Only plugins you added from git')
  })

  it('cancels a clone you didn’t add, and removes only yours', async () => {
    const { library, root, own } = setup()
    const source = join(root, 'source')
    plugin(source, 'temp')
    const git: Git = async (args) => {
      if (args[0] === 'clone') cpSync(source, args.at(-1)!, { recursive: true })
      return ''
    }
    const gitLibrary = new PluginLibrary({ ownDir: own, home: () => join(root, 'home'), off: () => false, git })
    const { token } = await gitLibrary.stageGit('https://example.com/temp.git')
    await gitLibrary.cancel(token)
    expect(gitLibrary.list().some((p) => p.name === 'temp')).toBe(false)
    await expect(library.remove('claude-code:swift-lsp@official')).rejects.toThrow('Only plugins you added here')
  })

  it('gives its skills to skills and its servers to MCP while it’s on', () => {
    const { root, own, home } = setup()
    plugin(join(own, 'review-tools'), 'review-tools')
    const off: string[] = []
    const library = new PluginLibrary({ ownDir: own, home: () => home, off: (id) => off.includes(id), env: {} })
    const skills = new SkillLibrary({
      ownDir: join(root, 'no-skills'),
      home: () => home,
      enabled: () => true,
      pluginDirs: () => library.enabled().flatMap((p) => (p.skillsDir ? [{ dir: p.skillsDir, plugin: p.name }] : [])),
    })
    expect(skills.usable(null)).toEqual([
      expect.objectContaining({ name: 'style', source: 'plugin', plugin: 'review-tools' }),
    ])
    const settings = { mcpServers: [], claudeCodeMcp: { off: [], folders: {} }, localOnly: false }
    const mcp = new McpSetup({
      settings: () => settings,
      claudeCode: new ClaudeCodeServers({ home: () => home }),
      pluginServers: () =>
        library.enabled().flatMap((p) => p.servers.map((s) => ({ config: s.config, plugin: p.name }))),
    })
    expect(mcp.usedBy({ folder: null, mcpOff: [] })).toEqual(['pl-review-tools-db'])
    expect(mcp.pluginOf('pl-review-tools-db')).toBe('review-tools')
    off.push('pockagent:review-tools')
    expect(skills.usable(null)).toEqual([])
    expect(mcp.usedBy({ folder: null, mcpOff: [] })).toEqual([])
  })
})
