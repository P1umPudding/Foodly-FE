import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dropTempStubData, moveTempStubData, setStubUser, stubStore } from './stubs'
import { MY_NOTE_MAX, readMyNote, readNote, writeMyNote, writeNote } from './myNotes'
import { addCommentAs, readComments } from './comments'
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
  it('stubs personal notes, comments, my units and recipe recognition in REST mode', async () => {
    vi.stubEnv('VITE_MOCK', '')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect([...STUBBED].sort()).toEqual(['comments', 'myNotes', 'myUnits', 'recognizeRecipe'])
    expect(isStubbed('myNotes')).toBe(true)
    expect(isStubbed('sharing')).toBe(false)
  })

  it('stubs nothing in mock mode', async () => {
    vi.stubEnv('VITE_MOCK', '1')
    vi.resetModules()
    const { STUBBED, isStubbed } = await import('./stubs')
    expect(STUBBED.size).toBe(0)
    expect(isStubbed('myNotes')).toBe(false)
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
  it('moves the note of that user from the temp id to the real id', () => {
    writeNote(7, -1, 'offline notiert')
    writeNote(8, -1, 'andere Person')

    moveTempStubData(7, -1, 42)
    expect(readNote(7, 42)).toBe('offline notiert')
    expect(readNote(7, -1)).toBe('')
    expect(readNote(8, -1)).toBe('andere Person')
  })

  it('lets the temp entry win over one the real id already holds', () => {
    writeNote(7, -1, 'temp')
    writeNote(7, 42, 'real')
    moveTempStubData(7, -1, 42)
    expect(readNote(7, 42)).toBe('temp')
    expect(readNote(7, -1)).toBe('')
  })

  it('merges the comments into the real id without duplicates', () => {
    const before = addCommentAs(8, 42, 'schon da', new Date('2026-01-01'))
    const offline = addCommentAs(7, -1, 'offline', new Date('2026-01-02'))
    stubStore.write('comments', { ...stubStore.read('comments', {}), [-1]: [before, offline] })

    moveTempStubData(7, -1, 42)
    expect(readComments(42).map((c) => c.text)).toEqual(['schon da', 'offline'])
    expect(stubStore.read<Record<string, unknown>>('comments', {})[-1]).toBeUndefined()
  })

  it('writes nothing when the temp id holds no data', () => {
    const write = vi.spyOn(stubStore, 'write')
    moveTempStubData(7, -1, 42)
    expect(write).not.toHaveBeenCalled()
  })

  it('drops every temp-id entry of every user, and keeps the real ones', () => {
    writeNote(7, -1, 'a')
    writeNote(8, -2, 'b')
    writeNote(8, 5, 'c')
    addCommentAs(7, -1, 'weg')
    addCommentAs(7, 5, 'bleibt')

    dropTempStubData()
    expect(readNote(7, -1)).toBe('')
    expect(readNote(8, -2)).toBe('')
    expect(readNote(8, 5)).toBe('c')
    expect(readComments(-1)).toEqual([])
    expect(readComments(5).map((c) => c.text)).toEqual(['bleibt'])
  })
})
