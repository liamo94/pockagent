import { describe, expect, it } from 'vitest'
import type { HelperLine, RunHelper } from '../../harness/helper/helper'
import { appleModel, findAppleIntelligence } from './apple'

const saying = (line: HelperLine | Record<string, unknown>): RunHelper =>
  async function* () {
    yield line as HelperLine
  }

describe('findAppleIntelligence', () => {
  it.runIf(process.platform === 'darwin')(
    'connects with the window this Mac’s model has, and says why when it can’t',
    async () => {
      expect(await findAppleIntelligence(saying({ available: true, contextSize: 8192 }))).toEqual({ contextSize: 8192 })
      // macOS 27's model sees images (9.23).
      expect(await findAppleIntelligence(saying({ available: true, contextSize: 8192, images: true }))).toEqual({
        contextSize: 8192,
        images: true,
      })
      await expect(
        findAppleIntelligence(saying({ available: false, reason: 'Apple Intelligence is off. Turn it on…' })),
      ).rejects.toThrow('Apple Intelligence is off')
    },
  )

  // CI runs the tests on Windows and Linux too (13.3).
  it.skipIf(process.platform === 'darwin')('says it needs a Mac anywhere else, without asking the helper', async () => {
    await expect(findAppleIntelligence(saying({ available: true, contextSize: 8192 }))).rejects.toThrow('needs a Mac')
  })
})

describe('appleModel', () => {
  it('keeps a quarter of the window for the reply', () => {
    expect(appleModel(8192).limits).toEqual({ context: 8192, output: 2048 })
  })

  it('sees images on macOS 27, at about 150 tokens each whatever their size (9.23)', () => {
    expect(appleModel(8192).capabilities?.vision).toBe(false)
    const sees = appleModel(8192, true)
    expect(sees.capabilities?.vision).toBe(true)
    expect(sees.limits).toEqual({ context: 8192, output: 2048, imageTokens: 160 })
  })
})
