import { describe, expect, it } from 'vitest'
import { parseSkillFile } from './skills'

describe('reading a SKILL.md (9.8)', () => {
  it('reads its name and description, quoted as Claude Code’s are, and the instructions after', () => {
    const skill = parseSkillFile(
      '---\nname: how\ndescription: "Use for \\"how does X work\\" questions."\n---\n\n# How\n\nExplore first.\n',
    )
    expect(skill).toEqual({
      name: 'how',
      description: 'Use for "how does X work" questions.',
      body: '# How\n\nExplore first.',
      youOnly: false,
    })
  })

  it('reads plain values over several lines, blocks, and skills only you can pick', () => {
    const folded = parseSkillFile(
      '---\nname: review\ndescription: >\n  Reviews a diff\n  for bugs.\ndisable-model-invocation: true\n---\nBody',
    )
    expect(folded).toMatchObject({ description: 'Reviews a diff for bugs.', youOnly: true })
    const plain = parseSkillFile(
      "---\nname: 'it''s'\ndescription: Does a thing,\n  then another # a comment\n---\nBody",
    )
    expect(plain).toMatchObject({ name: "it's", description: 'Does a thing, then another' })
  })

  it('isn’t a skill without front matter, a name or a description', () => {
    expect(parseSkillFile('# Just text')).toBeNull()
    expect(parseSkillFile('---\nname: x\n---\nBody')).toBeNull()
  })
})
