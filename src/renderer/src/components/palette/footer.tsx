import type { ReactNode } from 'react'
import { enterLabel, targetOf } from '@shared/palette-targets'
import { Mascot } from '../Mascot'

/**
 * ⌘K's footer, like Raycast's (12.19): the mascot on the left, and on the right what ↩ does on
 * the highlighted row ("Open chat", "Switch model", "Run"), ⌘↩ when it has actions, and esc.
 * ↑↓ isn't said: everyone knows it.
 */
export function PaletteFooter({
  highlighted,
  page,
  inActions,
}: {
  highlighted: string
  page: string | null
  /** A result's own actions are showing, which have none of their own. */
  inActions: boolean
}) {
  const enter = inActions ? 'Run' : enterLabel(highlighted, page)
  const actions = !inActions && targetOf(highlighted) !== null
  // A folder in Link folder…'s browser: ↩ goes into it, ⌘↩ links it (Liam's list).
  const links = /^folder-(into|recent):/.test(highlighted)
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground">
      <Mascot className="w-4" />
      <span className="font-medium">pockagent</span>
      <div className="ml-auto flex items-center gap-2.5">
        {enter && <Hint keys="↩">{enter}</Hint>}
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
        <Divider />
        <Hint keys="esc" />
      </div>
    </div>
  )
}

function Hint({ keys, children }: { keys: string; children?: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {children && <span className="text-foreground">{children}</span>}
      <kbd className="rounded-sm border bg-muted px-1 font-sans text-2xs">{keys}</kbd>
    </span>
  )
}

const Divider = () => <span aria-hidden className="h-3 w-px bg-border" />
