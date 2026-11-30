import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OfflineDbBlockedError,
  clearOfflineStore,
  offlineDeleteImage,
  offlineGet,
  offlinePut,
  offlinePutImage,
  offlineUsageBytes,
  sizeOf,
} from './db'
import { saveOfflineSettings, loadOfflineSettings, DEFAULT_OFFLINE_SETTINGS } from './settings'

describe('offline store', () => {
  beforeEach(() => clearOfflineStore())

  // The first two write images bare, without a size in meta, so they also cover the backfill of older stores.
  it('stores entries and counts their size', async () => {
    expect(await offlineUsageBytes()).toBe(0)
    await offlinePut('recipes', '1', { id: 1, name: 'Suppe' })
    // fake-indexeddb's structured clone drops Blobs under jsdom, so the image here is a plain string.
    await offlinePut('images', 'a', 'x'.repeat(1000))
    expect(await offlineGet('recipes', '1')).toEqual({ id: 1, name: 'Suppe' })
    expect(await offlineUsageBytes()).toBeGreaterThanOrEqual(1000)
  })

  it('counts cached image records by their bytes', async () => {
    await offlinePut('images', 'h', { type: 'image/png', data: new ArrayBuffer(5000) })
    expect(await offlineUsageBytes()).toBeGreaterThanOrEqual(5000)
  })

  it('„Cache leeren“ empties every store but keeps the settings', async () => {
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    await offlinePut('recipes', '1', { id: 1 })
    await offlinePut('meta', 'syncedAt', 123)
    await clearOfflineStore()
    expect(await offlineGet('recipes', '1')).toBeUndefined()
    expect(await offlineGet('meta', 'syncedAt')).toBeUndefined()
    expect(await offlineUsageBytes()).toBe(0)
    expect(loadOfflineSettings().enabled).toBe(true)
  })

  it('sums recipes and images once each, before and after a delete, without reading the image bytes', async () => {
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    try {
      // `bytes` (images included) must not be summed on top: the images are counted from their own sizes.
      const recipe = { userId: 1, recipe: { id: 1, name: 'Suppe' }, lastOpened: 1, pinned: false, bytes: 99_999 }
      await offlinePut('recipes', '1:1', recipe)
      await offlinePutImage('a', { type: 'image/png', data: new ArrayBuffer(3000) })
      await offlinePutImage('b', { type: 'image/png', data: new ArrayBuffer(4000) })
      // Recipe JSON, both images, and their size entries in meta (the numbers as JSON).
      expect(await offlineUsageBytes()).toBe(sizeOf(recipe) + 3000 + 4000 + sizeOf(3000) + sizeOf(4000))

      await offlineDeleteImage('b')
      expect(await offlineUsageBytes()).toBe(sizeOf(recipe) + 3000 + sizeOf(3000))
      expect(await offlineGet('meta', 'imageSize:b')).toBeUndefined()
      const readAll = getAll.mock.contexts.map((store) => (store as IDBObjectStore).name)
      expect(readAll).toContain('recipes')
      expect(readAll).not.toContain('images')
    } finally {
      getAll.mockRestore()
    }
  })

  it('measures an image stored without its size once and keeps the size', async () => {
    await offlinePut('images', 'old', { type: 'image/png', data: new ArrayBuffer(2000) })
    expect(await offlineUsageBytes()).toBeGreaterThanOrEqual(2000)
    expect(await offlineGet('meta', 'imageSize:old')).toBe(2000)
  })
})

describe('opening the offline store', () => {
  afterEach(() => vi.restoreAllMocks())

  // A stand-in for the IDBOpenDBRequest, so the test decides which events fire.
  function fakeOpen() {
    const db = { close: vi.fn(), onversionchange: null as (() => void) | null }
    const req = { result: db } as unknown as IDBOpenDBRequest
    vi.spyOn(indexedDB, 'open').mockReturnValue(req)
    return { req, db }
  }

  it('rejects instead of hanging when another tab blocks the upgrade, and closes a late success', async () => {
    const { req, db } = fakeOpen()
    const usage = offlineUsageBytes()
    req.onblocked!(new Event('blocked') as IDBVersionChangeEvent)
    await expect(usage).rejects.toBeInstanceOf(OfflineDbBlockedError)
    await expect(usage).rejects.toThrow('In einem anderen Tab ist Foodly noch offen')
    req.onsuccess!(new Event('success'))
    expect(db.close).toHaveBeenCalled()
  })

  it('closes its own connection when another tab wants a newer version', async () => {
    const { req, db } = fakeOpen()
    // Resolves with the fake db; the read then fails on it, which doesn't matter here.
    const usage = offlineUsageBytes().catch(() => {})
    req.onsuccess!(new Event('success'))
    await usage
    db.close.mockClear()
    db.onversionchange!()
    expect(db.close).toHaveBeenCalled()
  })
})
