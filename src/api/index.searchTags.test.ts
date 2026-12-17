import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { jsonResponse, seedSession } from '../test/auth'

// The mode is read when the modules load, so pin REST before the imports run.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  seedSession()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const tag = (id: string, recipeCount = 1) => ({ id, svg: null, recipeCount, ownCount: 0 })

it('asks GET /tags?q=…&limit=10 (#694)', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(jsonResponse(200, { data: [tag('Pastagericht', 3), tag('Pasta')] }))
  await expect(foodly.searchTags('pas & co')).resolves.toEqual([])
  expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual(['/api/v1/tags?q=pas%20%26%20co&limit=10'])

  await expect(foodly.searchTags('pas')).resolves.toEqual([tag('Pastagericht', 3), tag('Pasta')])
})

it('filters and caps an answer that ignored q (a backend before #694)', async () => {
  const list = [tag('Vegan'), ...Array.from({ length: 12 }, (_, i) => tag(`Pasta ${i}`))]
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { data: list }))
  const found = await foodly.searchTags('PASTA')
  expect(found).toHaveLength(10)
  expect(found.every((t) => t.id.startsWith('Pasta'))).toBe(true)
})

it('sends nothing for an empty query or without network', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  await expect(foodly.searchTags('  # ')).resolves.toEqual([])
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await expect(foodly.searchTags('pas')).resolves.toEqual([])
  expect(fetchSpy).not.toHaveBeenCalled()
})

it('fails on a server error, so the caller keeps its local hits', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(500, { error: 'boom' }))
  await expect(foodly.searchTags('pas')).rejects.toMatchObject({ status: 500 })
})
