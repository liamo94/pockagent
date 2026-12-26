import { jsonSchema } from 'ai'
import { KnownError } from '../../errors'
import type { ProviderLogo } from '@shared/types'
import type { ApiKeyProvider, CliProvider, WebSearch } from '../definition'
import {
  MOCK_LIMITS,
  MockEmbeddingModel,
  MockImageModel,
  MockModel,
  MockSpeechModel,
  MockTranscriptionModel,
} from '../mock-model'

/**
 * Scripted replies and errors on demand, for trying the app for free. Main only lists it in dev
 * builds. It borrows the CLI sign-in shape because that's a Connect button with nothing to paste.
 */
/** A flask, from Lucide (ISC), for a provider that's only there to try things (12.8). */
const LOGO: ProviderLogo = {
  d: 'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2 M6.453 15h11.094 M8.5 2h7',
  lines: true,
}

/**
 * Mock's own web search (9.4): a server tool, like Anthropic's, that Mock "runs" on its side when a
 * message starts with "search", returning made-up results and suggestion chips like Gemini's. Priced
 * like Anthropic's, $0.01 a search.
 */
const mockSearch: WebSearch = {
  tools: () => ({
    web_search: {
      type: 'provider',
      id: 'mock.web_search',
      args: {},
      inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }),
      isProviderExecuted: true,
    },
  }),
  price: () => 0.01,
  // Chips like Gemini's Search Suggestions (core/ai/models/mock-model.ts), to see their card.
  suggestions: (metadata) =>
    (metadata as { mock?: { searchSuggestions?: string } } | undefined)?.mock?.searchSuggestions,
}

/**
 * How long Mock's replies pause, 1 by default. POCKAGENT_MOCK_SPEED=0.05 makes them 20 times quicker:
 * scripts/screenshots/seed.mjs sets it, since it only needs the replies saved. Anything but a plain
 * number, blank included, means 1.
 */
export function mockSpeed(raw = process.env.POCKAGENT_MOCK_SPEED): number {
  const value = raw?.trim() ?? ''
  // A plain decimal only: Number() would also take '0x10' and '1e3'.
  if (!/^\d*\.?\d+$/.test(value)) return 1
  return Number(value)
}

export const mock: CliProvider<{ connectedAt: number }> = {
  id: 'mock',
  name: 'Mock',
  logo: LOGO,
  auth: 'cli',
  billing: 'plan',
  // Its `no-credit` error copies Anthropic's, so it sends you to the same place.
  billingUrl: 'https://console.anthropic.com/settings/billing',
  // So Mock, which reads images, gets PDFs as files, and Mock Mini gets their text.
  readsPdf: true,
  webSearch: mockSearch,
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
  languageModel: (_connection, modelId) => new MockModel(modelId, mockSpeed()),
  // Only used without an OpenAI key, which comes first.
  transcription: { modelId: 'mock-transcribe', model: () => new MockTranscriptionModel() },
  // Only used without a Gemini key, which comes first: two scripted speakers, as Gemini answers.
  speakers: { modelId: 'mock-speakers', model: () => new MockTranscriptionModel({ speakers: true }) },
  // Only used without an OpenAI key: silence the length of each piece (12.25).
  speech: { modelId: 'mock-speech', model: () => new MockSpeechModel() },
  // Only used without an OpenAI, Gemini or SpaceXSI key: a coloured square with the prompt's first
  // words (14.6). Free, like Mock.
  images: { modelId: 'mock-image', name: 'Mock Image', model: () => new MockImageModel() },
  // Only used without another embedding model (14.8): it compares words, not meaning. Free.
  embeddings: { modelId: 'mock-embed', name: 'Mock Embed', model: () => new MockEmbeddingModel() },
}

/**
 * Mock's replies behind an API key (8.16a), for trying what keys do for free: several keys for one
 * provider, each key's usage and spending limit. Any key works but "bad", which is rejected. Its
 * calls are priced, at Sonnet's rates, so they count towards spending. Dev builds only, like Mock.
 */
export const mockApi: ApiKeyProvider = {
  id: 'mock-api',
  name: 'Mock API',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://github.com/liamo94/pockagent',
  keyPlaceholder: 'Any key, or “bad” to see one rejected',
  keyNote: 'Dev builds only: scripted replies, priced like Sonnet so spending counts. Costs nothing.',
  readsPdf: true,
  webSearch: mockSearch,
  listModels: async (key) => {
    if (key === 'bad') throw new KnownError('bad-key', 'The provider rejected this API key. Check it in Settings.')
    return [
      {
        providerId: 'mock-api',
        modelId: 'mock',
        name: 'Mock',
        price: { input: 3, output: 15 },
        capabilities: { reasoning: true, vision: true },
        limits: MOCK_LIMITS.mock,
      },
      {
        providerId: 'mock-api',
        modelId: 'mock-mini',
        name: 'Mock Mini',
        price: { input: 1, output: 5 },
        capabilities: { vision: false },
        limits: MOCK_LIMITS['mock-mini'],
      },
    ]
  },
  languageModel: (_key, modelId) => new MockModel(modelId, mockSpeed()),
  // Priced by the picture, as SpaceXSI's are, so made pictures count towards spending (14.6).
  images: {
    modelId: 'mock-image',
    name: 'Mock Image',
    price: { input: 0, output: 0, image: 0.04 },
    model: () => new MockImageModel(),
  },
  // Priced as OpenAI's are, so embeddings count towards spending (14.8).
  embeddings: {
    modelId: 'mock-embed',
    name: 'Mock Embed',
    price: { input: 0.02, output: 0 },
    model: () => new MockEmbeddingModel(),
  },
}
