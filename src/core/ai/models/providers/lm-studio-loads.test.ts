import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_FOR, StudioLoads, windowFor } from './lm-studio-loads'

const URL = 'http://localhost:1234'

/** A stand-in for LM Studio's API: its models, what's loaded, and every load and unload asked of it. */
function studio(models: { key: string; max_context_length: number }[]) {
  const loaded = new Map<string, number>()
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      if (url.endsWith('/api/v1/models')) {
        return Response.json({
          models: models.map((m) => ({
            ...m,
            loaded_instances: loaded.has(m.key) ? [{ id: m.key, config: { context_length: loaded.get(m.key) } }] : [],
          })),
        })
      }
      if (url.endsWith('/api/v1/models/load')) {
        if (body.model === 'huge') {
          return Response.json({ error: { message: 'Not enough memory' } }, { status: 400, statusText: 'Bad Request' })
        }
        calls.push(`load ${String(body.model)} ${String(body.context_length)}`)
        loaded.set(String(body.model), Number(body.context_length))
        return Response.json({ instance_id: body.model, status: 'loaded' })
      }
      if (url.endsWith('/api/v1/models/unload')) {
        calls.push(`unload ${String(body.instance_id)}`)
        loaded.delete(String(body.instance_id))
        return Response.json({ instance_id: body.instance_id })
      }
      return new Response('Not found', { status: 404, statusText: 'Not Found' })
    }),
  )
  return { loaded, calls }
}

const models = [
  { key: 'qwen', max_context_length: 40_960 },
  { key: 'tiny', max_context_length: 2048 },
  { key: 'huge', max_context_length: 131_072 },
]

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('StudioLoads', () => {
  it('loads a model with its own window, up to 32K, once for requests at the same time', async () => {
    const { calls } = studio(models)
    const loads = new StudioLoads()
    const done = await Promise.all([loads.begin(URL, 'qwen'), loads.begin(URL, 'qwen')])
    done.forEach((d) => d())
    expect(calls).toEqual(['load qwen 32768'])
    await loads.begin(URL, 'tiny')
    expect(calls[1]).toBe('load tiny 2048')
    expect(windowFor({ key: 'none' })).toBe(32_768)
  })

  it('keeps one loaded: the last goes when another loads, unless a request is using it', async () => {
    const { calls } = studio(models)
    const loads = new StudioLoads()
    ;(await loads.begin(URL, 'qwen'))()
    ;(await loads.begin(URL, 'tiny'))()
    await vi.waitFor(() => expect(calls).toEqual(['load qwen 32768', 'load tiny 2048', 'unload qwen']))

    // Side by side: qwen is still writing when tiny loads again, so it goes once it's done.
    const writing = await loads.begin(URL, 'qwen')
    await vi.waitFor(() => expect(calls.slice(3)).toEqual(['load qwen 32768', 'unload tiny']))
    ;(await loads.begin(URL, 'tiny'))()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.slice(5)).toEqual(['load tiny 2048'])
    writing()
    await vi.waitFor(() => expect(calls.slice(5)).toEqual(['load tiny 2048', 'unload qwen']))
  })

  it('unloads after an hour unused, counted from the end of the last request', async () => {
    const { calls } = studio(models)
    const loads = new StudioLoads()
    const first = await loads.begin(URL, 'qwen')
    await vi.advanceTimersByTimeAsync(2 * IDLE_FOR)
    expect(calls).toEqual(['load qwen 32768'])
    first()
    await vi.advanceTimersByTimeAsync(IDLE_FOR - 1000)
    ;(await loads.begin(URL, 'qwen'))()
    await vi.advanceTimersByTimeAsync(IDLE_FOR - 1000)
    expect(calls).toEqual(['load qwen 32768'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toEqual(['load qwen 32768', 'unload qwen'])
  })

  it('leaves a model loaded some other way alone, and loads one unloaded in LM Studio again', async () => {
    const { loaded, calls } = studio(models)
    loaded.set('qwen', 4096)
    const loads = new StudioLoads()
    ;(await loads.begin(URL, 'qwen'))()
    await vi.advanceTimersByTimeAsync(2 * IDLE_FOR)
    expect(calls).toEqual([])

    ;(await loads.begin(URL, 'tiny'))()
    loaded.delete('tiny')
    ;(await loads.begin(URL, 'tiny'))()
    expect(calls).toEqual(['load tiny 2048', 'load tiny 2048'])
  })

  it('unloads what it loaded when you quit', async () => {
    const { calls } = studio(models)
    const loads = new StudioLoads()
    ;(await loads.begin(URL, 'qwen'))()
    await loads.release()
    expect(calls).toEqual(['load qwen 32768', 'unload qwen'])
    await loads.release()
    expect(calls).toHaveLength(2)
  })

  it('unloads on quit a model that was still loading', async () => {
    const { calls } = studio(models)
    const loads = new StudioLoads()
    const begun = loads.begin(URL, 'qwen')
    await loads.release()
    expect(calls).toEqual(['load qwen 32768', 'unload qwen'])
    ;(await begun)()
  })

  it('says why LM Studio couldn’t load a model', async () => {
    studio(models)
    await expect(new StudioLoads().begin(URL, 'huge')).rejects.toThrow(
      'LM Studio couldn’t load huge: Not enough memory',
    )
  })

  it('leaves loading to LM Studio before 0.4, which has no API for it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Unexpected endpoint', { status: 404, statusText: 'Not Found' })),
    )
    const done = await new StudioLoads().begin(URL, 'qwen')
    expect(done).toBeTypeOf('function')
  })
})
