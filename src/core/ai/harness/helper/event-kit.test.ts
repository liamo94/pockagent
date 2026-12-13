import { describe, expect, it } from 'vitest'
import { eventKitWith } from './event-kit'
import { helperError, type HelperLine, type RunHelper } from './helper'

/** A helper that answers each command with `answers[command]`, recording what it was asked. */
function fake(answers: Record<string, HelperLine>) {
  const asked: [string, unknown][] = []
  const run: RunHelper = async function* (command, request) {
    asked.push([command, request])
    const line = answers[command]!
    if (line.type === 'error') throw helperError(line)
    yield line
  }
  return { asked, eventKit: eventKitWith(run) }
}

describe('EventKit through the helper (9.10)', () => {
  it('sends each call to its calendar- command and reads its one line', async () => {
    const { asked, eventKit } = fake({
      'calendar-status': { type: 'status', events: 'allowed', reminders: 'not-asked' },
      'calendar-access': { type: 'access', granted: true, status: 'allowed' },
      'calendar-add-reminder': { type: 'added', id: 'r1', list: 'Reminders' },
      'calendar-remove-reminder': { type: 'removed' },
    })
    expect(await eventKit.status()).toEqual({ events: 'allowed', reminders: 'not-asked' })
    expect(await eventKit.access('reminders')).toBe('allowed')
    expect(await eventKit.addReminder({ title: 'Call Sam' })).toEqual({ id: 'r1', list: 'Reminders' })
    await eventKit.removeReminder('r1')
    expect(asked).toEqual([
      ['calendar-status', {}],
      ['calendar-access', { kind: 'reminders' }],
      ['calendar-add-reminder', { title: 'Call Sam' }],
      ['calendar-remove-reminder', { id: 'r1' }],
    ])
  })

  it('says why when macOS hasn’t allowed it, rather than asking', async () => {
    const message = 'pockagent isn’t allowed to use Calendar. Turn it on in Settings → Tools.'
    const { eventKit } = fake({ 'calendar-events': { type: 'error', kind: 'no-access', message } })
    await expect(eventKit.events(0, 1)).rejects.toThrow(message)
  })
})
