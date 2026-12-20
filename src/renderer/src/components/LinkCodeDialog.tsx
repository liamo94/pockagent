import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { FileIcon, FolderIcon } from 'lucide-react'
import { MAX_LINKED_LINES, pathAndLines, rangeLabel, type LineRange } from '@shared/linked-lines'
import type { MentionItem } from '@shared/types'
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
import { api } from '@/lib/api'
import { addLines, folderOf } from '@/lib/folders'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { FieldError } from './ErrorBox'
import { locale } from '@shared/locale'

/**
 * "Link code…" (8.3): a few lines of a file without typing `@path:30-40`. Find the file as the
 * `@` menu does, then pick the lines in the preview (click the first, ⇧-click the last) or type
 * them. They attach to the chat on screen as a chip, each line with its number.
 */
export function LinkCodeDialog() {
  const open = useStore((s) => s.linkCodeOpen)
  const setOpen = useStore((s) => s.setLinkCodeOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-3 bg-popover p-4 sm:max-w-2xl">
        {open && <Picker close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

type Code = { name: string; lines: string[] }

/** The most lines the preview shows: a page with more is slow to draw. Later ones take typed numbers. */
const PREVIEW_LINES = 10_000

function Picker({ close }: { close: () => void }) {
  const chatId = useStore((s) => s.currentChatId)
  const from = folderOf(chatId)
  const [path, setPath] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const code = useCode(path, from)
  const suggestions = useSuggestions(code.found ? null : path, from)
  const [picked, setPicked] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const lines = code.found?.lines ?? []
  const range = rangeOf(start, end, lines.length)

  const typePath = (value: string): void => {
    // A path with its lines (as `@path:30-40` takes them) fills in the lines too.
    const split = pathAndLines(value.trim())
    setPath(split ? split.path : value)
    if (split) {
      setStart(String(split.range.from))
      setEnd(String(split.range.to))
    }
    setPicked(0)
    setError(null)
  }
  const choose = (item: MentionItem): void => typePath(item.dir ? `${item.path}/` : item.path)
  const attach = (): void => {
    if (!code.found || !range) return
    try {
      addLines(code.found, range, chatId)
      close()
      useStore.getState().focusComposer()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const onPathKey = (e: KeyboardEvent): void => {
    if (suggestions.length === 0) return
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (move) setPicked((picked + move + suggestions.length) % suggestions.length)
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey))
      choose(suggestions[Math.min(picked, suggestions.length - 1)]!)
    else return
    e.preventDefault()
  }

  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">Link code</DialogTitle>
        <DialogDescription>
          A few lines of a file, sent with their numbers. Click a line to start there, ⇧-click to end.
        </DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        aria-label="File"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls={suggestions.length > 0 ? 'link-code-files' : undefined}
        aria-activedescendant={
          suggestions.length > 0 ? `link-code-file-${Math.min(picked, suggestions.length - 1)}` : undefined
        }
        placeholder={from ? 'A file in the chat’s folder, or ~/…' : 'A file, like ~/dev/app/src/index.ts'}
        value={path}
        onChange={(e) => typePath(e.target.value)}
        onKeyDown={onPathKey}
      />
      {suggestions.length > 0 && (
        <div
          id="link-code-files"
          role="listbox"
          aria-label="Files and folders"
          className="max-h-40 overflow-y-auto rounded-lg border p-1"
        >
          {suggestions.map((item, index) => (
            <div
              key={`${item.where}/${item.path}`}
              id={`link-code-file-${index}`}
              role="option"
              aria-selected={index === Math.min(picked, suggestions.length - 1)}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(item)
              }}
              onMouseMove={() => setPicked(index)}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm',
                index === picked && 'bg-accent',
              )}
            >
              {item.dir ? <FolderIcon className="size-3.5 shrink-0" /> : <FileIcon className="size-3.5 shrink-0" />}
              <span className="shrink-0">{item.name}</span>
              <span className="truncate text-xs text-muted-foreground">{item.where}</span>
            </div>
          ))}
        </div>
      )}
      {code.error && <FieldError>{code.error}</FieldError>}
      {code.found && (
        <>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Lines</span>
            <Input
              aria-label="First line"
              inputMode="numeric"
              className="h-control-md w-20"
              value={start}
              onChange={(e) => setStart(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && attach()}
            />
            <span className="text-muted-foreground">to</span>
            <Input
              aria-label="Last line"
              inputMode="numeric"
              className="h-control-md w-20"
              value={end}
              placeholder={start}
              onChange={(e) => setEnd(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && attach()}
            />
            <span className="text-xs text-muted-foreground">of {lines.length.toLocaleString(locale())}</span>
          </div>
          <Preview
            lines={lines}
            range={range}
            onClick={(line, extend) => {
              if (extend && start) {
                const first = Number(start)
                setStart(String(Math.min(first, line)))
                setEnd(String(Math.max(first, line)))
              } else {
                setStart(String(line))
                setEnd(String(line))
              }
              setError(null)
            }}
          />
        </>
      )}
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button disabled={!range} onClick={attach}>
          {range ? `Attach ${rangeLabel(range).toLowerCase()}` : 'Attach'}
        </Button>
      </DialogFooter>
    </>
  )
}

