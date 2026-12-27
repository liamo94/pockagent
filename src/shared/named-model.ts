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

/** What naming a model finds: it, or why not, with the models there are to name. */
export type NamedModel = { model: ModelRef } | { error: string }

/** Letters and digits only, lower case: "GPT-5.5" and "gpt 5.5" are both `gpt55`. */
const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The model `name` names, as a person would say it: a provider ("Codex", "Claude Code"), a model
 * ("GPT-5.5", "sonnet"), or both ("Sonnet on Claude Code"). How start_chat picks the new chat's
 * model when you ask for one by name.
 *
 * - A provider alone gets the model switching to it would: the one you used last with it, then your
 *   default, then its best (pickModelForProvider), never a Very expensive one.
 * - A model's name or ID matches whole first, then by its start ("sonnet" is "Sonnet 5.5"). One that
 *   is Very expensive only matches whole, so "gpt" never picks GPT-5.5 Pro.
 * - Two providers with a model of that name: the chat's own provider, then one your plan pays for
 *   (Claude Code), then the first in the list.
 */
export function pickNamedModel(
  name: string,
  providers: NamedProvider[],
  { current, recent, defaultModel }: { current: ModelRef; recent: ModelRef[]; defaultModel: ModelRef | null },
): NamedModel {
  const wanted = squash(name)
  if (!wanted) return { error: missing(name, providers) }
  const all = providers.flatMap((p) => p.models)
  const prefer = (found: ModelInfo[]): NamedModel => {
    const best =
      found.find((m) => m.providerId === current.providerId) ??
      found.find((m) => m.billing === 'plan') ??
      found.find((m) => recent.some((r) => sameModel(r, m))) ??
      found[0]!
    return { model: { providerId: best.providerId, modelId: best.modelId } }
  }
  // A model's whole name first: "Gemini 3 Pro" is a model, though it starts with a provider's name.
  // The chat's own provider still comes first: on an Anthropic key, "sonnet" is its Sonnet, not
  // Claude Code's `sonnet`, which only matches whole because that's its ID.
  const exact = all.filter((m) => ids(m).includes(wanted))
  const mine = matching(
    all.filter((m) => m.providerId === current.providerId),
    wanted,
  )
  if (exact.length) return prefer([...mine, ...exact])
  // Then a provider in what was said, the longest name, so "Claude Code" beats a shorter one in it.
  const named = providers
    .flatMap((p) => [squash(p.name), squash(providerKind(p.id))].map((n) => ({ p, n })))
    .filter(({ n }) => n && wanted.includes(n))
    .toSorted((a, b) => b.n.length - a.n.length)[0]
  if (named) {
    const rest = wanted.replace(named.n, '').replace(/^(on|in|with|through|via)|(on|in|with|through|via)$/, '')
    if (!rest) {
      const model = pickModelForProvider(named.p.models, recent, defaultModel)
      if (model) return { model }
    } else {
      const found = matching(named.p.models, rest)
      if (found.length) return prefer(found)
    }
  }
  const found = matching(all, wanted)
  return found.length ? prefer(found) : { error: missing(name, providers) }
}

/** A model's names, squashed: its name, its ID, and the model an alias stands for. */
const ids = (m: ModelInfo): string[] => [squash(m.name), squash(m.modelId), squash(m.resolvesTo ?? '')].filter(Boolean)

/** `models` called `wanted`, whole, else by their start (never a Very expensive one by its start). */
function matching(models: ModelInfo[], wanted: string): ModelInfo[] {
  const whole = models.filter((m) => ids(m).includes(wanted))
  return whole.length ? whole : models.filter((m) => !isVeryExpensive(m) && ids(m).some((id) => id.startsWith(wanted)))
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
