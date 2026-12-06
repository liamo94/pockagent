import { describe, expect, it, vi } from 'vitest'
import { oneAtATime } from './one-at-a-time'

describe('oneAtATime', () => {
  it('skips a task started while another runs, and runs the next one after', async () => {
    const exclusive = oneAtATime()
    let finish = (): void => {}
    const first = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const second = vi.fn(async () => {})
    const a = exclusive(first)
    const b = exclusive(second)

    const running = a()
    await b()
    expect(second).not.toHaveBeenCalled()
    finish()
    await running
    await b()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('lets go after a task fails', async () => {
    const exclusive = oneAtATime()
    await expect(exclusive(() => Promise.reject(new Error('no')))()).rejects.toThrow('no')
    const next = vi.fn(async () => {})
    await exclusive(next)()
    expect(next).toHaveBeenCalled()
  })
})
