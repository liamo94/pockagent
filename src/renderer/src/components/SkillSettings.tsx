import { useEffect, useState } from 'react'
import { SKILL_SOURCE_NAMES, type SkillInfo } from '@shared/skills'
import { fuzzySort } from '@shared/fuzzy'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { toast } from 'sonner'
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
      {shown.map((skill) => (
        <div key={skill.id} data-skill={skill.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="min-w-0">
            <div>
              /{skill.name} <span className="text-xs text-muted-foreground">· {SKILL_SOURCE_NAMES[skill.source]}</span>
            </div>
            <div className="line-clamp-2 text-xs text-muted-foreground">{skill.description}</div>
            {(skill.shadowedBy || skill.youOnly || skill.files.length > 0) && (
              <div className="text-2xs text-muted-foreground/80">
                {[
                  skill.shadowedBy && `${SKILL_SOURCE_NAMES[skill.shadowedBy]} has one with this name, which is used`,
                  skill.youOnly && 'Only you can pick it, from /',
                  skill.files.length > 0 && `${skill.files.length} more ${skill.files.length === 1 ? 'file' : 'files'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {skill.source === 'pockagent' && (
              <ConfirmButton
                label="Remove"
                confirm="Remove it?"
                onConfirm={() => reportErrors(api.skills.remove(skill.id))}
              />
            )}
            <Switch
              aria-label={`${skill.name} on`}
              checked={skill.enabled}
              onCheckedChange={(on) => reportErrors(api.skills.setEnabled(skill.id, on))}
            />
          </div>
        </div>
      ))}
    </Section>
  )
}
