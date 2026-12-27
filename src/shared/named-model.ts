import { providerKind } from './accounts'
import { isVeryExpensive, pickModelForProvider } from './default-model'
import { sameModel } from './model-ref'
import type { ModelInfo, ModelRef } from './types'

/** A connected provider and the models its pickers list. */
export interface NamedProvider {
  id: string
  name: string
  models: ModelInfo[]
}

/** What naming a model finds: it and its name, or why not, with the models there are to name. */
export type NamedModel = { model: ModelRef; name: string } | { error: string }

/** Letters and digits only, lower case: "GPT-5.5" and "gpt 5.5" are both `gpt55`. */
const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Words said around a name that aren't part of it: "the Codex model", "Sonnet on Claude Code". */
const FILLER = new Set(['the', 'a', 'an', 'model', 'app', 'use', 'using', 'on', 'in', 'with', 'through', 'via'])

/** The words `name` says, without the words around them. */
const wordsOf = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word && !FILLER.has(word))

/** What `name` says, squashed, without the words around it. */
const named = (name: string): string => squash(wordsOf(name).join(''))

/** The fewest letters that match a name by its start or a part of it: "o" or "op" names nothing. */
const SHORTEST_PART = 3

/**
 * The model `name` names, as a person would say it: a provider ("Codex", "Claude Code"), a model
 * ("GPT-5.5", "sonnet"), or both ("Sonnet on Claude Code"). How start_chat picks the new chat's
 * model when you ask for one by name.
 *
 * - Words around the name are left out: "the Codex model" is Codex.
 * - A provider alone gets the model switching to it would: the one you used last with it, then your
 *   default, then its best (pickModelForProvider), never a Very expensive one. The start of a
 *   provider's name is enough: "Claude" is Claude Code, and "Claude Opus" is Claude Code's Opus.
 * - A model's name or ID matches whole first, then by its start ("sonnet" is "Sonnet 5.5"), then by
 *   a part of it ("mini"). One that is Very expensive only matches whole, so "gpt" never picks
 *   GPT-5.5 Pro.
 * - Two providers with a model of that name: the chat's own provider, then one your plan pays for
 *   (Claude Code), then the first in the list.
 */
export function pickNamedModel(
  name: string,
  providers: NamedProvider[],
  { current, recent, defaultModel }: { current: ModelRef; recent: ModelRef[]; defaultModel: ModelRef | null },
): NamedModel {
  const said = squash(name)
  const wanted = named(name) || said
  if (!wanted) return { error: missing(name, providers) }
  const all = providers.flatMap((p) => p.models)
  const prefer = (found: ModelInfo[]): NamedModel => {
    const best =
      found.find((m) => m.providerId === current.providerId) ??
      found.find((m) => m.billing === 'plan') ??
      found.find((m) => recent.some((r) => sameModel(r, m))) ??
      found[0]!
    return { model: { providerId: best.providerId, modelId: best.modelId }, name: best.name }
  }
  // A model's whole name first: "Gemini 3 Pro" is a model, though it starts with a provider's name.
  // The chat's own provider still comes first: on an Anthropic key, "sonnet" is its Sonnet, not
  // Claude Code's `sonnet`, which only matches whole because that's its ID.
  const exact = all.filter((m) => ids(m).includes(said) || ids(m).includes(wanted))
  const mine = matching(
    all.filter((m) => m.providerId === current.providerId),
    wanted,
  )
  if (exact.length) return prefer([...mine, ...exact])
  // Then a provider in what was said, the longest name, so "Claude Code" beats a shorter one in it.
  const names = providers.flatMap((p) => [squash(p.name), squash(providerKind(p.id))].map((n) => ({ p, n })))
  const inText = names.filter(({ n }) => n && wanted.includes(n)).toSorted((a, b) => b.n.length - a.n.length)[0]
  const switchTo = (p: NamedProvider): NamedModel | null => {
    const model = pickModelForProvider(p.models, recent, defaultModel)
    return model ? { model, name: p.models.find((m) => sameModel(m, model))?.name ?? model.modelId } : null
  }
  if (inText) {
    const rest = wanted.replace(inText.n, '')
    const found = rest ? matching(inText.p.models, rest) : []
    const picked = rest ? (found.length ? prefer(found) : null) : switchTo(inText.p)
    if (picked) return picked
  }
  // Then a provider named by the start of its name, then a model of it: "Claude Opus" is Claude
  // Code's Opus, not an Anthropic key's `claude-opus-…`, unless this chat is on that key.
  const words = wordsOf(name)
  const byStart = words.slice(1).flatMap((_, i) => {
    const lead = squash(words.slice(0, i + 1).join(''))
    const rest = squash(words.slice(i + 1).join(''))
    if (lead.length < SHORTEST_PART || !rest) return []
    const ps = [...new Set(names.filter(({ n }) => n.startsWith(lead)).map(({ p }) => p))]
    return ps.flatMap((p) => matching(p.models, rest))
  })
  if (byStart.length) return prefer([...mine, ...byStart])
  // Then the start of a provider's name: "Claude" is Claude Code, before Anthropic's `claude-…` IDs.
  const started = [
    ...new Set(names.filter(({ n }) => wanted.length >= SHORTEST_PART && n.startsWith(wanted)).map(({ p }) => p)),
  ]
  // One that's also inside another's name says neither: "code" could be Codex or Claude Code.
  const also = names.filter(({ p, n }) => started.length && !started.includes(p) && n.includes(wanted))
  if (also.length) {
    const could = [...new Set([...started, ...also.map(({ p }) => p)].map((p) => p.name))]
    return { error: `“${name.trim()}” could be ${could.join(' or ')}. Name the one you mean.` }
  }
  const first = started.find((p) => p.id === current.providerId) ?? started[0]
  const provider = first && switchTo(first)
  if (provider) return provider
  const found = matching(all, wanted)
  return found.length ? prefer(found) : { error: missing(name, providers) }
}

/** A model's names, squashed: its name, its ID, and the model an alias stands for. */
const ids = (m: ModelInfo): string[] => [squash(m.name), squash(m.modelId), squash(m.resolvesTo ?? '')].filter(Boolean)

/**
 * `models` called `wanted`: whole, else by their start, else having it in their name ("mini" is
 * GPT-5.5 mini). A Very expensive one only matches whole, and so does a name under three letters.
 */
function matching(models: ModelInfo[], wanted: string): ModelInfo[] {
  const whole = models.filter((m) => ids(m).includes(wanted))
  if (whole.length || wanted.length < SHORTEST_PART) return whole
  const cheap = models.filter((m) => !isVeryExpensive(m))
  const started = cheap.filter((m) => ids(m).some((id) => id.startsWith(wanted)))
  return started.length ? started : cheap.filter((m) => ids(m).some((id) => id.includes(wanted)))
}

/** Says nothing matched, and lists what's there to name, a provider at a time. */
function missing(name: string, providers: NamedProvider[]): string {
  const there = providers
    .filter((p) => p.models.length > 0)
    .map((p) => `${p.name}: ${p.models.map((m) => m.name).join(', ')}`)
  return there.length
    ? `No connected model is called “${name.trim()}”. Connected: ${there.join('; ')}.`
    : 'No models are connected.'
}
