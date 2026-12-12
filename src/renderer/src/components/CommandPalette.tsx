import { useEffect, useRef, useState } from 'react'
import { currentChat } from '@shared/command-context'
import { CommandDialog, CommandEmpty, CommandInput, CommandList } from '@/components/ui/command'
import { api } from '@/lib/api'
import { useStore, type PalettePage } from '@/lib/store'
import { targetOf, type ActionTarget } from '@shared/palette-targets'
import { ActionsPage } from './palette/actions'
import { PAGES } from './palette/pages'
import { SCOPES, TopLevel } from './palette/top-level'

/** ⌘K: run a command, switch model, or jump to any chat (searching titles and messages). */
export function CommandPalette() {
  const palette = useStore((s) => s.palette)
  const closePalette = useStore((s) => s.closePalette)
  return (
    <CommandDialog
      open={!!palette}
      onOpenChange={(open) => {
        if (!open) closePalette()
      }}
      shouldFilter={false}
      showCloseButton={false}
      // The dialog gives focus back to where it was (the composer) as it closes. A command that
      // moved it, like Find in chat or Edit last message, keeps it. A message still selected gets
      // it back, so C, E and R act on it again and clicking elsewhere lets go of it.
      onCloseAutoFocus={(e) => {
        if (document.activeElement && document.activeElement !== document.body) return e.preventDefault()
        const selected = useStore.getState().selectedMessageId
        const box = selected && document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(selected)}"]`)
        if (!box) return
        e.preventDefault()
        box.focus()
      }}
      className="top-16 translate-y-0 sm:max-w-md"
    >
      {/* The dialog only renders this while open. Keyed, so each list starts with an empty search. */}
      <PaletteBody key={palette?.page ?? 'commands'} page={palette?.page ?? null} />
    </CommandDialog>
  )
}

/** The search box, and the top level or the list `page` under it (palette/pages.tsx). */
function PaletteBody({ page }: { page: PalettePage | null }) {
  const openPalette = useStore((s) => s.openPalette)
  const closePalette = useStore((s) => s.closePalette)
  // Rename starts from the current name, so a small fix is a small edit.
  const [query, setQuery] = useState(() => (page === 'rename' ? (currentChat(useStore.getState())?.title ?? '') : ''))
  // The kind of thing the top level is narrowed to, by typing its prefix first (palette/top-level.tsx).
  const [scope, setScope] = useState<(typeof SCOPES)[string] | null>(null)
  // A result's actions (⌘↩ or →), and the search to go back to (Backspace).
  const [actions, setActions] = useState<{ target: ActionTarget; query: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Attach page… starts from a link on the clipboard, selected, so typing replaces it.
  useEffect(() => {
    if (page !== 'link') return
    void api.clipboard.link().then((link) => {
      if (!link || input.current?.value) return
      setQuery(link)
      requestAnimationFrame(() => input.current?.select())
    })
  }, [page])

  const close = (then: () => void): void => {
    closePalette()
    then()
  }
  const shown = page ? PAGES[page] : null
  const search = (value: string): void => {
    const prefix = !page && !scope && !actions ? SCOPES[value.charAt(0)] : undefined
    if (prefix) setScope(prefix)
    setQuery(prefix ? value.slice(1) : value)
  }

  return (
    <>
      <CommandInput
        ref={input}
        autoFocus
        value={query}
        onValueChange={search}
        chip={
          scope && (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {scope.name}
            </span>
          )
        }
        placeholder={
          actions
            ? 'Search actions…'
            : (shown?.placeholder ?? (scope ? `Search ${scope.name.toLowerCase()}…` : 'Type a command, model or chat…'))
        }
        onKeyDown={(e) => {
          const field = e.currentTarget
          const atEnd = field.selectionStart === field.value.length && field.selectionEnd === field.value.length
          // ⌘↩, or → with nothing after the cursor, opens the highlighted result's actions.
          if (!actions && ((e.key === 'Enter' && e.metaKey) || (e.key === 'ArrowRight' && atEnd))) {
            const highlighted = document.querySelector('[cmdk-item][data-selected="true"]')
            const target = targetOf(highlighted?.getAttribute('data-value'))
            if (!target) return
            e.preventDefault()
            setActions({ target, query })
            setQuery('')
            return
          }
          if (e.key !== 'Backspace' || query) return
          // Backspace on an empty search goes back from actions to the list they came from, drops
          // the scope, or goes back from a list to the commands.
          if (actions) {
            e.preventDefault()
            setQuery(actions.query)
            setActions(null)
          } else if (scope) setScope(null)
          else if (page) openPalette(null)
        }}
      />
      <CommandList>
        <CommandEmpty>{shown?.empty ?? 'Nothing found.'}</CommandEmpty>
        {actions ? (
          <ActionsPage target={actions.target} query={query} close={close} />
        ) : shown ? (
          <shown.Body query={query} close={close} />
        ) : (
          <TopLevel query={query} close={close} scope={scope?.scope ?? null} />
        )}
      </CommandList>
    </>
  )
}
