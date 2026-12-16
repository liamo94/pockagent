import { describe, expect, it } from 'vitest'
import { searchLinks } from './work'

describe('searchLinks (12.22)', () => {
  it('reads the pages Claude Code’s WebSearch found', () => {
    const result =
      'Web search results for query: "lisbon weather"\n\nLinks: [{"title":"Lisbon forecast","url":"https://example.com/lisbon"},{"title":"","url":"https://example.org/pt"}]\n\nIt’s sunny.'
    expect(searchLinks(result)).toEqual([
      { url: 'https://example.com/lisbon', title: 'Lisbon forecast' },
      { url: 'https://example.org/pt' },
    ])
  })

  it('falls back to any links in it', () => {
    expect(searchLinks('See https://example.com/a and (https://example.com/b).')).toEqual([
      { url: 'https://example.com/a' },
      { url: 'https://example.com/b' },
    ])
  })
})
