import { APICallError } from 'ai'
import { getJson, postJson } from './http'

/**
 * Loading LM Studio models with a bigger window (7.11). A model LM Studio loads on demand, for a
 * request that names one it hasn't loaded, gets its default window (4K, or 8K from 0.4), and its
 * OpenAI-style API can't ask for more. Its own API can (`/api/v1/models/load`), so before each
 * request pockagent loads a model that isn't loaded, with the same window it asks Ollama for: the
 * model's own, up to 32K.
 *
 * A model loaded that way stays loaded until something unloads it, so pockagent does what LM
 * Studio does for its own on-demand loads: one at a time (loading another unloads the last), and
 * unloaded after an hour unused. LM Studio's load takes no time limit, so pockagent times the hour
 * itself, and unloads its model when you quit pockagent (`release`). A model you loaded in LM Studio
 * yourself is used as it is, and left alone.
 */

/** The most pockagent asks LM Studio for, as for Ollama: asking for more costs memory, and 32K fits most Macs. */
export const STUDIO_WINDOW = 32_768

/** How long a model pockagent loaded stays loaded unused, as LM Studio's on-demand loads do. */
export const IDLE_FOR = 60 * 60_000

/** How long quitting waits for LM Studio to unload. */
const RELEASE_WAIT = 2000

/** What LM Studio's `/api/v1/models` says about a model, as far as loading goes. */
export interface Loadable {
  key: string
  max_context_length?: number
  loaded_instances?: unknown[]
}

/** The window pockagent loads a model with. */
export const windowFor = (m: Loadable): number => Math.min(m.max_context_length ?? STUDIO_WINDOW, STUDIO_WINDOW)

interface Ours {
  url: string
  model: string
  /** LM Studio's ID for the loaded copy, to unload it by. */
  instance: string
  /** Requests using it now: it isn't unloaded while one runs. */
  busy: number
  timer?: ReturnType<typeof setTimeout>
}

export class StudioLoads {
  /** Models pockagent loaded, by address and model. Only the newest stays once the rest are free. */
  private ours = new Map<string, Ours>()
  private newest: string | null = null
  /** Loads under way, so two requests at once load a model once. */
  private loading = new Map<string, Promise<void>>()

  /**
   * Makes sure the model is loaded before a request, loading it with its window if it isn't.
   * Resolves to call when the request is done. An LM Studio before 0.4 has no API for it, so the
   * request loads it on demand, as before.
   */
  async begin(url: string, model: string): Promise<() => void> {
    const key = `${url} ${model}`
    let pending = this.loading.get(key)
    if (!pending) {
      pending = this.ensureLoaded(url, model, key).finally(() => this.loading.delete(key))
      this.loading.set(key, pending)
    }
    await pending
    const mine = this.ours.get(key)
    if (!mine) return () => {}
    mine.busy++
    clearTimeout(mine.timer)
    let done = false
    return () => {
      if (done) return
      done = true
      mine.busy--
      this.settle(key, mine)
    }
  }

  /**
   * Unloads every model pockagent loaded, for quitting, with one still loading unloaded once it's
   * done. Never throws, and gives up after 2 seconds.
   */
  async release(): Promise<void> {
    const deadline = AbortSignal.timeout(RELEASE_WAIT)
    const timeUp = new Promise<void>((done) => deadline.addEventListener('abort', () => done(), { once: true }))
    await Promise.race([Promise.allSettled(this.loading.values()), timeUp])
    await Promise.all([...this.ours.entries()].map(([key, mine]) => this.unload(key, mine, deadline)))
  }

  private async ensureLoaded(url: string, model: string, key: string): Promise<void> {
    let models: Loadable[]
    try {
      ;({ models } = (await getJson(`${url}/api/v1/models`, {})) as { models: Loadable[] })
    } catch (error) {
      if (APICallError.isInstance(error) && error.statusCode === 404) return
      throw error
    }
    const listed = models.find((m) => m.key === model)
    // Loaded already: by pockagent, or by you or another app, as it is.
    if (!listed || listed.loaded_instances?.length) return
    // Unloaded in LM Studio since pockagent loaded it.
    this.forget(key)
    let loaded: { instance_id?: string }
    try {
      loaded = (await postJson(`${url}/api/v1/models/load`, {
        model,
        context_length: windowFor(listed),
      })) as { instance_id?: string }
    } catch (error) {
      if (!APICallError.isInstance(error) || error.statusCode === undefined) throw error
      throw new Error(`LM Studio couldn’t load ${model}: ${studioMessage(error)}`, { cause: error })
    }
    this.ours.set(key, { url, model, instance: loaded.instance_id ?? model, busy: 0 })
    this.newest = key
    for (const [other, mine] of this.ours) if (other !== key) this.settle(other, mine)
  }

  /** A model no request is using: the newest waits an hour, any other goes now. */
  private settle(key: string, mine: Ours): void {
    if (mine.busy > 0) return
    clearTimeout(mine.timer)
    if (key !== this.newest) return void this.unload(key, mine)
    mine.timer = setTimeout(() => void this.unload(key, mine), IDLE_FOR)
    mine.timer.unref?.()
  }

  private async unload(key: string, mine: Ours, signal?: AbortSignal): Promise<void> {
    this.forget(key)
    await postJson(`${mine.url}/api/v1/models/unload`, { instance_id: mine.instance }, {}, signal).catch(() => {
      // Unloaded already, or LM Studio has gone.
    })
  }

  private forget(key: string): void {
    clearTimeout(this.ours.get(key)?.timer)
    this.ours.delete(key)
    if (this.newest === key) this.newest = null
  }
}

/** LM Studio's reason, from `{ error: { message } }` or `{ error: '…' }`, else the status. */
function studioMessage(error: APICallError): string {
  try {
    const { error: said } = JSON.parse(error.responseBody ?? '') as { error?: string | { message?: string } }
    const message = typeof said === 'string' ? said : said?.message
    if (message) return message
  } catch {
    // Not JSON.
  }
  return error.message
}
