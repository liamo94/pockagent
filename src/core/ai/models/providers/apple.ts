import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ModelInfo } from '@shared/types'
import { ShortcutModel } from '../../harness/shortcuts/model'
import type { CliProvider } from '../definition'
import { FREE } from './local'

/** The shortcut pockagent runs, which you make once in Shortcuts. */
export const APPLE_SHORTCUT = 'Ask pockagent'

export interface AppleConnection {
  shortcut: string
}

/**
 * Apple's on-device model. Its window was 4,096 tokens at launch, the reply's share included, so it
 * suits quick questions, rewrites and short chats; compaction keeps longer ones going.
 */
export const APPLE_MODEL: ModelInfo = {
  providerId: 'apple',
  modelId: 'on-device',
  name: 'Apple Intelligence',
  billing: 'local',
  price: FREE,
  about: 'Apple’s on-device model: free, private, offline. Small, so best for quick questions and rewrites.',
  limits: { context: 4096, output: 1024 },
  capabilities: { vision: false, reasoning: false, pdf: false, tools: false },
}

/** Your shortcuts' names, from `shortcuts list`. Swapped out in tests. */
export type ListShortcuts = () => Promise<string[]>

const listShortcuts: ListShortcuts = async () => {
  const { stdout } = await promisify(execFile)('/usr/bin/shortcuts', ['list'], { timeout: 15_000 })
  return stdout.split('\n').map((line) => line.trim())
}

/** Finds the shortcut, or says what's missing. */
export async function findShortcut(list: ListShortcuts = listShortcuts): Promise<AppleConnection> {
  if (process.platform !== 'darwin') throw new Error('Apple Intelligence needs a Mac.')
  const names = await list().catch(() => {
    throw new Error('Couldn’t run Shortcuts. Apple Intelligence needs macOS 26 or later.')
  })
  if (!names.includes(APPLE_SHORTCUT)) {
    throw new Error(`There’s no shortcut called “${APPLE_SHORTCUT}” yet. Make it with the steps above, then Connect.`)
  }
  return { shortcut: APPLE_SHORTCUT }
}

/**
 * Apple Intelligence through Shortcuts' "Use Model" action: no Swift, no key. Slower than the
 * Foundation Models framework would be, and without streaming. Untested against the real action
 * so far: see docs/DECISIONS.md.
 */
export const apple: CliProvider<AppleConnection> = {
  id: 'apple',
  name: 'Apple Intelligence',
  auth: 'cli',
  billing: 'local',
  about: 'Apple’s on-device model, free and private, through a shortcut you make once. Needs Apple Intelligence on.',
  setup: {
    steps: [
      `In Shortcuts, make a new shortcut called “${APPLE_SHORTCUT}”.`,
      'Add the “Use Model” action. Set its model to On-Device, and its request to Shortcut Input.',
      'Add “Stop and Output”, and give it the model’s Response.',
      'Come back here and press Connect.',
    ],
    link: { label: 'Open Shortcuts', url: 'shortcuts://create-shortcut' },
  },
  // Shortcuts takes only text, so a schema can only be asked for in words.
  holdsToSchema: false,
  connect: () => findShortcut(),
  check: () => findShortcut(),
  describe: (connection) => `Ready · runs your “${connection.shortcut}” shortcut`,
  listModels: async () => [APPLE_MODEL],
  languageModel: (connection, modelId) => new ShortcutModel(modelId, connection.shortcut),
}
