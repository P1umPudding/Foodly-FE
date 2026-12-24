// The export's reads (#646). That they never answer from the offline cache: index.offline.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load(mock: boolean) {
  vi.stubEnv('VITE_MOCK', mock ? '1' : '')
  vi.resetModules()
  const api = await import('./index')
  if (mock) await api.bootstrap()
  return api.foodly
}

const image = { id: 9, hash: 'abc', name: null }
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0])
const respond = (body: BodyInit, status: number, type: string) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status, headers: { 'Content-Type': type } }))

describe('getRecipeImage', () => {
  it('loads the public image route and types the file', async () => {
    const foodly = await load(false)
    const fetched = respond(jpeg, 200, 'application/octet-stream')
    expect((await foodly.getRecipeImage(image))?.type).toBe('image/jpeg')
    expect(String(fetched.mock.calls[0][0])).toMatch(/\/images\/abc$/)
  })

  it.each([
    ['a missing image', 404, 'application/json'],
    ['something that is no image', 200, 'text/html'],
  ])('is null for %s', async (_, status, type) => {
    const foodly = await load(false)
    respond('<html>', status, type)
    await expect(foodly.getRecipeImage(image)).resolves.toBeNull()
  })

  it('fails on a server error and without network', async () => {
    const foodly = await load(false)
    respond('', 503, 'text/plain')
    await expect(foodly.getRecipeImage(image)).rejects.toMatchObject({ status: 503 })
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('failed'))
    await expect(foodly.getRecipeImage(image)).rejects.toMatchObject({ name: 'NetworkError' })
  })
})

it('listRecipesForExport lists every visible recipe by name', async () => {
  const foodly = await load(true)
  const list = await foodly.listRecipesForExport()
  expect(list.length).toBeGreaterThan(5)
  expect(list.some((r) => r.owner === 1)).toBe(true)
  expect(list.some((r) => r.owner !== 1)).toBe(true)
  for (const r of list) expect(r.myRole).toMatch(/^(owner|editor|viewer)$/)
  // Shared only with a group (#600).
  expect(list.find((r) => r.id === 7)).toMatchObject({ viewers: [], viewerGroups: [2], myRole: 'viewer' })
})
