import { describe, expect, it } from 'vitest'
import { normalised } from '../embeddings'
import { fuse, rankByMeaning } from './hybrid-search'

describe('fuse', () => {
  it('puts what both rankings like above what only one loves', () => {
    const meaning = ['a', 'b', 'c', 'd']
    const keyword = ['x', 'c', 'b', 'y']
    // b and c are in both; a and x top only one each.
    expect(fuse([meaning, keyword], (s) => s)).toEqual(['b', 'c', 'a', 'x', 'd', 'y'])
  })

  it('keeps one ranking as it is', () => {
    expect(fuse([['a', 'b'], []], (s) => s)).toEqual(['a', 'b'])
  })
})

describe('rankByMeaning', () => {
  it('ranks passages nearest the query first, leaving out those with no vector', () => {
    const vectors = new Map([
      ['near', normalised([1, 0.1])],
      ['far', normalised([0, 1])],
    ])
    const passages = [{ hash: 'far' }, { hash: 'missing' }, { hash: 'near' }]
    expect(rankByMeaning(normalised([1, 0]), passages, vectors, 5).map((p) => p.hash)).toEqual(['near', 'far'])
    expect(rankByMeaning(normalised([1, 0]), passages, vectors, 1).map((p) => p.hash)).toEqual(['near'])
  })
})
