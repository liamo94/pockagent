import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'
import type { ApiGroups } from '@shared/api'
import type { Licence } from '@shared/types'
import { mergeLicences } from '@core/licences/collect'
import { readJson } from '@core/lib/json-file'

/**
 * The lists the build wrote beside main's and the renderer's code (electron.vite.config.ts). `pnpm
 * dev` builds main's but serves the renderer, so a dev build lists the renderer's from its last
 * `pnpm build`, if any.
 */
export const licencesApi = (): ApiGroups['licences'] => ({
  list: async () =>
    mergeLicences(
      readJson<Licence[]>(join(import.meta.dirname, 'licences.json'), []),
      readJson<Licence[]>(join(import.meta.dirname, '../renderer/licences.json'), []),
    ),
  openChromium: async () => {
    const page = join(process.resourcesPath, 'LICENSES.chromium.html')
    if (!existsSync(page)) return false
    return (await shell.openPath(page)) === ''
  },
})
