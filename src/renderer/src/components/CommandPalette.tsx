import { useEffect, useRef, useState } from 'react'
import { currentChat } from '@shared/command-context'
import { CommandDialog, CommandEmpty, CommandInput, CommandList } from '@/components/ui/command'
import { api } from '@/lib/api'
import { useStore, type PalettePage } from '@/lib/store'
import { PAGES } from './palette/pages'
import { TopLevel } from './palette/top-level'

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
      // moved it, like Find in chat or Edit last message, keeps it.
      onCloseAutoFocus={(e) => {
        if (document.activeElement && document.activeElement !== document.body) e.preventDefault()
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
  const Body = shown?.Body ?? TopLevel

  return (
    <>
      <CommandInput
        ref={input}
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={shown?.placeholder ?? 'Type a command, model or chat…'}
        onKeyDown={(e) => {
          // Backspace on an empty search goes back from a list to the commands.
          if (page && e.key === 'Backspace' && !query) openPalette(null)
        }}
      />
      <CommandList>
        <CommandEmpty>{shown?.empty ?? 'Nothing found.'}</CommandEmpty>
        <Body query={query} close={close} />
      </CommandList>
    </>
  )
}
