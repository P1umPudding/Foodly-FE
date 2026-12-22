import { afterEach, describe, expect, it } from 'vitest'
import type { ShoppingListSummary } from '../api/protocol'
import { listToOpen, nameProblem, rememberLastList, withSummary } from './lists'

const summary = (id: number, name: string): ShoppingListSummary => ({
  id,
  name,
  groupId: null,
  openCount: 0,
  totalCount: 0,
  version: 1,
  updatedAt: '2026-12-16T18:00:00+00:00',
})

afterEach(() => localStorage.clear())

describe('nameProblem', () => {
  it('takes 1 to 60 characters after trimming', () => {
    expect(['', '   ', 'a', ` ${'x'.repeat(60)} `, 'x'.repeat(61)].map(nameProblem)).toEqual([
      'empty',
      'empty',
      null,
      null,
      'tooLong',
    ])
  })

  it('counts an emoji as one character, like the backend', () => {
    expect(nameProblem('🛒'.repeat(60))).toBeNull()
  })
})

describe('listToOpen', () => {
  const lists = [summary(4, 'Baumarkt'), summary(2, 'Woche')]

  it('is the list opened last, per user, while it exists', () => {
    rememberLastList(1, 2)
    expect(listToOpen(1, lists)).toBe(2)
    expect(listToOpen(9, lists)).toBe(4)
    expect(listToOpen(1, [lists[0]])).toBe(4)
  })

  it('is the first list without a last one, and null without lists', () => {
    expect(listToOpen(1, lists)).toBe(4)
    expect(listToOpen(1, [])).toBeNull()
  })
})

it('withSummary replaces or adds a list in the server’s order', () => {
  const lists = [summary(4, 'baumarkt'), summary(2, 'Woche')]
  expect(withSummary(lists, summary(3, 'Drogerie')).map((l) => l.id)).toEqual([4, 3, 2])
  expect(withSummary(lists, summary(4, 'Zoo')).map((l) => l.name)).toEqual(['Woche', 'Zoo'])
})
