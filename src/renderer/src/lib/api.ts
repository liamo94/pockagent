import { toast } from 'sonner'
import type { PockagentApi } from '@shared/api'

declare global {
  interface Window {
    pockagent: PockagentApi
  }
}

/** The bridge to the main process (see src/preload). */
export const api = window.pockagent

/** Waits for a call to main, and shows its error if it fails. */
export const reportErrors = (call: Promise<unknown>): void =>
  void call.catch((error: Error) => toast.error(error.message))
