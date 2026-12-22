import { expect, it } from 'vitest'
import { selectedIds } from './selection'
import { recipe } from './testRecipes'

const list = [recipe({ id: 1, owner: 1 }), recipe({ id: 2, owner: 9 }), recipe({ id: 3, owner: 1 })]

it('takes the own, all visible or the picked recipes', () => {
  expect(selectedIds('own', list, new Set([2]), 1)).toEqual([1, 3])
  expect(selectedIds('all', list, new Set([2]), 1)).toEqual([1, 2, 3])
  expect(selectedIds('picked', list, new Set([2]), 1)).toEqual([2])
  expect(selectedIds('picked', [], new Set([2]), 1)).toEqual([2])
})
