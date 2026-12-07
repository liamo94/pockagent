/**
 * Collects items and hands them over together, at most once per `schedule` tick. The UI uses it
 * with `requestAnimationFrame` to apply a reply's streamed updates once a frame, rather than
 * rendering once for every few words: the screen can't show them any faster.
 */
export class Batcher<T> {
  private items: T[] = []
  private scheduled = false

  constructor(
    private readonly apply: (items: T[]) => void,
    private readonly schedule: (run: () => void) => void,
  ) {}

  push(item: T): void {
    this.items.push(item)
    if (this.scheduled) return
    this.scheduled = true
    this.schedule(() => {
      this.scheduled = false
      this.flush()
    })
  }

  /** Hands over what's waiting now, e.g. before something that has to come after it. */
  flush(): void {
    if (this.items.length === 0) return
    const items = this.items
    this.items = []
    this.apply(items)
  }
}
