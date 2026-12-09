import { describe, expect, it } from 'vitest'
import { isLocalAddress } from './local-only'

describe('isLocalAddress', () => {
  it('counts this Mac and your network as local', () => {
    for (const url of [
      'http://localhost:11434',
      'http://127.0.0.1:1234/v1',
      'http://[::1]:8080',
      'http://192.168.1.20:11434',
      'http://10.0.0.5',
      'http://172.20.3.4',
      'http://169.254.10.1',
      'http://[fd12:3456::1]:11434',
      'http://studio-mac.local:1234',
      'http://studio:11434',
      'file:///Users/liam/notes.md',
      'data:text/plain,hi',
    ]) {
      expect(isLocalAddress(url), url).toBe(true)
    }
  })

  it('counts the internet as not local', () => {
    for (const url of [
      'https://api.anthropic.com/v1/messages',
      'https://models.dev/api.json',
      'http://8.8.8.8',
      'http://172.32.0.1',
      'http://[2606:4700::1111]',
      'https://ollama.example.com',
      'not a url',
    ]) {
      expect(isLocalAddress(url), url).toBe(false)
    }
  })
})
