import { afterEach, describe, expect, it, vi } from 'vitest'
import { fadeIn, LIST_MS } from './motion'

const withReduceMotion = (reduce: boolean) => vi.stubGlobal('window', { matchMedia: () => ({ matches: reduce }) })

describe('fadeIn', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fades a row in by opacity alone, never moving it', () => {
    withReduceMotion(false)
    const el = { animate: vi.fn() }
    fadeIn(el as unknown as Element)
    expect(el.animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], { duration: LIST_MS, easing: 'ease-out' })
  })

  it('does nothing with Reduce Motion', () => {
    withReduceMotion(true)
    const el = { animate: vi.fn() }
    fadeIn(el as unknown as Element)
    expect(el.animate).not.toHaveBeenCalled()
  })
})
