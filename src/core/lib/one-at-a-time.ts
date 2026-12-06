/**
 * Wraps tasks so only one runs at a time: one started while another is running is skipped, not
 * queued. For shortcuts that touch shared things like the clipboard, where a second press
 * halfway through the first would trip over it.
 */
export function oneAtATime(): <A extends unknown[]>(
  task: (...args: A) => Promise<void>,
) => (...args: A) => Promise<void> {
  let running = false
  return (task) =>
    async (...args) => {
      if (running) return
      running = true
      try {
        await task(...args)
      } finally {
        running = false
      }
    }
}
