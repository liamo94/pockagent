import { describe, expect, it } from 'vitest'
import { Batcher } from './batcher'

/** A batcher whose ticks run when the test says, like frames. */
function setup() {
  const applied: number[][] = []
  const ticks: (() => void)[] = []
  const batcher = new Batcher<number>(
    (items) => applied.push(items),
    (run) => ticks.push(run),
  )
  const tick = () => ticks.splice(0).forEach((run) => run())
  return { batcher, applied, ticks, tick }
}

describe('Batcher', () => {
  it('hands over everything pushed before the tick in one go', () => {
    const { batcher, applied, ticks, tick } = setup()
    batcher.push(1)
    batcher.push(2)
    batcher.push(3)
    expect(ticks).toHaveLength(1)
    expect(applied).toEqual([])
    tick()
    expect(applied).toEqual([[1, 2, 3]])
  })

  it('waits for another tick for what comes after', () => {
    const { batcher, applied, tick } = setup()
    batcher.push(1)
    tick()
    batcher.push(2)
    tick()
    expect(applied).toEqual([[1], [2]])
  })

  it('flushes at once, leaving nothing for the tick', () => {
    const { batcher, applied, tick } = setup()
    batcher.push(1)
    batcher.flush()
    expect(applied).toEqual([[1]])
    tick()
    batcher.flush()
    expect(applied).toEqual([[1]])
  })
})
