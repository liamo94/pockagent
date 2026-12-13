import type { PromptSchedule } from './types'

/**
 * Scheduled prompts (9.15): a saved prompt that runs by itself, on days at a time, or every few
 * hours, each run a background task (9.14) in a new chat. Times are the Mac's own. A run missed while
 * the Mac slept or pockagent was closed runs once when it's back, however many it missed.
 */

/** Days of the week as JavaScript numbers them: Sunday is 0. */
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The hours "every N hours" can be, so each day's runs fall at the same times. */
export const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12]

/** "09:00" as hours and minutes, or null for a time that isn't one. */
export function parseTime(time: string): { hours: number; minutes: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours < 24 && minutes < 60 ? { hours, minutes } : null
}

/** Every time the schedule is due on the day of `day` (local), earliest first. */
function dueOn(schedule: PromptSchedule, day: Date): Date[] {
  const at = (hours: number, minutes = 0): Date =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes, 0, 0)
  if (schedule.kind === 'hours') {
    const every = EVERY_HOURS.includes(schedule.every) ? schedule.every : 24
    return Array.from({ length: Math.ceil(24 / every) }, (_, i) => at(i * every))
  }
  const time = parseTime(schedule.time)
  if (!time || !schedule.days.includes(day.getDay())) return []
  return [at(time.hours, time.minutes)]
}

/** The day `offset` days from `date`, at its start. */
const dayFrom = (date: Date, offset: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset)

/** The latest time the schedule was due, at or before `now`, within the last week; null if none. */
export function lastDue(schedule: PromptSchedule, now: Date): Date | null {
  for (let back = 0; back <= 7; back++) {
    const times = dueOn(schedule, dayFrom(now, -back)).filter((t) => t.getTime() <= now.getTime())
    if (times.length) return times.at(-1)!
  }
  return null
}

/** The next time the schedule is due, after `now`, within the next week; null if never. */
export function nextDue(schedule: PromptSchedule, now: Date): Date | null {
  for (let ahead = 0; ahead <= 7; ahead++) {
    const time = dueOn(schedule, dayFrom(now, ahead)).find((t) => t.getTime() > now.getTime())
    if (time) return time
  }
  return null
}

/**
 * Whether a prompt is due to run now: its schedule came due since it last ran (or since you set
 * it). Several missed times are one run.
 */
export function isDue(schedule: PromptSchedule, since: number, now: Date): boolean {
  const due = lastDue(schedule, now)
  return !!due && due.getTime() > since
}

/** A schedule in words: "Weekdays at 09:00", "Mon, Wed at 18:30", "Every 3 hours". */
export function scheduleText(schedule: PromptSchedule): string {
  if (schedule.kind === 'hours') return schedule.every === 1 ? 'Every hour' : `Every ${schedule.every} hours`
  const days = [...schedule.days].sort((a, b) => a - b)
  const when =
    days.length === 7
      ? 'Every day'
      : days.join() === WEEKDAYS.join()
        ? 'Weekdays'
        : days.join() === '0,6'
          ? 'Weekends'
          : days.map((d) => DAY_NAMES[d]).join(', ')
  return `${when} at ${schedule.time}`
}

/** A due time as a run's chat names it: "Mon 14 Dec, 09:00". */
export const dueText = (due: Date): string =>
  `${DAY_NAMES[due.getDay()]} ${due.getDate()} ${due.toLocaleString('en-GB', { month: 'short' })}, ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`
