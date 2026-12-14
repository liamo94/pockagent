import { describe, expect, it } from 'vitest'
import { alreadyHere, whatImportAdds } from './import-summary'
import type { ImportSummary } from './types'

const none: ImportSummary = {
  file: 'x.zip',
  chats: 0,
  alreadyHere: 0,
  grown: 0,
  prompts: 0,
  personas: 0,
  projects: 0,
  memories: 0,
}

describe('what an import adds (11.4)', () => {
  it('lists what’s new, and what’s here already', () => {
    const s = { ...none, chats: 1412, alreadyHere: 9, grown: 2, prompts: 1, memories: 14 }
    expect(whatImportAdds(s)).toBe('1,412 chats, new messages in 2 chats you have, 1 saved prompt and 14 memories')
    expect(alreadyHere(s)).toBe('7 chats in it are here already, as they are.')
    expect(alreadyHere({ ...none, alreadyHere: 1 })).toBe('1 chat in it is here already, as it is.')
  })

  it('says nothing when there’s nothing new', () => {
    expect(whatImportAdds({ ...none, alreadyHere: 3 })).toBeNull()
    expect(alreadyHere(none)).toBeNull()
  })
})
