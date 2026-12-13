import { describe, expect, it } from 'vitest'
import { rememberedOf } from '@shared/memory'
import type { Memory } from '@shared/types'
import { MAX_FACT, rememberTool } from './remember'

const signal = new AbortController().signal

function setup(existing: string[] = []) {
  const memories: Memory[] = existing.map((text, i) => ({ id: `m${i}`, text, createdAt: 0, updatedAt: 0 }) as Memory)
  const tool = rememberTool({
    listMemories: async () => memories,
    addMemory: async (text) => {
      const memory = { id: `m${memories.length}`, text, createdAt: 0, updatedAt: 0 } as Memory
      memories.push(memory)
      return memory
    },
  })
  return { tool, memories }
}

describe('the remember tool (9.21)', () => {
  it('saves a fact without asking, unless after outside text, and the chip can read what it saved', async () => {
    const { tool, memories } = setup()
    expect(tool.needsApproval).toBe(false)
    expect(tool.asksAfterOutside).toBe(true)
    const said = await tool.execute({ fact: '  uses   pnpm, not npm. ' }, { signal })
    expect(memories.map((m) => m.text)).toEqual(['Uses pnpm, not npm.'])
    expect(rememberedOf(said)).toBe('Uses pnpm, not npm.')
  })

  it('doesn’t save a fact twice, or one too long for memory', async () => {
    const { tool, memories } = setup(['Uses pnpm, not npm.'])
    const said = await tool.execute({ fact: 'uses PNPM, not npm.' }, { signal })
    expect(rememberedOf(said)).toBeNull()
    expect(memories).toHaveLength(1)
    await expect(tool.execute({ fact: 'x'.repeat(MAX_FACT + 1) }, { signal })).rejects.toThrow(/too long/)
  })
})
