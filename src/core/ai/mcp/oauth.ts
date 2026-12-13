import { createHash, randomBytes } from 'node:crypto'
import type { HttpAuth } from './http'
import { listenForCallback, type Loopback } from './loopback'

/**
 * Signing in to an MCP server on the web (9.7), as the protocol's authorization spec has it:
 * OAuth 2.1 with PKCE, the app registering itself, and the browser for the sign-in page.
 *
 *   1. The server answers 401 with `WWW-Authenticate: Bearer resource_metadata="…"`. That
 *      document (RFC 9728) names the authorization server that signs people in for it.
 *   2. The authorization server's metadata (RFC 8414) says where to send you, where to trade a code
 *      for a token, and where an app can register.
 *   3. pockagent registers itself there (RFC 7591), with its one-time redirect on 127.0.0.1.
 *   4. Your browser opens the sign-in page with a PKCE challenge: a hash of a secret only
 *      pockagent has, so a code someone else catches is no use to them.
 *   5. You sign in; the browser comes back to 127.0.0.1 with a code; pockagent trades it, with the
 *      secret, for an access token (sent with every request) and a refresh token (for a new one
 *      when it runs out), each tied to this server (`resource`, RFC 8707).
 *
 * See docs/concepts/mcp.md.
 */

/** What's kept for a server's sign-in, in the Keychain. */
export interface OAuthState {
  authorizationEndpoint: string
  tokenEndpoint: string
  registrationEndpoint?: string
  /** The server the tokens are for. */
  resource: string
  /**
   * The MCP server's address when you signed in. A server read from Claude Code or a plugin keeps
   * its ID when its address changes, so a sign-in for another address is set aside, not sent there.
   */
  serverUrl?: string
  scope?: string
  client?: { clientId: string; clientSecret?: string; redirectUri: string; authMethod?: string }
  tokens?: { accessToken: string; refreshToken?: string; expiresAt?: number }
}

export interface OAuthDeps {
  /** The MCP server's address. */
  serverUrl: string
  serverName: string
  /** The sign-in, kept in the Keychain. */
  load: () => Promise<OAuthState | null>
  save: (state: OAuthState | null) => Promise<void>
  /** Opens your browser at the sign-in page. */
  openBrowser: (url: string) => void
  fetch?: typeof globalThis.fetch
  listen?: (port: number, serverName: string, state: string) => Promise<Loopback>
  now?: () => number
}

/** How long to wait for you to finish signing in, in the browser. */
const SIGN_IN_TIMEOUT_MS = 5 * 60_000
/** A token this close to running out is renewed before it's used. */
const EARLY_MS = 60_000

export class OAuth implements HttpAuth {
  private state: OAuthState | null = null
  private loaded = false
  /** The last challenge the server sent, which says where its metadata is. */
  private challenge: string | null = null
  private renewing: Promise<string | null> | null = null

  constructor(private readonly deps: OAuthDeps) {}

  private get fetch(): typeof globalThis.fetch {
    return this.deps.fetch ?? globalThis.fetch
  }
  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  private async current(): Promise<OAuthState | null> {
    if (!this.loaded) {
      const saved = await this.deps.load()
      this.state = saved && (!saved.serverUrl || saved.serverUrl === this.deps.serverUrl) ? saved : null
      this.loaded = true
    }
    return this.state
  }

  private async store(state: OAuthState | null): Promise<void> {
    this.state = state && { ...state, serverUrl: this.deps.serverUrl }
    this.loaded = true
    await this.deps.save(this.state)
  }

  /** Whether there's a sign-in to use, as far as it's been read. */
  signedIn(): boolean {
    return !!this.state?.tokens
  }

  async token(): Promise<string | null> {
    const state = await this.current()
    const tokens = state?.tokens
    if (!tokens) return null
    if (tokens.expiresAt && tokens.expiresAt - EARLY_MS < this.now()) return this.renew(this.challenge)
    return tokens.accessToken
  }

  /** A new access token from the refresh token, or null when you need to sign in again. */
  renew(challenge: string | null): Promise<string | null> {
    if (challenge) this.challenge = challenge
    this.renewing ??= this.refresh().finally(() => (this.renewing = null))
    return this.renewing
  }

