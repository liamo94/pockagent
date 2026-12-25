import { describe, expect, it, vi } from 'vitest'
import type { AutoAnimationPlugin } from '@formkit/auto-animate'

// Runs without a page: just enough of an element for virtualMotion.
class FakeElement {
  style: Record<string, string> = {}
  constructor(
    public offsetTop: number,
    private lead: number | null = null,
  ) {}
  querySelector(): { offsetHeight: number } | null {
    return this.lead === null ? null : { offsetHeight: this.lead }
  }
}
vi.stubGlobal('HTMLElement', FakeElement)
const { virtualMotion } = await import('./motion')

const at = (top: number) => ({ top, left: 0, width: 200, height: 32 })

describe('virtualMotion', () => {
  const run = (el: FakeElement, was: number | undefined, action: 'add' | 'remove' | 'remain' = 'remain') => {
    const plugin = vi.fn(() => ({}) as KeyframeEffect) as unknown as AutoAnimationPlugin
    const drawn = new WeakMap<Element, number>()
    if (was !== undefined) drawn.set(el as unknown as Element, was)
    const result = virtualMotion(plugin, drawn)(el as unknown as Element, action, at(el.offsetTop), at(999))
    return { calls: (plugin as unknown as ReturnType<typeof vi.fn>).mock.calls, result }
  }

  it('slides a row that gained the date heading from where its own top was, not the heading’s', () => {
    // Was at 310 with no heading; now at 247 with a 31 px heading over it, so its row starts at 278.
    const { calls } = run(new FakeElement(247, 31), 310)
    expect(calls[0]![3]).toMatchObject({ top: 247 + 32 })
  })

  it('keeps the top of a row that grew below, and slides one that moved from where it was drawn', () => {
    expect(run(new FakeElement(247), 247).calls[0]![3]).toMatchObject({ top: 247 })
    expect(run(new FakeElement(100), 140).calls[0]![3]).toMatchObject({ top: 140 })
  })

  it('doesn’t slide an item it never saw drawn, rather than trusting auto-animate’s stale place', () => {
    expect(run(new FakeElement(100), undefined).calls[0]![3]).toMatchObject({ top: 100 })
  })

  it('lets a row taken away fade where it is, without catching the pointer', () => {
    const el = new FakeElement(100)
    const { result } = run(el, 100, 'remove')
    expect(el.style.pointerEvents).toBe('none')
    expect(result).toEqual([{}, { styleReset: false }])
  })
})
