import { isSecretEnv, isSecretHeader, serverIdOf, type McpServerConfig, type McpServerInput } from '@shared/mcp'

/**
 * Adding and changing MCP servers (9.6, 9.7). Settings keeps each server's command, arguments and
 * plain environment, or its address and plain headers; values that look secret (a token, a key,
 * an `Authorization` header) go to the Keychain, and Settings only keeps their names. A web
 * server's OAuth sign-in is kept there too (oauth.ts).
 */

export interface SecretStoreFor {
  set(name: string, value: string): Promise<void>
  remove(name: string): Promise<void>
}

/** Where a server's secret variable is kept: `github:GITHUB_TOKEN`. */
export const secretName = (serverId: string, variable: string): string => `${serverId}:${variable}`

/** Where a web server's secret header is kept: `linear:header:Authorization`. */
export const secretHeaderName = (serverId: string, header: string): string => `${serverId}:header:${header}`

/** Where a web server's OAuth sign-in is kept (9.7). */
export const oauthName = (serverId: string): string => `${serverId}:oauth`

/**
 * Splits `values` into the plain ones and the secret ones, storing the secret ones under `name`.
 * A value sent as null is a secret already saved, kept as it is; a secret no longer there is removed.
 */
async function splitSecrets(
  values: Record<string, string | null>,
  saved: string[],
  isSecret: (key: string, value: string) => boolean,
  name: (key: string) => string,
  secrets: SecretStoreFor,
): Promise<{ plain: Record<string, string>; secret: string[] }> {
  const plain: Record<string, string> = {}
  const secret: string[] = []
  for (const [rawKey, value] of Object.entries(values)) {
    const key = rawKey.trim()
    if (!key) continue
    if (value === null) {
      if (saved.includes(key)) secret.push(key)
      continue
    }
    if (isSecret(key, value)) {
      await secrets.set(name(key), value)
      secret.push(key)
    } else plain[key] = value
  }
  for (const gone of saved) if (!secret.includes(gone)) await secrets.remove(name(gone))
  return { plain, secret }
}

/** The servers with `input` added or changed, its secret values stored and any it dropped removed. */
export async function saveServer(
  configs: McpServerConfig[],
  input: McpServerInput,
  secrets: SecretStoreFor,
): Promise<McpServerConfig[]> {
  const name = input.name.trim()
  const command = input.command.trim()
  const url = input.url?.trim() ?? ''
  if (!name) throw new Error('Give the server a name.')
  if (input.type === 'stdio' && !command) throw new Error('Say which program runs the server, like npx or a full path.')
  if (input.type === 'http' && !/^https?:\/\/\S+$/i.test(url)) {
    throw new Error('Give the server’s address, starting with https://.')
  }
  const before = input.id ? configs.find((c) => c.id === input.id) : undefined
  if (input.id && !before) throw new Error('That server was removed.')
  const id =
    before?.id ??
    serverIdOf(
      name,
      configs.map((c) => c.id),
    )

  const env = await splitSecrets(
    input.type === 'stdio' ? input.env : {},
    before?.secretEnv ?? [],
    isSecretEnv,
    (key) => secretName(id, key),
    secrets,
  )
  const headers = await splitSecrets(
    input.type === 'http' ? input.headers : {},
    before?.secretHeaders ?? [],
    isSecretHeader,
    (key) => secretHeaderName(id, key),
    secrets,
  )
  // A sign-in is for one address: a server moved elsewhere signs in again.
  if (before && (before.type !== input.type || before.url !== url)) await secrets.remove(oauthName(id))

  const config: McpServerConfig = {
    id,
    name,
    type: input.type,
    command: input.type === 'stdio' ? command : '',
    args: input.type === 'stdio' ? input.args : [],
    env: env.plain,
    secretEnv: env.secret,
    cwd: input.type === 'stdio' ? input.cwd?.trim() || null : null,
    url: input.type === 'http' ? url : null,
    headers: headers.plain,
    secretHeaders: headers.secret,
    enabled: input.enabled,
  }
  return before ? configs.map((c) => (c.id === id ? config : c)) : [...configs, config]
}

/** The servers without `id`, its secrets and sign-in removed from the Keychain. */
export async function removeServer(
  configs: McpServerConfig[],
  id: string,
  secrets: SecretStoreFor,
): Promise<McpServerConfig[]> {
  const gone = configs.find((c) => c.id === id)
  for (const variable of gone?.secretEnv ?? []) await secrets.remove(secretName(id, variable))
  for (const header of gone?.secretHeaders ?? []) await secrets.remove(secretHeaderName(id, header))
  await secrets.remove(oauthName(id))
  return configs.filter((c) => c.id !== id)
}
