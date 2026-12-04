import { describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from './registry'

describe('CommandRegistry', () => {
  it('runs main commands itself and forwards window ones to the UI', async () => {
    const toggle = vi.fn()
    const forward = vi.fn()
    const commands = new CommandRegistry(
      { 'toggle-window': toggle, 'toggle-expanded': vi.fn(), 'toggle-pinned': vi.fn(), 'hide-window': vi.fn() },
      forward,
    )

    await commands.run('toggle-window')
    expect(toggle).toHaveBeenCalledOnce()
    await commands.run('open-settings')
    expect(forward).toHaveBeenCalledWith('open-settings')
    await expect(commands.run('nope')).rejects.toThrow('no command called nope')
  })

  it('offers global commands for system-wide shortcuts', () => {
    const forward = vi.fn()
    const commands = new CommandRegistry(
      { 'toggle-window': vi.fn(), 'toggle-expanded': vi.fn(), 'toggle-pinned': vi.fn(), 'hide-window': vi.fn() },
      forward,
    )
    const handlers = commands.globalHandlers()
    expect(Object.keys(handlers)).toEqual(['toggle-window', 'new-chat'])
    handlers['new-chat']!()
    expect(forward).toHaveBeenCalledWith('new-chat')
  })
})
