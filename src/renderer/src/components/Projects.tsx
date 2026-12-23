import { useEffect, useRef, useState } from 'react'
import { ChevronRightIcon, EllipsisIcon, PlusIcon, XIcon } from 'lucide-react'
import { findPersona } from '@shared/personas'
import { shortPath } from '@shared/folders'
import { knowledgeLine, type KnowledgeStatus } from '@shared/knowledge'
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
import { useSecretsBeforeSave } from '@/lib/secrets'
import { useStore } from '@/lib/store'
import { ThinkingChoice } from './Personas'
import { PromptModel } from './SavedPrompts'
import { SaveSecretsBar } from './SecretsBar'
import { ConfirmButton, Row, Section } from './SettingsParts'
import { MenuButton } from './MenuButton'

/**
 * Settings → Projects (8.6): folders with instructions and notes for every chat in them, and what
 * new chats in them start with. ⌘K's "Make folder a project…" adds one; linking a folder Claude
 * Code or Codex works in adds one by itself.
 */
export function Projects() {
  const projects = useStore((s) => s.projects)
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

  return (
    <Section title="Projects">
      {projects.map((project) =>
        open === project.id ? (
          <ProjectEditor key={project.id} project={project} close={() => setOpen(null)} />
        ) : (
          <ProjectRow key={project.id} project={project} onOpen={() => setOpen(project.id)} />
        ),
      )}
      <Row
        label={projects.length > 0 ? 'Add another' : 'No projects yet'}
        hint="A folder whose chats share instructions. ⌘K → New chat in project"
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
function ProjectEditor({ project, close }: { project: Project; close: () => void }) {
  const home = useStore((s) => s.home)
  const [name, setName] = useState(project.name)
  const [instructions, setInstructions] = useState(project.instructions)
  const [found, setFound] = useState<{ missing: boolean; agentFiles: string[] } | null>(null)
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
              ? 'Folder missing: it was moved or deleted. Relink it to where it is now.'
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
          <div
            role="status"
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
    </div>
  )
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
