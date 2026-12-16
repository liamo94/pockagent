import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClickAway, DROP_MS, NO_BUTTON_MS } from './click-away'

function setup(watching = true) {
  const hide = vi.fn()
  const dragEnded = vi.fn()
  const away = new ClickAway({ hide, dragEnded })
  away.watching = watching
  return { away, hide, dragEnded }
}

describe('ClickAway', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('hides at once without the helper', () => {
    const { away, hide } = setup(false)
    away.blurred()
    expect(hide).toHaveBeenCalledOnce()
  })

  it('hides when a click away comes back up with no drag', () => {
    const { away, hide } = setup()
    away.mouse(true)
    away.blurred()
    vi.advanceTimersByTime(1000)
    expect(hide).not.toHaveBeenCalled()
    away.mouse(false)
    expect(hide).toHaveBeenCalledOnce()
  })

  it('waits for the button when the helper sees it after the blur', () => {
    const { away, hide } = setup()
    away.blurred()
    away.mouse(true)
    vi.advanceTimersByTime(NO_BUTTON_MS * 2)
    expect(hide).not.toHaveBeenCalled()
    away.mouse(false)
    expect(hide).toHaveBeenCalledOnce()
  })

  it('hides after a moment when no button went down (⌘Tab)', () => {
    const { away, hide } = setup()
    away.blurred()
    vi.advanceTimersByTime(NO_BUTTON_MS - 1)
    expect(hide).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(hide).toHaveBeenCalledOnce()
  })

  it('stays for a drag, and says when it ends once the drop has landed', () => {
    const { away, hide, dragEnded } = setup()
    away.mouse(true)
    away.blurred()
    away.dragged()
    vi.advanceTimersByTime(5000)
    away.mouse(false)
    vi.advanceTimersByTime(DROP_MS - 1)
    expect(dragEnded).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(dragEnded).toHaveBeenCalledOnce()
    expect(hide).not.toHaveBeenCalled()
  })

  it('does nothing once the window has focus again', () => {
    const { away, hide, dragEnded } = setup()
    away.mouse(true)
    away.blurred()
    away.dragged()
    away.mouse(false)
    away.reset()
    vi.advanceTimersByTime(1000)
    expect(hide).not.toHaveBeenCalled()
    expect(dragEnded).not.toHaveBeenCalled()
  })

  it('ignores drags and clicks while the window has focus', () => {
    const { away, hide, dragEnded } = setup()
    away.mouse(true)
    away.dragged()
    away.mouse(false)
    vi.advanceTimersByTime(1000)
    expect(hide).not.toHaveBeenCalled()
    expect(dragEnded).not.toHaveBeenCalled()
  })

  it('says when a drag it came back for ends', () => {
    const { away, hide, dragEnded } = setup()
    away.mouse(true)
    expect(away.dragged()).toBe(false)
    away.cameBack()
    away.mouse(false)
    vi.advanceTimersByTime(DROP_MS)
    expect(dragEnded).toHaveBeenCalledOnce()
    expect(hide).not.toHaveBeenCalled()
  })

  it('hides if the helper stops while waiting', () => {
    const { away, hide } = setup()
    away.mouse(true)
    away.blurred()
    away.stopped()
    expect(hide).toHaveBeenCalledOnce()
    away.blurred()
    expect(hide).toHaveBeenCalledTimes(2)
  })
})
