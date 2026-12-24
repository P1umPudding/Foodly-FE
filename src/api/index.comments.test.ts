// Recipe comments against the backend (#478), with a fake server behind fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecipeCommentWire } from './protocol'

function json(body: unknown, status = 200): Response {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body } as unknown as Response
}

let comments: RecipeCommentWire[]
let nextId: number

beforeEach(() => {
  localStorage.clear()
  nextId = 1
  // 120 comments: the list spans two pages of 100.
  comments = Array.from({ length: 120 }, (_, i) => ({
    id: nextId++,
    user: i === 0 ? 8 : 7,
    text: `c${i}`,
    createdAt: '2026-12-14T10:00:00+00:00',
  }))
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    if (url.pathname.endsWith('/users/me')) return json({ id: 7, name: 'Me', profilePicture: null })
    if (url.pathname === '/api/v1/recipes/5/comments' && method === 'GET') {
      const page = Number(url.searchParams.get('page'))
      const limit = Number(url.searchParams.get('limit'))
      const data = comments.slice((page - 1) * limit, page * limit)
      return json({ data, cursor: page * limit < comments.length ? String(page + 1) : null })
    }
    if (url.pathname === '/api/v1/recipes/5/comments' && method === 'POST') {
      const text = (JSON.parse(String(init?.body)) as { text: string }).text.trim()
      const comment = { id: nextId++, user: 7, text, createdAt: '2026-12-14T11:00:00+00:00' }
      comments.push(comment)
      return json(comment, 201)
    }
    const del = url.pathname.match(/^\/api\/v1\/recipes\/5\/comments\/(\d+)$/)
    if (del && method === 'DELETE') {
      const target = comments.find((c) => c.id === Number(del[1]))
      if (!target) return json({ error: { code: 'NOT_FOUND', message: 'Comment not found' } }, 404)
      if (target.user !== 7) return json({ error: { code: 'FORBIDDEN', message: 'Access denied' } }, 403)
      comments = comments.filter((c) => c !== target)
      return { ok: true, status: 204 } as Response
    }
    throw new Error(`unexpected fetch ${method} ${url.pathname}`)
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

describe('REST comments', () => {
  it('loads every page, with string ids', async () => {
    const foodly = await load()
    const list = await foodly.listComments(5)
    expect(list).toHaveLength(120)
    expect(list[0]).toEqual({ id: '1', user: 8, text: 'c0', createdAt: '2026-12-14T10:00:00+00:00' })
    expect(list[119].text).toBe('c119')
  })

  it('adds and deletes; a refused delete is an ApiError 403', async () => {
    const foodly = await load()
    const added = await foodly.addComment(5, '  Lecker!  ')
    expect(added).toEqual({ id: '121', user: 7, text: 'Lecker!', createdAt: '2026-12-14T11:00:00+00:00' })
    await foodly.deleteComment(5, added.id)
    expect(comments.some((c) => c.id === 121)).toBe(false)

    await expect(foodly.deleteComment(5, '1')).rejects.toMatchObject({ name: 'ApiError', status: 403 })
    expect(localStorage.getItem('foodly.stub.comments')).toBeNull()
  })
})
