import { z } from 'zod'
import { defineTool } from './tool'

/**
 * A tool for trying tools before any real one ships: Mock asks for it when a message starts with
 * "tool" (core/ai/models/mock-model.ts). It asks first, like a tool that sends data out, so the
 * approval card can be tried (9.1), and its answer counts as outside text, so "tool-twice" shows
 * an allowed tool asking again (9.19). Dev builds only, and only Mock's models are given it, so
 * real models' requests never change.
 */
export const mockTool = defineTool({
  name: 'look_up',
  description: 'Looks up a word in a made-up dictionary. Development only.',
  inputSchema: z.object({ word: z.string().describe('The word to look up.') }),
  needsApproval: true,
  // As if its answer came from a web page, so a second call in a reply asks again (9.19).
  readsOutside: true,
  onlyFor: ['mock', 'mock-api'],
  execute: async ({ word }: { word: string }) => `“${word}” means whatever Mock says it means.`,
})
