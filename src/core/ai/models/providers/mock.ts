import type { CliProvider } from '../definition'
import { MockModel } from '../mock-model'

/**
 * Scripted replies and errors on demand, for trying the app for free. Main only lists it in dev
 * builds. It borrows the CLI sign-in shape because that's a Connect button with nothing to paste.
 */
export const mock: CliProvider<{ connectedAt: number }> = {
  id: 'mock',
  name: 'Mock',
  auth: 'cli',
  billing: 'plan',
  // Its `no-credit` error copies Anthropic's, so it sends you to the same place.
  billingUrl: 'https://console.anthropic.com/settings/billing',
  about: 'Scripted replies and errors on demand, for trying the app without a key. Dev builds only.',
  connect: async () => ({ connectedAt: Date.now() }),
  check: async (connection) => connection,
  describe: () => 'Ready · start a message with “slow”, “429”, “cut-off”…',
  listModels: async () => [
    {
      providerId: 'mock',
      modelId: 'mock',
      name: 'Mock',
      billing: 'plan',
      capabilities: { reasoning: true, vision: true },
      limits: { context: 200_000, output: 64_000 },
    },
    // A small window, so a few long replies fill it.
    {
      providerId: 'mock',
      modelId: 'mock-mini',
      name: 'Mock Mini',
      billing: 'plan',
      limits: { context: 8000, output: 2000 },
    },
  ],
  languageModel: (_connection, modelId) => new MockModel(modelId),
}
