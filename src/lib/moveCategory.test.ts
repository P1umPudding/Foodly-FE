import { describe, expect, it } from 'vitest'
import { dropIndex, moveCategory, moveCategoryTo } from './moveCategory'

describe('moveCategory', () => {
  const ids = [1, 2, 3, 4]

  it('moves a middle element up', () => {
    expect(moveCategory(ids, 3, -1)).toEqual([1, 3, 2, 4])
  })

  it('moves a middle element down', () => {
    expect(moveCategory(ids, 2, 1)).toEqual([1, 3, 2, 4])
  })

  it('leaves the order unchanged when the first element moves up', () => {
    expect(moveCategory(ids, 1, -1)).toEqual(ids)
  })

  it('leaves the order unchanged when the last element moves down', () => {
    expect(moveCategory(ids, 4, 1)).toEqual(ids)
  })

  it('leaves the order unchanged for an unknown id', () => {
    expect(moveCategory(ids, 9, 1)).toEqual(ids)
  })

  it('returns a new array and leaves the input alone', () => {
    const input = [1, 2]
    const result = moveCategory(input, 1, 1)
    expect(result).toEqual([2, 1])
    expect(input).toEqual([1, 2])
    expect(moveCategory(input, 1, -1)).not.toBe(input)
  })
})

describe('moveCategoryTo', () => {
  it('moves the first to the third position', () => {
    expect(moveCategoryTo([1, 2, 3, 4], 1, 2)).toEqual([2, 3, 1, 4])
  })

  it('moves up and clamps out-of-range targets', () => {
    expect(moveCategoryTo([1, 2, 3], 3, 0)).toEqual([3, 1, 2])
    expect(moveCategoryTo([1, 2, 3], 1, 9)).toEqual([2, 3, 1])
    expect(moveCategoryTo([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
  })

  it('leaves the order for an unknown id', () => {
    expect(moveCategoryTo([1, 2], 7, 0)).toEqual([1, 2])
  })
})

describe('dropIndex', () => {
  const mids = [25, 75, 125, 175]

  it('counts the other rows above the pointer', () => {
    expect(dropIndex(mids, 0, 140)).toBe(2)
    expect(dropIndex(mids, 0, 10)).toBe(0)
    expect(dropIndex(mids, 3, 10)).toBe(0)
    expect(dropIndex(mids, 1, 400)).toBe(3)
  })

  it('stays in place between its neighbours', () => {
    expect(dropIndex(mids, 1, 60)).toBe(1)
  })
})
