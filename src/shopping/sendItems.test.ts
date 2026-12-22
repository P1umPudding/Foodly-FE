import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { ShoppingItem, ShoppingItemInput, ShoppingList } from '../api/protocol'
import { LIST_FULL, sendItems, startSending } from './sendItems'

const items = (n: number): ShoppingItemInput[] => Array.from({ length: n }, (_, i) => ({ name: `Artikel ${i}` }))
let list: ShoppingList
const stored = (n: number) => {
  list = {
    ...list,
    version: list.version + 1,
    items: [...list.items, ...Array.from({ length: n }, () => ({}) as ShoppingItem)],
  }
  return list
}
const get = () => vi.mocked(foodly.shopping.get)
const add = () => vi.mocked(foodly.shopping.addItems)

beforeEach(() => {
  list = { id: 4, name: 'WG', groupId: null, version: 1, createdBy: 1, updatedAt: '', items: [] }
  vi.spyOn(foodly.shopping, 'get').mockImplementation(async () => list)
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (_, batch) => stored(batch.length))
})
afterEach(() => vi.restoreAllMocks())

it('sends more than 200 in several calls', async () => {
  expect(await sendItems(4, startSending(items(450)))).toMatchObject({ status: 'done', added: 450, rest: [] })
  expect(add().mock.calls.map(([, batch]) => batch.length)).toEqual([200, 200, 50])
})

it('keeps what is left after an error in the second call, and a retry sends only that', async () => {
  add()
    .mockImplementationOnce(async (_, batch) => stored(batch.length))
    .mockRejectedValueOnce(new ApiError('nein', 400, 'BAD_REQUEST'))
  const first = await sendItems(4, startSending(items(250)))
  expect(first).toMatchObject({ status: 'failed', reason: 'error', added: 200, doubtSince: null })
  expect(first.rest).toHaveLength(50)
  expect(await sendItems(4, first)).toMatchObject({ status: 'done', added: 250 })
  expect(add().mock.calls[2][1][0].name).toBe('Artikel 200')
})

it('says when the list is full or gone', async () => {
  stored(499)
  add().mockRejectedValueOnce(new ApiError('too many', 422, 'UNPROCESSABLE'))
  expect(await sendItems(4, startSending(items(2)))).toMatchObject({ reason: 'full', message: LIST_FULL })
  get().mockRejectedValueOnce(new ApiError('weg', 404, 'NOT_FOUND'))
  expect(await sendItems(4, startSending(items(2)))).toMatchObject({ reason: 'gone' })
})

describe('a request that breaks off without an answer', () => {
  it('is never sent again by itself; an unchanged list makes the retry safe', async () => {
    add().mockRejectedValueOnce(new NetworkError('weg'))
    const first = await sendItems(4, startSending(items(3)))
    expect(first).toMatchObject({ reason: 'error', added: 0, doubtSince: null })
    expect(add()).toHaveBeenCalledTimes(1)
  })
  it('asks when the list changed, and sends only once confirmed', async () => {
    add().mockImplementationOnce(async () => {
      stored(3)
      throw new NetworkError('weg')
    })
    const first = await sendItems(4, startSending(items(3)))
    expect(first).toMatchObject({ reason: 'changed', added: 0, doubtSince: 1 })
    expect(await sendItems(4, first)).toMatchObject({ reason: 'changed' })
    expect(add()).toHaveBeenCalledTimes(1)
    expect(await sendItems(4, first, { confirmed: true })).toMatchObject({ status: 'done', added: 3 })
  })
  it('keeps the doubt while there is no connection', async () => {
    add().mockImplementationOnce(async () => {
      stored(3)
      get().mockRejectedValueOnce(new NetworkError('weg'))
      throw new NetworkError('weg')
    })
    const first = await sendItems(4, startSending(items(3)))
    expect(first).toMatchObject({ reason: 'error', doubtSince: 1 })
    expect(await sendItems(4, first)).toMatchObject({ reason: 'changed' })
    expect(add()).toHaveBeenCalledTimes(1)
  })
})
