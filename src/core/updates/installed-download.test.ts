import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clearInstalledDownload, updaterCacheName } from './installed-download'

/** A cache folder as electron-updater leaves it after downloading `version`. */
function cache(version: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), 'pockagent-updater-'))
  writeFileSync(join(dir, 'update.zip'), 'zip')
  if (version === null) return dir
  mkdirSync(join(dir, 'pending'))
  const fileName = `pockagent-${version}-arm64-mac.zip`
  writeFileSync(join(dir, 'pending', fileName), 'zip')
  writeFileSync(join(dir, 'pending', 'update-info.json'), JSON.stringify({ fileName, sha512: 'x' }))
  return dir
}

describe('clearInstalledDownload', () => {
  it('removes the copy of the version that is running, and keeps update.zip', () => {
    const dir = cache('0.9.1')
    expect(clearInstalledDownload(dir, '0.9.1')).toBe(true)
    expect(existsSync(join(dir, 'pending'))).toBe(false)
    expect(existsSync(join(dir, 'update.zip'))).toBe(true)
  })

  it('removes one older than the running version', () => {
    const dir = cache('0.9.1')
    expect(clearInstalledDownload(dir, '0.10.0')).toBe(true)
    expect(existsSync(join(dir, 'pending'))).toBe(false)
  })

  it('keeps a newer version that is waiting to be installed', () => {
    const dir = cache('0.9.2')
    expect(clearInstalledDownload(dir, '0.9.1')).toBe(false)
    expect(existsSync(join(dir, 'pending', 'pockagent-0.9.2-arm64-mac.zip'))).toBe(true)
  })

  it('leaves a folder it cannot read alone', () => {
    expect(clearInstalledDownload(cache(null), '0.9.1')).toBe(false)
    const dir = cache('0.9.1')
    writeFileSync(join(dir, 'pending', 'update-info.json'), JSON.stringify({ fileName: 'something.zip' }))
    expect(clearInstalledDownload(dir, '0.9.1')).toBe(false)
    expect(existsSync(join(dir, 'pending'))).toBe(true)
  })
})

describe('updaterCacheName', () => {
  it('reads the folder name from app-update.yml', () => {
    const yml = 'owner: liamo94\nrepo: pockagent\nprovider: github\nupdaterCacheDirName: pockagent-updater\n'
    expect(updaterCacheName(yml)).toBe('pockagent-updater')
    expect(updaterCacheName('provider: github\n')).toBeNull()
  })
})