/** The lines picked, once they make sense: a first line in the file, and a last one after it. */
function rangeOf(start: string, end: string, count: number): LineRange | null {
  const from = Number(start)
  const to = end ? Number(end) : from
  if (!start || from < 1 || from > count || to < from) return null
  const fitted = { from, to: Math.min(to, count) }
  return fitted.to - fitted.from < MAX_LINKED_LINES ? fitted : null
}

/** The file at `path`, from the chat's folder, once main has read it: its lines, or why not. */
function useCode(path: string, from: string | null): { found: Code | null; error: string | null } {
  const [read, setRead] = useState<{ path: string; found: Code | null; error: string | null } | null>(null)
  useEffect(() => {
    if (!path.trim() || path.endsWith('/')) return
    let current = true
    void api.folders.code(path.trim(), from).then(
      (found) => current && setRead({ path, found, error: null }),
      (error: Error) => current && setRead({ path, found: null, error: error.message }),
    )
    return () => {
      current = false
    }
  }, [path, from])
  return read?.path === path ? read : { found: null, error: null }
}

/** What the `@` menu would list for `path`, to pick the file from. None once it's found. */
function useSuggestions(path: string | null, from: string | null): MentionItem[] {
  const [found, setFound] = useState<{ path: string; items: MentionItem[] } | null>(null)
  useEffect(() => {
    if (path === null) return
    let current = true
    void api.folders.mentions(path.trim(), from).then(
      // Files only: a chat has no lines to link.
      (items) => current && setFound({ path, items: items.filter((i) => !i.chat).slice(0, 20) }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [path, from])
  return path !== null && found ? found.items : []
}

/** The file with its line numbers, the picked lines marked. Clicking a line picks it; ⇧ extends. */
function Preview({
  lines,
  range,
  onClick,
}: {
  lines: string[]
  range: LineRange | null
  onClick: (line: number, extend: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // The first picked line comes into view when it changes from the fields.
  const first = range?.from
  useEffect(() => {
    if (first) box.current?.querySelector(`[data-line="${first}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [first])
  const width = String(lines.length).length
  return (
    <div
      ref={box}
      className="max-h-72 overflow-auto rounded-lg border bg-muted/40 py-1 font-mono text-xs leading-5"
      role="group"
      aria-label="The file’s lines"
    >
      {lines.slice(0, PREVIEW_LINES).map((text, i) => {
        const line = i + 1
        const inRange = !!range && line >= range.from && line <= range.to
        return (
          <div
            key={line}
            data-line={line}
            onClick={(e) => onClick(line, e.shiftKey)}
            className={cn(
              'flex cursor-pointer px-2 whitespace-pre hover:bg-muted active:bg-pressed',
              inRange && 'bg-brand/15',
            )}
          >
            <span
              className="mr-3 shrink-0 text-right text-muted-foreground select-none"
              style={{ width: `${width}ch` }}
            >
              {line}
            </span>
            <span>{text || ' '}</span>
          </div>
        )
      })}
      {lines.length > PREVIEW_LINES && (
        <div className="px-2 py-1 font-sans text-muted-foreground">
          Showing the first {PREVIEW_LINES.toLocaleString(locale())} lines. Type the numbers for later ones.
        </div>
      )}
    </div>
  )
}
