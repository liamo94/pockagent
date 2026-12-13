import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { SkillInfo } from '@shared/skills'
import type { Skill } from '@core/ai/skills/library'
import type { AppContext } from '../app-context'

/** A skill as the UI sees it: without its parsed text. */
const info = (skill: Skill): SkillInfo => {
  const { parsed, ...shown } = skill
  void parsed
  return shown
}

export const skillsApi = ({ skills, settings, chatWindow, emit, dev }: AppContext): ApiGroups['skills'] => {
  const changed = (): void => emit({ type: 'skills-changed' })
  return {
    list: async (folder) => skills.list(folder ?? null).map(info),
    add: async () => {
      const [from] = await chatWindow.openDialog({
        properties: ['openDirectory'],
        buttonLabel: 'Add skill',
        message: 'Choose a skill’s folder: the one with its SKILL.md.',
      })
      if (!from) return null
      const name = await skills.add(from)
      changed()
      return name
    },
    remove: async (skillId) => {
      await skills.remove(skillId)
      changed()
    },
    setEnabled: async (skillId, enabled) => {
      const off = settings.settings.skills.off.filter((id) => id !== skillId)
      const next = settings.update({ skills: { off: enabled ? off : [...off, skillId] } })
      emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
      changed()
    },
    attachment: async (skillId, folder) => {
      const skill = skills.list(folder ?? null).find((s) => s.id === skillId)
      if (!skill) throw new Error('That skill isn’t there any more.')
      return {
        kind: 'skill',
        name: skill.name,
        mediaType: 'text/markdown',
        data: new TextEncoder().encode(skill.parsed.body),
        skill: { name: skill.name, source: skill.source },
      }
    },
  }
}
