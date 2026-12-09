import { describe, expect, it } from 'vitest'
import type { HelperLine, RunHelper } from '../../harness/helper/helper'
import { appleModel, findAppleIntelligence } from './apple'

const saying = (line: HelperLine | Record<string, unknown>): RunHelper =>
  async function* () {
    yield line as HelperLine
  }

describe('findAppleIntelligence', () => {
  it('connects with the window this Mac’s model has, and says why when it can’t', async () => {
    expect(await findAppleIntelligence(saying({ available: true, contextSize: 8192 }))).toEqual({ contextSize: 8192 })
    await expect(
      findAppleIntelligence(saying({ available: false, reason: 'Apple Intelligence is off. Turn it on…' })),
    ).rejects.toThrow('Apple Intelligence is off')
  })
})

describe('appleModel', () => {
  it('keeps a quarter of the window for the reply', () => {
    expect(appleModel(8192).limits).toEqual({ context: 8192, output: 2048 })
  })
})
