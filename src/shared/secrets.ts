/**
 * Finding keys, tokens, passwords and private keys in text you're about to send, and masking them
 * (7.1). Pasting a `.env`, a config or a log is the easiest way to send a key to a provider by
 * mistake. Only formats that are clearly a secret count, plus `NAME=value` where the name says
 * it's one, so pasted code doesn't stop every send. No guessing from how random a string looks:
 * hashes, IDs and commit SHAs look random too.
 */

/** A secret in a text: what kind it is ("OpenAI key") and where it is. */
export interface Secret {
  label: string
  start: number
  end: number
}

interface Format {
  label: string
  /** Matches the secret, or with a `secret` group, the part of the match that's secret. */
  pattern: RegExp
}

// Not inside a longer word, so `ask-…` isn't an `sk-` key.
const B = '(?<![A-Za-z0-9_])'
const E = '(?![A-Za-z0-9_])'

/** Known formats, most specific first: where two overlap, the one earlier here wins. */
const FORMATS: Format[] = [
  {
    label: 'private key',
    // To its END line, or to the end of the text when it's been cut off.
    pattern: /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY( BLOCK)?-----[\s\S]*?(?:-----END \1PRIVATE KEY\2-----|$)/g,
  },
  { label: 'Anthropic key', pattern: new RegExp(`${B}sk-ant-[A-Za-z0-9_-]{20,}`, 'g') },
  { label: 'OpenRouter key', pattern: new RegExp(`${B}sk-or-v1-[A-Fa-f0-9]{32,}`, 'g') },
  { label: 'OpenAI key', pattern: new RegExp(`${B}sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}`, 'g') },
  // Older OpenAI keys, and other providers that copied the `sk-` prefix (DeepSeek, Moonshot…).
  { label: 'API key', pattern: new RegExp(`${B}sk-[A-Za-z0-9]{32,}${E}`, 'g') },
  { label: 'Stripe key', pattern: new RegExp(`${B}(?:(?:sk|rk)_(?:live|test)|whsec)_[A-Za-z0-9]{16,}`, 'g') },
  { label: 'GitHub token', pattern: new RegExp(`${B}(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\\w{40,})`, 'g') },
  { label: 'GitLab token', pattern: new RegExp(`${B}glpat-[A-Za-z0-9_-]{20,}`, 'g') },
  { label: 'AWS access key', pattern: new RegExp(`${B}(?:AKIA|ASIA)[A-Z0-9]{16}${E}`, 'g') },
  { label: 'Google API key', pattern: new RegExp(`${B}AIza[A-Za-z0-9_-]{35}${E}`, 'g') },
  { label: 'Slack token', pattern: new RegExp(`${B}xox[abposr]-[A-Za-z0-9-]{10,}`, 'g') },
  { label: 'Slack webhook', pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g },
  { label: 'Hugging Face token', pattern: new RegExp(`${B}hf_[A-Za-z0-9]{30,}`, 'g') },
  { label: 'npm token', pattern: new RegExp(`${B}npm_[A-Za-z0-9]{36}${E}`, 'g') },
  { label: 'Groq key', pattern: new RegExp(`${B}gsk_[A-Za-z0-9]{40,}`, 'g') },
  { label: 'SpaceXSI key', pattern: new RegExp(`${B}xai-[A-Za-z0-9]{40,}`, 'g') },
  { label: 'SendGrid key', pattern: new RegExp(`${B}SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}`, 'g') },
  { label: 'JWT', pattern: new RegExp(`${B}eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}`, 'g') },
  // The token after "Bearer", as in an Authorization header copied from a request.
  { label: 'token', pattern: /\bBearer\s+(?<secret>[A-Za-z0-9._~+/-]{20,}=*)/g },
  // A Basic Authorization header is a name and password, only base64'd.
  { label: 'password', pattern: /\bAuthorization:\s*Basic\s+(?<secret>[A-Za-z0-9+/]{8,}={0,2})/gi },
  // The password in a link like postgres://user:password@host, or redis://:password@host.
  { label: 'password', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:(?<secret>[^\s:/@]+)@/gi },
]

/**
 * `name = value`, `name: value` or `"name": "value"` where the name ends in a word that means a
 * secret: `OPENAI_API_KEY=…`, `password: …`, `"clientSecret": "…"`. Only the value is masked.
 */
const ASSIGNMENT =
  /(?<![\w])(["']?)([A-Za-z_][\w.-]*)\1[ \t]*(?::=|=|:)[ \t]*(?:(["'`])([^"'`\n]*)\3|([^\s"'`,;(){}[\]<>]+))/dg
const SECRET_NAME =
  /(?:secret|token|passw(?:or)?d|passphrase|pwd|(?:api|access|private|secret|encryption|master|signing|auth|client|session|license)[_-]?key|secret[_-]?key[_-]?base)$/i
