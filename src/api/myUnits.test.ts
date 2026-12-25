// The units of the user's own recipes (GET /users/me/units, #478) for the glossary filter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function json(body: unknown): Response {
  return { ok: true, status: 200, headers: new Headers(), json: async () => body } as unknown as Response
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.endsWith('/users/me')) return json({ id: 7, name: 'Me', profilePicture: null })
    if (url.endsWith('/users/me/units')) return json({ data: ['EL', 'g', 'Prise'] })
    throw new Error(`unexpected fetch ${url}`)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('REST own units', () => {
  it('reads the list from the endpoint', async () => {
    vi.stubEnv('VITE_MOCK', '')
    vi.resetModules()
    const { foodly } = await import('./index')
    await foodly.me()
    expect(await foodly.listMyUnits()).toEqual(['EL', 'g', 'Prise'])
    expect(localStorage.getItem('foodly.stub.myUnits')).toBeNull()
  })
})
