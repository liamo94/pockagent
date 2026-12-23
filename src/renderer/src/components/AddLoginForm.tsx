import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import { keySlug, MAX_KEY_NAME } from '@shared/accounts'
import type { CliProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { FieldError } from './ErrorBox'

/**
 * Another Claude Code login (8.16b): a name, then pockagent runs `claude auth login` for a config
 * folder of its own, `~/.claude-work`, and your browser opens to sign in. Or a folder you've
 * signed in to already. Claude Code keeps the login; pockagent never sees it.
 */
export function AddLoginForm({ provider, onDone }: { provider: CliProviderInfo; onDone: () => void }) {
  const [name, setName] = useState('')
  // The sign-in page, once Claude Code has said it, for when the browser didn't open.
  const [page, setPage] = useState<string | null>(null)
  // Stopped from here: nothing to say about it.
  const stopped = useRef(false)
  const [error, add, adding] = useActionState(
    async (_: string | null, folder: string | null): Promise<string | null> => {
      setPage(null)
      stopped.current = false
      const problem = await api.providers.addLogin(provider.id, name, folder ?? undefined)
      if (stopped.current) return null
      if (problem) return problem
      onDone()
      return null
    },
    null,
  )
  const stop = (): void => {
    stopped.current = true
    void api.providers.stopSignIn()
  }
  useEffect(
    () =>
      api.onEvent((event) => {
        if (event.type === 'sign-in-page') setPage(event.url)
      }),
    [],
  )
  const pickFolder = async (): Promise<void> => {
    const folder = await api.providers.pickLoginFolder()
    if (folder) startTransition(() => add(folder))
  }

  if (adding) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            {page ? 'Sign in to Claude in your browser, then come back.' : 'Checking…'}
          </p>
          <Button size="md" variant="outline" onClick={stop}>
            Stop
          </Button>
        </div>
        {page && (
          <a
            href={page}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-link underline decoration-current/40 underline-offset-2 hover:decoration-current"
          >
            Browser didn’t open? Open the sign-in page
          </a>
        )}
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        startTransition(() => add(null))
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          aria-label="Login name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name, like Work"
          maxLength={MAX_KEY_NAME}
          className="text-xs"
        />
        <Button type="submit" size="md" disabled={!name.trim()}>
          Sign in
        </Button>
        <Button type="button" size="md" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <p className="text-2xs text-muted-foreground">
        Signs in to another Claude account, kept in ~/.claude-{keySlug(name || 'Work')}, so{' '}
        <code>CLAUDE_CONFIG_DIR=~/.claude-{keySlug(name || 'Work')} claude</code> uses it in Terminal too. It shows as “
        {provider.kindName} · {name.trim() || 'Work'}”. Its instructions are its own: to keep yours, put{' '}
        <code>@~/.claude/CLAUDE.md</code>, and a line like it for each file in ~/.claude/rules, in ~/.claude-
        {keySlug(name || 'Work')}/CLAUDE.md.
      </p>
      {error && <FieldError>{error}</FieldError>}
      <button
        type="button"
        disabled={!name.trim()}
        onClick={() => void pickFolder()}
        className="self-start text-xs text-link underline decoration-current/40 underline-offset-2 hover:decoration-current disabled:text-muted-foreground disabled:no-underline"
      >
        Use a folder you’ve signed in to already…
      </button>
    </form>
  )
}