/** Values that stand in for a secret rather than being one: `your-key-here`, `<token>`, `${TOKEN}`. */
const PLACEHOLDER =
  /^(?:x{3,}.*|\*+|\.{3,}|-+|_+|<.*|\$.*|%.*|\{\{.*|your[_-].*|.*[_-]here|changeme|change[_-]me|example|placeholder|redacted|dummy|fake|sample|test|todo|none|null|nil|undefined|true|false|string|number|required|optional|secret|password|token)$/i
/** `config.apiKey`, `process.env.TOKEN`: a name in code, not a value. */
const DOTTED_NAME = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/

function assignments(text: string): Secret[] {
  const found: Secret[] = []
  ASSIGNMENT.lastIndex = 0
  for (let match = ASSIGNMENT.exec(text); match; match = ASSIGNMENT.exec(text)) {
    const secret = assignment(text, match)
    if (secret) found.push(secret)
    // Look in the value too: `url: https://…?api_key=…` holds one, and `jdbc:mysql://…&password=…`.
    else ASSIGNMENT.lastIndex = match.indices![2]![1]
  }
  return found
}

function assignment(text: string, match: RegExpExecArray): Secret | null {
  const [, , name = '', , quoted] = match
  let bare = match[5]
  // In a link's query, `?token=…&next=…`, the value ends at the next `&`.
  if (bare !== undefined && /[?&]/.test(text[match.index - 1] ?? '')) bare = bare.split('&')[0]!
  const value = quoted ?? bare ?? ''
  if (!SECRET_NAME.test(name) || value.length < 6 || PLACEHOLDER.test(value)) return null
  // `config.apiKey`, and `process.env.API_KEY!` in TypeScript.
  if (DOTTED_NAME.test(value.replace(/!$/, ''))) return null
  // A count, as in `max_token: 128000`. A password can still be digits.
  if (/token$/i.test(name) && /^\d+$/.test(value)) return null
  const [start] = match.indices![quoted === undefined ? 5 : 4]!
  const end = start + value.length
  if (quoted !== undefined) {
    // A template filled in by code: `token = \`Bearer ${accessToken}\``.
    if (/\$\{|\{\{/.test(quoted)) return null
  } else {
    // `password = hashPassword(…)` calls something.
    if (text[end] === '(') return null
    // In code, an unquoted word is a variable: `password = userPassword`. An env file's names
    // are in capitals, and its values aren't quoted, so there any value counts.
    const envStyle = /^[A-Z0-9_.-]+$/.test(name)
    if (!envStyle && /^[A-Za-z_$]+$/.test(value)) return null
  }
  return { label: assignmentLabel(name), start, end }
}

function assignmentLabel(name: string): string {
  if (/aws_secret_access_key$/i.test(name)) return 'AWS secret key'
  if (/(?:passw(?:or)?d|pwd)$/i.test(name)) return 'password'
  if (/api[_-]?key$/i.test(name)) return 'API key'
  if (/token$/i.test(name)) return 'token'
  if (/private[_-]?key$/i.test(name)) return 'private key'
  if (/passphrase$/i.test(name)) return 'password'
  return 'secret'
}

/** What maskFor makes: `[OpenAI key]`, `[password 2]`. */
const MASK = /^\[[A-Za-z][\w .-]*\]$/

/** The secrets in `text`, in order, none overlapping. */
export function findSecrets(text: string): Secret[] {
  const candidates: Secret[] = []
  for (const { label, pattern } of FORMATS) {
    for (const match of text.matchAll(pattern)) {
      const secret = match.groups?.secret
      const start = match.index + (secret === undefined ? 0 : match[0].lastIndexOf(secret))
      candidates.push({ label, start, end: start + (secret ?? match[0]).length })
    }
  }
  // Known formats come first, so `OPENAI_API_KEY=sk-proj-…` is an OpenAI key, not a generic one.
  candidates.push(...assignments(text))
  const kept: Secret[] = []
  for (const candidate of candidates) {
    // A mask from before (`"password": "[password]"`) isn't a secret, so masked text stays clean.
    if (MASK.test(text.slice(candidate.start, candidate.end))) continue
    if (!kept.some((k) => candidate.start < k.end && k.start < candidate.end)) kept.push(candidate)
  }
  return kept.sort((a, b) => a.start - b.start)
}

/**
 * The mask for each secret, kept for a chat while the app is open, so the same key gets the same
 * mask each time it's sent and two different ones never share one: `[OpenAI key]`, then
 * `[OpenAI key 2]`. Pasting a reply back swaps the masks for the secrets again (`restore`). It's
 * never saved, so the secrets never reach the database.
 */
export class Masks {
  private masks = new Map<string, string>()

  maskFor(secret: string, label: string): string {
    const known = this.masks.get(secret)
    if (known) return known
    const taken = new Set(this.masks.values())
    let mask = `[${label}]`
    for (let n = 2; taken.has(mask); n++) mask = `[${label} ${n}]`
    this.masks.set(secret, mask)
    return mask
  }

  /** `text` with each mask swapped back for its secret. */
  restore(text: string): string {
    let restored = text
    for (const [secret, mask] of this.masks) restored = restored.split(mask).join(secret)
    return restored
  }

  get size(): number {
    return this.masks.size
  }
}

/** `text` with each of its `secrets` (from findSecrets) swapped for its mask. */
export function maskSecrets(text: string, secrets: Secret[], masks: Masks): string {
  let masked = ''
  let at = 0
  for (const { label, start, end } of secrets) {
    masked += text.slice(at, start) + masks.maskFor(text.slice(start, end), label)
    at = end
  }
  return masked + text.slice(at)
}

/** Where secrets were found in a send: "your message", or an attachment's name. */
export interface SecretsIn {
  where: string
  secrets: Secret[]
}

/** "an OpenAI key in your message and 2 passwords in .env" */
export function describeSecrets(found: SecretsIn[]): string {
  const parts = found.map(({ where, secrets }) => `${countLabels(secrets)} in ${where}`)
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

function countLabels(secrets: Secret[]): string {
  const counts = new Map<string, number>()
  for (const { label } of secrets) counts.set(label, (counts.get(label) ?? 0) + 1)
  const parts = [...counts].map(([label, n]) => (n === 1 ? `${article(label)} ${label}` : `${n} ${label}s`))
  return parts.length <= 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

// "an" before a vowel sound: an OpenAI key, an AWS key, an npm token.
const article = (label: string): string => (/^(?:[aeio]|npm|xai)/i.test(label) ? 'an' : 'a')
