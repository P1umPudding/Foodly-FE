import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dropTempStubData, setStubUser, stubStore, takeTempNoteAndComments } from './stubs'
import { MY_NOTE_MAX, readTempNote, writeTempNote } from './myNotes'
import { addTempComment, deleteTempComment, readTempComments } from './comments'
import { assertRating } from './views'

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
  it('stubs recipe recognition and the planer in REST mode', async () => {
    vi.stubEnv('VITE_MOCK', '')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect([...STUBBED].sort()).toEqual(['mealPlan', 'recognizeRecipe'])
    expect(isStubbed('recognizeRecipe')).toBe(true)
    expect(isStubbed('mealPlan')).toBe(true)
    expect(isStubbed('sharing')).toBe(false)
  })

  it('stubs nothing in mock mode', async () => {
    vi.stubEnv('VITE_MOCK', '1')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect(STUBBED.size).toBe(0)
    expect(isStubbed('recognizeRecipe')).toBe(false)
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

  it('turns a failed write into a readable error', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => stubStore.write('x', 1)).toThrow('Konnte nicht im Browser gespeichert werden')
  })
})

describe('assertRating', () => {
  it('accepts quarter stars 1–5 only', () => {
    for (const ok of [1, 1.25, 2.5, 3, 4.25, 4.75, 5]) expect(() => assertRating(ok)).not.toThrow()
    for (const bad of [0, 0.75, 4.3, 5.25, 6, 2.1, NaN]) expect(() => assertRating(bad)).toThrow()
  })
})

describe('note and comments of a recipe created offline (#452)', () => {
  it('keeps the note per user and temp id, trimmed and clipped; empty removes it', () => {
    expect(readTempNote(-1)).toBe('')
    expect(() => writeTempNote(-1, 'x')).toThrow('Nicht angemeldet')
    setStubUser(1)
    writeTempNote(-1, ' A ')
    writeTempNote(-2, 'x'.repeat(MY_NOTE_MAX + 10))
    setStubUser(2)
    expect(readTempNote(-1)).toBe('')
    setStubUser(1)
    expect([readTempNote(-1), readTempNote(-2).length]).toEqual(['A', MY_NOTE_MAX])
    writeTempNote(-1, '  \n ')
    expect(readTempNote(-1)).toBe('')
    localStorage.setItem('foodly.stub.myNotes', JSON.stringify({ 1: { [-1]: 42 } }))
    expect(readTempNote(-1)).toBe('')
  })

  it('adds and deletes comments under the temp id, oldest first', () => {
    setStubUser(7)
    const second = addTempComment(-1, ' zwei ', new Date('2026-01-02'))
    addTempComment(-1, 'eins', new Date('2026-01-01'))
    expect(() => addTempComment(-1, '   ')).toThrow('Kommentar ist leer')
    expect(readTempComments(-1).map((c) => c.text)).toEqual(['eins', 'zwei'])
    deleteTempComment(-1, second.id)
    expect(readTempComments(-1).map((c) => c.text)).toEqual(['eins'])
  })

  it('hands over and removes the note and comments of the temp id, leaving other users and ids alone', () => {
    setStubUser(8)
    writeTempNote(-1, 'andere Person')
    setStubUser(7)
    writeTempNote(-1, 'offline notiert')
    addTempComment(-1, 'später', new Date('2026-01-02'))
    addTempComment(-1, 'früher', new Date('2026-01-01'))
    addTempComment(-2, 'anderes Rezept')

    expect(takeTempNoteAndComments(7, -1)).toEqual({ note: 'offline notiert', comments: ['früher', 'später'] })
    expect(readTempNote(-1)).toBe('')
    expect(readTempComments(-1)).toEqual([])
    expect(readTempComments(-2)).toHaveLength(1)
    setStubUser(8)
    expect(readTempNote(-1)).toBe('andere Person')
    expect(takeTempNoteAndComments(7, -3)).toEqual({ note: '', comments: [] })
  })

  it('drops every temp-id entry of every user', () => {
    setStubUser(7)
    writeTempNote(-1, 'a')
    addTempComment(-1, 'weg')
    setStubUser(8)
    writeTempNote(-2, 'b')

    dropTempStubData()
    expect(readTempNote(-2)).toBe('')
    setStubUser(7)
    expect(readTempNote(-1)).toBe('')
    expect(readTempComments(-1)).toEqual([])
  })
})
