import { describe, expect, it } from 'vitest'
import { CACHE_DIAGNOSIS_BETA, CacheDiagnoser, diagnosisOf } from './cache-diagnosis'

const URL_ = 'https://api.anthropic.com/v1/messages'

/** A fetch that answers each request with the next response, and keeps what it was sent. */
function fakeFetch(...responses: (() => Response)[]) {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = []
  const fetch: typeof globalThis.fetch = async (input, init) => {
    sent.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return responses[sent.length - 1]!()
  }
  return { fetch, sent }
}

const json = (body: unknown) => () =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

const stream = (message: unknown) => () =>
  new Response(
    [
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message })}\n\n`,
      `event: message_stop\ndata: {"type":"message_stop"}\n\n`,
    ].join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  )

const call = (fetch: typeof globalThis.fetch, headers: Record<string, string> = {}) =>
  fetch(URL_, { method: 'POST', headers, body: JSON.stringify({ model: 'claude-haiku-5-5', messages: [] }) })

describe('CacheDiagnoser', () => {
  it('opts each request in with the previous reply’s id and the beta header', async () => {
    const { fetch, sent } = fakeFetch(
      json({ id: 'msg_2', diagnostics: null }),
      json({ id: 'msg_3', diagnostics: null }),
    )
    const diagnoser = new CacheDiagnoser('msg_1', fetch)
    const first = diagnoser.next()
    await call(diagnoser.fetch, { 'anthropic-beta': 'other-beta' })
    expect(sent[0]!.body.diagnostics).toEqual({ previous_message_id: 'msg_1' })
    expect(sent[0]!.headers.get('anthropic-beta')).toBe(`other-beta,${CACHE_DIAGNOSIS_BETA}`)
    expect(await first).toEqual({ messageId: 'msg_2', diagnosis: { previousId: 'msg_1', state: 'matched' } })
    // The next call in the same reply (a step of the agent loop) is compared with this one.
    const second = diagnoser.next()
    await call(diagnoser.fetch)
    expect(sent[1]!.body.diagnostics).toEqual({ previous_message_id: 'msg_2' })
    expect((await second).messageId).toBe('msg_3')
  })

  it('reads the diagnosis from a stream’s message_start, and leaves the stream whole', async () => {
    const message = {
      id: 'msg_2',
      diagnostics: { cache_miss_reason: { type: 'system_changed', cache_missed_input_tokens: 41850 } },
    }
    const { fetch } = fakeFetch(stream(message))
    const diagnoser = new CacheDiagnoser('msg_1', fetch)
    const result = diagnoser.next()
    const response = await call(diagnoser.fetch)
    expect(await result).toEqual({
      messageId: 'msg_2',
      diagnosis: { previousId: 'msg_1', state: 'changed', reason: 'system_changed', missedTokens: 41850 },
    })
    expect(await response.text()).toContain('message_stop')
  })

  it('passes other requests through untouched', async () => {
    const { fetch, sent } = fakeFetch(json({ input_tokens: 10 }))
    const diagnoser = new CacheDiagnoser(null, fetch)
    await diagnoser.fetch(`${URL_}/count_tokens`, { method: 'POST', body: JSON.stringify({ messages: [] }) })
    expect(sent[0]!.body).toEqual({ messages: [] })
  })

  it('leaves a call the recorder isn’t keeping alone, as when recording is turned off partway', async () => {
    const { fetch, sent } = fakeFetch(json({ id: 'msg_2' }))
    const diagnoser = new CacheDiagnoser('msg_1', fetch)
    await call(diagnoser.fetch)
    expect(sent[0]!.body.diagnostics).toBeUndefined()
    expect(sent[0]!.headers.get('anthropic-beta')).toBeNull()
  })

  it('says it failed when the request did', async () => {
    const { fetch } = fakeFetch(() => new Response('{"error":{}}', { status: 400 }))
    const diagnoser = new CacheDiagnoser(null, fetch)
    const result = diagnoser.next()
    await call(diagnoser.fetch)
    expect((await result).diagnosis.state).toBe('failed')
  })
})

describe('diagnosisOf', () => {
  it('reads each of Anthropic’s answers', () => {
    expect(diagnosisOf(null, null)).toEqual({ previousId: null, state: 'first' })
    expect(diagnosisOf(null, 'msg_1').state).toBe('matched')
    expect(diagnosisOf({ cache_miss_reason: null }, 'msg_1').state).toBe('pending')
    expect(diagnosisOf({ cache_miss_reason: { type: 'previous_message_not_found' } }, 'msg_1')).toEqual({
      previousId: 'msg_1',
      state: 'changed',
      reason: 'previous_message_not_found',
    })
  })
})
