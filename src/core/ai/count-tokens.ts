import type { LanguageModelV4 } from '@ai-sdk/provider'
import { APICallError, generateText, type ToolSet } from 'ai'
import type { ModelContext } from './context/build-context'

/**
 * Counting tokens exactly: Anthropic, OpenAI and Gemini each have a free endpoint that takes a request and
 * says how many input tokens it would be, without running it. The AI SDK has no call for it, so
 * we build the request the SDK would send for a reply, stop it before it leaves, and send its body
 * to the counting endpoint instead. The count then covers exactly what a reply sends: the system
 * prompt, every message, images as the provider sees them. See docs/concepts/tokens-and-cost.md.
 */

/** A provider's counting endpoint, next to the one replies go to. */
export interface TokenCounter {
  /** Its URL, from the URL a reply is sent to. */
  url(replyUrl: string): string
  /** The request fields it takes. It refuses the rest, like `max_tokens` and `stream`. */
  fields: readonly string[]
  /** What it's sent, when it wants those fields wrapped: Gemini takes them as one request inside its own. */
  body?(fields: Record<string, unknown>, replyUrl: string): unknown
  /** The count, from its response. */
  read(response: unknown): number
}

/** Stops the reply's request before it's sent. */
class Captured extends Error {}

/**
 * How many tokens `context` is for the model `build` makes, as the provider counts it. `build` gets
 * a fetch to make the model with, which catches the reply's request. With the chat's `tools`, their
 * definitions count too: a reply sends them (9.4).
 */
export async function countTokens(
  build: (fetch: typeof globalThis.fetch) => LanguageModelV4,
  counter: TokenCounter,
  context: ModelContext & { tools?: ToolSet | undefined },
  fetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<number> {
  const caught: { url?: string; init?: RequestInit } = {}
  const capture: typeof globalThis.fetch = async (url, init) => {
    caught.url = url instanceof Request ? url.url : String(url)
    caught.init = init
    throw new Captured()
  }
  // The SDK may wrap the error on its way out, so what matters is whether the request was caught.
  await generateText({
    model: build(capture),
    instructions: context.instructions,
    messages: context.messages,
    ...(context.tools ? { tools: context.tools } : {}),
    maxRetries: 0,
  }).catch((error: unknown) => {
    if (!caught.url) throw error
  })
  const { url, init } = caught
  if (!url) throw new Error('The model sent no request to count.')

  const body = JSON.parse(String(init?.body)) as Record<string, unknown>
  const counted = Object.fromEntries(counter.fields.filter((f) => f in body).map((f) => [f, body[f]]))
  const countUrl = counter.url(url)
  const sent = counter.body ? counter.body(counted, url) : counted
  const response = await fetch(countUrl, { method: 'POST', headers: init?.headers, body: JSON.stringify(sent) })
  if (!response.ok) {
    throw new APICallError({
      message: `${response.status} ${response.statusText}`,
      url: countUrl,
      requestBodyValues: counted,
      statusCode: response.status,
      responseBody: await response.text(),
    })
  }
  return counter.read(await response.json())
}
