import { isSecretEnv, serverIdOf, type McpServerConfig, type McpServerInput } from '@shared/mcp'

/**
 * Adding and changing MCP servers (9.6). Settings keeps each server's command, arguments and plain
 * environment; values that look secret (a token, a key) go to the Keychain, and Settings only keeps
 * their names.
 */

export interface SecretStoreFor {
  set(name: string, value: string): Promise<void>
  remove(name: string): Promise<void>
}

/** Where a server's secret variable is kept: `github:GITHUB_TOKEN`. */
export const secretName = (serverId: string, variable: string): string => `${serverId}:${variable}`

/** The servers with `input` added or changed, its secret values stored and any it dropped removed. */
export async function saveServer(
  configs: McpServerConfig[],
  input: McpServerInput,
  secrets: SecretStoreFor,
): Promise<McpServerConfig[]> {
  const name = input.name.trim()
  const command = input.command.trim()
  if (!name) throw new Error('Give the server a name.')
  if (!command) throw new Error('Say which program runs the server, like npx or a full path.')
  const before = input.id ? configs.find((c) => c.id === input.id) : undefined
  if (input.id && !before) throw new Error('That server was removed.')
  const id =
    before?.id ??
    serverIdOf(
      name,
      configs.map((c) => c.id),
    )

  const env: Record<string, string> = {}
  const secretEnv: string[] = []
  for (const [rawKey, value] of Object.entries(input.env)) {
    const key = rawKey.trim()
    if (!key) continue
    // A secret already saved, sent back without its value: keep it as it is.
    if (value === null) {
      if (before?.secretEnv.includes(key)) secretEnv.push(key)
      continue
    }
    if (isSecretEnv(key, value)) {
      await secrets.set(secretName(id, key), value)
      secretEnv.push(key)
    } else env[key] = value
  }
  for (const gone of before?.secretEnv ?? []) {
    if (!secretEnv.includes(gone)) await secrets.remove(secretName(id, gone))
  }

  const config: McpServerConfig = {
    id,
    name,
    command,
    args: input.args,
    env,
    secretEnv,
    cwd: input.cwd?.trim() || null,
    enabled: input.enabled,
  }
  return before ? configs.map((c) => (c.id === id ? config : c)) : [...configs, config]
}

/** The servers without `id`, its secrets removed from the Keychain. */
export async function removeServer(
  configs: McpServerConfig[],
  id: string,
  secrets: SecretStoreFor,
): Promise<McpServerConfig[]> {
  const gone = configs.find((c) => c.id === id)
  for (const variable of gone?.secretEnv ?? []) await secrets.remove(secretName(id, variable))
  return configs.filter((c) => c.id !== id)
}
