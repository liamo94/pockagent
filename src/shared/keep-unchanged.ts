/**
 * Two values the same all the way down: numbers, strings and the like by value, arrays and plain
 * objects by what's in them. For data that came from JSON or IPC (structured clone), which holds
 * nothing else.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, i) => sameValue(item, b[i]))
  }
  if (Array.isArray(b)) return false
  const keysA = Object.keys(a)
  if (keysA.length !== Object.keys(b).length) return false
  return keysA.every(
    (key) =>
      Object.hasOwn(b, key) && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  )
}

/**
 * `next`, with each item that's the same as the one with its ID in `prev` swapped for that one, so
 * whatever drew it can tell nothing changed by `===` (a sidebar row, 10x hunt). `prev` itself when
 * nothing changed at all, in the same order.
 */
export function keepUnchanged<T extends { id: string }>(prev: readonly T[], next: T[]): T[] {
  const old = new Map(prev.map((item) => [item.id, item]))
  let changed = prev.length !== next.length
  const kept = next.map((item, i) => {
    const before = old.get(item.id)
    const same = before !== undefined && sameValue(before, item)
    if (!same || prev[i] !== before) changed = true
    return same ? before : item
  })
  return changed ? kept : (prev as T[])
}
