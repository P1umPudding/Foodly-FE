// Date sorts go to the server (#369, #476): the REST branch sends the query as it is and keeps the server's order.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { RecipePreview } from './protocol'

function preview(id: number, updatedAt: string | null, rating: RecipePreview['rating'] = []): RecipePreview {
  return {
    id,
    owner: 7,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt,
    myAccessSince: null,
    name: `R${id}`,
    tags: [],
    source: null,
    rating,
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    mainImage: null,
  }
}

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

// Deliberately not in date or rating order: the client must not re-sort.
const PAGES: Record<string, { data: RecipePreview[]; cursor: string | null }> = {
  '1': {
    data: [
      preview(1, '2026-01-01T09:00:00+00:00', [{ user: 1, rating: 2 }]),
      preview(2, null),
      preview(3, '2026-03-01T09:00:00+00:00', [{ user: 1, rating: 5 }]),
    ],
    cursor: '2',
  },
  '2': { data: [preview(4, '2026-02-01T09:00:00+00:00', [{ user: 1, rating: 4 }]), preview(5, null)], cursor: null },
}

let fetchSpy: MockInstance<typeof fetch>

beforeEach(() => {
  localStorage.clear()
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const page = /page=(\d+)/.exec(url)?.[1]
    if (url.includes('/recipes/search') && page && PAGES[page]) return json(PAGES[page])
    throw new Error(`unexpected fetch ${url}`)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load() {
  vi.stubEnv('VITE_MOCK', '')
  vi.resetModules()
  return (await import('./index')).foodly
}

const body = (call = 0) => JSON.parse(String(fetchSpy.mock.calls[call][1]?.body))

describe('REST searchRecipes sorting', () => {
  it('sends „Zuletzt bearbeitet“ as an updatedAt sort and keeps the server order', async () => {
    const foodly = await load()
    const page = await foodly.searchRecipes(
      { filters: { tags: ['x'] }, sort: { field: 'updatedAt', order: 'desc' } },
      1,
    )
    expect(body()).toEqual({ filters: { tags: ['x'] }, sort: { field: 'updatedAt', order: 'desc' } })
    expect(page.items.map((r) => r.id)).toEqual([1, 2, 3])
  })

  it('sends a createdAt sort unchanged', async () => {
    const foodly = await load()
    await foodly.searchRecipes({ sort: { field: 'createdAt', order: 'asc' } }, 1)
    expect(body()).toEqual({ sort: { field: 'createdAt', order: 'asc' } })
  })

  it('takes a rating sort in the server order across two pages (#49)', async () => {
    const foodly = await load()
    const query = { sort: { field: 'rating', order: 'desc' } } as const
    const first = await foodly.searchRecipes(query, 1)
    const second = await foodly.searchRecipes(query, first.cursor!)
    expect(body(0)).toEqual(query)
    expect(body(1)).toEqual(query)
    expect([...first.items, ...second.items].map((r) => r.id)).toEqual([1, 2, 3, 4, 5])
    expect(first.items[0].rating).toEqual([{ user: 1, rating: 2 }])
  })
})
