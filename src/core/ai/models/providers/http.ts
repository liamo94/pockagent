import { APICallError } from 'ai'

/** GET a provider's JSON endpoint; failures throw the same error type the AI SDK uses. */
export async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers })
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
