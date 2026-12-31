import { describe, expect, it } from 'vitest'
import { linkSkillMentions, skillAt, skillBefore, skillOfHref, skillsNamed, skillsWritten } from './skill-mentions'

describe('skillAt', () => {
  it('opens on a $ at a word start, before a lowercase letter or nothing', () => {
    expect(skillAt('$', 1)).toEqual({ start: 0, query: '' })
    expect(skillAt('use $rev', 8)).toEqual({ start: 4, query: 'rev' })
    expect(skillAt('a\n$pdf-x', 8)).toEqual({ start: 2, query: 'pdf-x' })
    expect(skillAt('($re', 4)).toEqual({ start: 1, query: 're' })
  })

  it('leaves money, shell variables and maths alone', () => {
    expect(skillAt('$5', 2)).toBeNull()
    expect(skillAt('echo $HOME', 10)).toBeNull()
    expect(skillAt('$x$', 3)).toBeNull()
    expect(skillAt('$x^2', 4)).toBeNull()
    expect(skillAt('$$', 2)).toBeNull()
    expect(skillAt('a$b', 3)).toBeNull()
  })

  it('stays shut inside code', () => {
    expect(skillAt('`$re`', 4)).toBeNull()
    expect(skillAt('```\n$re\n```', 7)).toBeNull()
  })
})

describe('skillsNamed', () => {
  const names = ['review', 'pdf', 'review-pr']
  it('finds each skill named once, followed by a space or the end', () => {
    expect(skillsNamed('$review this, then $pdf', names)).toEqual(['review', 'pdf'])
    expect(skillsNamed('$review-pr\n$review $review', names)).toEqual(['review-pr', 'review'])
  })
  it('skips names that run on, unknown names and code', () => {
    expect(skillsNamed('$reviewer and $nope and `$pdf `', names)).toEqual([])
    expect(skillsNamed('a$pdf ', names)).toEqual([])
  })
})

describe('skillBefore', () => {
  it('names the skill right before the caret', () => {
    expect(skillBefore('use $pdf now', 8, ['pdf'])).toBe('pdf')
    expect(skillBefore('use $pdfs', 9, ['pdf'])).toBeNull()
    expect(skillBefore('`$pdf', 5, ['pdf'])).toBeNull()
  })
})

describe('linkSkillMentions', () => {
  it('links each sent skill, its icon in place of the $', () => {
    const linked = linkSkillMentions('Use $review. Then $review-pr', ['review'])
    expect(linked).toBe('Use [review](#pockagent-skill:review). Then $review-pr')
    expect(skillOfHref('#pockagent-skill:review')).toBe('review')
    expect(skillOfHref('#footnote-1')).toBeNull()
  })
  it('leaves code as typed', () => {
    expect(linkSkillMentions('`$review` $review', ['review'])).toBe('`$review` [review](#pockagent-skill:review)')
  })
})

describe('skillsWritten', () => {
  it('lists the sent skills the text writes as $name', () => {
    expect(skillsWritten('Use $review.', ['review', 'pdf'])).toEqual(['review'])
    expect(skillsWritten('`$review`', ['review'])).toEqual([])
  })
})
