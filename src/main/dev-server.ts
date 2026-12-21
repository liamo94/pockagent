import { app } from 'electron'

/**
 * Where `pnpm dev` serves the UI from (electron-vite sets ELECTRON_RENDERER_URL), or null to load
 * the built page. A release never reads it: anything that can start pockagent can set it, and the
 * page it names would load with `window.pockagent`, which reads every chat (pre-release review).
 */
export const devServerUrl = (): string | null => (app.isPackaged ? null : process.env.ELECTRON_RENDERER_URL || null)
