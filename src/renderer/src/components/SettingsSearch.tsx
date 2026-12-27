import { SearchIcon, XIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { settingKey, settingValue } from '@shared/setting-entries'
import { toAccelerator } from '@shared/shortcuts'
import { searchSettings, type SettingsSearchResult } from '@shared/settings-search'
import { pageOfSection, SETTINGS_PAGES } from '@shared/settings-pages'
import { formatShortcut } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Matched } from './palette/matched'
import { PageTile } from './SettingsPageTile'

const LIST_ID = 'settings-search-results'
const optionId = (at: number): string => `settings-search-${at}`

/** What the field and its results share: what's typed, what it found, the highlighted row. */
export interface SettingsSearch {
  query: string
  setQuery: (query: string) => void
  results: SettingsSearchResult[]
  active: number
  setActive: (at: number) => void
  pick: (result: SettingsSearchResult) => void
}

/**
 * Settings' search (Liam, 27 December 2026). It has the keyboard when Settings opens, unless
 * Settings opened at something (⌘K's jump to a setting, Add key, a prompt's or project's editor),
 * and Find in chat's keys (⌘F) give it back. Picking a page opens it; picking a setting opens its
 * page at its row.
 */
export function useSettingsSearch(): {
  search: SettingsSearch
  /** The field's `ref`: the expanded window and the small one each draw their own. */
  setInput: (input: HTMLInputElement | null) => void
} {
  // In the store, so going to a page or a setting (here, from ⌘K or a button) empties it.
  const query = useStore((s) => s.settingsQuery)
  const setQuery = useStore((s) => s.setSettingsQuery)
  // The highlighted row, back to the first whenever the search changes.
  const [highlight, setHighlight] = useState({ query, at: 0 })
  const active = highlight.query === query ? highlight.at : 0
  const setActive = (at: number): void => setHighlight({ query, at })
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  // Read as Settings first draws: the effects that handle these clear them before the field is set.
  const [focusOnOpen] = useState(() => {
    const s = useStore.getState()
    return !s.settingToShow && !s.addingKey && !s.promptToEdit && !s.projectToEdit
  })
  const opened = useRef(false)
  const results = useMemo(() => searchSettings(query), [query])
  const pick = (result: SettingsSearchResult): void => {
    // Each empties the search.
    const { setSettingsPage, showSetting } = useStore.getState()
    if (result.kind === 'page') setSettingsPage(result.id)
    else showSetting(settingKey(result.entry))
  }
  // Once, as Settings opens: not again when the window expands and draws the field elsewhere.
  useEffect(() => {
    if (!input || opened.current) return
    opened.current = true
    if (focusOnOpen) input.focus()
  }, [input, focusOnOpen])
  useEffect(() => {
    if (!input) return
    // Before the window's own shortcuts, where these keys are Find in chat.
    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      const keys = useStore.getState().settings?.windowShortcuts['find-in-chat']
      if (!keys || toAccelerator(e) !== keys) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      e.preventDefault()
      input.focus()
      input.select()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [input])
  return { search: { query, setQuery, results, active, setActive, pick }, setInput }
}

/** The field: ↑↓ move through what it found, ↩ opens it, Esc empties it, then leaves. */
export function SettingsSearchField({
  search: s,
  inputRef,
  className,
}: {
  search: SettingsSearch
  inputRef: (input: HTMLInputElement | null) => void
  className?: string
}) {
  const open = s.query.trim() !== ''
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape' && s.query) {
      // Or Esc would also leave Settings.
      e.stopPropagation()
      s.setQuery('')
    } else if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && s.results.length > 0) {
      e.preventDefault()
      const by = e.key === 'ArrowDown' ? 1 : -1
      const next = (s.active + by + s.results.length) % s.results.length
      s.setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && s.results[s.active]) {
      e.preventDefault()
      s.pick(s.results[s.active]!)
    }
  }
  return (
    <div className={cn('relative', className)}>
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Search settings"
        aria-expanded={open}
        aria-controls={open ? LIST_ID : undefined}
        aria-activedescendant={open && s.results.length > 0 ? optionId(s.active) : undefined}
        aria-autocomplete="list"
        placeholder="Search"
        spellCheck={false}
        value={s.query}
        onChange={(e) => s.setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        className={cn(
          'h-control-sm w-full min-w-0 rounded-md border border-input bg-transparent pr-7 pl-7 text-sm shadow-xs outline-none placeholder:text-muted-foreground dark:bg-white/5',
          'focus-visible:border-foreground/80 focus-visible:ring-[3px] focus-visible:ring-foreground/10',
        )}
      />
      {s.query && (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={(e) => {
            s.setQuery('')
            e.currentTarget.parentElement?.querySelector('input')?.focus()
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  )
}

/** What it found, in place of the page: pages, and settings with where they are and their value. */
export function SettingsSearchResults({ search: s }: { search: SettingsSearch }) {
  const settings = useStore((st) => st.settings)
  const count = s.results.length
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="text-xs text-muted-foreground">
        {count === 0 ? `No settings match “${s.query.trim()}”` : `${count} ${count === 1 ? 'result' : 'results'}`}
      </p>
      {count > 0 && (
        <div
          id={LIST_ID}
          role="listbox"
          aria-label="Settings found"
          className="flex flex-col overflow-hidden rounded-xl border bg-card p-1"
        >
          {s.results.map((result, at) => {
            const page =
              result.kind === 'page'
                ? SETTINGS_PAGES.find((p) => p.id === result.id)!
                : SETTINGS_PAGES.find((p) => p.id === pageOfSection(result.entry.section))!
            const value = result.kind === 'setting' && settings ? settingValue(result.entry, settings) : null
            const shown =
              value && result.kind === 'setting' && result.entry.kind === 'shortcut' && value !== 'None'
                ? formatShortcut(value)
                : value
            return (
              <div
                key={result.kind === 'page' ? `page:${result.id}` : settingKey(result.entry)}
                id={optionId(at)}
                role="option"
                aria-selected={at === s.active}
                // The field keeps the keyboard.
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => at !== s.active && s.setActive(at)}
                onClick={() => s.pick(result)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm compact:py-1',
                  at === s.active && 'bg-accent text-accent-foreground',
                )}
              >
                <PageTile id={page.id} />
                <span className="min-w-0 flex-1 truncate">
                  <Matched text={result.kind === 'page' ? page.title : result.entry.label} query={result.match} />{' '}
                  <span className="text-xs text-muted-foreground">
                    · {result.kind === 'page' ? 'Page' : sectionName(result.entry.section, page.title)}
                  </span>
                </span>
                {shown && <span className="shrink-0 text-xs text-muted-foreground">{shown}</span>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * Where a setting is: its page, and its section when that's named otherwise ("Tools › MCP
 * servers"), or the section alone when it names the page ("Shortcuts anywhere").
 */
const sectionName = (section: string, page: string): string =>
  section.toLowerCase().includes(page.toLowerCase()) ? section : `${page} › ${section}`
