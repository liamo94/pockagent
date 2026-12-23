import { useEffect, useRef, useState } from 'react'
import { isArgumentCommand, splitAsk, typedArgument, type ArgumentCommand } from '@shared/command-args'
import { commandContext, currentChat } from '@shared/command-context'
import { commandApplies, findCommand } from '@shared/commands'
import { modelName } from '@shared/model-ref'
import type { ModelRef } from '@shared/types'
import { Button } from '@/components/ui/button'
import { CommandDialog, CommandEmpty, CommandInput, CommandList } from '@/components/ui/command'
import { api } from '@/lib/api'
import { useStore, type PalettePage } from '@/lib/store'
import { listWord, targetOf, type ActionTarget } from '@shared/palette-targets'
import { cn } from '@/lib/utils'
import { EmptyState, quoted } from './EmptyState'
import { ActionsPage } from './palette/actions'
import { PaletteFooter } from './palette/footer'
import { PaletteHighlight } from './palette/highlight'
import { Preview } from './palette/preview'
import { PAGES, type PageStep } from './palette/pages'
import { SCOPES, TopLevel } from './palette/top-level'

/** The list Tab on a command that takes text opens (8.15e), with its chip in the search box. */
const ARGUMENT_PAGES: Record<ArgumentCommand, PalettePage> = {
  'rename-chat': 'rename',
  remember: 'remember',
  'pin-note': 'pin-note',
  'attach-page': 'link',
  'link-folder': 'folder',
  'background-task': 'task',
}

/**
 * A tall page's list (Keyboard shortcuts…). It runs down to just above the window's bottom edge:
 * ⌘K sits 4rem down, and the search, the footer and a margin take 6.5rem. Its section headings
 * stay at the top while their rows scroll under them, and the scroll padding is a heading's height,
 * so ↑ never leaves the highlighted row under one.
 */
const TALL_LIST =
  'max-h-[max(300px,calc(100dvh-10.5rem))] scroll-pt-8 [&_[cmdk-group]]:overflow-visible [&_[cmdk-group-heading]]:sticky [&_[cmdk-group-heading]]:top-0 [&_[cmdk-group-heading]]:z-10 [&_[cmdk-group-heading]]:bg-popover'

/** The model and question an "Ask <model>: …" row (`argument:ask/<provider>/<model>`) runs with. */
function askedModel(value: string, query: string): { model: ModelRef; text: string } | null {
  const [providerId, ...model] = value.slice('argument:ask/'.length).split('/')
  const text = splitAsk(query)?.text
  return providerId && model.length > 0 && text ? { model: { providerId, modelId: model.join('/') }, text } : null
}

/** ⌘K: run a command, switch model, or jump to any chat (searching titles and messages). */
export function CommandPalette() {
  const palette = useStore((s) => s.palette)
  const closePalette = useStore((s) => s.closePalette)
  // The highlighted row. cmdk leaves none when that row goes, as results arrive while you type,
  // and ↩ then does nothing, so PaletteBody puts it back on the first row.
  const [selected, setSelected] = useState('')
  // Each list, and ⌘K opened again, starts at its first row, not the one highlighted last time.
  const list = palette ? (palette.page ?? 'commands') : null
  const [selectedIn, setSelectedIn] = useState(list)
  if (selectedIn !== list) {
    setSelectedIn(list)
    setSelected('')
  }
  // The expanded window has room for a preview of the highlighted row beside the list (8.15g).
  const expanded = useStore((s) => s.expanded)
  return (
    <CommandDialog
      open={!!palette}
      value={selected}
      onValueChange={setSelected}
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
      // The menus' surface, lifted off the page by its shadow and edge (styles.css, `.palette`). It
      // opens with a small drop and grow, quicker than a dialog's.
      className={cn(
        'palette top-16 translate-y-0 border-0 bg-popover duration-150 data-[state=open]:zoom-in-98! data-[state=open]:slide-in-from-top-1 data-[state=closed]:zoom-out-98!',
        expanded ? 'sm:max-w-3xl' : 'sm:max-w-md',
      )}
    >
      {/* The dialog only renders this while open. Keyed, so each list starts with an empty search. */}
      <PaletteBody
        key={palette?.page ?? 'commands'}
        page={palette?.page ?? null}
        start={palette?.query}
        select={setSelected}
        highlighted={selected}
        preview={expanded ? selected : null}
      />
    </CommandDialog>
  )
}

