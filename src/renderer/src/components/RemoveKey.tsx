import { useEffect, useState } from 'react'
import { providerKind } from '@shared/accounts'
import type { CliProviderInfo, KeyProviderInfo, ProviderId } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { MenuButton } from './MenuButton'
import { ProviderLogo } from './ProviderLogo'
import { ConfirmButton } from './SettingsParts'

/**
 * Remove (or Disconnect) for a key or login (8.16a, 8.16b). When it has chats and you have another
 * key of the same provider, it asks where they go (12.8): moved, each on the same model, or left on
 * the removed key, where each says so when you send. Otherwise the button asks again, as before.
 */
export function RemoveKey({
  provider,
  label,
  confirm,
}: {
  provider: KeyProviderInfo | CliProviderInfo
  label: string
  confirm: string
}) {
  const providers = useStore((s) => s.providers)
  const others = providers.filter(
    (p) => p.connected && p.id !== provider.id && providerKind(p.id) === providerKind(provider.id),
  )
  const chatList = useStore((s) => s.chats)
  const [count, setCount] = useState(0)
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState<ProviderId | null>(null)
  // Counted in main, as archived chats count too; again whenever the chat list changes.
  useEffect(() => {
    let current = true
    void api.chats.countOn(provider.id).then((n) => current && setCount(n))
    return () => {
      current = false
    }
  }, [provider.id, chatList])

  const remove = (): void => reportErrors(api.providers.disconnect(provider.id))
  if (count === 0 || others.length === 0) return <ConfirmButton label={label} confirm={confirm} onConfirm={remove} />

  const target = others.find((p) => p.id === to) ?? others[0]!
  const finish = (move: boolean): void => {
    setOpen(false)
    reportErrors((move ? api.chats.moveAll(provider.id, target.id) : Promise.resolve(0)).then(remove))
  }
  return (
    <>
      <Button size="md" variant="destructive-outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle className="text-base">Remove {provider.name}?</DialogTitle>
            <DialogDescription>
              {count === 1
                ? 'It has 1 chat. Move it to another key and it carries on with the same model, though its next message starts without the cache. Left behind, it says the key was removed when you send.'
                : `It has ${count} chats. Move them to another key and they carry on, each with the same model, though their next messages start without the cache. Left behind, each says the key was removed when you send.`}
            </DialogDescription>
          </DialogHeader>
          {others.length > 1 && (
            <div className="flex items-center gap-2 text-sm">
              Move to
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <MenuButton aria-label="Key to move them to">
                    <span className="flex items-center gap-1.5">
                      <ProviderLogo logo={target.logo} className="size-3" />
                      {target.name}
                    </span>
                  </MenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {others.map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => setTo(p.id)}>
                      <ProviderLogo logo={p.logo} />
                      {p.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          <DialogFooter className="flex-row justify-end">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive-outline" onClick={() => finish(false)}>
              Leave them
            </Button>
            <Button variant="destructive" autoFocus onClick={() => finish(true)}>
              Move to {others.length > 1 ? 'it' : target.name}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
