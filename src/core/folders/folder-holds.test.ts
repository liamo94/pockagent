import { describe, expect, it } from 'vitest'
import { FolderHolds } from './folder-holds'

describe('FolderHolds', () => {
  it('holds a folder until let go, by its full path', () => {
    const holds = new FolderHolds()
    const release = holds.hold('/repo/wt/', 'Updating feature.')
    expect(holds.why('/repo/wt')).toBe('Updating feature.')
    expect(() => holds.hold('/repo/wt', 'Again')).toThrow('Updating feature.')
    release()
    expect(holds.why('/repo/wt')).toBeNull()
  })
})
