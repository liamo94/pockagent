import { similarity } from '../embeddings'

/**
 * Hybrid search (14.9): two rankings of the same passages, one by meaning (vectors) and one by
 * keyword (9.18's BM25), merged into one. Meaning finds "notice period" when you asked about
 * "how long before I can leave"; keywords find the exact name, number or code that meaning blurs.
 * See docs/concepts/retrieval.md.
 */

/**
 * Reciprocal rank fusion's usual constant: a passage's score from a ranking is 1 / (k + its place).
 * 60 keeps the top few of either ranking from drowning out a passage both put fairly high.
 */
const K = 60

/**
 * Merges rankings, best first, by reciprocal rank fusion: each item scores 1 / (K + place) in each
 * ranking it's in, added up. It uses only places, never scores, so a cosine of 0.6 and a BM25 of 14
 * needn't be made comparable, and an item both rankings like beats one only one loves.
 */
export function fuse<T>(rankings: T[][], key: (item: T) => string): T[] {
  const scores = new Map<string, { item: T; score: number }>()
  for (const ranking of rankings) {
    ranking.forEach((item, i) => {
      const k = key(item)
      const known = scores.get(k)
      if (known) known.score += 1 / (K + i + 1)
      else scores.set(k, { item, score: 1 / (K + i + 1) })
    })
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).map((s) => s.item)
}

/**
 * The `top` passages nearest the query by meaning, best first: each passage's vector against the
 * query's (cosine, a dot product as both are length 1). One with no vector isn't ranked.
 */
export function rankByMeaning<P extends { hash: string }>(
  query: Float32Array,
  passages: P[],
  vectors: Map<string, Float32Array>,
  top: number,
): P[] {
  const scored: { passage: P; score: number }[] = []
  for (const passage of passages) {
    const vector = vectors.get(passage.hash)
    if (vector) scored.push({ passage, score: similarity(query, vector) })
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
    .map((s) => s.passage)
}
