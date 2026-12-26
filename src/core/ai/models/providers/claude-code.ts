import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ProviderLogo } from '@shared/types'
import {
  claudeCodeModel,
  findClaude,
  listModels,
  readAccount,
  signIn,
  type ClaudeCodeConnection,
} from '../../harness/claude-code/cli'
import type { CliProvider } from '../definition'
import { brandMark } from './logo'

/** Claude's spark, as Claude Code is Anthropic's, from Lobe Icons (MIT), in Claude's orange (13.8). */
const LOGO: ProviderLogo = {
  brand: brandMark(
    'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z',
    { light: '#D97757' },
    { evenOdd: false },
  ),
}

/**
 * Claude Code as a provider: your Claude subscription, through the CLI you've signed in to.
 * The harness folder does the work of running it; this file just plugs it in.
 */
export const claudeCode: CliProvider<ClaudeCodeConnection> = {
  id: 'claude-code',
  name: 'Claude Code',
  logo: LOGO,
  auth: 'cli',
  billing: 'plan',
  // It runs with its own tools off (harness/claude-code/), so it takes none of ours.
  clientTools: false,
  ownWebSearch: true,
  // Claude Code runs Anthropic's models, so their context limits are on models.dev's Anthropic list.
  catalogueId: 'anthropic',
  // The CLI has no way to pass a response format through.
  holdsToSchema: false,
  // The CLI takes Anthropic's message blocks, PDFs among them (harness/claude-code/model.ts).
  readsPdf: true,
  about:
    'Chat with your Claude subscription through the Claude Code app on this Mac. In a chat linked to a project, it can work there with its own tools.',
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
