import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ApiGroups } from '@shared/api'
import { providerKind } from '@shared/accounts'
import { resolveSettings } from '@shared/settings'
import { parseSkillFile, type SkillInfo } from '@shared/skills'
import { skillAttachment, type Skill } from '@core/ai/skills/library'
import { listSkills, type CodexSetup } from '@core/ai/harness/codex/cli'
import type { AppContext } from '../app-context'

/** A skill as the UI sees it: without its parsed text. */
const info = (skill: Skill): SkillInfo => {
  const { parsed, ...shown } = skill
  void parsed
  return shown
}

/**
 * Codex's skills by login and folder, for a few minutes: listing them starts an app-server, and
 * the `$` menu asks each time it opens. Picking one reads it from here, so the window can only
 * attach a SKILL.md Codex listed.
 */
const codexLists = new Map<string, { at: number; list: SkillInfo[] }>()
const CODEX_KEPT = 5 * 60_000

export const skillsApi = ({ skills, settings, chatWindow, emit, dev, state }: AppContext): ApiGroups['skills'] => {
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
      const gone = new Error('That skill isn’t there any more.')
      if (skillId.startsWith('codex:')) {
        const listed = [...codexLists.values()].flatMap((l) => l.list).find((s) => s.id === skillId)
        if (!listed) throw gone
        const path = skillId.slice('codex:'.length)
        const parsed = parseSkillFile(await readFile(path, 'utf8').catch(() => Promise.reject(gone)))
        return {
          kind: 'skill',
          name: listed.name,
          mediaType: 'text/markdown',
          // For a model other than Codex, should the chat switch: Codex loads it from its path.
          data: new TextEncoder().encode(parsed?.body ?? ''),
          skill: { name: listed.name, source: 'codex', path },
        }
      }
      const skill = skills.list(folder ?? null).find((s) => s.id === skillId)
      if (!skill) throw gone
      return skillAttachment(skill)
    },
    harness: async (model, folder) => {
      if (providerKind(model.providerId) !== 'codex') return []
      const connection = state.connection<CodexSetup>(model.providerId)
      if (!connection) return []
      const key = `${model.providerId}\n${folder}`
      const known = codexLists.get(key)
      if (known && Date.now() - known.at < CODEX_KEPT) return known.list
      // A listing that failed isn't kept, so the next one asks again.
      const found = await listSkills(connection, folder).catch(() => null)
      if (!found) return []
      const list = found.map((skill): SkillInfo => ({
        id: `codex:${skill.path}`,
        name: skill.name,
        description: skill.description,
        source: 'codex',
        dir: dirname(skill.path),
        files: [],
        enabled: true,
      }))
      codexLists.set(key, { at: Date.now(), list })
      return list
    },
  }
}
