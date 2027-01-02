import type { ReactNode } from 'react'
import { enterLabel, targetOf } from '@shared/palette-targets'
import { Mascot } from '../Mascot'
import { forgetsWithKeys } from '@shared/folders'

/**
 * ⌘K's footer, like Raycast's (12.19): the mascot on the left, and on the right what ↩ does on
 * the highlighted row ("Open chat", "Switch model", "Run"), ⇥ when it asks a model, ⌘↩ when it
 * has actions, and esc. The rows don't repeat these keys. ↑↓ isn't said: everyone knows it.
 */
export function PaletteFooter({
  highlighted,
  page,
  query,
  inActions,
}: {
  highlighted: string
  page: string | null
  /** What's typed: ⌘⌫ forgets a recent folder only with nothing typed after the path. */
  query: string
  /** A result's own actions are showing, which have none of their own. */
  inActions: boolean
}) {
  const enter = inActions ? 'Run' : enterLabel(highlighted, page)
  const target = inActions ? null : targetOf(highlighted)
  const actions = target !== null
  // Tab on a model at the top level asks it something (8.15e).
  const asks = page === null && target?.kind === 'model'
  // A folder in Link folder…'s browser: ↩ goes into it, ⌘↩ links it (Liam's list). A recent one links on ↩.
  const links = highlighted.startsWith('folder-into:')
  // A recent one: ↩ links it, ⌘⌫ forgets it (Liam's list).
  const forgets = highlighted.startsWith('folder-recent:') && forgetsWithKeys(query)
  // Bookmarks… (⌘B), while nothing's typed: ⌘⌫ takes a bookmark off, and ⌥↑↓ moves a chat.
  const bookmark = page === 'bookmarks' && /^(chat|bookmark):/.test(highlighted) && !query.trim()
  const moves = bookmark && highlighted.startsWith('chat:')
  // A worker on the Running page, while nothing's typed: ⌘⌫ stops it, as its Stop does.
  const stops = page === 'running' && highlighted.startsWith('worker:') && !query.trim()
  // A file in Find file in folder…: ⌘↩ attaches it, ⌘Y shows it in Quick Look.
  const file = highlighted.startsWith('file:')
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground">
      <Mascot className="w-4" />
      {/* The small window needs the room for the keys. */}
      <span className="hidden font-medium sm:inline">pockagent</span>
      <div className="ml-auto flex items-center gap-2.5">
        {enter && <Hint keys="↩">{enter}</Hint>}
        {asks && (
          <>
            <Divider />
            <Hint keys="⇥">Ask</Hint>
          </>
        )}
        {actions && (
          <>
            <Divider />
            <Hint keys="⌘↩">Actions</Hint>
          </>
        )}
        {links && (
          <>
            <Divider />
            <Hint keys="⌘↩">Link</Hint>
          </>
        )}
        {file && (
          <>
            <Divider />
            <Hint keys="⌘↩">Attach</Hint>
            <Divider />
            <Hint keys="⌘Y">Quick Look</Hint>
          </>
        )}
        {moves && (
          // Not in the small window, which needs the room for the rest.
          <span className="hidden items-center gap-2.5 sm:flex">
            <Divider />
            <Hint keys="⌥↑↓">Move</Hint>
          </span>
        )}
        {bookmark && (
          <>
            <Divider />
            <Hint keys="⌘⌫">Remove</Hint>
          </>
        )}
        {forgets && (
          <>
            <Divider />
            <Hint keys="⌘⌫">Forget</Hint>
          </>
        )}
        {stops && (
          <>
            <Divider />
            <Hint keys="⌘⌫">Stop</Hint>
          </>
        )}
        <Divider />
        <Hint keys="esc" />
      </div>
    </div>
  )
}

function Hint({ keys, children }: { keys: string; children?: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {children && <span className="whitespace-nowrap text-foreground">{children}</span>}
      <kbd className="rounded-sm border bg-muted px-1 font-sans text-2xs">{keys}</kbd>
    </span>
  )
}

const Divider = () => <span aria-hidden className="h-3 w-px bg-border" />
