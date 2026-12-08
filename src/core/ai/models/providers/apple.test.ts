import { describe, expect, it } from 'vitest'
import { findShortcut } from './apple'

describe('findShortcut', () => {
  it('connects when the shortcut is there, and says what to do when it isn’t', async () => {
    expect(await findShortcut(async () => ['Text Last Image', 'Ask pockagent'])).toEqual({ shortcut: 'Ask pockagent' })
    await expect(findShortcut(async () => ['Text Last Image'])).rejects.toThrow(
      'There’s no shortcut called “Ask pockagent” yet',
    )
    await expect(
      findShortcut(async () => {
        throw new Error('not found')
      }),
    ).rejects.toThrow('macOS 26 or later')
  })
})
