import { describe, expect, it } from 'vitest'
import { isSecretEnv, joinArgs, mcpToolName, parseServersJson, serverIdOf, splitArgs } from './mcp'

describe('MCP servers in Settings (9.6)', () => {
  it('reads Claude Code’s mcpServers JSON, the inner object, or one server', () => {
    const block = `{ "mcpServers": { "github": { "command": "npx", "args": ["-y", "server-github"], "env": { "GITHUB_TOKEN": "ghp_x" } } } }`
    expect(parseServersJson(block)).toEqual([
      { name: 'github', command: 'npx', args: ['-y', 'server-github'], env: { GITHUB_TOKEN: 'ghp_x' }, cwd: null },
    ])
    expect(parseServersJson(`{ "fs": { "command": "uvx", "args": ["mcp-fs"] } }`)[0]).toMatchObject({ name: 'fs' })
    expect(parseServersJson(`{ "command": "node", "args": ["s.js"] }`)[0]).toMatchObject({ name: 'server' })
  })

  it('says why it can’t read one, and that web servers come later', () => {
    expect(() => parseServersJson('nope')).toThrow('isn’t JSON')
    expect(() => parseServersJson('{ "mcpServers": {} }')).toThrow('no servers')
    expect(() => parseServersJson('{ "a": { "args": [] } }')).toThrow('no "command"')
    expect(() => parseServersJson('{ "a": { "type": "http", "url": "https://x" } }')).toThrow('on the web')
  })

  it('names tools for their server, as providers take them, at most 64 characters', () => {
    expect(mcpToolName('github', 'create_issue')).toBe('mcp__github__create_issue')
    expect(mcpToolName('my-notes', 'read.file')).toBe('mcp__my-notes__read_file')
    const long = mcpToolName('server', 'x'.repeat(80))
    expect(long).toHaveLength(64)
    expect(long).not.toBe(mcpToolName('server', `${'x'.repeat(79)}y`))
  })

  it('gives each server a short ID of its own', () => {
    expect(serverIdOf('GitHub tools', [])).toBe('github-tools')
    expect(serverIdOf('GitHub', ['github'])).toBe('github-2')
    expect(serverIdOf('✨', [])).toBe('server')
  })

  it('keeps secret-looking variables out of settings.json', () => {
    expect(isSecretEnv('GITHUB_TOKEN', 'abc')).toBe(true)
    expect(isSecretEnv('OPENAI_API_KEY', 'x')).toBe(true)
    expect(isSecretEnv('SOMETHING', 'sk-abc123')).toBe(true)
    expect(isSecretEnv('LOG_LEVEL', 'debug')).toBe(false)
    expect(isSecretEnv('ROOT', '/Users/liam/notes')).toBe(false)
  })

  it('splits arguments like a shell, and joins them back', () => {
    const args = splitArgs(`-y "@scope/server" "~/My Notes" 'single quoted' plain`)
    expect(args).toEqual(['-y', '@scope/server', '~/My Notes', 'single quoted', 'plain'])
    expect(splitArgs(joinArgs(args))).toEqual(args)
  })
})
