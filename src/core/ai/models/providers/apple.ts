import type { ModelInfo, ProviderLogo } from '@shared/types'
import { AppleModel } from '../../harness/helper/apple-model'
import { helperAt, type RunHelper } from '../../harness/helper/helper'
import type { CliProvider } from '../definition'
import { FREE } from './local'

/** What Connect found: the window this Mac's model has, and whether it sees images (macOS 27). */
export interface AppleConnection {
  contextSize: number
  images?: boolean
}

/**
 * What an image costs Apple's model: about 150 tokens, measured, whatever its size, since the model
 * scales every image to the same size first (9.23). Other providers' count as IMAGE_TOKENS.
 */
export const APPLE_IMAGE_TOKENS = 160

/**
 * A chip, from Lucide (ISC), not Apple's logo, which Apple doesn't let other apps use (12.8). Drawn
 * as lines in the text colour.
 */
const LOGO: ProviderLogo = {
  d: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 8h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M12 20v2 M12 2v2 M17 20v2 M17 2v2 M2 12h2 M2 17h2 M2 7h2 M20 12h2 M20 17h2 M20 7h2 M7 20v2 M7 2v2',
  lines: true,
}

/** The window macOS 26 launched with, for a connection saved before pockagent asked. */
const LAUNCH_WINDOW = 4096

/**
 * Apple's on-device model. Its window is small (8K on macOS 27, 4K at launch), the reply's share
 * included, so it suits quick questions, rewrites and short chats; compaction keeps longer ones going.
 * On macOS 27 it sees images (AFM 3).
 */
export const appleModel = (contextSize: number, images = false): ModelInfo => ({
  providerId: 'apple',
  modelId: 'on-device',
  name: 'Apple Intelligence',
  billing: 'local',
  price: FREE,
  about: images
    ? 'Apple’s on-device model: free, private, offline, and it sees images. Small, so best for quick questions and rewrites.'
    : 'Apple’s on-device model: free, private, offline. Small, so best for quick questions and rewrites.',
  limits: {
    context: contextSize,
    output: Math.floor(contextSize / 4),
    ...(images && { imageTokens: APPLE_IMAGE_TOKENS }),
  },
  capabilities: { vision: images, reasoning: false, pdf: false, tools: false },
})

/** Asks the helper whether Apple Intelligence can answer, and its window, or says why not. */
export async function findAppleIntelligence(run: RunHelper): Promise<AppleConnection> {
  if (process.platform !== 'darwin') throw new Error('Apple Intelligence needs a Mac.')
  for await (const line of run('status', {})) {
    if (line.available === true && typeof line.contextSize === 'number')
      return { contextSize: line.contextSize, ...(line.images === true && { images: true }) }
    if (typeof line.reason === 'string') throw new Error(line.reason)
  }
  throw new Error('Apple Intelligence needs macOS 26 or later.')
}

/**
 * Apple Intelligence: the model built into macOS, through pockagent's helper and Apple's Foundation
 * Models framework (7.13). Nothing to set up, no key. `helper` is where the helper is.
 */
export function appleIntelligence(helper: string): CliProvider<AppleConnection> {
  const run = helperAt(helper)
  return {
    id: 'apple',
    name: 'Apple Intelligence',
    logo: LOGO,
    auth: 'cli',
    billing: 'local',
    // The helper gives Apple's model no tools: Private Cloud Compute, which has room for them, needs
    // an entitlement from Apple (9.23).
    clientTools: false,
    about: 'Apple’s on-device model, free and private. Needs Apple Intelligence on.',
    connect: () => findAppleIntelligence(run),
    check: () => findAppleIntelligence(run),
    describe: (connection) =>
      `Ready · on this Mac · ${Math.round(connection.contextSize / 1024)}K window${connection.images ? ' · sees images' : ''}`,
    listModels: async (connection) => [appleModel(connection.contextSize ?? LAUNCH_WINDOW, !!connection.images)],
    languageModel: (_connection, modelId) => new AppleModel(modelId, run),
  }
}
