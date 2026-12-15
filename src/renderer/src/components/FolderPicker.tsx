import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ChevronRightIcon, FileIcon, FolderIcon, LinkIcon } from 'lucide-react'
import {
  canTick,
  folderFileKind,
  folderFileTokens,
  folderTokenLimit,
  isLockfile,
  MAX_FOLDER_FILES,
  mayHoldSecrets,
  ticksWithFolder,
  type FolderEntry,
  type FolderListing,
} from '@shared/folders'
import { fuzzySort } from '@shared/fuzzy'
import { estimateDraft } from '@shared/token-estimate'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatBytes } from '@/lib/attachments'
import { readTicked, setTicked } from '@/lib/folders'
import { formatTokens, modelName, sameModel } from '@/lib/format'
import { useCurrentModel, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/**
 * Picks the files to send with a folder's tree (shared/folders.ts). Nothing is ticked at first, so
 * the model gets only the tree. Ticking a folder ticks the files in it, apart from ones that may
 * hold secrets and lockfiles, which you tick one at a time. Opens from ⌘K, a drop, or the chip.
 */
export function FolderPicker() {
  const picker = useStore((s) => s.folderPicker)
  const setFolderPicker = useStore((s) => s.setFolderPicker)
  const folder = useStore((s) =>
    picker ? s.drafts[picker.draft]?.attachments.find((a) => a.key === picker.key)?.folder : undefined,
  )
  return (
    <Dialog open={!!folder} onOpenChange={(open) => !open && setFolderPicker(null)}>
      {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
        {picker && folder && (
          <Picker
            key={picker.key}
            listing={folder.listing}
            initial={folder.ticked}
            onAttach={(read) => {
              setTicked(picker.draft, picker.key, read)
              setFolderPicker(null)
            }}
            close={() => setFolderPicker(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** Each folder's entries, folders first, and the files you could tick anywhere below it. '' is the top. */
function indexFolder(entries: FolderEntry[]) {
  const children = new Map<string, FolderEntry[]>([['', []]])
  const below = new Map<string, FolderEntry[]>([['', []]])
  for (const entry of entries) {
    const cut = entry.path.lastIndexOf('/')
    const parent = cut === -1 ? '' : entry.path.slice(0, cut)
    children.get(parent)?.push(entry)
    if (entry.dir) {
      children.set(entry.path, [])
      below.set(entry.path, [])
    } else if (canTick(entry)) {
      // Every folder it's in, up to the top.
      for (let at = cut; ; at = entry.path.lastIndexOf('/', at - 1)) {
        below.get(at === -1 ? '' : entry.path.slice(0, at))?.push(entry)
        if (at === -1) break
      }
    }
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : nameOf(a.path).localeCompare(nameOf(b.path), 'en')))
  }
  return { children, below }
}

function Picker({
  listing,
  initial,
  onAttach,
  close,
}: {
  listing: FolderListing
  initial: string[]
  onAttach: (read: Awaited<ReturnType<typeof readTicked>>) => void
  close: () => void
}) {
  const [ticked, setTicked] = useState(() => new Set(initial))
  // The top level starts open, and the folders of anything already ticked.
  const [expanded, setExpanded] = useState(
    () =>
      new Set(
        initial.flatMap((p) =>
          p
            .split('/')
            .slice(0, -1)
            .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
        ),
      ),
  )
  const [query, setQuery] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { children, below } = useMemo(() => indexFolder(listing.entries), [listing])
  const model = useCurrentModel()
  const info = useStore((s) => s.models.find((m) => sameModel(m, model)))
  const models = useStore((s) => s.models)
  const limit = folderTokenLimit(info)

  const files = listing.entries.filter((e) => ticked.has(e.path))
  const guesses = files.map((e) => folderFileTokens(e, listing.name))
  const tokens = guesses.reduce<number>((sum, t) => sum + (t ?? 0), 0)
  const unread = guesses.filter((t) => t === null).length
  const tooMany = files.length > MAX_FOLDER_FILES
  const tooBig = limit !== null && tokens > limit

  const toggle = (entry: FolderEntry): void => {
    setError(null)
    setTicked((was) => {
      const next = new Set(was)
      if (!entry.dir) {
        if (next.has(entry.path)) next.delete(entry.path)
        else next.add(entry.path)
        return next
      }
      const inside = below.get(entry.path) ?? []
      const all = inside.filter(ticksWithFolder)
      // Ticked already (or more than the folder ticks): untick everything in it. Otherwise tick it.
      if (all.length > 0 && all.every((e) => next.has(e.path))) inside.forEach((e) => next.delete(e.path))
      else all.forEach((e) => next.add(e.path))
      return next
    })
  }

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (reading || tooMany || tooBig) return
    setReading(true)
    try {
      const read = await readTicked(
        listing,
        files.map((f) => f.path),
      )
      // PDFs and Office files are only counted once they're read.
      const total = read.length
        ? estimateDraft(
            '',
            read.map((r) => r.input),
          )
        : 0
      if (limit !== null && total > limit) {
        setError(
          `These come to about ${formatTokens(total)} tokens, more than the ${formatTokens(limit)} files can take.`,
        )
        return
      }
      onAttach(read)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setReading(false)
    }
  }

  const matches = query.trim()
    ? fuzzySort(
        listing.entries.filter((e) => !e.dir),
        query,
        (e) => e.path,
      ).slice(0, 100)
    : null

  const row = (entry: FolderEntry, depth: number, flat = false) => {
    const inside = entry.dir ? (below.get(entry.path) ?? []) : []
    const tickedInside = inside.filter((e) => ticked.has(e.path)).length
    const all = inside.filter(ticksWithFolder)
    const open = expanded.has(entry.path)
    return (
      <li key={entry.path} role="treeitem" aria-expanded={entry.dir ? open : undefined}>
        <div
          className="flex items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-sm hover:bg-muted active:bg-pressed"
          style={{ paddingLeft: `${depth * 14 + 4}px` }}
        >
          {entry.dir && !entry.ignored ? (
            <button
              type="button"
              aria-label={open ? `Close ${nameOf(entry.path)}` : `Open ${nameOf(entry.path)}`}
              title={open ? `Close ${nameOf(entry.path)}` : `Open ${nameOf(entry.path)}`}
              className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
              onClick={() =>
                setExpanded((was) => {
                  const next = new Set(was)
                  if (open) next.delete(entry.path)
                  else next.add(entry.path)
                  return next
                })
              }
            >
              <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            </button>
          ) : (
            <span className="w-[18px] shrink-0" />
          )}
          <Checkbox
            label={entry.path}
            checked={entry.dir ? all.length > 0 && all.every((e) => ticked.has(e.path)) : ticked.has(entry.path)}
            mixed={entry.dir && tickedInside > 0 && !all.every((e) => ticked.has(e.path))}
            disabled={entry.dir ? inside.length === 0 : !canTick(entry)}
            onChange={() => toggle(entry)}
          />
          {entry.link ? (
            <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : entry.dir ? (
            <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className={cn('truncate', (entry.ignored || !canTick(entry)) && !entry.dir && 'text-muted-foreground')}>
            {flat ? entry.path : nameOf(entry.path)}
          </span>
          <Note entry={entry} files={inside.length} ticked={tickedInside} />
        </div>
        {entry.dir && open && (
          <ul role="group">{(children.get(entry.path) ?? []).map((child) => row(child, depth + 1))}</ul>
        )}
      </li>
    )
  }

  const room = limit === null ? '' : ` of ${formatTokens(limit)}`
  return (
    <form onSubmit={(e) => void submit(e)} className="contents">
      <DialogHeader className="text-left">
        <DialogTitle className="flex items-center gap-1.5 text-base">
          <FolderIcon className="size-4 text-brand" /> {listing.name}
        </DialogTitle>
        <DialogDescription>
          The model gets the folder’s tree. Tick files to send what’s in them too.
          {listing.truncated && ' Only the first 20,000 entries are listed.'}
        </DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find a file"
        aria-label="Find a file"
        className="h-control-md"
      />
      <ul role="tree" aria-label={listing.name} className="-mx-1 h-72 overflow-y-auto">
        {matches ? matches.map((entry) => row(entry, 0, true)) : (children.get('') ?? []).map((entry) => row(entry, 0))}
        {matches?.length === 0 && <li className="px-2 py-1 text-sm text-muted-foreground">No files match.</li>}
      </ul>
      <div
        className={cn('text-xs text-muted-foreground', (tooBig || tooMany || error) && 'text-destructive')}
        role="status"
      >
        {error ??
          (tooMany
            ? `Tick up to ${MAX_FOLDER_FILES} files.`
            : files.length === 0
              ? 'Nothing ticked: only the tree goes.'
              : `${files.length} ${files.length === 1 ? 'file' : 'files'} · about ${formatTokens(tokens)}${room} tokens` +
                (unread ? `, and ${unread} PDF or Office ${unread === 1 ? 'file' : 'files'} counted once read` : '') +
                (tooBig ? `. Files can take half of what ${modelName(models, model)} reads.` : ''))}
      </div>
      <DialogFooter className="flex-row justify-end">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={reading || tooMany || tooBig}>
          {reading ? 'Reading…' : 'Attach'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** What's to know about an entry, at the end of its row. */
function Note({ entry, files, ticked }: { entry: FolderEntry; files: number; ticked: number }) {
  const note = (text: string, className = '', title?: string) => (
    <span className={cn('ml-auto shrink-0 pl-2 text-xs text-muted-foreground', className)} title={title}>
      {text}
    </span>
  )
  if (entry.ignored) return note('ignored', '', 'Left out by .gitignore or as dependencies or build output')
  if (entry.link) return note('link', '', 'Links aren’t followed')
  if (entry.dir) return files ? note(ticked ? `${ticked} of ${files}` : `${files}`) : null
  if (folderFileKind(entry.path) === 'binary') return note('can’t attach')
  if (folderFileKind(entry.path) === 'audio')
    return note('attach it on its own', '', 'Audio is transcribed, which costs a little')
  if (mayHoldSecrets(entry.path)) {
    return note('may hold secrets', 'text-amber-700 dark:text-amber-400', 'Ticking its folder leaves it out')
  }
  if (isLockfile(entry.path))
    return note(`lockfile · ${formatBytes(entry.size)}`, '', 'Ticking its folder leaves it out')
  return note(formatBytes(entry.size))
}

/** A checkbox that can show "some ticked", which only a property can set. */
function Checkbox({
  label,
  checked,
  mixed,
  disabled,
  onChange,
}: {
  label: string
  checked: boolean
  mixed: boolean
  disabled: boolean
  onChange: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed
  }, [mixed])
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      className="size-3.5 shrink-0 accent-brand"
    />
  )
}
