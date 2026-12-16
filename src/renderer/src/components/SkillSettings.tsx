import { useEffect, useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { SKILL_SOURCE_NAMES, type SkillInfo, type SkillSource } from '@shared/skills'
import { fuzzySort } from '@shared/fuzzy'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { ConfirmButton, Row, Section } from './SettingsParts'

/**
 * Settings → Skills (9.8): yours and Claude Code's, each on or off. The model sees each one's name
 * and description, and loads its instructions when a task needs it; / in the composer picks one for
 * a message. A linked folder's own skills (`.claude/skills`) go to that folder's chats.
 */
/** How many skills before Settings offers to search them. */
const SEARCH_FROM = 6

export function SkillSettings() {
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    let current = true
    const load = (): void => reportErrors(api.skills.list().then((list) => current && setSkills(list)))
    load()
    const stop = api.onEvent((event) => {
      if (event.type === 'skills-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [])
  const add = (): void => reportErrors(api.skills.add().then((name) => name && toast(`Added the ${name} skill.`)))

  // A search once there are more than a few (12.20): Claude Code's own can run to dozens.
  const shown = fuzzySort(skills ?? [], query, (skill) => `${skill.name}\n${skill.description}`)
  return (
    <Section
      title="Skills"
      about={`Instructions a model loads for a kind of task. Type / in a message to pick one${skills && skills.length > 0 ? `. ${skills.length} here` : ''}`}
      action={
        <Button size="md" variant="outline" onClick={add}>
          Add skill…
        </Button>
      }
    >
      {skills && skills.length > SEARCH_FROM && (
        <div className="px-3.5 py-2">
          <Input
            aria-label="Search skills"
            placeholder={`Search ${skills.length} skills`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-control-sm"
          />
        </div>
      )}
      {skills && skills.length > 0 && shown.length === 0 && (
        <Row label={`No skill matches “${query}”`} hint="Try another word from its name or what it does" />
      )}
      {skills && skills.length === 0 && (
        <Row
          label="No skills yet"
          hint="Add a folder with a SKILL.md, or put skills in ~/.claude/skills for Claude Code"
        />
      )}
      {/* Grouped by where they come from, a line each (12.29): its name and the start of what it's
          for, all of it a click away. */}
      {groupBySource(shown).map(({ source, skills: group }) => (
        <div key={source} role="group" aria-label={SKILL_SOURCE_NAMES[source]}>
          <div className="bg-muted/40 px-3.5 py-1 text-2xs font-medium text-muted-foreground">
            {SKILL_SOURCE_NAMES[source]} · {group.length}
          </div>
          {group.map((skill) => (
            <SkillRow key={skill.id} skill={skill} />
          ))}
        </div>
      ))}
    </Section>
  )
}

const SOURCE_ORDER: SkillSource[] = ['pockagent', 'claude-code', 'folder', 'plugin']

/** Skills under where they come from, yours first, each group in the order it was given. */
function groupBySource(skills: SkillInfo[]): { source: SkillSource; skills: SkillInfo[] }[] {
  return SOURCE_ORDER.map((source) => ({ source, skills: skills.filter((s) => s.source === source) })).filter(
    (group) => group.skills.length > 0,
  )
}

/** One skill on a line: open, it says all of what it's for, what else it has, and Remove for yours. */
function SkillRow({ skill }: { skill: SkillInfo }) {
  const [open, setOpen] = useState(false)
  const notes = [
    skill.plugin && `From the ${skill.plugin} plugin`,
    skill.shadowedBy && `${SKILL_SOURCE_NAMES[skill.shadowedBy]} has one with this name, which is used`,
    skill.youOnly && 'Only for you to pick, from / in a message: the model doesn’t load it itself',
    skill.files.length > 0 && `${skill.files.length} more ${skill.files.length === 1 ? 'file' : 'files'}`,
  ].filter(Boolean)
  return (
    <div data-skill={skill.id} className="border-t">
      <div className="flex items-center gap-3 px-3.5 py-2 compact:py-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          title={open ? undefined : skill.description}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronRightIcon
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
          />
          <span className="shrink-0">/{skill.name}</span>
          {!open && <span className="min-w-0 truncate text-xs text-muted-foreground">{skill.description}</span>}
        </button>
        <Switch
          aria-label={`${skill.name} on`}
          checked={skill.enabled}
          onCheckedChange={(on) => reportErrors(api.skills.setEnabled(skill.id, on))}
        />
      </div>
      {open && (
        <div className="flex items-end justify-between gap-3 px-3.5 pb-2.5 pl-9">
          <div className="min-w-0 text-xs text-muted-foreground">
            <p className="selectable">{skill.description}</p>
            {notes.length > 0 && <p className="mt-1 text-2xs">{notes.join(' · ')}</p>}
          </div>
          {skill.source === 'pockagent' && (
            <ConfirmButton
              label="Remove"
              confirm="Remove it?"
              onConfirm={() => reportErrors(api.skills.remove(skill.id))}
            />
          )}
        </div>
      )}
    </div>
  )
}
