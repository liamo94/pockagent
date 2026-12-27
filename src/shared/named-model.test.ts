import { describe, expect, it } from 'vitest'
import type { ModelInfo, ModelRef } from './types'
import { pickNamedModel, type NamedProvider } from './named-model'

const model = (providerId: string, modelId: string, name: string, extra: Partial<ModelInfo> = {}): ModelInfo => ({
  providerId,
  modelId,
  name,
  ...extra,
})
const providers: NamedProvider[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    models: [
      model('claude-code', 'opus', 'Opus 5.5', { billing: 'plan' }),
      model('claude-code', 'sonnet', 'Sonnet 5.5', { billing: 'plan' }),
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    models: [model('codex', 'gpt-5.5', 'GPT-5.5', { billing: 'plan' }), model('codex', 'gpt-5.5-mini', 'GPT-5.5 mini')],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    models: [model('anthropic', 'claude-sonnet-5-5', 'Sonnet 5.5'), model('anthropic', 'claude-opus-5-5', 'Opus 5.5')],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    models: [
      model('openai', 'gpt-5.5', 'GPT-5.5'),
      model('openai', 'gpt-5.5-pro', 'GPT-5.5 Pro', { price: { input: 30, output: 180 } }),
    ],
  },
  { id: 'gemini', name: 'Gemini', models: [model('gemini', 'gemini-3-pro', 'Gemini 3 Pro')] },
]
const onClaudeCode = {
  current: { providerId: 'claude-code', modelId: 'opus' },
  recent: [] as ModelRef[],
  defaultModel: null,
}
const pick = (name: string, options = onClaudeCode) => pickNamedModel(name, providers, options)

describe('pickNamedModel', () => {
  it('takes a provider alone as the model switching to it would pick', () => {
    expect(pick('Codex')).toMatchObject({ model: { providerId: 'codex', modelId: 'gpt-5.5' } })
    const recent = [{ providerId: 'codex', modelId: 'gpt-5.5-mini' }]
    expect(pick('codex', { ...onClaudeCode, recent })).toMatchObject({ model: recent[0] })
  })

  it('finds a model by its name or the start of it, in any case and spacing', () => {
    expect(pick('gemini 3 pro')).toMatchObject({ model: { providerId: 'gemini', modelId: 'gemini-3-pro' } })
    expect(pick('Sonnet')).toMatchObject({ model: { providerId: 'claude-code', modelId: 'sonnet' } })
  })

  it('prefers the chat’s own provider, then the plan, when two have the name', () => {
    expect(pick('GPT-5.5')).toMatchObject({ model: { providerId: 'codex', modelId: 'gpt-5.5' } })
    const onKey = { ...onClaudeCode, current: { providerId: 'anthropic', modelId: 'claude-opus-5-5' } }
    expect(pick('sonnet', onKey)).toMatchObject({ model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' } })
  })

  it('takes a provider and a model together', () => {
    expect(pick('Sonnet on Anthropic')).toMatchObject({
      model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
    })
    expect(pick('GPT-5.5 through OpenAI')).toMatchObject({ model: { providerId: 'openai', modelId: 'gpt-5.5' } })
  })

  it('picks a Very expensive model only by its whole name', () => {
    const onOpenAI = { ...onClaudeCode, current: { providerId: 'openai', modelId: 'gpt-5.5' } }
    expect(pick('gpt-5.5-p', onOpenAI)).toMatchObject({ error: expect.any(String) })
    expect(pick('GPT-5.5 Pro', onOpenAI)).toMatchObject({ model: { providerId: 'openai', modelId: 'gpt-5.5-pro' } })
  })

  it('leaves out the words around a name, and keeps a name’s own ending', () => {
    expect(pick('the Codex model')).toMatchObject({ model: { providerId: 'codex', modelId: 'gpt-5.5' } })
    expect(pick('Codex mini')).toMatchObject({ model: { providerId: 'codex', modelId: 'gpt-5.5-mini' } })
    expect(pick('mini')).toMatchObject({ model: { providerId: 'codex', modelId: 'gpt-5.5-mini' } })
  })

  it('finds a model by a word in its name: “with astra” is Codex’s GPT-6.3-Astra', () => {
    const astra = model('codex', 'gpt-6.3-astra', 'GPT-6.3-Astra', { billing: 'plan' })
    const withAstra = providers.map((p) => (p.id === 'codex' ? { ...p, models: [...p.models, astra] } : p))
    expect(pickNamedModel('astra', withAstra, onClaudeCode)).toMatchObject({
      model: { providerId: 'codex', modelId: 'gpt-6.3-astra' },
    })
    expect(pickNamedModel('Astra', withAstra, onClaudeCode)).toMatchObject({ model: { modelId: 'gpt-6.3-astra' } })
  })

  it('takes the start of a provider’s name as that provider', () => {
    const onKey = { ...onClaudeCode, current: { providerId: 'openai', modelId: 'gpt-5.5' } }
    expect(pick('Claude', onKey)).toMatchObject({ model: { providerId: 'claude-code' } })
  })

  it('takes “Claude Opus” as Claude Code’s Opus, unless the chat is on a key', () => {
    const onCodex = { ...onClaudeCode, current: { providerId: 'codex', modelId: 'gpt-5.5' } }
    expect(pick('Claude Opus', onCodex)).toMatchObject({ model: { providerId: 'claude-code', modelId: 'opus' } })
    expect(pick('claude sonnet')).toMatchObject({ model: { providerId: 'claude-code', modelId: 'sonnet' } })
    const onKey = { ...onClaudeCode, current: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' } }
    expect(pick('Claude Opus', onKey)).toMatchObject({ model: { providerId: 'anthropic', modelId: 'claude-opus-5-5' } })
    // Without Claude Code, it's the key's.
    const keyOnly = providers.filter((p) => p.id !== 'claude-code')
    expect(pickNamedModel('Claude Opus', keyOnly, onCodex)).toMatchObject({ model: { providerId: 'anthropic' } })
    // With only the plans, it still finds one.
    const plans = providers.filter((p) => p.id === 'claude-code' || p.id === 'codex')
    expect(pickNamedModel('Claude Sonnet', plans, onCodex)).toMatchObject({ model: { providerId: 'claude-code' } })
  })

  it('names nothing with one or two letters, and asks which for a name inside two providers’', () => {
    expect(pick('o')).toMatchObject({ error: expect.any(String) })
    expect(pick('op')).toMatchObject({ error: expect.any(String) })
    expect(pick('a')).toMatchObject({ error: expect.any(String) })
    expect(pick('code')).toEqual({ error: '“code” could be Codex or Claude Code. Name the one you mean.' })
    expect(pick('opu')).toMatchObject({ model: { providerId: 'claude-code', modelId: 'opus' } })
  })

  it('gives the model’s own name, for the reply to say', () => {
    expect(pick('Codex')).toMatchObject({ name: 'GPT-5.5' })
    expect(pick('mini')).toMatchObject({ name: 'GPT-5.5 mini' })
  })

  it('says what is connected when nothing matches', () => {
    expect(pick('Llama')).toEqual({
      error: expect.stringMatching(
        /^No connected model is called “Llama”\. Connected: Claude Code: Opus 5\.5, Sonnet 5\.5; Codex:/,
      ),
    })
  })
})
