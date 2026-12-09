import { describe, expect, it } from 'vitest'
import { Masks, describeSecrets, findSecrets, maskSecrets } from './secrets'

// Made up, and built in pieces so no scanner mistakes this file for one holding real keys.
const chars = (n: number, from = 'aB3dE5gH7jK9mN1pQ2'): string =>
  Array.from({ length: n }, (_, i) => from[i % from.length]).join('')
const OPENAI = 'sk-' + 'proj-' + chars(48)
const ANTHROPIC = 'sk-' + 'ant-api03-' + chars(90)
const GITHUB = 'gh' + 'p_' + chars(36)
const AWS_ID = 'AK' + 'IA' + chars(16, 'ABCDEFGHJKLMNPQR2345')
const AWS_SECRET = chars(40)
const PRIVATE_KEY = ['-----BEGIN OPENSSH ' + 'PRIVATE KEY-----', chars(64), '-----END OPENSSH ' + 'PRIVATE KEY-----']

/** The labels and text of what findSecrets finds. */
const found = (text: string): [string, string][] => findSecrets(text).map((s) => [s.label, text.slice(s.start, s.end)])

const masked = (text: string, masks = new Masks()): string => maskSecrets(text, findSecrets(text), masks)

describe('findSecrets', () => {
  it('finds keys by their format, anywhere in the text', () => {
    expect(found(`my key is ${OPENAI}, ok?`)).toEqual([['OpenAI key', OPENAI]])
    expect(found(ANTHROPIC)).toEqual([['Anthropic key', ANTHROPIC]])
    expect(found(`token ${GITHUB}\nid ${AWS_ID}`)).toEqual([
      ['GitHub token', GITHUB],
      ['AWS access key', AWS_ID],
    ])
  })

  it('finds a private key, whole, or to the end when it was cut off', () => {
    const key = PRIVATE_KEY.join('\n')
    expect(found(`here:\n${key}\nthanks`)).toEqual([['private key', key]])
    const cut = PRIVATE_KEY.slice(0, 2).join('\n')
    expect(found(`here:\n${cut}`)).toEqual([['private key', cut]])
  })

  it('finds the value of a NAME=value whose name says it’s secret', () => {
    const env = `DEBUG=true\nAWS_ACCESS_KEY_ID=${AWS_ID}\nAWS_SECRET_ACCESS_KEY=${AWS_SECRET}\nDB_PASSWORD=hunter22\nPORT=3000`
    expect(found(env)).toEqual([
      ['AWS access key', AWS_ID],
      ['AWS secret key', AWS_SECRET],
      ['password', 'hunter22'],
    ])
    expect(found(`{ "clientSecret": "two words 123" }`)).toEqual([['secret', 'two words 123']])
    expect(found(`api_key: abc123def456`)).toEqual([['API key', 'abc123def456']])
    expect(found(`export GITHUB_TOKEN=correcthorse`)).toEqual([['token', 'correcthorse']])
  })

  it('finds the other names a key or password goes by', () => {
    expect(found('ENCRYPTION_KEY=abcdef123456')).toEqual([['secret', 'abcdef123456']])
    expect(found('SECRET_KEY_BASE=abcdef1234567890')).toEqual([['secret', 'abcdef1234567890']])
    expect(found('passphrase: abc123def')).toEqual([['password', 'abc123def']])
  })

  it('finds a secret inside another value, as in a link’s query', () => {
    expect(found('jdbc:mysql://localhost:3306/db?user=root&password=hunter22')).toEqual([['password', 'hunter22']])
    // Only to the next `&`.
    expect(found('url: https://example.com/cb?token=abc123def456&next=/home')).toEqual([['token', 'abc123def456']])
  })

  it('prefers the known format to the name', () => {
    expect(found(`OPENAI_API_KEY=${OPENAI}`)).toEqual([['OpenAI key', OPENAI]])
  })

  it('finds passwords in links and tokens in Authorization headers', () => {
    expect(found('postgres://app:s3cretpw@db.local:5432/app')).toEqual([['password', 's3cretpw']])
    const jwtLike = chars(30)
    expect(found(`Authorization: Bearer ${jwtLike}`)).toEqual([['token', jwtLike]])
    expect(found('REDIS_URL=redis://:s3cretpw@cache:6379')).toEqual([['password', 's3cretpw']])
    expect(found('Authorization: Basic YWRtaW46aHVudGVyMjI=')).toEqual([['password', 'YWRtaW46aHVudGVyMjI=']])
  })

  it('leaves code, placeholders and things that only look random', () => {
    const code = [
      'const password = userPassword',
      'password: string',
      'token = await getToken()',
      'password: z.string().min(8)',
      'apiKey = config.apiKey',
      'const key = hashPassword(input)',
      'OPENAI_API_KEY=your-api-key-here',
      'API_KEY=<your key>',
      'TOKEN=${TOKEN}',
      'SECRET=xxxxxxxx',
      'max_tokens: 4096',
      'maxOutputToken: 128000',
      'apiKey: process.env.OPENAI_API_KEY!,',
      'const token = `Bearer ${accessToken}`',
      'mysql://user:@localhost',
      'commit 3f9a1c2b7e4d5a6f8b9c0d1e2f3a4b5c6d7e8f90',
      'id 550e8400-e29b-41d4-a716-446655440000',
      'pip install scikit-learn',
      'git://github.com/a/b.git',
    ]
    for (const line of code) expect(found(line), line).toEqual([])
  })

  it('finds nothing in a mask, so masked text is clean', () => {
    const text = `KEY ${OPENAI}\nPASSWORD=hunter22\n{ "password": "hunter23", "token": "abc123def456" }\npostgres://app:s3cretpw@db`
    expect(masked(text)).toContain('"password": "[password 2]"')
    expect(findSecrets(masked(text))).toEqual([])
  })
})

describe('maskSecrets', () => {
  it('swaps each secret for a mask saying what it was', () => {
    expect(masked(`OPENAI_API_KEY=${OPENAI}\nDB_PASSWORD=hunter22`)).toBe(
      'OPENAI_API_KEY=[OpenAI key]\nDB_PASSWORD=[password]',
    )
  })

  it('numbers different secrets of one kind, and reuses a mask for the same secret', () => {
    const masks = new Masks()
    const other = 'sk-' + 'proj-' + chars(48, 'zyx987')
    expect(masked(`${OPENAI} ${other} ${OPENAI}`, masks)).toBe('[OpenAI key] [OpenAI key 2] [OpenAI key]')
    // A later message in the same chat keeps them.
    expect(masked(`again ${other}`, masks)).toBe('again [OpenAI key 2]')
    expect(masks.size).toBe(2)
  })

  it('restores the secrets in a reply that repeats the masks', () => {
    const masks = new Masks()
    masked(`fix this: KEY=${OPENAI} PASSWORD=hunter22`, masks)
    expect(masks.restore('KEY=[OpenAI key]\nPASSWORD=[password]')).toBe(`KEY=${OPENAI}\nPASSWORD=hunter22`)
  })
})

describe('describeSecrets', () => {
  it('says what was found where', () => {
    const text = `${OPENAI}\nPASSWORD=hunter22\nDB_PASSWORD=other123`
    expect(describeSecrets([{ where: 'your message', secrets: findSecrets(text) }])).toBe(
      'an OpenAI key and 2 passwords in your message',
    )
    expect(
      describeSecrets([
        { where: 'your message', secrets: findSecrets(GITHUB) },
        { where: '.env', secrets: findSecrets(`AWS_ACCESS_KEY_ID=${AWS_ID}`) },
      ]),
    ).toBe('a GitHub token in your message and an AWS access key in .env')
  })
})
