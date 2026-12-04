import { describe, expect, it, vi } from 'vitest'
import { COMMANDS, type MainCommandId } from '@shared/commands'
import { CommandRegistry } from './registry'

/** A mock handler for every 'main' command. */
const mainHandlers = (): Record<MainCommandId, () => void> => {
  const handlers = {} as Record<MainCommandId, () => void>
  for (const c of COMMANDS) if (c.runsIn === 'main') handlers[c.id as MainCommandId] = vi.fn()
  return handlers
}

describe('CommandRegistry', () => {
  it('runs main commands itself and forwards window ones to the UI', async () => {
    const handlers = mainHandlers()
    const forward = vi.fn()
    const commands = new CommandRegistry(handlers, forward)

    await commands.run('toggle-window')
    expect(handlers['toggle-window']).toHaveBeenCalledOnce()
    await commands.run('open-settings')
    expect(forward).toHaveBeenCalledWith('open-settings')
    await expect(commands.run('nope')).rejects.toThrow('no command called nope')
  })

  it('offers global commands for system-wide shortcuts', () => {
    const forward = vi.fn()
    const handlers = new CommandRegistry(mainHandlers(), forward).globalHandlers()
    expect(Object.keys(handlers)).toEqual(['toggle-window', 'new-chat'])
    handlers['new-chat']!()
    expect(forward).toHaveBeenCalledWith('new-chat')
  })
})
