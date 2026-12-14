import { describe, expect, it } from 'vitest'
import { spokenText } from './spoken'

describe('spokenText (10.4)', () => {
  it('reads what a person would say, a paragraph or item a line', () => {
    const reply = [
      '## Two ways',
      'Use **pnpm**, see [the docs](https://pnpm.io/install) and `pnpm i`.',
      '- First one\n- Second *one*',
      '```ts\nconst a = 1\n```',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      '> Quoted words',
    ].join('\n\n')
    expect(spokenText(reply)).toEqual([
      'Two ways',
      'Use pnpm, see the docs and pnpm i.',
      'First one',
      'Second one',
      'There’s some code here, left out.',
      'There’s a table here, left out.',
      'Quoted words',
    ])
  })
})
