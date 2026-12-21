/**
 * What crashed (13.9, core/problems/crashes.ts): the whole app, last time it ran, or the window,
 * which then reloaded. `reason` is Electron's (`crashed`, `oom` and the like).
 */
export type Crash = { kind: 'app'; at: number } | { kind: 'window'; at: number; reason: string }
