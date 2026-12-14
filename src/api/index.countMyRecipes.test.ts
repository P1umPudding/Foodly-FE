// „N Rezepte“ in the profile (B19, F4 = own recipes): REST reads `total` of an owner-only search with limit=1.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'

async function loadApi(mock: boolean) {
  vi.stubEnv('VITE_MOCK', mock ? '1' : '')
  vi.resetModules()
  return import('./index')
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  localStorage.clear()
})

describe('countMyRecipes', () => {
  it('REST: asks for one owned recipe and answers the total', async () => {
    const { foodly } = await loadApi(false)
    seedSession()
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse(200, { data: [], cursor: '2', total: 12 }))

    await expect(foodly.countMyRecipes()).resolves.toBe(12)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toMatch(/\/recipes\/search\?page=1&limit=1$/)
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ filters: { accessRights: ['owner'] } })
  })

  it('REST: fails when the server sends no total (backend not deployed yet)', async () => {
    const { foodly } = await loadApi(false)
    seedSession()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { data: [], cursor: null }))
    await expect(foodly.countMyRecipes()).rejects.toThrow()
  })

  it('mock: counts the mock recipes the user owns', async () => {
    const api = await loadApi(true)
    await api.bootstrap()
    const { mockData, CURRENT_USER_ID } = await import('../mocks')
    const owned = mockData.recipes.filter((r) => r.owner === CURRENT_USER_ID).length
    expect(owned).toBeGreaterThan(0)
    await expect(api.foodly.countMyRecipes()).resolves.toBe(owned)
  })
})
