import { oneAtATime } from '@core/lib/one-at-a-time'

/**
 * ⌃⌥A, ⌃⌥S and ⌘K → Attach screenshot share the clipboard and the screen, so only one runs at a
 * time: one started while another is running is skipped.
 */
export const exclusive = oneAtATime()
