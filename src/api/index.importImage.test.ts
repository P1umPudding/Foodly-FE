// foodly.importImage (#394): the source's image is downloaded, then uploaded like a picked photo; mock mode fetches
// nothing.
import { afterEach, describe, expect, it, vi } from 'vitest'

const fetchImportImage = vi.hoisted(() => vi.fn())
vi.mock('./importPage', () => ({ fetchImportImage }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  fetchImportImage.mockReset()
})

async function load(mock: boolean) {
  vi.stubEnv('VITE_MOCK', mock ? '1' : '')
  vi.resetModules()
  const api = await import('./index')
  if (mock) await api.bootstrap()
  return api.foodly
}

const url = 'https://img.example.org/a.jpg'
const jpeg = new Blob(['x'], { type: 'image/jpeg' })

describe('importImage', () => {
  it('REST: uploads the downloaded image', async () => {
    const foodly = await load(false)
    fetchImportImage.mockResolvedValue(jpeg)
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValue({ id: 9 } as never)
    const signal = new AbortController().signal

    await expect(foodly.importImage(url, signal)).resolves.toEqual({ id: 9 })
    expect(fetchImportImage).toHaveBeenCalledWith(url, signal)
    expect(upload).toHaveBeenCalledWith(jpeg)
  })

  it('REST: a failed upload fails the import', async () => {
    const foodly = await load(false)
    fetchImportImage.mockResolvedValue(jpeg)
    vi.spyOn(foodly, 'uploadImage').mockRejectedValue(new Error('500'))

    await expect(foodly.importImage(url, new AbortController().signal)).rejects.toThrow('500')
  })

  it('REST: uploads nothing once the caller gave up during the download', async () => {
    const foodly = await load(false)
    const controller = new AbortController()
    fetchImportImage.mockImplementation(() => {
      controller.abort()
      return Promise.resolve(jpeg)
    })
    const upload = vi.spyOn(foodly, 'uploadImage')

    await expect(foodly.importImage(url, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(upload).not.toHaveBeenCalled()
  })

  it('mock: stores a mock upload without touching the network', async () => {
    const foodly = await load(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const image = await foodly.importImage(url, new AbortController().signal)

    expect(typeof image.id).toBe('number')
    expect(fetchImportImage).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
