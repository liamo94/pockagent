import { existsSync } from 'node:fs'
import { readFilter, type ChatFilter } from '@shared/chat-filter'
import { addPick, readPicks, type Picks } from '@shared/frecency'
import type { MergeMethod, MergeRequest } from '@shared/merges'
import type { CarryOn } from '@shared/waiting'
import type { ModelInfo, ProviderId } from '@shared/types'
import type { SpendingWarned } from '../ai/spending-limit'
import { readJson, writeJson } from '../lib/json-file'

export type WindowMode = 'compact' | 'expanded'

/**
 * Things the app remembers for you, saved as state.json. Not preferences: nothing here is
 * shown in Settings, and deleting the file only costs a refresh.
 */
interface State {
  /** Last fetched model lists, so the picker works instantly and offline. */
  models: Partial<Record<ProviderId, ModelInfo[]>>
  windowSizes: Record<WindowMode, [number, number]>
  /**
   * Where you left the small and the expanded window (12.17), for "Where you left it": by mode,
   * then by screen arrangement (core/window/placement.ts screensKey).
   */
  windowPlaces: Partial<Record<WindowMode, Record<string, [number, number]>>>
  /** The window is pinned: it stays when you click into another app, until you unpin it. */
  pinned: boolean
  /** How to reach providers that don't use an API key, e.g. where `claude` is installed. */
  connections: Partial<Record<ProviderId, unknown>>
  /** What you've picked in ⌘K and how much lately, so ⌘K can list it first (shared/frecency.ts). */
  picks: Picks
  /** Folders you've allowed `!` commands to run in (8.5), as full paths. */
  commandFolders: string[]
  /** Knowledge folders you pressed Stop on (14.10), which stay stopped until Index again. */
  knowledgeStopped: string[]
  /** The project or folder the sidebar shows the chats of (8.7), until you clear it. */
  chatFilter: ChatFilter | null
  /** The app Continue on… last handed a chat to (8.8), which it lists first. */
  lastHandoff: string | null
  /** The last spending warning (core/ai/spending-limit.ts), so a restart doesn't give it again. */
  spendingWarned: SpendingWarned | null
  /** The same for each key's own limit (8.16a), by provider. */
  keySpendingWarned: Partial<Record<ProviderId, SpendingWarned>>
  /**
   * The period you said to keep going past your limit in (14.4, a periodKey like
   * "month:10:2026-12"), so sends stop asking and tasks run again until it ends.
   */
  spendingKeptGoing: string | null
  /** The same for each key's own limit, by provider. */
  keySpendingKeptGoing: Partial<Record<ProviderId, string>>
  /**
   * The recovery code (7.17) was shown or copied since the database key was made, so Settings
   * stops saying it isn't saved. Deleting state.json brings that back, which is harmless.
   */
  recoveryCodeSaved: boolean
  /** When you said Later to the card asking you to save the recovery code (`recoveryNudge`). */
  recoveryNudgeLaterAt: number | null
  /**
   * Models a provider said your key can't use (7.8), like Gemini's retired ones, by provider: the
   * pickers and side jobs leave them out until the key changes.
   */
  refusedModels: Partial<Record<ProviderId, string[]>>
  /**
   * Recent folders you forgot in Link folder… (Liam's list), by path, with when (ms): they're left
   * out until used again after that (core/folders/working-folder.ts recentFolders).
   */
  forgottenFolders: Record<string, number>
  /** When the last update check worked (13.4), so the daily check keeps its rhythm across relaunches. */
  updatesCheckedAt: number | null
  /**
   * The version that last launched (13.4): a newer one this time shows "Updated to …". Deleting
   * state.json only skips that once.
   */
  lastVersion: string | null
  /** Set while the app runs, cleared when it quits as it should (13.9, core/problems/crashes.ts). */
  running: boolean
  /** When crash dumps were last looked at: only newer ones are a new crash. */
  crashesSeenAt: number | null
  /**
   * Merge when green (15.6): every merge asked for and still waiting, and ended ones for a month,
   * for the transcript's line. Here, not in the database, so no migration; a restart picks them up.
   */
  merges: MergeRequest[]
  /** Carry on when done: the waits models asked for, one a chat (core/chats/carry-on.ts). */
  carryOns: CarryOn[]
  /** The merge method picked for each repo (`owner/name`) that allows several, asked once. */
  mergeMethods: Record<string, MergeMethod>
  /**
   * Rebases stopped on conflicts while a chat's agent fixes them (15.9): pockagent quitting
   * meanwhile leaves one half done, which the next launch puts back (`ConflictFixer.recover`).
   */
  rebasing: Rebasing[]
}

