import type { ServerResponse } from 'node:http'
import { streamEvents, type Reply, type Sent } from './fake-servers'

/**
 * Anthropic's Messages API as Claude Code calls it, faked for the harness check (12.6): a streamed
 * reply of text, or a tool call. The events are the ones the API documents; Claude Code passes them
 * on as `stream_event` messages, which pockagent reads (claude-code/model.ts).
 */

/** A request for a reply, not a token count or anything else. */
export const isMessages = (sent: Sent): boolean =>
  sent.method === 'POST' && new URL(sent.path, 'http://check').pathname === '/v1/messages'

const usage = { input_tokens: 20, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

function message(res: ServerResponse, model: string, blocks: [string, unknown][][], stop: string): void {
  streamEvents(res, [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_check',
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage,
        },
      },
    ],
    ...blocks.flat(),
    [
      'message_delta',
      { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } },
    ],
    ['message_stop', { type: 'message_stop' }],
  ])
}

const modelOf = (sent: Sent): string => (sent.body as { model?: string } | undefined)?.model ?? 'claude-check'

/** A reply that thinks `thinking` first, when given, then says `text` a few characters at a time. */
export const anthropicText =
  (text: string, thinking?: string): Reply =>
  (sent, res) => {
    const pieces = text.match(/.{1,6}/gs) ?? []
    const at = thinking ? 1 : 0
    message(
      res,
      modelOf(sent),
      [
        thinking
          ? [
              [
                'content_block_start',
                { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
              ],
              [
                'content_block_delta',
                { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } },
              ],
              [
                'content_block_delta',
                { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'check' } },
              ],
              ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            ]
          : [],
        [
          [
            'content_block_start',
            { type: 'content_block_start', index: at, content_block: { type: 'text', text: '' } },
          ],
          ...pieces.map((piece): [string, unknown] => [
            'content_block_delta',
            { type: 'content_block_delta', index: at, delta: { type: 'text_delta', text: piece } },
          ]),
          ['content_block_stop', { type: 'content_block_stop', index: at }],
        ],
      ],
      'end_turn',
    )
  }

/** A reply that calls `name` with `input`. */
export const anthropicToolCall =
  (id: string, name: string, input: unknown): Reply =>
  (sent, res) =>
    message(
      res,
      modelOf(sent),
      [
        [
          [
            'content_block_start',
            { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
            },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ],
      ],
      'tool_use',
    )
