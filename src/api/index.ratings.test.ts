// REST ratings (#476): PUT|DELETE /recipes/{id}/ratings/me, then the recipe is read again. Nothing is kept in the
// browser any more.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { RecipePreview } from './protocol'

const ME = 7

function preview(id: number, rating: RecipePreview['rating'] = []): RecipePreview {
  return {
    id,
    owner: ME,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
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

function json(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response
}

// What the fake server holds for recipe 5: user 3 rated it 2, ME's rating follows the requests.
let serverRating: number | null
let fetchSpy: MockInstance<typeof fetch>

beforeEach(() => {
  localStorage.clear()
  serverRating = null
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.endsWith('/users/me')) return json({ id: ME, name: 'Me', profilePicture: null })
    if (url.endsWith('/recipes/5/ratings/me') && method === 'PUT') {
      serverRating = (JSON.parse(String(init?.body)) as { rating: number }).rating
      return json({ user: ME, rating: serverRating })
    }
    if (url.endsWith('/recipes/5/ratings/me') && method === 'DELETE') {
      serverRating = null
      return json(undefined, 204)
    }
    if (url.endsWith('/recipes/5') && method === 'GET') {
      const rating = [{ user: 3, rating: 2 }, ...(serverRating === null ? [] : [{ user: ME, rating: serverRating }])]
      return json({ ...preview(5, rating), sections: [], notes: [], images: [] })
    }
    throw new Error(`unexpected fetch ${method} ${url}`)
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

const calls = () => fetchSpy.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}`)

describe('REST ratings', () => {
  it('sets a rating through the endpoint and resolves to the re-read recipe', async () => {
    const foodly = await load()
    const updated = await foodly.setMyRating(5, 4)

    const put = fetchSpy.mock.calls.find(([, init]) => init?.method === 'PUT')!
    expect(String(put[0])).toMatch(/\/recipes\/5\/ratings\/me$/)
    expect(JSON.parse(String(put[1]?.body))).toEqual({ rating: 4 })
    expect(updated.rating).toEqual([
      { user: 3, rating: 2 },
      { user: ME, rating: 4 },
    ])
    expect(localStorage.getItem('foodly.stub.ratings')).toBeNull()
  })

  it('clears a rating through DELETE', async () => {
    const foodly = await load()
    await foodly.setMyRating(5, 4)
    const cleared = await foodly.clearMyRating(5)

    expect(calls()).toContainEqual(expect.stringMatching(/^DELETE .*\/recipes\/5\/ratings\/me$/))
    expect(cleared.rating).toEqual([{ user: 3, rating: 2 }])
    expect(localStorage.getItem('foodly.stub.ratings')).toBeNull()
  })

  it('reports a saved rating as saved when only the re-read fails', async () => {
    const foodly = await load()
    const real = fetchSpy.getMockImplementation()!
    fetchSpy.mockImplementation(async (input, init) =>
      (init?.method ?? 'GET') === 'GET' ? json({}, 500) : real(input, init),
    )
    await expect(foodly.setMyRating(5, 4)).rejects.toThrow(/^Gespeichert/)
    expect(serverRating).toBe(4)
  })

  it('surfaces a rejected write as an error', async () => {
    const foodly = await load()
    fetchSpy.mockResolvedValueOnce(json({ error: { message: 'Forbidden' } }, 403))
    await expect(foodly.setMyRating(5, 4)).rejects.toMatchObject({ status: 403 })
  })

  it('rejects invalid ratings without a request', async () => {
    const foodly = await load()
    await expect(foodly.setMyRating(5, 6)).rejects.toThrow()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rateImported sends the rating and loads no recipe afterwards (#831)', async () => {
    const { foodly } = await import('./index')
    await foodly.rateImported(5, 4.5)
    expect(serverRating).toBe(4.5)
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/recipes/5'))).toHaveLength(0)
    await expect(foodly.rateImported(5, 4.1)).rejects.toThrow('Viertelschritten')
  })
})
