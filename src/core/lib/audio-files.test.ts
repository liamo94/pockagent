import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clearAudioFiles, withAudioFile } from './audio-files'

const scratch = (): string => join(mkdtempSync(join(tmpdir(), 'audio-files-test-')), 'audio')

describe('withAudioFile', () => {
  it('writes the audio for the job, readable only by you, and deletes it after', async () => {
    const root = scratch()
    let seen = ''
    const result = await withAudioFile(
      'memo.m4a',
      new Uint8Array([1, 2, 3]),
      async (path) => {
        seen = path
        expect([...readFileSync(path)]).toEqual([1, 2, 3])
        expect(statSync(path).mode & 0o777).toBe(0o600)
        return 'done'
      },
      root,
    )
    expect(result).toBe('done')
    expect(existsSync(seen)).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })

  it('deletes it when the job fails too', async () => {
    const root = scratch()
    await expect(
      withAudioFile('memo.m4a', new Uint8Array([1]), () => Promise.reject(new Error('no')), root),
    ).rejects.toThrow('no')
    expect(readdirSync(root)).toEqual([])
  })
})

describe('clearAudioFiles', () => {
  it('empties what a crash left behind', () => {
    const root = scratch()
    mkdirSync(join(root, 'job-1'), { recursive: true })
    writeFileSync(join(root, 'job-1', 'memo.m4a'), 'audio')
    clearAudioFiles(root)
    expect(existsSync(root)).toBe(false)
  })
})
