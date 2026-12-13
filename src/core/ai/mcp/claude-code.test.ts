import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ClaudeCodeServers, expand, readOnlyServer } from './claude-code'
import { McpSetup } from './setup'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A home folder with Claude Code's ~/.claude.json, and a project folder with a .mcp.json. */
function setup() {
  const home = mkdtempSync(join(tmpdir(), 'cc-home-'))
  const project = join(home, 'dev', 'app')
  mkdirSync(project, { recursive: true })
  made.push(home)
  const claudeJson = (value: unknown) => writeFileSync(join(home, '.claude.json'), JSON.stringify(value))
  claudeJson({
    numStartups: 12,
    mcpServers: {
      github: {
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: '${GH_TOKEN}', LOG_LEVEL: 'info' },
      },
      linear: { type: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${LINEAR:-none}' } },
      broken: { args: ['no command'] },
    },
    projects: {
      [project]: {
        mcpServers: { notes: { command: 'notes-mcp' } },
        enabledMcpjsonServers: [],
        disabledMcpjsonServers: ['skipped'],
      },
    },
  })
  writeFileSync(
    join(project, '.mcp.json'),
    JSON.stringify({
      mcpServers: { db: { command: 'db-mcp', args: ['${PWD_DB:-local}'] }, skipped: { command: 'x' } },
    }),
  )
  const claudeCode = new ClaudeCodeServers({ home: () => home, env: { GH_TOKEN: 'ghp_abc' } })
  return { home, project, claudeCode, claudeJson }
}

describe('Claude Code’s MCP servers (9.24)', () => {
  it('reads its user servers, filling in ${VAR}, keeping secret values out of the config', () => {
    const { claudeCode } = setup()
    const user = claudeCode.forFolder(null)
    expect(user.map((s) => [s.config.id, s.scope])).toEqual([
      ['cc-github', 'user'],
      ['cc-linear', 'user'],
    ])
    const github = user[0]!.config
    expect(github).toMatchObject({ command: 'npx', env: { LOG_LEVEL: 'info' }, secretEnv: ['GITHUB_TOKEN'] })
    expect(JSON.stringify(github)).not.toContain('ghp_abc')
    expect(claudeCode.secrets('cc-github').env).toEqual({ GITHUB_TOKEN: 'ghp_abc', LOG_LEVEL: 'info' })
    expect(user[1]!.config).toMatchObject({
      type: 'http',
      url: 'https://mcp.linear.app/mcp',
      secretHeaders: ['Authorization'],
    })
    expect(claudeCode.secrets('cc-linear').headers).toEqual({ Authorization: 'Bearer none' })
  })

  it('reads a folder’s own: local ones from ~/.claude.json and its .mcp.json, starting in the folder', () => {
    const { claudeCode, project } = setup()
    const forProject = claudeCode.forFolder(project)
    const own = forProject.filter((s) => s.folder === project)
    expect(own.map((s) => [s.config.name, s.scope, s.claudeCodeSays ?? null])).toEqual([
      ['notes', 'local', null],
      ['db', 'project', null],
      ['skipped', 'project', 'denied'],
    ])
    expect(own[1]!.config).toMatchObject({ args: ['local'], cwd: project })
    // Another folder's aren't there.
    expect(claudeCode.forFolder('/elsewhere').map((s) => s.config.name)).toEqual(['github', 'linear'])
  })

  it('reads its files again once they change', () => {
    const { claudeCode, claudeJson, home } = setup()
    expect(claudeCode.forFolder(null)).toHaveLength(2)
    claudeJson({ mcpServers: { only: { command: 'only-mcp' } } })
    // Make sure the change is seen as one, whatever the clock's resolution.
    utimesSync(join(home, '.claude.json'), new Date(), new Date(Date.now() + 5000))
    expect(claudeCode.forFolder(null).map((s) => s.config.name)).toEqual(['only'])
  })

  it('fills in variables as Claude Code does', () => {
    expect(expand('${A}-${B:-two}-${C}', { A: 'one', C: '' })).toBe('one-two-')
  })

  it('runs with a secret variable in its arguments, but shows it unfilled', () => {
    const parsed = {
      name: 'gh',
      type: 'stdio' as const,
      command: 'gh-mcp',
      args: ['--token', '${GITHUB_TOKEN}', '--dir', '${HOME}'],
      env: {},
      cwd: null,
      url: null,
      headers: {},
    }
    const { config, shown } = readOnlyServer(parsed, 'cc-gh', null, { GITHUB_TOKEN: 'ghp_secret', HOME: '/Users/me' })
    expect(config.args).toEqual(['--token', 'ghp_secret', '--dir', '/Users/me'])
    expect(shown.args).toEqual(['--token', '${GITHUB_TOKEN}', '--dir', '/Users/me'])
  })
})

