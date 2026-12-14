import { describe, expect, it } from 'vitest'
import { mockRequest } from './index'

describe('mock personal note', () => {
  it('keeps the note in memory, not in the stub storage; an empty text deletes it', async () => {
    localStorage.clear()
    expect(await mockRequest('myNote.get', { id: 5 })).toBe('')
    await mockRequest('myNote.set', { id: 5, text: ' Mehr Zitrone ' })
    expect(await mockRequest('myNote.get', { id: 5 })).toBe('Mehr Zitrone')
    expect(localStorage.getItem('foodly.stub.myNotes')).toBeNull()
    await mockRequest('myNote.set', { id: 5, text: '' })
    expect(await mockRequest('myNote.get', { id: 5 })).toBe('')
  })
})
