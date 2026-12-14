import { describe, expect, it, vi } from 'vitest'
import type { HelperLine, RunHelper } from '@core/ai/harness/helper/helper'
import type { ChatStore } from '@core/storage/chat-store'
import { ClipboardHistory, KEEP_COUNT } from './clipboard-history'
import type { ClipboardOffers, ClipboardSnapshot } from './clipboard'

describe('clipboard history (10.3)', () => {
  it('keeps what you copy while on, and stops and clears when turned off', async () => {
    let stopped = false
    // The helper says the clipboard changed twice, then waits until stopped.
    const run: RunHelper = async function* (_command, _request, signal) {
      yield { type: 'changed', count: 1 } as HelperLine
      yield { type: 'changed', count: 2 } as HelperLine
      await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()))
      stopped = true
    }
    const copies: (ClipboardSnapshot | null)[] = [
      { signature: 'a', kind: 'text', text: 'first', preview: 'first', size: 5 },
      // Concealed, or pockagent's own: the snapshot is null, and nothing's kept.
      null,
    ]
    const clipboard = { snapshot: vi.fn(async () => copies.shift() ?? null) } as unknown as ClipboardOffers
    const store = {
      addClipboardEntry: vi.fn(async () => {}),
      clearClipboardHistory: vi.fn(async () => {}),
      pruneClipboardHistory: vi.fn(async () => {}),
    } as unknown as ChatStore
    const history = new ClipboardHistory({ run, clipboard, store, now: () => 8 * 24 * 60 * 60 * 1000 })

    history.apply(true)
    // What's past a week goes when it starts, not only when something's copied (Review 2).
    expect(store.pruneClipboardHistory).toHaveBeenCalledWith({ count: KEEP_COUNT, since: 24 * 60 * 60 * 1000 })
    await vi.waitFor(() => expect(clipboard.snapshot).toHaveBeenCalledTimes(2))
    expect(store.addClipboardEntry).toHaveBeenCalledOnce()
    expect(store.addClipboardEntry).toHaveBeenCalledWith(expect.objectContaining({ signature: 'a', text: 'first' }), {
      count: KEEP_COUNT,
      since: 24 * 60 * 60 * 1000,
    })
    history.apply(false)
    await vi.waitFor(() => expect(stopped).toBe(true))
    expect(store.clearClipboardHistory).toHaveBeenCalledOnce()
  })

  it('does nothing off a Mac, where there’s no helper', () => {
    const store = { clearClipboardHistory: vi.fn() } as unknown as ChatStore
    const history = new ClipboardHistory({ run: null, clipboard: {} as ClipboardOffers, store })
    expect(() => history.apply(true)).not.toThrow()
  })
})
