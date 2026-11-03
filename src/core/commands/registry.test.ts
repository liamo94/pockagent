import { describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from './registry'

describe('CommandRegistry', () => {
  it('runs commands by ID and offers global ones for shortcuts', async () => {
    const toggle = vi.fn()
    const commands = new CommandRegistry()
    commands.register(
      { id: 'toggle-window', title: 'Show or hide pockagent', global: true, run: toggle },
      { id: 'open-settings', title: 'Settings', run: () => {} },
    )
    expect(commands.list().map((c) => c.id)).toEqual(['toggle-window', 'open-settings'])
    expect(Object.keys(commands.globalHandlers())).toEqual(['toggle-window'])

    commands.globalHandlers()['toggle-window']!()
    await commands.run('toggle-window')
    expect(toggle).toHaveBeenCalledTimes(2)
    await expect(commands.run('nope')).rejects.toThrow('no command called nope')
    expect(() => commands.register({ id: 'open-settings', title: 'Again', run: () => {} })).toThrow()
  })
})
