// foodly.importImage (#394): REST asks the backend to download and store the image (POST /import/image, #478); mock
// mode fetches nothing.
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

const url = 'https://img.example.org/a.jpg'
const stored = { id: 9, hash: 'a'.repeat(64), name: null }
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('importImage', () => {
  it('REST: the backend downloads and stores the image', async () => {
    const foodly = await load(false)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(201, stored))
    const upload = vi.spyOn(foodly, 'uploadImage')

    await expect(foodly.importImage(url, new AbortController().signal)).resolves.toEqual(stored)
    const [path, init] = fetchSpy.mock.calls[0]
    expect(String(path)).toMatch(/\/import\/image$/)
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ url }) })
    expect(upload).not.toHaveBeenCalled()
  })

  it('REST: a refusal fails the import', async () => {
    const foodly = await load(false)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json(422, { error: { code: 'IMPORT_BLOCKED', message: 'blocked' } }),
    )
    await expect(foodly.importImage(url, new AbortController().signal)).rejects.toMatchObject({ status: 422 })
  })

  it('REST: hands nothing over once the caller gave up', async () => {
    const foodly = await load(false)
    const controller = new AbortController()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      controller.abort()
      return json(201, stored)
    })
    await expect(foodly.importImage(url, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('mock: stores a mock upload without touching the network', async () => {
    const foodly = await load(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const image = await foodly.importImage(url, new AbortController().signal)

    expect(typeof image.id).toBe('number')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
