import { useEffect, useRef, useState } from 'react'
import { SparklesIcon } from 'lucide-react'
import { replaceMention } from '@shared/folders'
import { fuzzySort } from '@shared/fuzzy'
import { skillAt, writtenSkill } from '@shared/skill-mentions'
import { SKILL_SOURCE_NAMES, type SkillInfo } from '@shared/skills'
import { oneLine } from '@shared/format'
import { cn } from '@/lib/utils'

/** A key pressed in the composer, as the menu reads it (ComposerEditor.tsx's `ComposerKey`). */
interface MenuKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  preventDefault(): void
}

/**
 * The `$` menu: typing `$` at the start of a word lists the skills the chat can use (Settings →
 * Skills', and Codex's own in a Codex chat), narrowing by name as you type. ↩ or Tab writes
 * `$name` and sends the skill with the message; Esc closes it, and so does a second `$`, so
 * `$x^2$` types as maths. `$5` and `$HOME` never open it (shared/skill-mentions.ts).
 */
export function useSkillMenu({
  text,
  caret,
  skills,
  setText,
  attach,
}: {
  text: string
  /** Null where `$` isn't a skill's: a `!` command's line. */
  caret: number | null
  skills: SkillInfo[]
  /** Puts new text in the draft and the caret where it says. */
  setText: (text: string, caret: number) => void
  attach: (skill: SkillInfo) => void
}) {
  const at = caret === null ? null : skillAt(text, caret)
  const [index, setIndex] = useState(0)
  // The `$` Esc closed the menu on, so it stays closed until you start another.
  const [closedAt, setClosedAt] = useState<number | null>(null)
  // The `$` you moved through the menu at with the arrows, which makes ↩ pick.
  const [movedAt, setMovedAt] = useState<number | null>(null)
  const items = at && at.start !== closedAt ? fuzzySort(skills, at.query, (skill) => skill.name) : []
  const picked = items[Math.min(index, items.length - 1)]

  const write = (skill: SkillInfo): void => {
    if (!at || caret === null) return
    const space = /^\s/.test(text.slice(caret)) ? '' : ' '
    const replaced = replaceMention(text, at.start, caret, writtenSkill(skill.name) + space)
    setText(replaced.text, replaced.caret + (space ? 0 : 1))
    setIndex(0)
    attach(skill)
  }

  /** Handles a key while the menu is open. True if it was the menu's. */
  const onKey = (e: MenuKey): boolean => {
    if (items.length === 0 || e.metaKey || e.altKey || e.ctrlKey) return false
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    // ↩ picks once what you typed starts a skill's name, or you've moved through the menu: else it
    // sends, so `echo $i` isn't turned into a skill that only matched it fuzzily. Tab always picks.
    const query = at!.query.toLowerCase()
    const starts = !!query && items.some((skill) => skill.name.toLowerCase().startsWith(query))
    if (move) {
      setIndex((items.indexOf(picked!) + move + items.length) % items.length)
      setMovedAt(at!.start)
    } else if (e.key === 'Enter' && !e.shiftKey && !starts && movedAt !== at!.start) return false
    else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) write(picked!)
    else if (e.key === 'Escape') setClosedAt(at!.start)
    else return false
    e.preventDefault()
    return true
  }

  return {
    open: items.length > 0,
    items,
    picked,
    onKey,
    pick: write,
    hover: setIndex,
    /** Starts the picked entry at the top whenever what's typed changes. */
    reset: () => setIndex(0),
  }
}

export const skillOptionId = (skill: SkillInfo): string => `skill-${skill.id.replace(/[^\w-]/g, '-')}`

/** The `$` menu above the composer. The text box keeps the keyboard; a click picks without taking it. */
export function SkillMenu({
  items,
  picked,
  onPick,
  onHover,
}: {
  items: SkillInfo[]
  picked: SkillInfo | undefined
  onPick: (skill: SkillInfo) => void
  onHover: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (picked) list.current?.querySelector(`#${skillOptionId(picked)}`)?.scrollIntoView({ block: 'nearest' })
  }, [picked])
  return (
    <div
      ref={list}
      id="skill-menu"
      role="listbox"
      aria-label="Skills"
      className="absolute right-0 bottom-full left-0 mb-2 max-h-64 origin-bottom animate-in overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg fade-in-0 zoom-in-95 slide-in-from-bottom-1"
    >
      {items.map((skill, index) => (
        <div
          key={skill.id}
          id={skillOptionId(skill)}
          role="option"
          aria-selected={skill === picked}
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(skill)
          }}
          onMouseMove={() => onHover(index)}
          className={cn(
            'flex cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-sm',
            skill === picked && 'bg-accent',
          )}
        >
          <SparklesIcon aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground" />
          <span className="shrink-0 font-medium">{writtenSkill(skill.name)}</span>
          <span className="shrink-0 text-2xs text-brand">
            {skill.source === 'plugin' && skill.plugin ? skill.plugin : SKILL_SOURCE_NAMES[skill.source]}
          </span>
          <span className="truncate text-xs text-muted-foreground">{oneLine(skill.description)}</span>
        </div>
      ))}
    </div>
  )
}
