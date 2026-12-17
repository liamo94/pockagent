import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { worksInFolder, type HarnessCall, type HarnessWork } from '../work'
import { noNetwork, type NoNetwork } from './fake-servers'

/**
 * What both harness checks start from (12.6): a proxy that refuses every connection, so the CLIs
 * reach nothing but the fake servers on 127.0.0.1, and none of the settings this shell happens to
 * have (a terminal inside Claude Code says so in `CLAUDE_CODE_*`, and would to the CLI).
 */
export async function isolate(): Promise<NoNetwork> {
  for (const name of Object.keys(process.env)) {
    if (/^(CLAUDE_CODE_|CLAUDE_CONFIG_DIR|ANTHROPIC_|CODEX_|OPENAI_)/.test(name)) delete process.env[name]
  }
  const net = await noNetwork()
  const local = '127.0.0.1,localhost'
  Object.assign(process.env, {
    HTTPS_PROXY: net.url,
    HTTP_PROXY: net.url,
    https_proxy: net.url,
    http_proxy: net.url,
    NO_PROXY: local,
    no_proxy: local,
  })
  return net
}

/** A new empty folder, by its real path (macOS's temp folder is a link). */
export const scratch = (name: string): string => realpathSync(mkdtempSync(join(tmpdir(), `pockagent-check-${name}-`)))

/** The hosts something tried, once each. */
export const hostsOf = (net: NoNetwork): string[] => [...new Set(net.tried.map((host) => host.replace(/:443$/, '')))]

/**
 * Work in `folder` that answers each call in turn from `answers` (true allows it; a string says no,
 * with that reason; `{ answers }` answers its questions), and keeps the calls it was asked about.
 */
export function workIn(
  folder: string,
  answers: (true | string | { answers: Record<string, string[]> })[],
): HarnessWork & { asked: HarnessCall[] } {
  const asked: HarnessCall[] = []
  return {
    folder,
    sessionId: null,
    onSession: () => {},
    asked,
    approve: async (call) => {
      asked.push(call)
      const answer = answers[asked.length - 1]
      if (answer === true) return { allow: true }
      if (typeof answer === 'object') return { allow: true, answers: answer.answers }
      return { allow: false, reason: answer ?? 'Not asked for.' }
    },
  }
}

/** `model` at work in a folder. */
export function working(model: LanguageModelV4, work: HarnessWork): LanguageModelV4 {
  if (!worksInFolder(model)) throw new Error(`${model.provider} can’t work in a folder.`)
  return model.withWork(work)
}