/** A rebase whose conflicts a chat's agent is fixing (15.9), enough to know it again and abort it. */
export interface Rebasing {
  /** The worktree's top folder. */
  top: string
  /** What it's rebasing onto and the branch's tip before, as git's own rebase folder has them. */
  onto: string
  origHead: string
  chatId: string
}

const DEFAULT_STATE: State = {
  models: {},
  windowSizes: { compact: [440, 580], expanded: [980, 700] },
  windowPlaces: {},
  pinned: false,
  connections: {},
  picks: {},
  commandFolders: [],
  knowledgeStopped: [],
  chatFilter: null,
  lastHandoff: null,
  spendingWarned: null,
  keySpendingWarned: {},
  spendingKeptGoing: null,
  keySpendingKeptGoing: {},
  recoveryCodeSaved: false,
  recoveryNudgeLaterAt: null,
  refusedModels: {},
  forgottenFolders: {},
  updatesCheckedAt: null,
  lastVersion: null,
  running: false,
  crashesSeenAt: null,
  merges: [],
  carryOns: [],
  mergeMethods: {},
  rebasing: [],
}

/** How many chats before the window asks you to save the recovery code: a first try isn't worth it. */
export const RECOVERY_NUDGE_CHATS = 3
/** How long Later puts that off. */
export const RECOVERY_NUDGE_AGAIN_MS = 7 * 24 * 60 * 60 * 1000

/** The most forgotten folders state.json keeps (`forgetFolder`). */
const MAX_FORGOTTEN = 200

export class AppState {
  private state: State

  constructor(
    private path: string | null,
    private now: () => number = Date.now,
  ) {
    const { recentCommands, ...saved } = path
      ? readJson<Partial<State> & { recentCommands?: unknown }>(path, {})
      : ({} as Partial<State> & { recentCommands?: unknown })
    this.state = {
      ...structuredClone(DEFAULT_STATE),
      ...saved,
      windowSizes: { ...DEFAULT_STATE.windowSizes, ...saved.windowSizes },
      picks: readPicks(saved.picks, recentCommands, now()),
    }
  }

  models(providerId: ProviderId): ModelInfo[] {
    return this.state.models[providerId] ?? []
  }

  setModels(providerId: ProviderId, models: ModelInfo[] | null): void {
    if (models) this.state.models[providerId] = models
    else delete this.state.models[providerId]
    this.save()
  }

  connection<T>(providerId: ProviderId): T | null {
    return (this.state.connections[providerId] as T | undefined) ?? null
  }

  setConnection(providerId: ProviderId, connection: unknown): void {
    if (connection) this.state.connections[providerId] = connection
    else delete this.state.connections[providerId]
    this.save()
  }

  windowSize(mode: WindowMode): [number, number] {
    return this.state.windowSizes[mode]
  }

  setWindowSize(mode: WindowMode, size: [number, number]): void {
    this.state.windowSizes[mode] = size
    this.save()
  }

  /** Where the window was left (12.17) on these screens, or null. */
  windowPlace(mode: WindowMode, screens: string): [number, number] | null {
    return this.state.windowPlaces[mode]?.[screens] ?? null
  }

  setWindowPlace(mode: WindowMode, screens: string, place: [number, number]): void {
    this.state.windowPlaces[mode] = { ...this.state.windowPlaces[mode], [screens]: place }
    this.save()
  }

  updatesCheckedAt(): number | null {
    return this.state.updatesCheckedAt
  }

  setUpdatesCheckedAt(at: number): void {
    this.state.updatesCheckedAt = at
    this.save()
  }

