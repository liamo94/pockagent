import type { EventKitKind, MacAccess } from '@shared/types'
import type { RunHelper } from './helper'

/**
 * Your calendar and reminders through the helper (9.10, native/helper/calendar.swift), which runs
 * EventKit on its own so macOS asks in its name. Only `access` asks; the rest fail with why when
 * macOS hasn't said yes. Times go both ways in milliseconds; days and times are the Mac's own.
 */

export interface MacEvent {
  title: string
  start: number
  end: number
  allDay: boolean
  calendar: string
  location: string
  notes: string
}

export interface MacReminder {
  title: string
  list: string
  notes: string
  /** 0 is none; 1 high, 5 medium, 9 low, as EventKit has it. */
  priority: number
  due?: number
  dueHasTime?: boolean
}

export interface NewEvent {
  title: string
  start: number
  end: number
  allDay: boolean
  location?: string
  notes?: string
  /** A calendar's name; the default one when it's missing or can't take events. */
  calendar?: string
}

export interface NewReminder {
  title: string
  due?: number
  dueHasTime?: boolean
  notes?: string
  /** A list's name; the default one when it's missing. */
  list?: string
}

export interface EventKit {
  status(): Promise<Record<EventKitKind, MacAccess>>
  /** Asks macOS, the first time; resolves to what it allows now. */
  access(kind: EventKitKind): Promise<MacAccess>
  events(from: number, to: number): Promise<{ events: MacEvent[]; more: number; calendars: string[] }>
  addEvent(event: NewEvent): Promise<{ id: string; calendar: string }>
  reminders(list?: string): Promise<{ reminders: MacReminder[]; more: number; lists: string[] }>
  addReminder(reminder: NewReminder): Promise<{ id: string; list: string }>
  /** Takes back a reminder pockagent added (a card's Undo, 9.22). */
  removeReminder(id: string): Promise<void>
}

/** The helper's one line of `type`. */
async function lineOf(
  run: RunHelper,
  command: string,
  request: unknown,
  type: string,
): Promise<Record<string, unknown>> {
  for await (const line of run(command, request)) if (line.type === type) return line
  throw new Error('The helper didn’t answer.')
}

export const eventKitWith = (run: RunHelper): EventKit => ({
  status: async () => {
    const line = await lineOf(run, 'calendar-status', {}, 'status')
    return { events: line.events as MacAccess, reminders: line.reminders as MacAccess }
  },
  access: async (kind) => (await lineOf(run, 'calendar-access', { kind }, 'access')).status as MacAccess,
  events: async (from, to) => {
    const line = await lineOf(run, 'calendar-events', { from, to }, 'events')
    return { events: line.events as MacEvent[], more: line.more as number, calendars: line.calendars as string[] }
  },
  addEvent: async (event) => {
    const line = await lineOf(run, 'calendar-add-event', event, 'added')
    return { id: line.id as string, calendar: line.calendar as string }
  },
  reminders: async (list) => {
    const line = await lineOf(run, 'calendar-reminders', list ? { list } : {}, 'reminders')
    return { reminders: line.reminders as MacReminder[], more: line.more as number, lists: line.lists as string[] }
  },
  addReminder: async (reminder) => {
    const line = await lineOf(run, 'calendar-add-reminder', reminder, 'added')
    return { id: line.id as string, list: line.list as string }
  },
  removeReminder: async (id) => void (await lineOf(run, 'calendar-remove-reminder', { id }, 'removed')),
})
