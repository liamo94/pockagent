import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { attachmentsApi } from './attachments'
import { chatsApi } from './chats'
import { cameFromApi } from './came-from'
import { speechApi } from './speech'
import { voiceApi } from './voice'
import { commandLineApi } from './command-line'
import { clipboardApi } from './clipboard'
import { commandsApi } from './commands'
import { foldersApi } from './folders'
import { handoffApi } from './handoff'
import { embeddingsApi } from './embeddings'
import { knowledgeApi } from './knowledge'
import { imagesApi } from './images'
import { inspectorApi } from './inspector'
import { messagesApi } from './messages'
import { previewsApi } from './previews'
import { privacyApi } from './privacy'
import { memoryApi } from './memory'
import { personasApi } from './personas'
import { pinsApi } from './pins'
import { projectsApi } from './projects'
import { promptsApi } from './prompts'
import { providersApi } from './providers'
import { quickApi } from './quick'
import { settingsApi } from './settings'
import { shellApi } from './shell'
import { toolsApi } from './tools'
import { mcpApi } from './mcp'
import { skillsApi } from './skills'
import { vaultApi } from './vault'
import { dataApi } from './data'
import { backupsApi } from './backups'
import { bookmarksApi } from './bookmarks'
import { changesApi } from './changes'
import { mergesApi } from './merges'
import { carryOnsApi } from './carry-ons'
import { pluginsApi } from './plugins'
import { usageApi } from './usage'
import { updatesApi } from './updates'
import { licencesApi } from './licences'
import { problemsApi } from './problems'
import { windowApi } from './window'

/**
 * Everything the UI can ask for (shared/api.ts), one file per group. Handlers stay thin: they
 * check input from the UI and call into core/.
 */
export const createApi = (ctx: AppContext): ApiGroups => ({
  chats: chatsApi(ctx),
  messages: messagesApi(ctx),
  providers: providersApi(ctx),
  settings: settingsApi(ctx),
  attachments: attachmentsApi(ctx),
  folders: foldersApi(ctx),
  handoff: handoffApi(ctx),
  clipboard: clipboardApi(ctx),
  cameFrom: cameFromApi(ctx),
  voice: voiceApi(ctx),
  speech: speechApi(ctx),
  commandLine: commandLineApi(ctx),
  window: windowApi(ctx),
  quick: quickApi(ctx),
  commands: commandsApi(ctx),
  inspector: inspectorApi(ctx),
  usage: usageApi(ctx),
  prompts: promptsApi(ctx),
  personas: personasApi(ctx),
  pins: pinsApi(ctx),
  projects: projectsApi(ctx),
  memory: memoryApi(ctx),
  images: imagesApi(ctx),
  embeddings: embeddingsApi(ctx),
  knowledge: knowledgeApi(ctx),
  previews: previewsApi(ctx),
  privacy: privacyApi(ctx),
  shell: shellApi(ctx),
  tools: toolsApi(ctx),
  mcp: mcpApi(ctx),
  skills: skillsApi(ctx),
  vault: vaultApi(ctx),
  data: dataApi(ctx),
  backups: backupsApi(ctx),
  bookmarks: bookmarksApi(ctx),
  changes: changesApi(ctx),
  merges: mergesApi(ctx),
  carryOns: carryOnsApi(ctx),
  plugins: pluginsApi(ctx),
  updates: updatesApi(ctx),
  licences: licencesApi(),
  problems: problemsApi(ctx),
})