/** The search box, and the top level or the list `page` under it (palette/pages.tsx). */
function PaletteBody({
  page,
  start,
  select,
  highlighted,
  preview,
}: {
  page: PalettePage | null
  start?: string | undefined
  select: (value: string) => void
  /** The highlighted row, for the footer's keys. */
  highlighted: string
  /** The highlighted row to preview beside the list, or null for no preview pane. */
  preview: string | null
}) {
  const openPalette = useStore((s) => s.openPalette)
  const closePalette = useStore((s) => s.closePalette)
  const askWith = useStore((s) => s.askWith)
  const askName = useStore((s) => (page === 'ask' && s.askModel ? modelName(s.models, s.askModel) : null))
  // Rename starts from the current name, so a small fix is a small edit.
  // A typed argument carried over by Tab (8.15e) starts it instead.
  const [query, setQuery] = useState(
    () => start ?? (page === 'rename' ? (currentChat(useStore.getState())?.title ?? '') : ''),
  )
  // The kind of thing the top level is narrowed to, by typing its prefix first (palette/top-level.tsx).
  const [scope, setScope] = useState<(typeof SCOPES)[string] | null>(null)
  // A result's actions (⌘↩ or →), and the search to go back to (Backspace).
  const [actions, setActions] = useState<{ target: ActionTarget; query: string } | null>(null)
  // A page's second step (Export…'s where), which Backspace goes back from.
  const [step, setStep] = useState<PageStep | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Whenever the rows change and none is highlighted, the first is.
  useEffect(() => {
    const list = document.querySelector('[cmdk-list]')
    if (!list) return
    const highlightFirst = (): void => {
      if (list.querySelector('[cmdk-item][data-selected="true"]')) return
      const first = list.querySelector('[cmdk-item]:not([data-disabled="true"])')
      const value = first?.getAttribute('data-value')
      if (value) select(value)
    }
    const watch = new MutationObserver(highlightFirst)
    watch.observe(list, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [select])
  // Attach page… starts from the tab of the browser you came from (10.1), or else a link on the
  // clipboard, selected, so typing replaces it.
  useEffect(() => {
    if (page !== 'link') return
    const tab = useStore.getState().cameFrom?.tab
    const fromTab = typeof tab === 'object' ? tab.url : null
    void (fromTab ? Promise.resolve(fromTab) : api.clipboard.link()).then((link) => {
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
  const chipName = scope?.name ?? (askName ? `Ask ${askName}` : shown?.chip)
  const search = (value: string): void => {
    // "model:" or "thinking:" opens that list, with what follows as its search (Liam).
    const word = !page && !scope && !actions ? listWord(value) : null
    const command = word && findCommand(word.command)
    if (word && command && commandApplies(command, commandContext(useStore.getState())))
      return openPalette(word.command === 'choose-model' ? 'model' : 'thinking', word.rest)
    // The space after "model:" isn't part of the search it opened.
    if ((page === 'model' || page === 'thinking') && !query) value = value.trimStart()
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
          chipName &&
          !actions && (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {chipName}
              {!scope && ' ›'}
            </span>
          )
        }
        placeholder={
          actions
            ? 'Search actions…'
            : (step?.placeholder ??
              shown?.placeholder ??
              (scope ? `Search ${scope.name.toLowerCase()}…` : 'Type a command, model or chat…'))
        }
        onKeyDown={(e) => {
          const field = e.currentTarget
          const atEnd = field.selectionStart === field.value.length && field.selectionEnd === field.value.length
          // Tab on a command that takes text, or on a model, makes it a chip to type into (8.15e).
          if (e.key === 'Tab' && !e.shiftKey && !page && !actions) {
            const highlighted = document.querySelector('[cmdk-item][data-selected="true"]')
            if (highlighted?.getAttribute('data-disabled') === 'true') return
            const value = highlighted?.getAttribute('data-value') ?? ''
            const command = value.startsWith('command:') ? value.slice('command:'.length) : null
            // A row run from what you typed ("rename Tax notes") carries the text over.
            const argument = value.startsWith('argument:') ? typedArgument(query) : null
            const asked = value.startsWith('argument:ask/') ? askedModel(value, query) : null
            const target = targetOf(value)
            if (command && isArgumentCommand(command)) {
              e.preventDefault()
              openPalette(ARGUMENT_PAGES[command])
            } else if (asked) {
              e.preventDefault()
              askWith(asked.model, asked.text)
            } else if (argument) {
              e.preventDefault()
              openPalette(ARGUMENT_PAGES[argument.id], argument.text)
            } else if (target?.kind === 'model') {
              e.preventDefault()
              askWith(target.model)
            }
            return
          }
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
          // the scope, goes back a page's step, or goes back from a list to the commands.
          if (actions) {
            e.preventDefault()
            setQuery(actions.query)
            setActions(null)
          } else if (scope) setScope(null)
          else if (step) {
            e.preventDefault()
            step.back()
          } else if (page) openPalette(null)
        }}
      />
      <div className="flex min-h-0">
        {/* Always the full width: sized to its rows, the small window's highlight stopped halfway (12.11). */}
        <CommandList className={cn('min-w-0 flex-1', shown?.tall && TALL_LIST)}>
          <PaletteHighlight />
          <CommandEmpty className="py-0">
            <EmptyState
              title={query ? `Nothing matches ${quoted(query)}` : shown?.empty ? undefined : 'Nothing here yet'}
              hint={query ? undefined : shown?.empty}
              action={
                query && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      search('')
                      input.current?.focus()
                    }}
                  >
                    Clear search
                  </Button>
                )
              }
            />
          </CommandEmpty>
          {actions ? (
            <ActionsPage target={actions.target} query={query} close={close} setQuery={search} />
          ) : shown ? (
            <shown.Body query={query} close={close} setQuery={search} setStep={setStep} select={select} />
          ) : (
            <TopLevel query={query} close={close} setQuery={search} scope={scope?.scope ?? null} />
          )}
        </CommandList>
        {preview !== null && <Preview value={preview} />}
      </div>
      <PaletteFooter highlighted={highlighted} page={page} query={query} inActions={actions !== null} />
    </>
  )
}
