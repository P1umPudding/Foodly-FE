import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dropTempStubData,
  mergeMyRating,
  moveTempStubData,
  readMyRating,
  setStubUser,
  sortByRating,
  stubStore,
  writeMyRating,
} from './stubs'
import { MY_NOTE_MAX, readMyNote, readNote, writeMyNote, writeNote } from './myNotes'
import { addCommentAs, readComments } from './comments'
import { assertRating } from './views'
import type { Recipe } from './protocol'

function recipe(id: number, rating: Recipe['rating'] = []): Recipe {
  return {
    id,
    owner: 1,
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
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
  }
}

beforeEach(() => {
  localStorage.clear()
  setStubUser(null)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('STUBBED register', () => {
  it('stubs ratings, personal notes, comments, my units, imported nutrition and recipe recognition in REST mode', async () => {
    vi.stubEnv('VITE_MOCK', '')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect([...STUBBED].sort()).toEqual(['comments', 'myNotes', 'myUnits', 'nutrition', 'ratings', 'recognizeRecipe'])
    expect(isStubbed('ratings')).toBe(true)
    expect(isStubbed('sharing')).toBe(false)
  })

  it('stubs nothing in mock mode', async () => {
    vi.stubEnv('VITE_MOCK', '1')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect(STUBBED.size).toBe(0)
    expect(isStubbed('ratings')).toBe(false)
  })
})

describe('stubStore', () => {
  it('prefixes keys with foodly.stub.', () => {
    stubStore.write('x', { a: 1 })
    expect(localStorage.getItem('foodly.stub.x')).toBe('{"a":1}')
    expect(stubStore.read('x', {})).toEqual({ a: 1 })
  })

  it('falls back on missing, corrupt or non-object JSON', () => {
    const fallback = { fb: true }
    expect(stubStore.read('missing', fallback)).toBe(fallback)
    for (const raw of ['{nope', 'null', '5', '"x"', '[]']) {
      localStorage.setItem('foodly.stub.bad', raw)
      expect(stubStore.read('bad', fallback)).toBe(fallback)
    }
  })

  it('treats stored values of the wrong shape as unrated', () => {
    setStubUser(7)
    for (const raw of ['[]', '{"7":"abc"}', '{"7":{"5":"4"}}', '{"7":{"5":99}}', '{"7":{"5":2.5}}']) {
      localStorage.setItem('foodly.stub.ratings', raw)
      expect(readMyRating(5)).toBeNull()
    }
    localStorage.setItem('foodly.stub.ratings', '{"7":"abc"}')
    writeMyRating(5, 4)
    expect(JSON.parse(localStorage.getItem('foodly.stub.ratings')!)).toEqual({ '7': { '5': 4 } })
  })

  it('turns a failed write into a readable error', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => stubStore.write('x', 1)).toThrow('Konnte nicht im Browser gespeichert werden')
  })
})

describe('rating stub', () => {
  it('keeps ratings per user', () => {
    setStubUser(7)
    writeMyRating(5, 4)
    setStubUser(8)
    expect(readMyRating(5)).toBeNull()
    writeMyRating(5, 2)
    expect(JSON.parse(localStorage.getItem('foodly.stub.ratings')!)).toEqual({ '7': { '5': 4 }, '8': { '5': 2 } })
  })

  it('clears only the own entry', () => {
    setStubUser(7)
    writeMyRating(5, 4)
    writeMyRating(6, 3)
    writeMyRating(5, null)
    expect(readMyRating(5)).toBeNull()
    expect(readMyRating(6)).toBe(3)
  })

  it('refuses to write without a current user', () => {
    expect(() => writeMyRating(5, 4)).toThrow()
  })

  it('merges nothing without a current user', () => {
    localStorage.setItem('foodly.stub.ratings', '{"7":{"5":4}}')
    const r = recipe(5)
    expect(mergeMyRating(r)).toBe(r)
  })

  it('merges nothing when there is no stored value', () => {
    setStubUser(7)
    const r = recipe(5, [{ user: 3, rating: 2 }])
    expect(mergeMyRating(r)).toBe(r)
  })

  it('replaces the own entry and keeps other users', () => {
    setStubUser(7)
    writeMyRating(5, 4)
    const merged = mergeMyRating(
      recipe(5, [
        { user: 3, rating: 2 },
        { user: 7, rating: 1 },
      ]),
    )
    expect(merged.rating).toEqual([
      { user: 3, rating: 2 },
      { user: 7, rating: 4 },
    ])
  })
})

