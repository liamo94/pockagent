import { compareTexts, noEmbedderWhy } from '@core/ai/embeddings'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** Each text Try it compares, at most: a passage is 1,600 characters, so this is plenty. */
const MOST = 8000

export const embeddingsApi = ({
  providers,
  settings,
  embeddings,
  logUsage,
}: Pick<AppContext, 'providers' | 'settings' | 'embeddings' | 'logUsage'>): ApiGroups['embeddings'] => ({
  models: async () =>
    (await providers.embeddingModels()).map(({ ref, name, local, price }) => ({
      ref,
      name,
      provider: providers.name(ref.providerId),
      local,
      ...(price && { price }),
    })),
  compare: async (a, b) => {
    const picked = settings.settings.embeddingModel
    const choice = await providers.embeddingModel(picked)
    if (!choice) throw new Error(noEmbedderWhy(picked, settings.settings.localOnly, (id) => providers.name(id)))
    const result = await compareTexts(
      { choice, a: String(a).slice(0, MOST), b: String(b).slice(0, MOST), cache: embeddings() },
      logUsage,
    )
    return { ...result, model: choice.name }
  },
})
