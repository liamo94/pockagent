import { useState } from 'react'
import { frecency } from '@shared/frecency'
import { useStore } from '@/lib/store'

/** How much you've picked something in ⌘K lately (`pickKey`), as of when this list opened. */
export function usePickRank(): (key: string) => number {
  const picks = useStore((s) => s.picks)
  const [now] = useState(Date.now)
  return (key) => frecency(picks, key, now)
}
