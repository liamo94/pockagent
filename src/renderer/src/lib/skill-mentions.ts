import { toast } from 'sonner'
import { writtenSkill } from '@shared/skill-mentions'
import type { SkillInfo } from '@shared/skills'
import { api } from './api'
import { addWhile } from './attach'
import { useStore } from './store'

/**
 * Skills named with `$` in a draft (shared/skill-mentions.ts): picked from the `$` menu, typed by
 * hand, or named by a saved prompt. Each is an attachment drawn as a link in the text
 * (`mentioned: '$name'`), so it goes only while its `$name` is there, as an `@` mention does.
 */

/**
 * Sends `skill` with a chat's draft (`to`, null for the new chat), written in the text as `$name`.
 * One already in the draft (a chip from before, say) becomes the link instead of loading again.
 * Resolves once it's loaded, or failed with a toast.
 */
export async function attachSkill(skill: Pick<SkillInfo, 'id' | 'name'>, to: string | null, folder: string | null) {
  const written = writtenSkill(skill.name)
  const { drafts, updateDraft } = useStore.getState()
  const already = drafts[to ?? '']?.attachments.find((a) => a.input.kind === 'skill' && a.input.name === skill.name)
  if (already) {
    if (already.mentioned !== written)
      updateDraft(to, (draft) => ({
        ...draft,
        attachments: draft.attachments.map((a) => (a.key === already.key ? { ...a, mentioned: written } : a)),
      }))
    return
  }
  await addWhile(
    to,
    { kind: 'skill', name: skill.name, mediaType: 'text/markdown', data: new Uint8Array() },
    'Loading…',
    () => api.skills.attachment(skill.id, folder),
    written,
  )
}

/** Opens a skill's SKILL.md in your editor (⌘-click on its link). */
export function openSkillFile(skill: Pick<SkillInfo, 'id' | 'dir'>): void {
  const path = skill.id.startsWith('codex:') ? skill.id.slice('codex:'.length) : `${skill.dir}/SKILL.md`
  api.folders.openFile(path, null, 'editor').catch((error: Error) => toast.error(error.message))
}