  private async refresh(): Promise<string | null> {
    const state = await this.current()
    if (!state?.tokens?.refreshToken || !state.client) {
      if (state?.tokens) await this.store({ ...state, tokens: undefined })
      return null
    }
    try {
      const tokens = await this.tokenRequest(state, {
        grant_type: 'refresh_token',
        refresh_token: state.tokens.refreshToken,
      })
      await this.store({
        ...state,
        tokens: { ...tokens, refreshToken: tokens.refreshToken ?? state.tokens.refreshToken },
      })
      return tokens.accessToken
    } catch (error) {
      // No answer (offline, its service down) keeps the tokens for next time, and says why.
      if (!(error instanceof SignInRefused)) throw error
      // The refresh token ran out or was taken back: sign in again.
      await this.store({ ...state, tokens: undefined })
      return null
    }
  }

  /** Steps 1 to 5: finds where to sign in, opens your browser, and keeps the tokens. */
  async signIn(signal?: AbortSignal): Promise<void> {
    const before = await this.current()
    const found = await this.discover()
    const state: OAuthState = {
      ...found,
      // A registration from before still works if it's with the same authorization server.
      ...(before?.client && before.tokenEndpoint === found.tokenEndpoint && { client: before.client }),
    }
    const port = state.client ? Number(new URL(state.client.redirectUri).port) : 0
    const nonce = base64url(randomBytes(16))
    const loopback = await (this.deps.listen ?? listenForCallback)(port, this.deps.serverName, nonce)
    try {
      if (!state.client || state.client.redirectUri !== loopback.redirectUri) {
        state.client = await this.register(state, loopback.redirectUri)
      }
      const verifier = base64url(randomBytes(32))
      const url = new URL(state.authorizationEndpoint)
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('client_id', state.client.clientId)
      url.searchParams.set('redirect_uri', loopback.redirectUri)
      url.searchParams.set('code_challenge', base64url(createHash('sha256').update(verifier).digest()))
      url.searchParams.set('code_challenge_method', 'S256')
      url.searchParams.set('state', nonce)
      url.searchParams.set('resource', state.resource)
      if (state.scope) url.searchParams.set('scope', state.scope)
      this.deps.openBrowser(url.href)

      const waits: Promise<{ code: string; state: string }>[] = [
        loopback.result,
        timeout(SIGN_IN_TIMEOUT_MS, 'The sign-in took too long: try again.'),
      ]
      if (signal) waits.push(aborted(signal))
      const back = await Promise.race(waits)
      if (back.state !== nonce) throw new Error('The sign-in came back with the wrong state, so it wasn’t used.')
      const tokens = await this.tokenRequest(state, {
        grant_type: 'authorization_code',
        code: back.code,
        redirect_uri: loopback.redirectUri,
        code_verifier: verifier,
      })
      await this.store({ ...state, tokens })
    } finally {
      loopback.close()
    }
  }

  async signOut(): Promise<void> {
    const state = await this.current()
    // The registration stays, so signing in again doesn't register again.
    await this.store(state?.client ? { ...state, tokens: undefined } : null)
  }

