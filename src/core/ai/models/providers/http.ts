import { APICallError } from 'ai'

/** GET a provider's JSON endpoint; failures throw the same error type the AI SDK uses. */
export const getJson = (url: string, headers: Record<string, string>): Promise<unknown> => requestJson(url, { headers })

/** POST JSON to a provider's endpoint, as getJson. */
export const postJson = (
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<unknown> =>
  requestJson(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  })

async function requestJson(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, init)
  if (!response.ok) {
    throw new APICallError({
      message: `${response.status} ${response.statusText}`,
      url,
      requestBodyValues: {},
      statusCode: response.status,
      responseBody: await response.text(),
    })
  }
  return response.json()
}
