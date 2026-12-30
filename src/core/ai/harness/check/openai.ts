import { streamEvents, type Reply, type Sent } from './fake-servers'

/**
 * OpenAI's Responses API as Codex calls it, faked for the harness check (12.6): a streamed reply of
 * text, or a shell command. Codex turns these into the `item/…` notifications pockagent reads
 * (codex/model.ts).
 */

/** A request for a reply. */
export const isResponses = (sent: Sent): boolean =>
  sent.method === 'POST' && new URL(sent.path, 'http://check').pathname.endsWith('/responses')

const usage = {
  input_tokens: 20,
  input_tokens_details: { cached_tokens: 0 },
  output_tokens: 7,
  output_tokens_details: { reasoning_tokens: 0 },
  total_tokens: 27,
}

const respond =
  (items: unknown[], deltas: [string, unknown][] = []): Reply =>
  (_sent, res) =>
    streamEvents(res, [
      ['response.created', { type: 'response.created', response: { id: 'resp_check' } }],
      ...deltas,
      ...items.map((item): [string, unknown] => [
        'response.output_item.done',
        { type: 'response.output_item.done', item },
      ]),
      ['response.completed', { type: 'response.completed', response: { id: 'resp_check', usage } }],
    ])

/** A reply that says `text`, a few characters at a time. */
export const openaiText = (text: string): Reply =>
  respond(
    [{ type: 'message', role: 'assistant', id: 'msg_check', content: [{ type: 'output_text', text }] }],
    [
      [
        'response.output_item.added',
        {
          type: 'response.output_item.added',
          item: { type: 'message', role: 'assistant', id: 'msg_check', content: [] },
        },
      ],
      ...(text.match(/.{1,6}/gs) ?? []).map((delta): [string, unknown] => [
        'response.output_text.delta',
        { type: 'response.output_text.delta', item_id: 'msg_check', delta },
      ]),
    ],
  )

/** A reply that runs `command` with Codex's shell tool, whatever it's called this version. */
export const openaiShell =
  (callId: string, command: string): Reply =>
  (sent, res) => {
    const tools = ((sent.body as { tools?: { name?: string; type?: string }[] }).tools ?? []).map(
      (t) => t.name ?? t.type,
    )
    const name = ['shell_command', 'exec_command', 'shell'].find((n) => tools.includes(n)) ?? 'shell_command'
    const args =
      name === 'shell'
        ? { command: ['bash', '-lc', command] }
        : name === 'exec_command'
          ? { cmd: command }
          : { command }
    respond([{ type: 'function_call', id: 'fc_check', call_id: callId, name, arguments: JSON.stringify(args) }])(
      sent,
      res,
    )
  }

/** A reply that calls `name` in `namespace` (an MCP server's tools, as Codex names them) with `args`. */
export const openaiCall = (callId: string, namespace: string, name: string, args: object): Reply =>
  respond([
    { type: 'function_call', id: 'fc_check', call_id: callId, namespace, name, arguments: JSON.stringify(args) },
  ])