  lastVersion(): string | null {
    return this.state.lastVersion
  }

  setLastVersion(version: string): void {
    if (this.state.lastVersion === version) return
    this.state.lastVersion = version
    this.save()
  }

  crashState(): { running: boolean; seenAt: number | null } {
    return { running: this.state.running === true, seenAt: this.state.crashesSeenAt ?? null }
  }

  setCrashState({ running, seenAt }: { running: boolean; seenAt: number | null }): void {
    this.state.running = running
    this.state.crashesSeenAt = seenAt
    this.save()
  }

  merges(): MergeRequest[] {
    return Array.isArray(this.state.merges) ? this.state.merges : []
  }

  setMerges(merges: MergeRequest[]): void {
    this.state.merges = merges
    this.save()
  }

  carryOns(): CarryOn[] {
    return Array.isArray(this.state.carryOns) ? this.state.carryOns : []
  }

  setCarryOns(waits: CarryOn[]): void {
    this.state.carryOns = waits
    this.save()
  }

  rebasing(): Rebasing[] {
    return Array.isArray(this.state.rebasing) ? this.state.rebasing : []
  }

  setRebasing(rebasing: Rebasing[]): void {
    this.state.rebasing = rebasing
    this.save()
  }

  mergeMethod(repo: string): MergeMethod | null {
    return this.state.mergeMethods?.[repo] ?? null
  }

  setMergeMethod(repo: string, method: MergeMethod): void {
    this.state.mergeMethods = { ...this.state.mergeMethods, [repo]: method }
    this.save()
  }

  pinned(): boolean {
    return this.state.pinned === true
  }

  setPinned(pinned: boolean): void {
    this.state.pinned = pinned
    this.save()
  }

  picks(): Picks {
    return this.state.picks
  }

  /** The folders `!` commands may run in. state.json could hold anything, so only strings count. */
  commandFolders(): string[] {
    const saved: unknown = this.state.commandFolders
    return Array.isArray(saved) ? saved.filter((f): f is string => typeof f === 'string') : []
  }

  /** The knowledge folders you stopped. state.json could hold anything, so only strings count. */
  knowledgeStopped(): string[] {
    const saved: unknown = this.state.knowledgeStopped
    return Array.isArray(saved) ? saved.filter((f): f is string => typeof f === 'string') : []
  }

  /** Marks a knowledge folder stopped, or (`stopped` false) going again. */
  setKnowledgeStopped(folder: string, stopped: boolean): void {
    const rest = this.knowledgeStopped().filter((f) => f !== folder)
    if (!stopped && rest.length === this.knowledgeStopped().length) return
    this.state.knowledgeStopped = stopped ? [...rest, folder] : rest
    this.save()
  }

  /** Allows `!` commands in `folder`, or (`allowed` false) takes that back. Returns the folders now. */
  allowCommands(folder: string, allowed = true): string[] {
    const rest = this.commandFolders().filter((f) => f !== folder)
    this.state.commandFolders = allowed ? [...rest, folder] : rest
    this.save()
    return this.state.commandFolders
  }

  /** The sidebar's filter, or null. */
  chatFilter(): ChatFilter | null {
    return readFilter(this.state.chatFilter)
  }

  setChatFilter(filter: ChatFilter | null): void {
    this.state.chatFilter = filter
    this.save()
  }

  lastHandoff(): string | null {
    return typeof this.state.lastHandoff === 'string' ? this.state.lastHandoff : null
  }

  setLastHandoff(app: string): void {
    this.state.lastHandoff = app
    this.save()
  }

  /** Notes a pick in ⌘K. Returns the new picks. */
  addPick(key: string): Picks {
    this.state.picks = addPick(this.state.picks, key, this.now())
    this.save()
    return this.state.picks
  }

  /** The last warning for the overall limit, or for `providerId`'s own (8.16a). */
  spendingWarned(providerId?: ProviderId): SpendingWarned | null {
    return providerId ? (this.state.keySpendingWarned[providerId] ?? null) : this.state.spendingWarned
  }

