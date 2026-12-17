import { describe, expect, it } from 'vitest'
import { diffLines, reviewMessage } from './review-comments'

const diff = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 1..2 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -10,3 +10,3 @@ function parse()',
  ' const a = 1',
  '-const b = 2',
  '+const b = 3',
  ' return a + b',
].join('\n')

describe('comments on a reply’s diff', () => {
  it('numbers each line as the files have it, leaving out git’s headers', () => {
    expect(diffLines(diff)).toEqual([
      { text: '@@ -10,3 +10,3 @@ function parse()', kind: 'hunk' },
      { text: ' const a = 1', kind: 'context', newLine: 10, oldLine: 10 },
      { text: '-const b = 2', kind: 'removed', oldLine: 11 },
      { text: '+const b = 3', kind: 'added', newLine: 11 },
      { text: ' return a + b', kind: 'context', newLine: 12, oldLine: 12 },
    ])
  })

  it('says where each comment is, and the line it’s on', () => {
    const [, , removed, added] = diffLines(diff)
    expect(
      reviewMessage([
        { file: 'src/a.ts', line: added!, text: 'Why 3?' },
        { file: 'src/a.ts', line: removed!, text: 'Keep this one.' },
      ]),
    ).toBe(
      'Comments on your changes:\n\n' +
        '- `src/a.ts:11` (`+const b = 3`): Why 3?\n' +
        '- `src/a.ts, removed line 11` (`-const b = 2`): Keep this one.',
    )
  })
})
