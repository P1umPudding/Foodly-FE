// Offline settings (Phase 8): per device, not per user, so they live outside the session. On the web in localStorage,
// re-read on every call; natively in Preferences (iOS may clear localStorage, #364), held in memory: read on hot paths
// synchronously, loaded once by bootstrap() and written through. Anything unreadable falls back to the defaults field
// by field, so a newer or broken value never locks the profile page.
import { isNative } from '../../native/platform'
import { loadPref, savePref, withBridgeTimeout } from '../../native/storage'

export type Transfer = 'wifi' | 'mobile'
export type SaveMode = 'off' | 'wifi' | 'always'
export type ImageMode = SaveMode

export type OfflineSettings = {
  enabled: boolean
  download: Transfer
  upload: Transfer
  images: ImageMode
  // On which connection opened shopping lists are stored (#827); waiting ticks upload on any.
  shoppingLists: SaveMode
  limitMb: number
  // Unpinned recipes kept offline; null = all the user can see. The storage limit still wins.
  maxRecipes: number | null
}

export const LIMIT_MIN_MB = 200
export const LIMIT_MAX_MB = 5000
export const LIMIT_STEP_MB = 100

export const MAX_RECIPES_STEPS: readonly number[] = [10, 25, 50, 100, 250, 500]

export const DEFAULT_OFFLINE_SETTINGS: OfflineSettings = {
  enabled: false,
  download: 'wifi',
  upload: 'wifi',
  images: 'wifi',
  shoppingLists: 'always',
  limitMb: 1000,
  maxRecipes: 50,
}

const KEY = 'foodly.offline.settings'
const TRANSFERS: readonly string[] = ['wifi', 'mobile']
const SAVE_MODES: readonly string[] = ['off', 'wifi', 'always']

export function clampLimit(mb: number): number {
  if (!Number.isFinite(mb)) return DEFAULT_OFFLINE_SETTINGS.limitMb
  const stepped = Math.round(mb / LIMIT_STEP_MB) * LIMIT_STEP_MB
  return Math.min(LIMIT_MAX_MB, Math.max(LIMIT_MIN_MB, stepped))
}

function readLocal(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function removeLocal(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Without Web Storage there is nothing left behind to remove.
  }
}

function parseSettings(json: string | null): OfflineSettings {
  let raw: unknown
  try {
    raw = JSON.parse(json ?? 'null')
  } catch {
    raw = null
  }
  const d = DEFAULT_OFFLINE_SETTINGS
  if (!raw || typeof raw !== 'object') return { ...d }
  const r = raw as Record<string, unknown>
  const pick = <T extends string>(v: unknown, allowed: readonly string[], fallback: T) =>
    typeof v === 'string' && allowed.includes(v) ? (v as T) : fallback
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    download: pick(r.download, TRANSFERS, d.download),
    upload: pick(r.upload, TRANSFERS, d.upload),
    images: pick(r.images, SAVE_MODES, d.images),
    shoppingLists: pick(r.shoppingLists, SAVE_MODES, d.shoppingLists),
    limitMb: typeof r.limitMb === 'number' ? clampLimit(r.limitMb) : d.limitMb,
    maxRecipes:
      r.maxRecipes === null || (typeof r.maxRecipes === 'number' && MAX_RECIPES_STEPS.includes(r.maxRecipes))
        ? r.maxRecipes
        : d.maxRecipes,
  }
}

// Native only. Until bootstrap() has loaded them (or when the bridge fails) the localStorage copy still counts.
let nativeSettings: OfflineSettings | null = null
// Set by the first native save: a load that finishes after it must not overwrite the user's choice.
let written = false

// Web only: the last choice localStorage refused (quota, blocked storage), so it still holds for this visit. It wins
// over localStorage until a save succeeds again.
let unsavedWebSettings: OfflineSettings | null = null

export function loadOfflineSettings(): OfflineSettings {
  if (isNative() && nativeSettings) return { ...nativeSettings }
  if (unsavedWebSettings) return { ...unsavedWebSettings }
  return parseSettings(readLocal())
}

// For useSyncExternalStore: the same object until the settings change. Keyed by the stored value itself rather than
// invalidated on save, so a write that bypasses saveOfflineSettings (tests, another code path) is still seen, unless
// a refused write is pending (see above).
// Shared between callers, so never mutate it.
const NOT_READ = Symbol('not read')
let snapshotKey: OfflineSettings | string | null | typeof NOT_READ = NOT_READ
let snapshot: Readonly<OfflineSettings> = DEFAULT_OFFLINE_SETTINGS

export function offlineSettingsSnapshot(): Readonly<OfflineSettings> {
  const key = (isNative() && nativeSettings) || unsavedWebSettings || readLocal()
  if (key !== snapshotKey) {
    snapshotKey = key
    snapshot = loadOfflineSettings()
  }
  return snapshot
}

// Native only, never rejects. Settings that only sit in localStorage (from before #364) move over once; the
// localStorage copy goes only after the move succeeded. On a failed or hanging load the localStorage copy (or the
// defaults) applies, and a late answer is dropped: like the session, the next change then overwrites Preferences.
export async function loadNativeOfflineSettings(): Promise<void> {
  if (!isNative()) return
  let stored: string | null
  try {
    stored = await withBridgeTimeout(loadPref(KEY))
  } catch (error) {
    console.warn('Could not load the offline settings', error)
    return
  }
  if (written) return
  const legacy = readLocal()
  if (stored !== null) {
    nativeSettings = parseSettings(stored)
    removeLocal()
  } else if (legacy !== null) {
    nativeSettings = parseSettings(legacy)
    // Not awaited: the queue orders it before any later save, and a hanging bridge can't block the start.
    void savePref(KEY, legacy).then(removeLocal, (error: unknown) =>
      console.warn('Could not move the offline settings to Preferences', error),
    )
  } else {
    nativeSettings = parseSettings(null)
  }
  settingsListeners.forEach((notify) => notify())
}

const settingsListeners = new Set<() => void>()

export function subscribeOfflineSettings(notify: () => void): () => void {
  settingsListeners.add(notify)
  return () => settingsListeners.delete(notify)
}

export function saveOfflineSettings(settings: OfflineSettings): void {
  const json = JSON.stringify({ ...settings, limitMb: clampLimit(settings.limitMb) })
  if (isNative()) {
    nativeSettings = parseSettings(json)
    written = true
    // Memory is the source of truth for this run; a lost write only means the previous choice after a restart.
    void savePref(KEY, json).catch((error: unknown) => console.warn('Could not save the offline settings', error))
  } else {
    try {
      localStorage.setItem(KEY, json)
      unsavedWebSettings = null
    } catch {
      // Quota or a blocked storage: the choice still holds for this visit.
      unsavedWebSettings = parseSettings(json)
    }
  }
  settingsListeners.forEach((notify) => notify())
}
