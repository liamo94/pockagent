import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SkillLibrary } from './library'
import { skillsText, skillTool } from './skill-tool'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const skillMd = (name: string, description: string, body = `Do ${name}.`, extra = '') =>
  `---\nname: ${name}\ndescription: ${description}${extra}\n---\n${body}\n`

/** pockagent's skills folder, a home with Claude Code's, and a project folder with its own. */
function setup(off: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'skills-'))
  made.push(root)
  const write = (dir: string, files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, '..'), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
  }
  const own = join(root, 'data', 'skills')
  const home = join(root, 'home')
  const project = join(root, 'project')
  write(own, { 'review/SKILL.md': skillMd('review', 'Reviews a diff.') })
  write(join(home, '.claude', 'skills'), {
    'how/SKILL.md': skillMd('how', 'Explains how code works.'),
    'how/references/guide.md': 'The guide.',
    'how/scripts/run.sh': 'echo hi',
    'review/SKILL.md': skillMd('review', 'Claude Code’s review.'),
    'private/SKILL.md': skillMd('private', 'Only mine.', 'Secret steps.', '\ndisable-model-invocation: true'),
    'broken/SKILL.md': '# no front matter',
  })
  write(join(project, '.claude', 'skills'), { 'db/SKILL.md': skillMd('db', 'Works with this repo’s database.') })
  writeFileSync(join(root, 'outside.txt'), 'Not the skill’s.')
  const library = new SkillLibrary({ ownDir: own, home: () => home, enabled: (id) => !off.includes(id) })
  return { library, root, own, home, project }
}

describe('skills (9.8)', () => {
  it('reads yours, Claude Code’s and a linked folder’s, a folder’s and yours winning a name', () => {
    const { library, project } = setup()
    const all = library.list(project)
    expect(all.map((s) => [s.id.replace(/folder:\w+:/, 'folder:'), s.shadowedBy ?? null])).toEqual([
      ['folder:db', null],
      ['claude-code:how', null],
      ['claude-code:private', null],
      ['pockagent:review', null],
      ['claude-code:review', 'pockagent'],
    ])
    expect(all.find((s) => s.name === 'how')!.files).toEqual(['references/guide.md', 'scripts/run.sh'])
    expect(all.find((s) => s.name === 'private')!.youOnly).toBe(true)
    // Without the folder, its skill isn't there.
    expect(library.usable(null).map((s) => s.name)).toEqual(['how', 'private', 'review'])
  })

  it('leaves out one you turned off, and then another source’s with its name is used', () => {
    const { library } = setup(['pockagent:review'])
    expect(library.usable(null).find((s) => s.name === 'review')!.source).toBe('claude-code')
  })

  it('reads a skill’s files inside its folder only, and only text', async () => {
    const { library, home } = setup()
    const how = library.usable(null).find((s) => s.name === 'how')!
    expect(await library.readFile(how, 'references/guide.md')).toBe('The guide.')
    await expect(library.readFile(how, '../../../../outside.txt')).rejects.toThrow('has no file')
    symlinkSync(join(home, '..', 'outside.txt'), join(how.dir, 'link.txt'))
    await expect(library.readFile(how, 'link.txt')).rejects.toThrow('has no file')
    writeFileSync(join(how.dir, 'blob.bin'), Buffer.from([1, 0, 2]))
    await expect(library.readFile(how, 'blob.bin')).rejects.toThrow('isn’t text')
  })

  it('adds a folder as one of yours, and removes only yours', async () => {
    const { library, root, home } = setup()
    const from = join(root, 'new-skill')
    mkdirSync(from)
    writeFileSync(join(from, 'SKILL.md'), skillMd('notes', 'Writes notes.'))
    expect(await library.add(from)).toBe('notes')
    expect(library.usable(null).find((s) => s.name === 'notes')!.source).toBe('pockagent')
    await expect(library.add(from)).rejects.toThrow('already')
    await expect(library.add(home)).rejects.toThrow('no SKILL.md')
    await library.remove('pockagent:notes')
    expect(library.usable(null).some((s) => s.name === 'notes')).toBe(false)
    await expect(library.remove('claude-code:how')).rejects.toThrow('Only skills you added')
  })

  it('gives the model each skill’s instructions, its files, and a folder’s as outside text', async () => {
    const { library, project } = setup()
    const skills = library.usable(project)
    const tool = skillTool(skills, (skill, file) => library.readFile(skill, file))
    const run = (input: unknown) => tool.execute(input, { signal: new AbortController().signal }) as Promise<string>
    const how = await run({ name: 'how' })
    expect(how).toContain('<skill name="how" from="Claude Code">\nDo how.\n</skill>')
    expect(how).toContain('references/guide.md, scripts/run.sh')
    expect(await run({ name: 'how', file: 'references/guide.md' })).toContain('<file name="how/references/guide.md">')
    await expect(run({ name: 'nope' })).rejects.toThrow('no skill called nope')
    const outside = tool.readsOutside as (input: unknown) => boolean
    expect(outside({ name: 'db' })).toBe(true)
    // Loaded by another spelling, it's still the folder's skill.
    expect(outside({ name: 'DB' })).toBe(true)
    expect(outside({ name: 'how' })).toBe(false)
    expect(tool.needsApproval).toBe(false)
    expect(skillsText(skills)).toContain('<skills>\n- db: Works with this repo’s database.\n- how: Explains')
  })
})
