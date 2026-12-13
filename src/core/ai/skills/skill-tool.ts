import { z } from 'zod'
import { SKILL_SOURCE_NAMES } from '@shared/skills'
import { fenced } from '../context/build-context'
import { PROMPTS } from '../prompts'
import { defineTool, type Tool } from '../tools/tool'
import type { Skill } from './library'

/**
 * Loading a skill (9.8): the system prompt lists each skill's name and when to use it, and this
 * tool hands the model the instructions of one it picks, or another file in its folder. That's
 * progressive disclosure: a skill costs a line until it's needed. It reads your own files, so it
 * doesn't ask; a linked folder's skills came with the folder, perhaps from a repo, so what they say
 * counts as outside text (9.19). See docs/concepts/skills.md.
 */
export function skillTool(skills: Skill[], readFile: (skill: Skill, file: string) => Promise<string>): Tool {
  const lookup = (name: string): Skill | undefined =>
    skills.find((s) => s.name === name) ?? skills.find((s) => s.name.toLowerCase() === name.toLowerCase())
  const find = (name: string): Skill => {
    const skill = lookup(name)
    if (!skill)
      throw new Error(`There's no skill called ${name}. The skills are: ${skills.map((s) => s.name).join(', ')}.`)
    return skill
  }
  return defineTool({
    name: 'skill',
    description:
      'Loads a skill: instructions for a kind of task, listed in the system prompt with when to use each. ' +
      'Call it with the skill’s name before doing a task that matches, then follow it. With `file`, reads ' +
      'another file in the skill’s folder that it mentions.',
    inputSchema: z.object({
      name: z.string().describe('The skill’s name, as listed.'),
      file: z
        .string()
        .optional()
        .describe('A file in the skill’s folder, like references/guide.md. Leave out for the skill itself.'),
    }),
    needsApproval: false,
    // Found as `execute` finds it, so a name in other capitals is still a folder's skill.
    readsOutside: ({ name }: { name: string }) => lookup(name)?.source === 'folder',
    describe: ({ name, file }: { name: string; file?: string }) =>
      file ? `Read ${file} from the ${name} skill` : `Load the ${name} skill`,
    execute: async ({ name, file }: { name: string; file?: string }) => {
      const skill = find(name)
      if (file) {
        const text = await readFile(skill, file)
        return `<file name="${skill.name}/${file}">\n${fenced(text)}\n</file>`
      }
      const files = skill.files.length
        ? `\n\nOther files in this skill (read one with \`file\`): ${skill.files.join(', ')}`
        : ''
      return `<skill name="${skill.name}" from="${SKILL_SOURCE_NAMES[skill.source]}">\n${skill.parsed.body}\n</skill>${files}`
    },
  })
}

/** The system prompt's list of skills the model may load: a line each, in a fixed order for the cache. */
export function skillsText(skills: Pick<Skill, 'name' | 'description'>[]): string {
  if (skills.length === 0) return ''
  const lines = skills.toSorted((a, b) => a.name.localeCompare(b.name)).map((s) => `- ${s.name}: ${s.description}`)
  return `${PROMPTS.skills}\n\n<skills>\n${lines.join('\n')}\n</skills>`
}
