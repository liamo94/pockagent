import { useState } from 'react'
import { EVERY_DAY, EVERY_HOURS, nextDue, scheduleText, WEEKDAYS, dueText } from '@shared/schedule'
import type { PromptSchedule } from '@shared/types'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const SELECT =
  'h-control-md rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-foreground/40 dark:bg-input/30'

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

type Choice = 'off' | 'daily' | 'weekdays' | 'days' | 'hours'

const choiceOf = (schedule: PromptSchedule | null): Choice => {
  if (!schedule) return 'off'
  if (schedule.kind === 'hours') return 'hours'
  const days = [...schedule.days].sort().join()
  return days === EVERY_DAY.join() ? 'daily' : days === WEEKDAYS.join() ? 'weekdays' : 'days'
}

/**
 * A saved prompt's schedule (9.15): off, or every day, weekdays or days you tick at a time, or every
 * few hours. Each run is a background task in a new chat that pings you. Saves each change.
 */
export function ScheduleEditor({
  schedule,
  usesClipboard,
  onChange,
}: {
  schedule: PromptSchedule | null
  /** The prompt has {{clipboard}}, which a run fills with whatever's on it then. */
  usesClipboard?: boolean
  onChange: (schedule: PromptSchedule | null) => void
}) {
  const choice = choiceOf(schedule)
  const time = schedule?.kind === 'days' ? schedule.time : '09:00'
  const [typed, setTyped] = useState(time)
  const days = schedule?.kind === 'days' ? schedule.days : WEEKDAYS
  const pick = (next: Choice): void => {
    if (next === 'off') return onChange(null)
    if (next === 'hours') return onChange({ kind: 'hours', every: schedule?.kind === 'hours' ? schedule.every : 3 })
    const picked = next === 'daily' ? EVERY_DAY : next === 'weekdays' ? WEEKDAYS : days
    onChange({ kind: 'days', days: picked, time })
  }
  const next = schedule && nextDue(schedule, new Date())
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Schedule</div>
          <div className="text-xs text-muted-foreground">
            {schedule
              ? `${scheduleText(schedule)}. Each run is a new chat that pings you when it’s done${next ? `; next ${dueText(next)}` : ''}.`
              : 'Off: it runs when you run it'}
            {schedule && usesClipboard && ' {{clipboard}} takes whatever’s on your clipboard when it runs.'}
          </div>
        </div>
        <select
          aria-label="Schedule"
          className={SELECT}
          value={choice}
          onChange={(e) => pick(e.target.value as Choice)}
        >
          <option value="off">Off</option>
          <option value="daily">Every day</option>
          <option value="weekdays">Weekdays</option>
          <option value="days">On days…</option>
          <option value="hours">Every few hours</option>
        </select>
      </div>
      {schedule?.kind === 'days' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {choice === 'days' &&
            DAY_LETTERS.map((letter, day) => {
              const on = schedule.days.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={DAY_NAMES[day]}
                  title={DAY_NAMES[day]}
                  aria-pressed={on}
                  className={cn(
                    'size-control-sm rounded-full border text-xs',
                    on
                      ? 'border-brand bg-brand/15 text-foreground'
                      : 'text-muted-foreground hover:bg-muted active:bg-pressed',
                  )}
                  onClick={() => {
                    const picked = on ? schedule.days.filter((d) => d !== day) : [...schedule.days, day].sort()
                    if (picked.length > 0) onChange({ ...schedule, days: picked })
                  }}
                >
                  {letter}
                </button>
              )
            })}
          <span className="text-xs text-muted-foreground">at</span>
          <Input
            aria-label="Time"
            type="time"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => {
              if (/^\d{2}:\d{2}$/.test(typed)) onChange({ ...schedule, time: typed })
              else setTyped(schedule.time)
            }}
            className="h-control-md w-28 text-sm"
          />
        </div>
      )}
      {schedule?.kind === 'hours' && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Every
          <select
            aria-label="Every how many hours"
            className={SELECT}
            value={schedule.every}
            onChange={(e) => onChange({ kind: 'hours', every: Number(e.target.value) })}
          >
            {EVERY_HOURS.map((hours) => (
              <option key={hours} value={hours}>
                {hours}
              </option>
            ))}
          </select>
          {schedule.every === 1 ? 'hour' : 'hours'}, from midnight
        </div>
      )}
    </div>
  )
}
