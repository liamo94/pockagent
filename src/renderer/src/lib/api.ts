import type { PockagentApi } from '@shared/api'

declare global {
  interface Window {
    pockagent: PockagentApi
  }
}

/** The bridge to the main process (see src/preload). */
export const api = window.pockagent
