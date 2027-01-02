import { describe, expect, it, vi } from 'vitest'
import { Approvals, deniedText, type ApprovalRequest } from './approval'

const request = (toolCallId = 'call-1', toolName = 'fetch'): ApprovalRequest => ({
  chatId: 'chat',
  toolCallId,
  toolName,
  input: { url: 'https://example.com' },
})

function setup(allowed: string[] = []) {
  const inChat = new Set<string>()
  const waiting = vi.fn()
  const settled = vi.fn()
  const approvals = new Approvals({
    allowed: (chatId, tool) =>
      allowed.includes(tool) ? 'everywhere' : inChat.has(`${chatId}:${tool}`) ? 'chat' : false,
    allowInChat: (chatId, tool) => void inChat.add(`${chatId}:${tool}`),
    onWaiting: waiting,
    onSettled: settled,
  })
  return { approvals, waiting, settled, inChat }
}

describe('Approvals (9.1)', () => {
  it('runs a tool allowed everywhere without asking', async () => {
    const { approvals, waiting } = setup(['fetch'])
    const said = vi.fn()
    expect(await approvals.approve(request(), new AbortController().signal, said)).toEqual({
      allow: true,
      by: 'everywhere',
    })
    expect(said).not.toHaveBeenCalled()
    expect(waiting).not.toHaveBeenCalled()
  })

  it('waits for your answer, and Allow in this chat stops it asking again there', async () => {
    const { approvals, waiting, settled } = setup()
    const said = vi.fn()
    const first = approvals.approve(request(), new AbortController().signal, said)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce())
    expect(said).toHaveBeenCalledOnce()
    expect(approvals.waitingIn('chat')).toBe(true)
    expect(await approvals.answer('chat', 'call-1', { allow: 'chat' })).toBe(true)
    expect(await first).toEqual({ allow: true, by: 'asked' })
    expect(settled).toHaveBeenCalledOnce()
    expect(approvals.waitingIn('chat')).toBe(false)
    // The next call in the chat doesn't ask.
    expect(await approvals.approve(request('call-2'), new AbortController().signal)).toEqual({
      allow: true,
      by: 'chat',
    })
    expect(waiting).toHaveBeenCalledOnce()
  })

  it('lets Allow in this chat settle the cards it covers, but not one asked after outside text', async () => {
    const { approvals, waiting } = setup()
    const signal = new AbortController().signal
    const first = approvals.approve(request('w1'), signal)
    const second = approvals.approve(request('w2'), signal)
    const other = approvals.approve(request('w3', 'run_command'), signal)
    const outside = approvals.approve({ ...request('w4'), afterOutside: true }, signal)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledTimes(4))
    await approvals.answer('chat', 'w1', { allow: 'chat' })
    expect(await first).toEqual({ allow: true, by: 'asked' })
    expect(await second).toEqual({ allow: true, by: 'chat' })
    await approvals.answer('chat', 'w3', { deny: true })
    await approvals.answer('chat', 'w4', { deny: true })
    expect(await other).toEqual({ allow: false })
    expect(await outside).toEqual({ allow: false })
  })

  it('denies with your reason, and an answer to a call that isn’t waiting does nothing', async () => {
    const { approvals, waiting } = setup()
    const asked = approvals.approve(request(), new AbortController().signal)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalled())
    await approvals.answer('chat', 'call-1', { deny: true, reason: '  Use the docs.  ' })
    expect(await asked).toEqual({ allow: false, reason: 'Use the docs.' })
    expect(await approvals.answer('chat', 'call-1', { allow: 'once' })).toBe(false)
  })

  it('answers a harness’s question with what you picked, without allowing it in the chat', async () => {
    const { approvals, waiting, inChat } = setup()
    const asked = approvals.approve(request('ask-1', 'AskUserQuestion'), new AbortController().signal)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledOnce())
    expect(await approvals.answer('chat', 'ask-1', { answers: { 'Which?': ['Luxon'] } })).toBe(true)
    expect(await asked).toEqual({ allow: true, by: 'asked', answers: { 'Which?': ['Luxon'] } })
    expect(inChat.size).toBe(0)
  })

  it('always asks a harness’s question and plan, whatever was allowed before they had cards', async () => {
    const { approvals, waiting, inChat } = setup(['ExitPlanMode'])
    inChat.add('chat:AskUserQuestion')
    const plan = approvals.approve(request('plan-1', 'ExitPlanMode'), new AbortController().signal)
    const ask = approvals.approve(request('ask-1', 'AskUserQuestion'), new AbortController().signal)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalledTimes(2))
    expect(await approvals.answer('chat', 'plan-1', { allow: 'chat' })).toBe(true)
    expect(await plan).toEqual({ allow: true, by: 'asked' })
    expect(inChat.has('chat:ExitPlanMode')).toBe(false)
    expect(await approvals.answer('chat', 'ask-1', { deny: true })).toBe(true)
    expect(await ask).toEqual({ allow: false })
  })

  it('stops waiting when the reply is stopped', async () => {
    const { approvals, waiting, settled } = setup()
    const stop = new AbortController()
    const asked = approvals.approve(request(), stop.signal)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalled())
    stop.abort()
    expect(await asked).toEqual({ allow: false })
    expect(settled).toHaveBeenCalledOnce()
    expect(approvals.waitingIn('chat')).toBe(false)
  })

  it('asks again for a tool you allowed once the reply has read outside text (9.19)', async () => {
    const { approvals, waiting } = setup(['fetch'])
    const said = vi.fn()
    const asked = approvals.approve({ ...request(), afterOutside: true }, new AbortController().signal, said)
    await vi.waitFor(() => expect(waiting).toHaveBeenCalled())
    // Told it was allowed, so the card can say why it asks anyway.
    expect(said).toHaveBeenCalledWith(true)
    await approvals.answer('chat', 'call-1', { allow: 'once' })
    expect(await asked).toEqual({ allow: true, by: 'asked' })
  })

  it('keeps two chats’ calls apart, even with the same ID, as a local model’s can be (Review 1)', async () => {
    const { approvals } = setup()
    const signal = new AbortController().signal
    const first = approvals.approve(request('call_0'), signal)
    const second = approvals.approve({ ...request('call_0'), chatId: 'other' }, signal)
    await vi.waitFor(() => expect(approvals.waitingIn('other') && approvals.waitingIn('chat')).toBe(true))
    expect(await approvals.answer('other', 'call_0', { deny: true })).toBe(true)
    expect(await second).toEqual({ allow: false })
    expect(approvals.waitingIn('chat')).toBe(true)
    expect(await approvals.answer('chat', 'call_0', { allow: 'once' })).toBe(true)
    expect(await first).toEqual({ allow: true, by: 'asked' })
  })

  it('says what the model is told', () => {
    expect(deniedText()).toBe('The user said no.')
    expect(deniedText(' ')).toBe('The user said no.')
    expect(deniedText('Not that site.')).toBe('The user said no, and why: Not that site.')
  })
})
