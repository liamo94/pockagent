import { useRef, useState } from 'react'
import { EllipsisIcon } from 'lucide-react'
import { toast } from 'sonner'
import { isExtraKey } from '@shared/accounts'
import type { KeyProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { InlineEdit } from './InlineEdit'
import { ConfirmButton } from './SettingsParts'
import { ShownModels } from './ShownModels'
import { SpendingLimitRow } from './SpendingLimitRow'

/**
 * An API key in Settings → Providers: its name, which you can change ("Anthropic · Work", 8.16a),
 * its own spending limit when it has one, and Remove. Removing an extra key leaves its chats on
 * it: they say it was removed when you send, and offer Switch model.
 */
export function KeyRow({ provider }: { provider: KeyProviderInfo }) {
  const hasLimit = useStore((s) => !!s.settings?.accounts[provider.id]?.limit)
  const [limitOpen, setLimitOpen] = useState(false)
  const rename = useInlineEdit(provider.keyName ?? '', (name) =>
    reportErrors(
      api.providers.renameKey(provider.id, name).then((problem) => {
        if (problem) toast.error(problem)
      }),
    ),
  )
  // Renaming from the menu keeps the focus in the name box, not on the menu's button.
  const naming = useRef(false)
  const extra = isExtraKey(provider.id)
  return (
    <div className="px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          {rename.draft === null ? (
            <div>{provider.name}</div>
          ) : (
            <div className="flex items-center gap-1">
              {provider.kindName} ·
              <InlineEdit
                edit={rename}
                autoFocus
                aria-label="Key name"
                placeholder="Work"
                maxLength={30}
                className="w-32 px-1"
              />
            </div>
          )}
          <div className="text-xs text-muted-foreground">
            {[
              `${provider.status} · ${provider.models.length} models${provider.choosesModels ? ' listed' : ''}`,
              provider.keyNote,
            ]
              .filter(Boolean)
              .join('. ')}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {provider.choosesModels && <ShownModels provider={provider} />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`More for ${provider.name}`}>
                <EllipsisIcon className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(e) => {
                if (!naming.current) return
                // Started once the menu has closed, or its focus leaving would blur the box and end it.
                e.preventDefault()
                naming.current = false
                rename.start()
              }}
            >
              <DropdownMenuItem
                onSelect={() => {
                  naming.current = true
                }}
              >
                {provider.keyName ? 'Rename…' : 'Name this key…'}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setLimitOpen(true)} disabled={hasLimit || limitOpen}>
                Spending limit for this key…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmButton
            label="Remove"
            confirm={extra ? 'Remove? Its chats stay' : 'Remove key?'}
            onConfirm={() => void api.providers.disconnect(provider.id)}
          />
        </div>
      </div>
      {(hasLimit || limitOpen) && <SpendingLimitRow providerId={provider.id} />}
    </div>
  )
}
