import { describe, expect, it } from 'vitest'
import { arrowEdit, backspaceEdit, enterEdit, indentEdit, type ComposerEdit } from './composer-code'

/** Applies an edit to text with `|` for the cursor (or `[`…`]` for a selection), and marks the result the same way. */
function apply(marked: string, edit: (text: string, start: number, end: number) => ComposerEdit | null): string | null {
  const start = marked.includes('[') ? marked.indexOf('[') : marked.indexOf('|')
  const text = marked.replace(/[|[\]]/g, '')
  const end = marked.includes(']') ? marked.indexOf(']') - 1 : start
  const change = edit(text, start, end)
  if (!change) return null
  const result = text.slice(0, change.from) + change.insert + text.slice(change.to)
  if (change.selectStart === change.selectEnd)
    return result.slice(0, change.selectStart) + '|' + result.slice(change.selectStart)
  return (
    result.slice(0, change.selectStart) +
    '[' +
    result.slice(change.selectStart, change.selectEnd) +
    ']' +
    result.slice(change.selectEnd)
  )
}

const enter = (marked: string) => apply(marked, enterEdit)
const tab = (marked: string) => apply(marked, (t, s, e) => indentEdit(t, s, e, false))
const shiftTab = (marked: string) => apply(marked, (t, s, e) => indentEdit(t, s, e, true))
const backspace = (marked: string) => apply(marked, backspaceEdit)
const down = (marked: string) => apply(marked, (t, s, e) => arrowEdit(t, s, e, true))
const up = (marked: string) => apply(marked, (t, s, e) => arrowEdit(t, s, e, false))

describe('enterEdit', () => {
  it('sends outside code', () => {
    expect(enter('Hello|')).toBeNull()
    expect(enter('```\ncode\n```\nAfter|')).toBeNull()
  })

  it('closes a fence you open, with the cursor inside', () => {
    expect(enter('Look:\n```ts|')).toBe('Look:\n```ts\n|\n```')
    expect(enter('~~~~|')).toBe('~~~~\n|\n~~~~')
    expect(enter('  ```|')).toBe('  ```\n|\n  ```')
  })

  it('adds a line inside a code block, closed or not', () => {
    expect(enter('```\nconst a = 1|')).toBe('```\nconst a = 1\n|')
    expect(enter('```\na|\n```\n')).toBe('```\na\n|\n```\n')
    // At the end of an opening line whose block is already closed.
    expect(enter('```ts|\na\n```')).toBe('```ts\n|\na\n```')
  })

  it('leaves the block on ↩ at an empty last line, closing it if it isn’t', () => {
    expect(enter('```\na\n|\n```')).toBe('```\na\n```\n|')
    expect(enter('```\na\n|\n```\nAfter')).toBe('```\na\n```\n|\nAfter')
    expect(enter('```example\n|\n```')).toBe('```example\n```\n|')
    expect(enter('```ts\nconst a = 1\n|')).toBe('```ts\nconst a = 1\n```\n|')
    expect(enter('```ts\n|')).toBe('```ts\n```\n|')
    // A blank line between lines of code stays.
    expect(enter('```\na\n|\nb\n```')).toBe('```\na\n\n|\nb\n```')
  })

  it('doesn’t take a line of backticks with more after it for a fence', () => {
    expect(enter('```a`b|')).toBeNull()
  })
})

describe('indentEdit', () => {
  it('leaves Tab alone outside code', () => {
    expect(tab('Hello|')).toBeNull()
    expect(shiftTab('Hello|')).toBeNull()
  })

  it('adds two spaces at the cursor', () => {
    expect(tab('```\nif (a) {\n|\n```')).toBe('```\nif (a) {\n  |\n```')
  })

  it('takes up to two spaces off the cursor’s line', () => {
    expect(shiftTab('```\n    deep|\n```')).toBe('```\n  deep|\n```')
    expect(shiftTab('```\n x|\n```')).toBe('```\nx|\n```')
  })

  it('indents and outdents every selected line, skipping blank ones', () => {
    expect(tab('```\n[a\n\nb]\n```')).toBe('```\n[  a\n\n  b]\n```')
    expect(shiftTab('```\n[  a\n  b]\n```')).toBe('```\n[a\nb]\n```')
  })
})

