import { codexModel, findCodex, listModels, readAccount, type CodexSetup } from '../../harness/codex/cli'
import type { CliProvider } from '../definition'
import { OPENAI_LOGO } from './openai'

/**
 * Codex as a provider (9.13): your ChatGPT plan, through the `codex` app you've signed in to, as
 * Claude Code is your Claude plan. The harness folder does the work of running it.
 */
export const codex: CliProvider<CodexSetup> = {
  id: 'codex',
  name: 'Codex',
  // OpenAI's blossom, as Codex is OpenAI's (12.8).
  logo: OPENAI_LOGO,
  auth: 'cli',
  billing: 'plan',
  // It runs its own tools, or none (harness/codex/), so it takes none of ours.
  clientTools: false,
  ownWebSearch: true,
  // Codex runs OpenAI's models, whose context limits are on models.dev's OpenAI list.
  catalogueId: 'openai',
  holdsToSchema: false,
  about:
    'Chat with your ChatGPT plan through Codex on this Mac. In a chat linked to a project, it can work there with its own tools.',
  async connect() {
    const path = await findCodex()
    if (!path) throw new Error('Codex isn’t installed. Install it (brew install codex), sign in, then try again.')
    return { path, ...(await readAccount(path)) }
  },
  check: async (connection) => ({ ...connection, ...(await readAccount(connection.path)) }),
  describe: (connection) =>
    connection.email ? `Signed in as ${connection.email} · ${connection.account}` : `Signed in · ${connection.account}`,
  listModels: (connection) => listModels(connection),
  languageModel: (connection, modelId) => codexModel(connection, modelId),
}