  /** Steps 1 and 2: where to sign in for this server. */
  private async discover(): Promise<Omit<OAuthState, 'client' | 'tokens'>> {
    const server = new URL(this.deps.serverUrl)
    const resource = canonical(server)
    // The challenge may say where the server's metadata is; else the well-known places.
    const named = /resource_metadata="([^"]+)"/.exec(this.challenge ?? '')?.[1]
    const path = server.pathname === '/' ? '' : server.pathname
    const metadata = await this.firstJson<{
      authorization_servers?: string[]
      resource?: string
      scopes_supported?: string[]
    }>(
      named
        ? [named]
        : [
            `${server.origin}/.well-known/oauth-protected-resource${path}`,
            `${server.origin}/.well-known/oauth-protected-resource`,
          ],
    )
    const scope =
      /scope="([^"]+)"/.exec(this.challenge ?? '')?.[1] ?? metadata?.scopes_supported?.join(' ') ?? undefined
    // A server without that document (an older spec) is its own authorization server.
    const issuer = new URL(metadata?.authorization_servers?.[0] ?? server.origin)
    const issuerPath = issuer.pathname === '/' ? '' : issuer.pathname.replace(/\/$/, '')
    const as = await this.firstJson<{
      authorization_endpoint?: string
      token_endpoint?: string
      registration_endpoint?: string
      code_challenge_methods_supported?: string[]
    }>([
      `${issuer.origin}/.well-known/oauth-authorization-server${issuerPath}`,
      `${issuer.origin}/.well-known/openid-configuration${issuerPath}`,
      ...(issuerPath ? [`${issuer.origin}${issuerPath}/.well-known/openid-configuration`] : []),
    ])
    if (as?.code_challenge_methods_supported && !as.code_challenge_methods_supported.includes('S256')) {
      throw new Error('Its sign-in doesn’t support PKCE, which pockagent needs to sign in safely.')
    }
    return {
      authorizationEndpoint: as?.authorization_endpoint ?? `${issuer.origin}/authorize`,
      tokenEndpoint: as?.token_endpoint ?? `${issuer.origin}/token`,
      ...(as
        ? as.registration_endpoint
          ? { registrationEndpoint: as.registration_endpoint }
          : {}
        : { registrationEndpoint: `${issuer.origin}/register` }),
      resource: metadata?.resource ?? resource,
      ...(scope && { scope }),
    }
  }

  /** Step 3: registers pockagent with the authorization server, for this redirect. */
  private async register(state: OAuthState, redirectUri: string): Promise<NonNullable<OAuthState['client']>> {
    if (!state.registrationEndpoint) {
      throw new Error('Its sign-in doesn’t let apps register themselves, so pockagent can’t sign in to it yet.')
    }
    const response = await this.fetch(state.registrationEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'pockagent',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    })
    if (!response.ok) throw new Error(`Registering with its sign-in failed (${response.status}).`)
    const body = (await response.json()) as {
      client_id: string
      client_secret?: string
      token_endpoint_auth_method?: string
    }
    return {
      clientId: body.client_id,
      redirectUri,
      ...(body.client_secret && { clientSecret: body.client_secret }),
      ...(body.token_endpoint_auth_method && { authMethod: body.token_endpoint_auth_method }),
    }
  }

  /** Trades a code, or a refresh token, for tokens. */
  private async tokenRequest(
    state: OAuthState,
    grant: Record<string, string>,
  ): Promise<NonNullable<OAuthState['tokens']>> {
    const client = state.client!
    const form = new URLSearchParams({ ...grant, client_id: client.clientId, resource: state.resource })
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    }
    if (client.clientSecret && client.authMethod === 'client_secret_basic') {
      headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`).toString('base64')}`
    } else if (client.clientSecret) form.set('client_secret', client.clientSecret)
    const response = await this.fetch(state.tokenEndpoint, { method: 'POST', headers, body: form })
    // Its service failing isn't a no: only an answer that refuses the grant is.
    if (response.status >= 500) throw new Error(`Its sign-in service didn’t answer (${response.status}).`)
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
      error?: string
      error_description?: string
    }
    if (!response.ok || !body.access_token) {
      throw new SignInRefused(`Its sign-in refused: ${body.error_description ?? body.error ?? response.status}.`)
    }
    return {
      accessToken: body.access_token,
      ...(body.refresh_token && { refreshToken: body.refresh_token }),
      ...(body.expires_in && { expiresAt: this.now() + body.expires_in * 1000 }),
    }
  }

  /** The first of `urls` that answers with JSON, or null. */
  private async firstJson<T>(urls: string[]): Promise<T | null> {
    for (const url of urls) {
      try {
        const response = await this.fetch(url, { headers: { accept: 'application/json' } })
        if (response.ok) return (await response.json()) as T
      } catch {
        // Not there; try the next.
      }
    }
    return null
  }
}

/** The sign-in service said no to a code or a refresh token: signing in again is the fix. */
class SignInRefused extends Error {}

/** The server's address as a sign-in names it: no fragment, no trailing slash on a bare host. */
export const canonical = (url: URL): string => {
  const copy = new URL(url.href)
  copy.hash = ''
  return copy.pathname === '/' && !copy.search ? copy.origin : copy.href
}

const base64url = (bytes: Buffer): string => bytes.toString('base64url')

const timeout = <T>(ms: number, why: string): Promise<T> =>
  new Promise((_, reject) => setTimeout(() => reject(new Error(why)), ms).unref())

const aborted = <T>(signal: AbortSignal): Promise<T> =>
  new Promise((_, reject) => {
    if (signal.aborted) reject(new Error('Stopped.'))
    signal.addEventListener('abort', () => reject(new Error('Stopped.')), { once: true })
  })