describe('sortByRating', () => {
  const items = [recipe(1), recipe(2, [{ user: 7, rating: 2 }]), recipe(3, [{ user: 7, rating: 5 }])]

  it('sorts rated items by value, unrated last, in both directions', () => {
    expect(sortByRating(items, 'desc').map((r) => r.id)).toEqual([3, 2, 1])
    expect(sortByRating(items, 'asc').map((r) => r.id)).toEqual([2, 3, 1])
  })
})

describe('assertRating', () => {
  it('accepts whole stars 1–5 only', () => {
    for (const ok of [1, 3, 5]) expect(() => assertRating(ok)).not.toThrow()
    for (const bad of [0, 6, 2.5, NaN]) expect(() => assertRating(bad)).toThrow()
  })
})

describe('personal note stub', () => {
  it('stores notes per user and recipe and removes empty ones', () => {
    writeNote(1, 5, 'A')
    writeNote(2, 5, 'B')
    writeNote(1, 6, 'C')
    expect([readNote(1, 5), readNote(2, 5), readNote(1, 6), readNote(2, 6)]).toEqual(['A', 'B', 'C', ''])
    writeNote(1, 5, '  \n ')
    expect(JSON.parse(localStorage.getItem('foodly.stub.myNotes')!)).toEqual({ 1: { 6: 'C' }, 2: { 5: 'B' } })
  })

  it('clips to the maximum length and reads corrupt data as no note', () => {
    writeNote(1, 5, 'x'.repeat(MY_NOTE_MAX + 10))
    expect(readNote(1, 5)).toHaveLength(MY_NOTE_MAX)
    localStorage.setItem('foodly.stub.myNotes', JSON.stringify({ 1: { 5: 42 }, 2: 'oops' }))
    expect([readNote(1, 5), readNote(2, 5)]).toEqual(['', ''])
  })

  it('needs a signed-in user to write my note', () => {
    expect(readMyNote(5)).toBe('')
    expect(() => writeMyNote(5, 'x')).toThrow('Nicht angemeldet')
    setStubUser(3)
    writeMyNote(5, 'x')
    expect(readMyNote(5)).toBe('x')
  })
})

describe('stub data of recipes created offline (#452)', () => {
  it('moves rating and note of that user from the temp id to the real id', () => {
    setStubUser(7)
    writeMyRating(-1, 4)
    writeNote(7, -1, 'offline notiert')
    writeNote(8, -1, 'andere Person')

    moveTempStubData(7, -1, 42, { overwrite: true })
    expect(readMyRating(42)).toBe(4)
    expect(readMyRating(-1)).toBeNull()
    expect(readNote(7, 42)).toBe('offline notiert')
    expect(readNote(7, -1)).toBe('')
    expect(readNote(8, -1)).toBe('andere Person')
  })

  it('lets the temp entry win at upload, but not on a late re-run', () => {
    writeNote(7, -1, 'temp')
    writeNote(7, 42, 'real')
    moveTempStubData(7, -1, 42, { overwrite: false })
    expect(readNote(7, 42)).toBe('real')
    expect(readNote(7, -1)).toBe('')

    writeNote(7, -1, 'temp')
    moveTempStubData(7, -1, 42, { overwrite: true })
    expect(readNote(7, 42)).toBe('temp')
  })

  it('merges the comments into the real id without duplicates', () => {
    const before = addCommentAs(8, 42, 'schon da', new Date('2026-01-01'))
    const offline = addCommentAs(7, -1, 'offline', new Date('2026-01-02'))
    stubStore.write('comments', { ...stubStore.read('comments', {}), [-1]: [before, offline] })

    moveTempStubData(7, -1, 42, { overwrite: true })
    expect(readComments(42).map((c) => c.text)).toEqual(['schon da', 'offline'])
    expect(stubStore.read<Record<string, unknown>>('comments', {})[-1]).toBeUndefined()
  })

  it('writes nothing when the temp id holds no data', () => {
    const write = vi.spyOn(stubStore, 'write')
    moveTempStubData(7, -1, 42, { overwrite: true })
    expect(write).not.toHaveBeenCalled()
  })

  it('drops every temp-id entry of every user, and keeps the real ones', () => {
    setStubUser(7)
    writeMyRating(-1, 3)
    writeMyRating(5, 2)
    writeNote(7, -1, 'a')
    writeNote(8, -2, 'b')
    writeNote(8, 5, 'c')
    addCommentAs(7, -1, 'weg')
    addCommentAs(7, 5, 'bleibt')

    dropTempStubData()
    expect(readMyRating(-1)).toBeNull()
    expect(readMyRating(5)).toBe(2)
    expect(readNote(7, -1)).toBe('')
    expect(readNote(8, -2)).toBe('')
    expect(readNote(8, 5)).toBe('c')
    expect(readComments(-1)).toEqual([])
    expect(readComments(5).map((c) => c.text)).toEqual(['bleibt'])
  })
})
