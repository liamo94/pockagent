import { useEffect, useState } from 'react'
import type { SearchResult } from '@shared/types'
import { api } from '@/lib/api'

/** Searches chat titles and messages as you type, after a short pause. */
export function useSearch(query: string): SearchResult[] | null {
  const [results, setResults] = useState<SearchResult[] | null>(null)

  useEffect(() => {
    if (!query.trim()) return
    let cancelled = false
    const timer = setTimeout(() => {
      void api.chats.search(query).then((found) => {
        if (!cancelled) setResults(found)
      })
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  // An empty box means "not searching", even if an older search left results behind.
  return query.trim() ? results : null
}
