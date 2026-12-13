import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  claudeCodeModel,
  findClaude,
  listModels,
  readAccount,
  signIn,
  type ClaudeCodeConnection,
} from '../../harness/claude-code/cli'
import type { CliProvider } from '../definition'

/**
 * Claude Code as a provider: your Claude subscription, through the CLI you've signed in to.
 * The harness folder does the work of running it; this file just plugs it in.
 */
export const claudeCode: CliProvider<ClaudeCodeConnection> = {
  id: 'claude-code',
  name: 'Claude Code',
  auth: 'cli',
  billing: 'plan',
  // It runs with its own tools off (harness/claude-code/), so it takes none of ours.
  clientTools: false,
  // Claude Code runs Anthropic's models, so their context limits are on models.dev's Anthropic list.
  catalogueId: 'anthropic',
  // The CLI has no way to pass a response format through.
  holdsToSchema: false,
  // The CLI takes Anthropic's message blocks, PDFs among them (harness/claude-code/model.ts).
  readsPdf: true,
  about:
    'Chat with your Claude subscription through the Claude Code app on this Mac. In a chat linked to a folder, it can work there with its own tools.',
  async connect(folder, first) {
    // Another login runs the same Claude Code as the first.
    const path = first?.path ?? (await findClaude())
    if (!path) throw new Error('Claude Code isn’t installed. Install it from claude.com/code, sign in, then try again.')
    return { path, ...(await readAccount(path, folder)), ...(folder ? { folder } : {}) }
  },
  check: async (connection) => ({ ...connection, ...(await readAccount(connection.path, connection.folder)) }),
  describe: (connection) =>
    connection.email ? `Signed in as ${connection.email} · ${connection.account}` : `Signed in · ${connection.account}`,
  listModels: (connection) => listModels(connection),
  languageModel: (connection, modelId) => claudeCodeModel(connection, modelId),
  // A second login is a second config folder (8.16b): ~/.claude-work, which Terminal can use too.
  logins: {
    folder: (slug) => join(homedir(), `.claude-${slug}`),
    signIn: (first, folder, onUrl) => signIn(first.path, folder, onUrl),
    signedInAs: (connection) => connection.email,
  },
}
