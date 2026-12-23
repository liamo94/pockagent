import type { EmbeddingModelV4, LanguageModelV4 } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import { classifyError, KnownError } from '../../errors'
import type { ModelPrice } from '@shared/types'
import type { LocalProvider } from '../definition'

/**
 * What local providers share: nothing answering at their address means the app isn't running,
 * which is worth saying in those words, with how to start it, rather than "check your connection".
 */

type Named = Pick<LocalProvider, 'appName' | 'startHint'>

/** A local model's price: it runs on your Mac, so its replies cost $0 rather than nothing known. */
export const FREE: ModelPrice = { input: 0, output: 0 }

/** "Ollama isn't running. Open it, then try again." */
export const notRunning = (app: Named): KnownError =>
  new KnownError('not-running', `${app.appName} isn’t running. ${app.startHint}`)

/** The error, or the app not running when nothing answered at all. */
const explained = (app: Named, error: unknown): unknown =>
  classifyError(error).kind === 'offline' ? notRunning(app) : error

/** Calls the app, saying it isn't running when nothing answers. */
export async function reach<T>(app: Named, call: () => PromiseLike<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    throw explained(app, error)
  }
}

/** The model, saying the app isn't running when a request gets no answer. */
export const sayingWhenNotRunning = (app: Named, model: LanguageModelV4): LanguageModelV4 =>
  wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: ({ doStream }) => reach(app, doStream),
      wrapGenerate: ({ doGenerate }) => reach(app, doGenerate),
    },
  })

/**
 * The embedding model (14.8), saying the app isn't running when a request gets no answer. One
 * request at a time: a model on this Mac embeds one batch at once anyway.
 */
export const embeddingSayingWhenNotRunning = (app: Named, model: EmbeddingModelV4): EmbeddingModelV4 => ({
  specificationVersion: 'v4',
  provider: model.provider,
  modelId: model.modelId,
  maxEmbeddingsPerCall: model.maxEmbeddingsPerCall,
  supportsParallelCalls: false,
  doEmbed: (options) => reach(app, () => model.doEmbed(options)),
})
