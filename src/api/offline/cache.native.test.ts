// The store's owner in the native app (#420): in Preferences, with the localStorage copy from before moved over once.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../protocol'
import { loadPref, savePref } from '../../native/storage'
import { cacheRecipe, claimOfflineCache, clearOfflineCache, readCachedRecipe } from './cache'
import { clearOfflineStore } from './db'

vi.mock('../../native/platform', () => ({ isNative: () => true }))
// A short stand-in for the 3 s bridge timeout: the hanging-bridge tests would otherwise wait it out twice, and fake
// timers stall fake-indexeddb. The real timeout is covered in storage.test.ts.
vi.mock('../../native/storage', async (orig) => ({
  ...(await orig<typeof import('../../native/storage')>()),
  loadPref: vi.fn(),
  savePref: vi.fn(),
  withBridgeTimeout: <T>(promise: Promise<T>, plugin = 'Preferences') =>
    Promise.race([
      promise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${plugin} timed out`)), 20)),
    ]),
}))

const KEY = 'foodly.offline.owner'
const prefs = new Map<string, string>()
const recipe = { id: 1, name: 'R1', mainImage: null, images: [] } as unknown as Recipe

beforeEach(async () => {
  localStorage.clear()
  prefs.clear()
  await clearOfflineStore()
  vi.mocked(loadPref)
    .mockReset()
    .mockImplementation(async (key) => prefs.get(key) ?? null)
  vi.mocked(savePref)
    .mockReset()
    .mockImplementation(async (key, value) => {
      if (value === null) prefs.delete(key)
      else prefs.set(key, value)
    })
})

describe('offline store owner (native)', () => {
  it('is written to and read from Preferences, not localStorage', async () => {
    await claimOfflineCache(7)
    expect(savePref).toHaveBeenCalledWith(KEY, '7')
    expect(localStorage.getItem(KEY)).toBeNull()

    await claimOfflineCache(7)
    expect(loadPref).toHaveBeenCalledWith(KEY)
  })

  it('empties the store when another user claims it', async () => {
    await claimOfflineCache(7)
    await cacheRecipe(7, recipe, { opened: true })
    const onCleared = vi.fn()

    await claimOfflineCache(8, onCleared)

    expect(await readCachedRecipe(7, 1)).toBeUndefined()
    expect(onCleared).toHaveBeenCalledOnce()
    expect(prefs.get(KEY)).toBe('8')
  })

  it('takes over an owner from before #420 and drops the localStorage copy', async () => {
    localStorage.setItem(KEY, '7')
    await cacheRecipe(7, recipe, { opened: true })

    await claimOfflineCache(7)

    expect(await readCachedRecipe(7, 1)).toBeDefined()
    expect(prefs.get(KEY)).toBe('7')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('still knows the old owner when another user signs in first', async () => {
    localStorage.setItem(KEY, '7')
    await cacheRecipe(7, recipe, { opened: true })

    await claimOfflineCache(8)

    expect(await readCachedRecipe(7, 1)).toBeUndefined()
    expect(prefs.get(KEY)).toBe('8')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('falls back to the localStorage copy while Preferences fail, and keeps it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(loadPref).mockRejectedValue(new Error('bridge'))
    vi.mocked(savePref).mockRejectedValue(new Error('bridge'))
    localStorage.setItem(KEY, '7')
    await cacheRecipe(7, recipe, { opened: true })

    await expect(claimOfflineCache(8)).resolves.toBeUndefined()

    expect(await readCachedRecipe(7, 1)).toBeUndefined()
    expect(localStorage.getItem(KEY)).toBe('8')
    warn.mockRestore()
  })

  it('trusts a fallback copy over a stale Preferences value while saving fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    prefs.set(KEY, '7')
    vi.mocked(savePref).mockRejectedValue(new Error('bridge'))
    await claimOfflineCache(8)
    expect(localStorage.getItem(KEY)).toBe('8')
    await cacheRecipe(8, recipe, { opened: true })

    await claimOfflineCache(8)

    // Preferences still say 7, but the store isn't emptied again (it would take 8's queued changes with it).
    expect(await readCachedRecipe(8, 1)).toBeDefined()
    warn.mockRestore()
  })

  it('gives up on a bridge that never answers and keeps the store of an unknown owner', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.mocked(loadPref).mockReturnValue(new Promise(() => {}))
      vi.mocked(savePref).mockReturnValue(new Promise(() => {}))
      await cacheRecipe(7, recipe, { opened: true })

      await expect(claimOfflineCache(8)).resolves.toBeUndefined()

      expect(await readCachedRecipe(7, 1)).toBeDefined()
      expect(savePref).toHaveBeenCalledWith(KEY, '8')
      expect(localStorage.getItem(KEY)).toBe('8')
      // The write chain isn't held up by the hanging bridge.
      await cacheRecipe(8, recipe, { opened: true })
      expect(await readCachedRecipe(8, 1)).toBeDefined()
    } finally {
      warn.mockRestore()
    }
  })

  it('a clear gives up on a bridge that never answers and still empties the store', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.mocked(savePref).mockReturnValue(new Promise(() => {}))
      localStorage.setItem(KEY, '7')
      await cacheRecipe(7, recipe, { opened: true })

      await expect(clearOfflineCache()).resolves.toBeUndefined()

      expect(await readCachedRecipe(7, 1)).toBeUndefined()
      expect(warn).toHaveBeenCalledWith('Could not save the offline store owner', expect.any(Error))
      expect(localStorage.getItem(KEY)).toBeNull()
    } finally {
      warn.mockRestore()
    }
  })

  it('a clear removes the owner from Preferences and localStorage', async () => {
    await claimOfflineCache(7)
    localStorage.setItem(KEY, '7')

    await clearOfflineCache()

    expect(savePref).toHaveBeenLastCalledWith(KEY, null)
    expect(prefs.has(KEY)).toBe(false)
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
