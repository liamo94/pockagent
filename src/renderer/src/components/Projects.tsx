import { useEffect, useRef, useState } from 'react'
import { ChevronRightIcon, EllipsisIcon, PlusIcon, XIcon } from 'lucide-react'
import { findPersona } from '@shared/personas'
import { canBeProject } from '@shared/projects'
import { filterChoices } from '@shared/chat-filter'
import { shortPath } from '@shared/folders'
import { knowledgeLine, type KnowledgeFileInfo, type KnowledgeStatus } from '@shared/knowledge'
import type { Project, ProjectNote, ProjectPatch } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { formatBytes } from '@/lib/attachments'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ThinkingChoice } from './Personas'
import { PromptModel } from './SavedPrompts'
import { SaveSecretsBar } from './SecretsBar'
import { ConfirmButton, Row, Section } from './SettingsParts'
import { MenuButton } from './MenuButton'

/**
 * Settings → Projects (8.6): every folder a chat is linked to is a project (Liam, 26 December
 * 2026). The ones with settings (instructions and notes for every chat in them, what new chats
 * start with, a knowledge folder) come first; then the rest, each set up on a click. ⌘K's Project
 * settings… sets one up too, and linking a folder Claude Code or Codex works in does by itself.
 */
export function Projects() {
  const projects = useStore((s) => s.projects)
  const chats = useStore((s) => s.chats)
  const home = useStore((s) => s.home)
  // Folders chats are linked to that aren't in a project with settings, most recently used first.
  const plain = filterChoices(chats, projects, home).flatMap((c) =>
    c.filter.kind === 'folder' && canBeProject(c.filter.path, home)
      ? [{ path: c.filter.path, name: c.name, where: c.where, chats: c.chats }]
      : [],
  )
  // Opened from ⌘K's Project settings…, with Settings showing already or not: that project's
  // editor shows, scrolled to.
  const toEdit = useStore((s) => s.projectToEdit)
  const [open, setOpen] = useState<string | null>(toEdit)
  if (toEdit && toEdit !== open) setOpen(toEdit)
  useEffect(() => {
    if (!toEdit || toEdit !== open) return
    useStore.getState().editProject(null)
    document.querySelector(`[data-project-id="${CSS.escape(open)}"]`)?.scrollIntoView({ block: 'center' })
  }, [toEdit, open])
  const create = async (): Promise<void> => {
    const folder = await api.folders.pick()
    if (folder) setOpen((await api.projects.create(folder)).id)
  }
  const setUp = async (folder: string): Promise<void> => setOpen((await api.projects.create(folder)).id)

  return (
    <Section title="Projects">
      {projects.map((project) =>
        open === project.id ? (
          <ProjectEditor key={project.id} project={project} close={() => setOpen(null)} />
        ) : (
          <ProjectRow key={project.id} project={project} onOpen={() => setOpen(project.id)} />
        ),
      )}
      {plain.map((p) => (
        <button
          key={p.path}
          type="button"
          onClick={() => reportErrors(setUp(p.path))}
          className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-muted active:bg-pressed"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate">{p.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {p.where} · {p.chats} chat{p.chats === 1 ? '' : 's'}
            </div>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">Set up</span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
      <Row
        label={projects.length + plain.length > 0 ? 'Add another' : 'No projects yet'}
        hint="Any folder you link to a chat is a project. Give one instructions here, or with ⌘K → Project settings"
      >
        <Button size="md" variant="outline" onClick={() => reportErrors(create())}>
          <PlusIcon /> New project
        </Button>
      </Row>
    </Section>
  )
}

function ProjectRow({ project, onOpen }: { project: Project; onOpen: () => void }) {
  const home = useStore((s) => s.home)
  const about = [
    shortPath(project.folder, home),
    project.instructions.trim() ? 'instructions' : '',
    project.notes.length > 0 ? `${project.notes.length} note${project.notes.length === 1 ? '' : 's'}` : '',
    project.agentFiles ? 'CLAUDE.md' : '',
    project.knowledge ? 'knowledge' : '',
  ]
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-muted active:bg-pressed"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate">{project.name}</div>
        <div className="truncate text-xs text-muted-foreground">{about.filter(Boolean).join(' · ')}</div>
      </div>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** One project, open for editing. Each field saves when you leave it, as the rest of Settings does. */
/**
 * How a new worktree is set up (15.1b): files git doesn't have, copied in from the project, and a
 * command run there once it's made, with its own `$PORT`. Saved when you leave the field.
 */
function WorktreeSetupFields({ project, update }: { project: Project; update: (patch: ProjectPatch) => void }) {
  const [setup, setSetup] = useState(project.worktrees.setup)
  const [copy, setCopy] = useState(project.worktrees.copy.join(', '))
  const files = (typed: string): string[] =>
    typed
      .split(/[,\n]/)
      .map((path) => path.trim())
      .filter(Boolean)
  return (
    <div className="-mt-1 flex flex-col gap-2 border-l-2 border-border pl-3">
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Copy into each new worktree</span>
        <Input
          value={copy}
          onChange={(e) => setCopy(e.target.value)}
          onBlur={() => {
            const paths = files(copy)
            setCopy(paths.join(', '))
            if (paths.join() !== project.worktrees.copy.join())
              update({ worktrees: { ...project.worktrees, copy: paths } })
          }}
          placeholder=".env, .env.local"
          className="font-mono text-xs"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Then run, in the new worktree</span>
        <Input
          value={setup}
          onChange={(e) => setSetup(e.target.value)}
          onBlur={() =>
            setup.trim() !== project.worktrees.setup &&
            update({ worktrees: { ...project.worktrees, setup: setup.trim() } })
          }
          placeholder="pnpm install --frozen-lockfile"
          className="font-mono text-xs"
        />
      </label>
      <p className="text-xs text-muted-foreground">
        A fresh worktree has only what git has. Each gets a port of its own as $PORT, and Claude Code and Codex are told
        to start servers on it.
      </p>
    </div>
  )
}

function ProjectEditor({ project, close }: { project: Project; close: () => void }) {
  const home = useStore((s) => s.home)
  const [name, setName] = useState(project.name)
  const [instructions, setInstructions] = useState(project.instructions)
  const [found, setFound] = useState<{ missing: boolean; agentFiles: string[]; git: boolean } | null>(null)
  const update = (patch: ProjectPatch): void => reportErrors(api.projects.update(project.id, patch))
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the project’s instructions', { field })
  useEffect(() => {
    let current = true
    api.projects.check(project.id).then(
      (checked) => current && setFound(checked),
      () => {},
    )
    return () => {
      current = false
    }
  }, [project.id, project.folder])
  const relink = async (): Promise<void> => {
    const folder = await api.folders.pick()
    if (folder) update({ folder })
  }

  return (
    <div data-project-id={project.id} className="flex flex-col gap-3 px-3.5 py-3">
      <Input
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => name !== project.name && update({ name })}
        className="font-medium"
      />
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="truncate font-mono text-xs">{shortPath(project.folder, home)}</div>
          <div className={found?.missing ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
            {found?.missing
              ? 'Its folder is missing: moved or deleted. Relink it to where it is now.'
              : 'Chats linked to this folder, or a folder inside it, are in the project'}
          </div>
        </div>
        <Button size="md" variant="outline" onClick={() => reportErrors(relink())}>
          Relink…
        </Button>
      </div>

      <Textarea
        ref={field}
        aria-label="Instructions"
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        onBlur={() =>
          instructions !== project.instructions &&
          secrets.attempt(instructions, (saved) => {
            setInstructions(saved)
            update({ instructions: saved })
          })
        }
        placeholder="What every chat in it should know. e.g. This is a TypeScript Electron app; we use pnpm."
        className="min-h-24 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
      <p className="-mt-1.5 text-xs text-muted-foreground">
        Sent with every chat in the project, after your system prompt.
      </p>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Send CLAUDE.md and AGENTS.md</div>
          <div className="text-xs text-muted-foreground">
            {found && found.agentFiles.length === 0
              ? 'This folder has neither yet'
              : `Read again each time you send${found ? `: ${found.agentFiles.join(' and ')}` : ''}`}
          </div>
        </div>
        <Switch checked={project.agentFiles} onCheckedChange={(agentFiles) => update({ agentFiles })} />
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div>New chats get their own worktree</div>
          <div className="text-xs text-muted-foreground">
            {found && !found.git
              ? 'Only for a folder in a git repo with a commit'
              : 'Claude Code and Codex each work on a branch of their own, so chats don’t change each other’s files'}
          </div>
        </div>
        <Switch
          aria-label="New chats get their own worktree"
          checked={project.worktrees.own}
          disabled={!!found && !found.git && !project.worktrees.own}
          onCheckedChange={(own) => update({ worktrees: { ...project.worktrees, own } })}
        />
      </div>
      {project.worktrees.own && <WorktreeSetupFields project={project} update={update} />}

      <KnowledgeFolder folder={project.knowledge} update={update} />

      <ProjectNotes
        key={project.notes.map((n) => n.id).join()}
        notes={project.notes}
        onChange={(notes) => update({ notes })}
      />

      <div className="text-xs font-medium text-muted-foreground">New chats in it start with</div>
      <div className="flex items-center justify-between gap-4">
        <div>Model</div>
        <PromptModel value={project.model} onChange={(model) => update({ model })} none="Your default" />
      </div>
      <div className="flex items-center justify-between gap-4">
        <div>Thinking</div>
        <ThinkingChoice value={project.reasoning} onChange={(reasoning) => update({ reasoning })} none="Your default" />
      </div>
      <div className="flex items-center justify-between gap-4">
        <div>Persona</div>
        <PersonaChoice value={project.personaId} onChange={(personaId) => update({ personaId })} />
      </div>

      <div className="flex items-center justify-between">
        <ConfirmButton
          label="Delete"
          confirm="Delete project? Its chats stay"
          onConfirm={() => reportErrors(api.projects.delete(project.id))}
        />
        <Button size="md" variant="outline" onClick={close}>
          Done
        </Button>
      </div>
    </div>
  )
}

/** A knowledge folder's status as it changes: asked for once, then from each 'knowledge-changed'. */
function useKnowledge(folder: string | null): KnowledgeStatus | null {
  const [status, setStatus] = useState<KnowledgeStatus | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    const off = api.onEvent((event) => {
      if (event.type === 'knowledge-changed' && event.status.folder === folder) setStatus(event.status)
    })
    // Just chosen, main may not have heard yet: its first event says what's happening then.
    api.knowledge.status(folder).then(
      (now) => current && setStatus((before) => (before?.folder === folder ? before : now)),
      () => {},
    )
    return () => {
      current = false
      off()
    }
  }, [folder])
  // Another folder's, from before it changed, isn't shown.
  return status?.folder === folder ? status : null
}

/**
 * A project's knowledge folder (14.9): notes, PDFs and documents its chats search with
 * search_knowledge, by meaning and keyword. Shows what's indexed and asks before a provider embeds it.
 */
function KnowledgeFolder({ folder, update }: { folder: string | null; update: (patch: ProjectPatch) => void }) {
  const home = useStore((s) => s.home)
  const status = useKnowledge(folder)
  const choose = async (): Promise<void> => {
    const picked = await api.folders.pick()
    if (picked) update({ knowledge: picked })
  }
  if (!folder) {
    return (
      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Knowledge folder</div>
          <div className="text-xs text-muted-foreground">
            Notes, PDFs and documents chats in the project search, by meaning and by keyword
          </div>
        </div>
        <Button size="md" variant="outline" onClick={() => reportErrors(choose())}>
          Choose…
        </Button>
      </div>
    )
  }
  const busy = status?.state === 'reading' || status?.state === 'embedding'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div>Knowledge folder</div>
          <div className="truncate font-mono text-xs">{shortPath(folder, home)}</div>
          {/* Busy, the count changes ten times a second: VoiceOver waits and reads where it ended (Review). */}
          <div
            role="status"
            aria-busy={busy}
            className={status?.state === 'failed' ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}
          >
            {status ? knowledgeLine(status) : 'Reading…'}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {busy && (
            <Button size="md" variant="outline" onClick={() => reportErrors(api.knowledge.stop(folder))}>
              Stop
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-md"
                variant="ghost"
                aria-label="Knowledge folder options"
                title="Knowledge folder options"
              >
                <EllipsisIcon className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={busy} onSelect={() => reportErrors(api.knowledge.index(folder))}>
                Index again
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => reportErrors(choose())}>Choose another folder…</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => update({ knowledge: null })}>Remove</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {status?.state === 'asking' && (
        <div className="flex items-center gap-2">
          <Button size="md" onClick={() => reportErrors(api.knowledge.answer(folder, true))}>
            Search by meaning
          </Button>
          <Button size="md" variant="outline" onClick={() => reportErrors(api.knowledge.answer(folder, false))}>
            Keyword only
          </Button>
        </div>
      )}
      {status && status.files + status.unread > 0 && <KnowledgeContents folder={folder} status={status} />}
    </div>
  )
}

/** The most files listed: a folder can have 5,000, more than anyone reads down. */
const LISTED = 300

/**
 * What's indexed of a knowledge folder (14.10), folded: how much space it takes, then each file with
 * its passages, how many are searched by meaning, and why one couldn't be read. Asked for when it's
 * opened, and again each time indexing says something new while it's open.
 */
function KnowledgeContents({ folder, status }: { folder: string; status: KnowledgeStatus }) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<{ folder: string; list: KnowledgeFileInfo[] } | null>(null)
  const busy = status.state === 'reading' || status.state === 'embedding'
  useEffect(() => {
    if (!open || busy) return
    let current = true
    api.knowledge.contents(folder).then(
      (list) => current && setFiles({ folder, list }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [open, busy, folder, status])
  const list = files?.folder === folder ? files.list : null
  const bytes = list?.reduce((sum, f) => sum + f.size, 0)
  return (
    <details className="group" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-open:rotate-90" />
        What’s indexed{status.size ? ` · ${formatBytes(status.size)}` : ''}
      </summary>
      <div className="mt-1.5 flex flex-col gap-1.5 rounded-md border px-2.5 py-2 text-xs">
        {list === null ? (
          <div className="text-muted-foreground">{busy ? 'Shown when indexing is done.' : 'Loading…'}</div>
        ) : (
          <>
            <div className="text-muted-foreground">
              {list.length.toLocaleString('en-US')} {list.length === 1 ? 'file' : 'files'} of {formatBytes(bytes ?? 0)},
              kept in {formatBytes(status.size ?? 0)} of passages and vectors on this Mac. Removing the folder deletes
              them.
            </div>
            <ul className="flex max-h-64 flex-col overflow-y-auto" aria-label="Indexed files">
              {list.slice(0, LISTED).map((f) => (
                <li key={f.path} className="flex items-baseline gap-2 py-0.5">
                  <span className="min-w-0 truncate font-mono" title={f.path}>
                    {f.path}
                  </span>
                  <span
                    className={cn(
                      'ml-auto shrink-0 tabular-nums',
                      f.problem ? 'text-destructive' : 'text-muted-foreground',
                    )}
                    title={f.problem}
                  >
                    {f.problem ? 'couldn’t be read' : fileNote(f, status)}
                  </span>
                </li>
              ))}
            </ul>
            {list.length > LISTED && (
              <div className="text-muted-foreground">and {(list.length - LISTED).toLocaleString('en-US')} more</div>
            )}
          </>
        )}
      </div>
    </details>
  )
}

/** "12 passages · 340 KB", with how many are searched by meaning when it's only some. */
function fileNote(f: KnowledgeFileInfo, status: KnowledgeStatus): string {
  const passages = `${f.passages.toLocaleString('en-US')} ${f.passages === 1 ? 'passage' : 'passages'}`
  const some = status.model && f.embedded < f.passages ? `, ${f.embedded} by meaning` : ''
  return `${passages}${some} · ${formatBytes(f.size)}`
}

/**
 * A project's notes: pinned to every chat in it, each with a name. Saved when you leave a field,
 * a note's text checked for secrets first, as a chat's pins are (7.16).
 */
function ProjectNotes({ notes, onChange }: { notes: ProjectNote[]; onChange: (notes: ProjectNote[]) => void }) {
  // What's typed, saved on leaving a field. Adding or removing one starts afresh from what's saved.
  const [drafts, setDrafts] = useState(notes)
  const edit = (id: string, patch: Partial<ProjectNote>): void =>
    setDrafts((all) => all.map((n) => (n.id === id ? { ...n, ...patch } : n)))
  const save = (next = drafts): void => {
    if (next.some((d, i) => d.name !== notes[i]?.name || d.text !== notes[i]?.text)) onChange(next)
  }
  const add = (): void => {
    const next = [...drafts, { id: crypto.randomUUID(), name: `Note ${drafts.length + 1}`, text: '' }]
    setDrafts(next)
    onChange(next)
  }
  const remove = (id: string): void => {
    const next = drafts.filter((n) => n.id !== id)
    setDrafts(next)
    onChange(next)
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Pinned notes</div>
          <div className="text-xs text-muted-foreground">Pinned to every chat in the project</div>
        </div>
        <Button size="md" variant="outline" onClick={add}>
          <PlusIcon /> Add note
        </Button>
      </div>
      {drafts.map((note) => (
        <ProjectNoteEditor
          key={note.id}
          note={note}
          saved={notes.find((n) => n.id === note.id)?.text ?? ''}
          edit={(patch) => edit(note.id, patch)}
          save={save}
          saveText={(text) => {
            const next = drafts.map((n) => (n.id === note.id ? { ...n, text } : n))
            setDrafts(next)
            save(next)
          }}
          remove={() => remove(note.id)}
        />
      ))}
    </div>
  )
}

function ProjectNoteEditor({
  note,
  saved,
  edit,
  save,
  saveText,
  remove,
}: {
  note: ProjectNote
  /** Its text as saved, so leaving it unchanged doesn't check it again. */
  saved: string
  edit: (patch: Partial<ProjectNote>) => void
  save: () => void
  /** Saves the note's text, once it's been checked for secrets (and masked, if you chose). */
  saveText: (text: string) => void
  remove: () => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the note', { field })
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-2">
      <div className="flex items-center gap-1">
        <Input
          aria-label="Note name"
          value={note.name}
          onChange={(e) => edit({ name: e.target.value })}
          onBlur={() => save()}
          className="h-control-sm text-xs font-medium"
        />
        <Button
          size="icon-md"
          variant="ghost"
          aria-label={`Remove ${note.name}`}
          title={`Remove ${note.name}`}
          onClick={remove}
        >
          <XIcon className="size-3.5" />
        </Button>
      </div>
      <Textarea
        ref={field}
        aria-label="Note"
        value={note.text}
        onChange={(e) => edit({ text: e.target.value })}
        onBlur={() => note.text !== saved && secrets.attempt(note.text, saveText)}
        placeholder="e.g. Stack: Postgres 16, Node 24."
        className="min-h-14 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
    </div>
  )
}

/** A persona for new chats, or none. */
function PersonaChoice({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const personas = useStore((s) => s.personas)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MenuButton disabled={personas.length === 0}>{findPersona(personas, value)?.name ?? 'None'}</MenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[50vh] overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange(null)}>None</DropdownMenuItem>
        <DropdownMenuSeparator />
        {personas.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => onChange(p.id)}>
            {p.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