describe('which servers a chat uses (9.24)', () => {
  function withSettings(claudeCodeMcp = { off: [] as string[], folders: {} as Record<string, 'allowed' | 'denied'> }) {
    const { claudeCode, project, claudeJson, home } = setup()
    const settings = { mcpServers: [], claudeCodeMcp, localOnly: false }
    return { mcpSetup: new McpSetup({ settings: () => settings, claudeCode }), project, settings, claudeJson, home }
  }

  it('uses one server for a name set up in more than one place: the folder’s, as Claude Code does', () => {
    const { mcpSetup, project, claudeJson, home } = withSettings()
    claudeJson({
      mcpServers: { github: { command: 'npx' }, db: { command: 'user-db' } },
      projects: { [project]: { mcpServers: { github: { command: 'local-github' }, db: { command: 'local-db' } } } },
    })
    utimesSync(join(home, '.claude.json'), new Date(), new Date(Date.now() + 5000))
    const used = mcpSetup.usedBy({ folder: project, mcpOff: [] })
    expect(used).toHaveLength(2)
    expect(used.every((id) => /^cc-(github|db)-/.test(id))).toBe(true)
    // Its local db and its .mcp.json's db share an ID; Settings lists it once.
    expect(new Set(mcpSetup.configs().map((c) => c.id)).size).toBe(mcpSetup.configs().length)
  })

  it('gives Claude Code’s user servers to every chat, and a folder’s local ones to its chats', () => {
    const { mcpSetup, project } = withSettings()
    expect(mcpSetup.usedBy({ folder: null, mcpOff: [] })).toEqual(['cc-github', 'cc-linear'])
    const used = mcpSetup.usedBy({ folder: project, mcpOff: ['cc-linear'] })
    expect(used).toEqual(['cc-github', expect.stringMatching(/^cc-notes-/)])
  })

  it('asks once about a folder’s .mcp.json, leaving out what Claude Code was told no to', () => {
    const { mcpSetup, project, settings } = withSettings()
    expect(mcpSetup.folderQuestion({ folder: project })).toEqual({ folder: project, servers: ['db'] })
    expect(mcpSetup.usedBy({ folder: project, mcpOff: [] }).some((id) => id.startsWith('cc-db'))).toBe(false)
    settings.claudeCodeMcp = { off: [], folders: { [project]: 'allowed' } }
    expect(mcpSetup.folderQuestion({ folder: project })).toBeNull()
    const used = mcpSetup.usedBy({ folder: project, mcpOff: [] })
    expect(used.some((id) => id.startsWith('cc-db'))).toBe(true)
    expect(used.some((id) => id.startsWith('cc-skipped'))).toBe(false)
  })

  it('leaves out one you turned off here, and all but web servers on your network in local-only mode', () => {
    const { mcpSetup, settings } = withSettings({ off: ['cc-github'], folders: {} })
    expect(mcpSetup.usedBy({ folder: null, mcpOff: [] })).toEqual(['cc-linear'])
    expect(mcpSetup.configs().find((c) => c.id === 'cc-github')?.enabled).toBe(false)
    settings.localOnly = true
    expect(mcpSetup.usedBy({ folder: null, mcpOff: [] })).toEqual([])
  })
})
