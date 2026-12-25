// The personal note against the backend (GET/PUT /recipes/{id}/notes/me, #478), with a fake server behind fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function json(body: unknown, status = 200): Response {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body } as unknown as Response
}

let notes: Map<number, string>
let calls: string[]

beforeEach(() => {
  localStorage.clear()
  notes = new Map()
  calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url.replace(/^.*\/api\/v1/, '')}`)
    if (url.endsWith('/users/me')) return json({ id: 7, name: 'Me', profilePicture: null })
    const note = url.match(/\/recipes\/(\d+)\/notes\/me$/)
    if (note) {
      const id = Number(note[1])
      if (id === 99) return json({ error: { code: 'FORBIDDEN', message: 'Access denied' } }, 403)
      if (method === 'PUT') {
        const text = (JSON.parse(String(init?.body)) as { text: string }).text.trim()
        if (text === '') notes.delete(id)
        else notes.set(id, text)
      }
      const text = notes.get(id)
      return json(text ? { text, updatedAt: '2026-12-14T10:00:00+00:00' } : { text: '', updatedAt: null })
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
  const { foodly } = await import('./index')
  await foodly.me()
  return foodly
}

describe('REST personal note', () => {
  it('reads and writes through the endpoint; an empty text deletes the note', async () => {
    const foodly = await load()
    expect(await foodly.getMyNote(5)).toBe('')
    await foodly.setMyNote(5, 'Weniger Salz')
    expect(await foodly.getMyNote(5)).toBe('Weniger Salz')
    await foodly.setMyNote(5, '   ')
    expect(await foodly.getMyNote(5)).toBe('')
    expect(calls.filter((c) => c.includes('/notes/'))).toEqual([
      'GET /recipes/5/notes/me',
      'PUT /recipes/5/notes/me',
      'GET /recipes/5/notes/me',
      'PUT /recipes/5/notes/me',
      'GET /recipes/5/notes/me',
    ])
    expect(localStorage.getItem('foodly.stub.myNotes')).toBeNull()
  })

  it('surfaces a refusal as ApiError', async () => {
    const foodly = await load()
    await expect(foodly.getMyNote(99)).rejects.toMatchObject({ name: 'ApiError', status: 403 })
  })
})
