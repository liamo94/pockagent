import type { CliProvider } from '../definition'
import { MOCK_LIMITS, MockModel, MockTranscriptionModel } from '../mock-model'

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
  // So Mock, which reads images, gets PDFs as files, and Mock Mini gets their text.
  readsPdf: true,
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
      limits: MOCK_LIMITS.mock,
    },
    {
      providerId: 'mock',
      modelId: 'mock-mini',
      name: 'Mock Mini',
      billing: 'plan',
      // Can't see images, like many small models, so capability checks can be tried.
      capabilities: { vision: false },
      limits: MOCK_LIMITS['mock-mini'],
    },
  ],
  languageModel: (_connection, modelId) => new MockModel(modelId),
  // Only used without an OpenAI key, which comes first.
  transcription: { modelId: 'mock-transcribe', model: () => new MockTranscriptionModel() },
}