describe('lists', () => {
  it('continues a list on ↩', () => {
    expect(enter('- one|')).toBe('- one\n- |')
    expect(enter('* one|')).toBe('* one\n* |')
    expect(enter('Shopping:\n+ eggs|')).toBe('Shopping:\n+ eggs\n+ |')
    expect(enter('  - nested|')).toBe('  - nested\n  - |')
  })

  it('counts a numbered list on', () => {
    expect(enter('1. one|')).toBe('1. one\n2. |')
    expect(enter('9) nine|')).toBe('9) nine\n10) |')
  })

  it('continues a task list with an empty box', () => {
    // Not `enter`: its `[` and `]` mark a selection.
    const text = '- [x] done'
    expect(enterEdit(text, text.length, text.length)).toMatchObject({ insert: '\n- [ ] ' })
  })

  it('splits an item at the cursor', () => {
    expect(enter('- one| two')).toBe('- one\n- |two')
    expect(enter('- [one] two')).toBe('- \n- |two')
  })

  it('ends the list on an empty item, and outdents a nested one first', () => {
    expect(enter('- one\n- |')).toBe('- one\n|')
    expect(enter('1. one\n2. |')).toBe('1. one\n|')
    expect(enter('- one\n  - |')).toBe('- one\n- |')
    // Out to the item it's in, however far in that is.
    expect(enter('1. one\n   - |')).toBe('1. one\n- |')
    expect(enter('- a\n  - b\n    - |')).toBe('- a\n  - b\n  - |')
  })

  it('adds a line before the marker rather than sending', () => {
    expect(enter('- one\n|- two')).toBe('- one\n\n|- two')
  })

  it('leaves text that only looks like a list to send', () => {
    expect(enter('-5 degrees|')).toBeNull()
    expect(enter('1.5 litres|')).toBeNull()
    expect(enter('Hello\n- one\n\nThanks|')).toBeNull()
  })

  it('keeps code blocks as they were', () => {
    expect(enter('```\n- a|')).toBe('```\n- a\n|')
  })

  it('nests an item with Tab, by its marker’s width, and brings it back with ⇧Tab', () => {
    expect(tab('- one\n- two|')).toBe('- one\n  - two|')
    expect(tab('1. one\n2. two|')).toBe('1. one\n   1. two|')
    expect(shiftTab('- one\n  - two|')).toBe('- one\n- two|')
    expect(shiftTab('- one|')).toBe('- one|')
  })

  it('nests an item under the text of the one above, whatever its marker', () => {
    // Markdown nests `- sub` under `1. one` only three spaces in, and under `10.` four.
    expect(tab('1. one\n- sub|')).toBe('1. one\n   - sub|')
    expect(tab('9. nine\n10. ten\n11. sub|')).toBe('9. nine\n10. ten\n    1. sub|')
    expect(tab('- one\n  continued\n- two|')).toBe('- one\n  continued\n  - two|')
    expect(shiftTab('1. one\n   - sub|')).toBe('1. one\n- sub|')
  })

  it('nests every selected item', () => {
    expect(tab('[- a\n- b]')).toBe('[  - a\n  - b]')
    expect(tab('[- a\nb]')).toBeNull()
  })
})

describe('backspaceEdit', () => {
  it('goes up to the hidden opening fence rather than joining the code onto it', () => {
    expect(backspace('```js\n|code\n```')).toBe('```js|\ncode\n```')
  })

  it('takes away an empty block, fences and all', () => {
    expect(backspace('Hi\n```\n|\n```\nafter')).toBe('Hi\n|after')
    expect(backspace('```\n|')).toBe('|')
  })

  it('deletes as usual anywhere else', () => {
    expect(backspace('```\nco|de\n```')).toBeNull()
    expect(backspace('```\ncode\n|```')).toBeNull()
    expect(backspace('plain|')).toBeNull()
    expect(backspace('```\n[code]\n```')).toBeNull()
  })
})

describe('arrowEdit', () => {
  it('leaves a block with ↓ from its last line, adding a line or the closing fence if needed', () => {
    expect(down('```\nsome text|\n```\nafter')).toBe('```\nsome text\n```\n|after')
    expect(down('```\nsome text|\n```')).toBe('```\nsome text\n```\n|')
    expect(down('```\nsome text|')).toBe('```\nsome text\n```\n|')
    expect(down('```\nsome| text')).toBe('```\nsome text\n```\n|')
  })

  it('leaves a block with ↑ from its first line, adding a line above if needed', () => {
    expect(up('Hi\n```\nco|de\n```')).toBe('Hi|\n```\ncode\n```')
    expect(up('```\nco|de\n```')).toBe('|\n```\ncode\n```')
  })

  it('steps over a hidden fence into the code from just above or below', () => {
    expect(down('H|i\n```js\ncode\n```')).toBe('Hi\n```js\n|code\n```')
    expect(up('```\ncode\n```\naf|ter')).toBe('```\ncode|\n```\nafter')
  })

  it('goes from one block straight into the next, past both hidden fences', () => {
    expect(down('```\no|ne\n```\n```\ntwo\n```')).toBe('```\none\n```\n```\n|two\n```')
    expect(up('```\none\n```\n```\nt|wo\n```')).toBe('```\none|\n```\n```\ntwo\n```')
  })

  it('lands on the code of a block in a list item, past its indent', () => {
    expect(down('- i|tem\n  ```\n  code\n  ```')).toBe('- item\n  ```\n  |code\n  ```')
  })

  it('leaves other moves to the editor', () => {
    expect(down('```\none|\ntwo\n```')).toBeNull()
    expect(up('```\none\ntw|o\n```')).toBeNull()
    expect(down('plain|\ntext')).toBeNull()
    expect(up('plain\nte|xt')).toBeNull()
    expect(down('```\n[one]\n```')).toBeNull()
    // A block ending the text isn't "just above" the first line.
    expect(up('he|llo\n```\ncode\n```')).toBeNull()
  })
})