  setSpendingWarned(warned: SpendingWarned, providerId?: ProviderId): void {
    if (providerId) this.state.keySpendingWarned[providerId] = warned
    else this.state.spendingWarned = warned
    this.save()
  }

  /** The period you kept going past the overall limit in, or `providerId`'s own (14.4). */
  spendingKeptGoing(providerId?: ProviderId): string | null {
    return providerId ? (this.state.keySpendingKeptGoing[providerId] ?? null) : this.state.spendingKeptGoing
  }

  setSpendingKeptGoing(period: string, providerId?: ProviderId): void {
    if (providerId) this.state.keySpendingKeptGoing[providerId] = period
    else this.state.spendingKeptGoing = period
    this.save()
  }

  recoveryCodeSaved(): boolean {
    return this.state.recoveryCodeSaved === true
  }

  setRecoveryCodeSaved(saved: boolean): void {
    this.state.recoveryCodeSaved = saved
    this.save()
  }

  /**
   * Whether the chat window asks you to save the recovery code (pre-release review): not yet shown
   * or copied, you have RECOVERY_NUDGE_CHATS chats or more to lose, and a week has passed since
   * you said Later, if you did. Settings → Privacy says so whatever this says.
   */
  recoveryNudge(chats: number): boolean {
    if (this.recoveryCodeSaved() || chats < RECOVERY_NUDGE_CHATS) return false
    const later = this.state.recoveryNudgeLaterAt
    return typeof later !== 'number' || this.now() - later >= RECOVERY_NUDGE_AGAIN_MS
  }

  /** You said Later: asked again in a week. */
  recoveryNudgeLater(): void {
    this.state.recoveryNudgeLaterAt = this.now()
    this.save()
  }

  refusedModels(providerId: ProviderId): string[] {
    return this.state.refusedModels[providerId] ?? []
  }

  /** Null forgets them all, for a new key. */
  setRefusedModels(providerId: ProviderId, modelIds: string[] | null): void {
    if (modelIds) this.state.refusedModels[providerId] = modelIds
    else delete this.state.refusedModels[providerId]
    this.save()
  }

  /** The recent folders you forgot. state.json could hold anything, so only paths with a time count. */
  forgottenFolders(): Record<string, number> {
    const saved: unknown = this.state.forgottenFolders
    if (!saved || typeof saved !== 'object') return {}
    return Object.fromEntries(
      Object.entries(saved).filter((entry): entry is [string, number] => typeof entry[1] === 'number'),
    )
  }

  /**
   * Leaves `path` out of the recent folders from now, or (`forget` false) takes that back, as Undo
   * and linking it do. Only the newest MAX_FORGOTTEN are kept: an older one has long been pushed
   * out of Recent by newer folders anyway.
   */
  forgetFolder(path: string, forget = true): void {
    const rest = this.forgottenFolders()
    if (!forget && !(path in rest)) return
    delete rest[path]
    const kept = Object.entries(rest)
      .sort(([, a], [, b]) => b - a)
      .slice(0, forget ? MAX_FORGOTTEN - 1 : MAX_FORGOTTEN)
    this.state.forgottenFolders = Object.fromEntries(forget ? [[path, this.now()], ...kept] : kept)
    this.save()
  }

  private save(): void {
    if (this.path) writeJson(this.path, this.state)
  }
}

/**
 * v1 kept settings and remembered state together in settings.json. Splits that file into
 * settings.json and state.json, once. Safe to call every launch.
 */
export function splitLegacySettings(settingsPath: string, statePath: string): void {
  if (existsSync(statePath)) return
  const legacy = readJson<Record<string, unknown> | null>(settingsPath, null)
  if (!legacy || typeof legacy.settings !== 'object') return
  const state: Partial<State> = {
    models: (legacy.models as State['models'] | undefined) ?? {},
    windowSizes: legacy.windowSizes as State['windowSizes'] | undefined,
    connections: legacy.claudeCode ? { 'claude-code': legacy.claudeCode } : {},
  }
  writeJson(statePath, state)
  writeJson(settingsPath, legacy.settings)
}
