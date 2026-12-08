import {
  claudeCodeModel,
  findClaude,
  listModels,
  readAccount,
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
  // Claude Code runs Anthropic's models, so their context limits are on models.dev's Anthropic list.
  catalogueId: 'anthropic',
  // The CLI has no way to pass a response format through.
  holdsToSchema: false,
  // The CLI takes Anthropic's message blocks, PDFs among them (harness/claude-code/model.ts).
  readsPdf: true,
  about: 'Chat with your Claude subscription through the Claude Code app on this Mac. Tools stay off: it only chats.',
  async connect() {
    const path = await findClaude()
    if (!path) throw new Error('Claude Code isn’t installed. Install it from claude.com/code, sign in, then try again.')
    return { path, account: await readAccount(path) }
  },
  check: async (connection) => ({ ...connection, account: await readAccount(connection.path) }),
  describe: (connection) => `Signed in · ${connection.account}`,
  listModels: (connection) => listModels(connection.path),
  languageModel: (connection, modelId) => claudeCodeModel(connection, modelId),
}
