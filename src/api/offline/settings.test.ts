import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_OFFLINE_SETTINGS,
  LIMIT_MAX_MB,
  LIMIT_MIN_MB,
  loadOfflineSettings,
  offlineSettingsSnapshot,
  saveOfflineSettings,
} from './settings'

const KEY = 'foodly.offline.settings'

describe('offline settings', () => {
  beforeEach(() => localStorage.clear())

  it('defaults to off, Wi-Fi only and a 1 GB limit', () => {
    expect(loadOfflineSettings()).toEqual(DEFAULT_OFFLINE_SETTINGS)
    expect(DEFAULT_OFFLINE_SETTINGS).toMatchObject({ enabled: false, images: 'wifi', limitMb: 1000 })
  })

  it('survives a reload', () => {
    const chosen = {
      enabled: true,
      download: 'mobile',
      upload: 'wifi',
      images: 'always',
      shoppingLists: 'wifi',
      limitMb: 2500,
      maxRecipes: null,
    } as const
    saveOfflineSettings(chosen)
    // A reload only keeps localStorage; a fresh load reads it back.
    expect(loadOfflineSettings()).toEqual(chosen)
  })

  it('keeps the limit between 200 MB and 5 GB', () => {
    expect([LIMIT_MIN_MB, LIMIT_MAX_MB]).toEqual([200, 5000])
    localStorage.setItem(KEY, JSON.stringify({ limitMb: 50 }))
    expect(loadOfflineSettings().limitMb).toBe(200)
    localStorage.setItem(KEY, JSON.stringify({ limitMb: 9000 }))
    expect(loadOfflineSettings().limitMb).toBe(5000)
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, limitMb: 1 })
    expect(JSON.parse(localStorage.getItem(KEY)!).limitMb).toBe(200)
  })

  it('keeps 50 recipes by default, takes the steps and „Alle“, refuses anything else (#556)', () => {
    expect(DEFAULT_OFFLINE_SETTINGS.maxRecipes).toBe(50)
    for (const maxRecipes of [10, 500, null]) {
      localStorage.setItem(KEY, JSON.stringify({ maxRecipes }))
      expect(loadOfflineSettings().maxRecipes).toBe(maxRecipes)
    }
    for (const maxRecipes of [0, 33, 'all', -1]) {
      localStorage.setItem(KEY, JSON.stringify({ maxRecipes }))
      expect(loadOfflineSettings().maxRecipes).toBe(50)
    }
  })

  it('falls back field by field on broken values', () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: 'yes', download: 'lte', images: 'always' }))
    expect(loadOfflineSettings()).toEqual({ ...DEFAULT_OFFLINE_SETTINGS, images: 'always' })
    localStorage.setItem(KEY, '{not json')
    expect(loadOfflineSettings()).toEqual(DEFAULT_OFFLINE_SETTINGS)
  })

  it('hands out the same snapshot until the stored value changes', () => {
    const first = offlineSettingsSnapshot()
    expect(offlineSettingsSnapshot()).toBe(first)
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    const saved = offlineSettingsSnapshot()
    expect(saved).not.toBe(first)
    expect(saved.enabled).toBe(true)
    localStorage.setItem(KEY, JSON.stringify({ images: 'off' }))
    expect(offlineSettingsSnapshot().images).toBe('off')
  })
})
