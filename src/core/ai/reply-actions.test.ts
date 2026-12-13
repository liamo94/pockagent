import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILT_IN_SHAPES } from '@shared/structured'
import { actOn, contactFrom, eventFrom, icsOf, vcardOf } from './reply-actions'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('acting on a structured reply (9.22)', () => {
  it('reads an event by its field names, from the built-in shape or one of your own', () => {
    const built = eventFrom({
      title: 'Lunch, with Sam',
      start: '2026-12-14T13:00',
      end: '',
      location: 'Café; upstairs',
      notes: '',
    })
    const ics = icsOf(built, new Date('2026-12-13T10:00:00Z'))
    expect(ics).toContain('DTSTART:20261214T130000\r\n')
    // No end: an hour.
    expect(ics).toContain('DTEND:20261214T140000\r\n')
    expect(ics).toContain('SUMMARY:Lunch\\, with Sam')
    expect(ics).toContain('LOCATION:Café\\; upstairs')
    // Your own shape's names: "When" and "What", a whole day.
    const own = icsOf(eventFrom({ What: 'Holiday', When: '2026-12-24', Until: '2026-12-26' }))
    expect(own).toContain('DTSTART;VALUE=DATE:20261224')
    expect(own).toContain('DTEND;VALUE=DATE:20261227') // the day after its last
    // An end that doesn't go with the start (a day for a time, or before it) leaves the usual length (Review 4).
    const mixed = icsOf(eventFrom({ title: 'Call', start: '2026-12-14T15:00', end: '2026-12-14' }))
    expect(mixed).toContain('DTEND:20261214T160000\r\n')
    const backwards = icsOf(eventFrom({ title: 'Trip', start: '2026-12-24', end: '2026-12-20' }))
    expect(backwards).toContain('DTEND;VALUE=DATE:20261225')
    expect(() => eventFrom({ title: 'No time' })).toThrow(/no start/)
    expect(() => eventFrom({ title: 'x', start: 'sometime soon' })).toThrow(/can’t read/)
  })

  it('reads a contact, splitting a full name, and writes a vCard Contacts takes', () => {
    const contact = contactFrom({
      name: 'Ada Byron Lovelace',
      phone: ['+44 20 7946 0000'],
      email: ['ada@example.com', 'ada@work.example'],
      company: 'Analytical Engines',
      jobTitle: '',
      address: '',
      birthday: '1815-12-10',
      notes: '',
    })
    expect(contact).toMatchObject({
      first: 'Ada Byron',
      last: 'Lovelace',
      emails: ['ada@example.com', 'ada@work.example'],
    })
    const card = vcardOf(contact)
    expect(card).toContain('N:Lovelace;Ada Byron;;;')
    expect(card).toContain('FN:Ada Byron Lovelace')
    expect(card.match(/EMAIL;/g)).toHaveLength(2)
    expect(card).toContain('BDAY:1815-12-10')
    expect(() => contactFrom({ phone: '1' })).toThrow(/no name/)
  })

  it('opens the file in the app, or runs the shortcut with the JSON, and says what happened', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'actions-'))
    made.push(dir)
    const opened: [string, string][] = []
    const ran: [string, string][] = []
    const deps = {
      dir,
      open: async (file: string, app: string) => void opened.push([file, app]),
      runShortcut: async (name: string, input: string) => {
        ran.push([name, input])
        return 'Logged.'
      },
    }
    const event = { title: 'Lunch', start: '2026-12-14T13:00', end: '', location: '', notes: '' }
    expect((await actOn(BUILT_IN_SHAPES[0]!.action!, event, deps)).said).toMatch(/Calendar has “Lunch” open to add/)
    expect(opened[0]![1]).toBe('Calendar')
    expect(readFileSync(opened[0]![0], 'utf8')).toContain('BEGIN:VEVENT')
    expect((await actOn({ kind: 'contacts' }, { name: 'Sam Lee' }, deps)).said).toMatch(/Contacts has Sam Lee/)
    expect(opened[1]).toEqual([expect.stringMatching(/\.vcf$/), 'Contacts'])
    expect(await actOn({ kind: 'shortcut', shortcut: 'Log it' }, event, deps)).toEqual({
      said: '“Log it” ran. Logged.',
    })
    expect(JSON.parse(ran[0]![1])).toEqual(event)
  })

  it('adds a reminder at once, by its field names, with its ID for Undo (9.10)', async () => {
    const added: unknown[] = []
    const deps = {
      dir: tmpdir(),
      open: async () => {},
      runShortcut: async () => '',
      addReminder: async (fields: { title: string; due: string; notes: string; list: string }) => {
        added.push(fields)
        return { id: 'r1', list: fields.list || 'Reminders', due: 'Mon 14 Dec 2026, 09:00' }
      },
    }
    const reply = { Task: 'Call Sam', Deadline: '2026-12-14T09:00', notes: '', list: 'Work' }
    expect(await actOn({ kind: 'reminders' }, reply, deps)).toEqual({
      said: 'Added “Call Sam” to Work, due Mon 14 Dec 2026, 09:00.',
      reminderId: 'r1',
    })
    expect(added).toEqual([{ title: 'Call Sam', due: '2026-12-14T09:00', notes: '', list: 'Work' }])
    await expect(actOn({ kind: 'reminders' }, { due: '2026-12-14' }, deps)).rejects.toThrow(/no title/)
  })
})
