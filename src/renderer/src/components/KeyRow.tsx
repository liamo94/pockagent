import { useRef, useState } from 'react'
import { EllipsisIcon } from 'lucide-react'
import { toast } from 'sonner'
import { isExtraKey } from '@shared/accounts'
import { shortPath } from '@shared/folders'
import type { CliProviderInfo, KeyProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { InlineEdit } from './InlineEdit'
import { ProviderLogo } from './ProviderLogo'
import { RemoveKey } from './RemoveKey'
import { ShownModels } from './ShownModels'
import { SpendingLimitRow } from './SpendingLimitRow'
import { ConnectedBadge } from './SettingsParts'

/**
 * An API key in Settings → Providers: its name, which you can change ("Anthropic · Work", 8.16a),
 * its own spending limit when it has one, and Remove, which offers to move its chats to another key
 * (RemoveKey, 12.8); left on it, they say it was removed when you send, and offer Switch model. A
 * Claude Code login the same (8.16b), with its config folder and without a limit: a plan isn't
 * billed per token.
 */
export function KeyRow({ provider }: { provider: KeyProviderInfo | CliProviderInfo }) {
  const hasLimit = useStore((s) => !!s.settings?.accounts[provider.id]?.limit)
  const home = useStore((s) => s.home)
  const keyed = provider.auth === 'api-key'
  const [limitOpen, setLimitOpen] = useState(false)
  // Emptied, a first key goes back to plain "Anthropic" (12.8); an extra key's has to have one.
  const rename = useInlineEdit(
    provider.keyName ?? '',
    (name) =>
      reportErrors(
        api.providers.renameKey(provider.id, name).then((problem) => {
          if (problem) toast.error(problem)
        }),
      ),
    { allowEmpty: true },
  )
  // Renaming from the menu keeps the focus in the name box, not on the menu's button.
  const naming = useRef(false)
  const extra = isExtraKey(provider.id)
  return (
    <div className="px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex">
            <ProviderLogo logo={provider.logo} className="size-4" />
          </span>
          <div className="min-w-0">
            {rename.draft === null ? (
              <div>
                {provider.name}
                <ConnectedBadge />
              </div>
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
                `${provider.status} · ${provider.models.length} models${keyed && provider.choosesModels ? ' listed' : ''}`,
                keyed && provider.keyNote,
              ]
                .filter(Boolean)
                .join('. ')}
            </div>
            {!keyed && provider.folder && (
              <div className="truncate font-mono text-2xs text-muted-foreground">
                {shortPath(provider.folder, home)}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {keyed && provider.choosesModels && <ShownModels provider={provider} />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-md"
                variant="ghost"
                aria-label={`More for ${provider.name}`}
                title={`More for ${provider.name}`}
              >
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
                {provider.keyName ? 'Rename…' : keyed ? 'Name this key…' : 'Name this login…'}
              </DropdownMenuItem>
              {keyed && (
                <DropdownMenuItem onSelect={() => setLimitOpen(true)} disabled={hasLimit || limitOpen}>
                  Spending limit for this key…
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <RemoveKey
            provider={provider}
            label={keyed || extra ? 'Remove' : 'Disconnect'}
            confirm={extra ? 'Remove? Its chats stay' : keyed ? 'Remove key?' : 'Disconnect?'}
          />
        </div>
      </div>
      {keyed && (hasLimit || limitOpen) && <SpendingLimitRow providerId={provider.id} />}
    </div>
  )
}
