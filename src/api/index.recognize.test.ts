// foodly.recognizeRecipe: the mock answers an example, REST is a stub with an empty result (Backend #28).
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load(mock: boolean) {
  vi.stubEnv('VITE_MOCK', mock ? '1' : '')
  vi.resetModules()
  const [api, stubs] = await Promise.all([import('./index'), import('./stubs')])
  if (mock) await api.bootstrap()
  return { foodly: api.foodly, stubs }
}

const photo = new Blob(['x'], { type: 'image/jpeg' })

describe('recognizeRecipe', () => {
  it('mock: answers the example recipe after a moment', async () => {
    const { foodly, stubs } = await load(true)
    expect(stubs.isStubbed('recognizeRecipe')).toBe(false)
    vi.useFakeTimers()
    const result = foodly.recognizeRecipe(photo)
    await vi.advanceTimersByTimeAsync(1000)
    const recognized = await result
    expect(recognized.name).toBe('Linsensuppe mit Kokos')
    expect(recognized.ingredients).toContain('200 g rote Linsen')
    expect(recognized.steps).toHaveLength(4)
  })

  it('REST: a stub with an empty result, without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { foodly, stubs } = await load(false)
    expect(stubs.isStubbed('recognizeRecipe')).toBe(true)
    expect(await foodly.recognizeRecipe(photo)).toEqual({ name: '', ingredients: [], steps: [] })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
