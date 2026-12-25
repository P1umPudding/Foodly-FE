import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { ShoppingItem, ShoppingItemInput, ShoppingList } from '../api/protocol'
import { forgetDoubts, LIST_FULL, sendItems } from './sendItems'

const items = (n: number): ShoppingItemInput[] => Array.from({ length: n }, (_, i) => ({ name: `Artikel ${i}` }))
const refusal = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)
let list: ShoppingList
const stored = (n: number) => {
  list = {
    ...list,
    version: list.version + 1,
    items: [...list.items, ...Array.from({ length: n }, () => ({}) as ShoppingItem)],
  }
  return list
}
const get = () => vi.mocked(foodly.shopping.getLive)
const add = () => vi.mocked(foodly.shopping.addItems)

beforeEach(() => {
  forgetDoubts()
  list = { id: 4, name: 'WG', groupId: null, version: 1, createdBy: 1, updatedAt: '', items: [] }
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async () => list)
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (_, batch) => stored(batch.length))
})
afterEach(() => vi.restoreAllMocks())

it('sends more than 200 in several calls', async () => {
  expect(await sendItems(4, items(450))).toMatchObject({ status: 'done', added: 450 })
  expect(add().mock.calls.map(([, batch]) => batch.length)).toEqual([200, 200, 50])
})

it('says how many are stored after an error in the second call', async () => {
  add()
    .mockImplementationOnce(async (_, batch) => stored(batch.length))
    .mockRejectedValueOnce(new ApiError('nein', 400, 'BAD_REQUEST'))
  expect(await sendItems(4, items(250))).toMatchObject({ reason: 'refused', added: 200, list: { version: 2 } })
})

it('says when the list is full or gone', async () => {
  add().mockRejectedValueOnce(refusal('a list holds at most 500 items'))
  expect(await sendItems(4, items(2))).toMatchObject({ reason: 'refused', message: LIST_FULL })
  get().mockRejectedValueOnce(new ApiError('weg', 404, 'NOT_FOUND'))
  expect(await sendItems(4, items(2))).toMatchObject({ reason: 'gone' })
})

it('adds the items without a plan entry or recipe that is gone since the preview', async () => {
  add()
    .mockRejectedValueOnce(refusal('items.mealPlanEntryId: not an entry of your plans for this recipe'))
    .mockRejectedValueOnce(refusal('items.recipeId: you cannot see this recipe'))
  expect(await sendItems(4, [{ name: 'Mehl', recipeId: 3, mealPlanEntryId: 9 }])).toMatchObject({ status: 'done' })
  expect(add().mock.calls.map(([, batch]) => batch[0])).toEqual([
    { name: 'Mehl', recipeId: 3, mealPlanEntryId: 9 },
    { name: 'Mehl', recipeId: 3 },
    { name: 'Mehl' },
  ])
})

it('does not send onto a list a send is still running for', async () => {
  let answer = () => {}
  add().mockImplementationOnce((_, batch) => new Promise((resolve) => (answer = () => resolve(stored(batch.length)))))
  const first = sendItems(4, items(2))
  await vi.waitFor(() => expect(add()).toHaveBeenCalled())
  expect(await sendItems(4, items(2))).toMatchObject({ reason: 'refused', added: 0 })
  answer()
  expect(await first).toMatchObject({ status: 'done' })
  expect(add()).toHaveBeenCalledTimes(1)
  expect(await sendItems(4, items(1))).toMatchObject({ status: 'done' })
})

describe('a request that breaks off without an answer', () => {
  it('is never sent again by itself; the next attempt goes through while the list is unchanged', async () => {
    add().mockRejectedValueOnce(new NetworkError('weg'))
    expect(await sendItems(4, items(3))).toMatchObject({ reason: 'unsure', added: 0 })
    expect(add()).toHaveBeenCalledTimes(1)
    expect(await sendItems(4, items(3))).toMatchObject({ status: 'done', added: 3 })
  })

  it.each([new NetworkError('weg'), new ApiError('Gateway Timeout', 504, 'HTTP')])(
    'asks when the list changed since, and sends only once confirmed (%s)',
    async (error) => {
      add().mockRejectedValueOnce(error)
      await sendItems(4, items(3))
      // Stored after all, only after the request had broken off.
      stored(3)
      expect(await sendItems(4, items(3))).toMatchObject({ reason: 'changed', list: { version: 2 } })
      expect(await sendItems(4, items(3))).toMatchObject({ reason: 'changed' })
      expect(add()).toHaveBeenCalledTimes(1)
      expect(await sendItems(4, items(3), { confirmed: true })).toMatchObject({ status: 'done', added: 3 })
      expect(await sendItems(4, items(1))).toMatchObject({ status: 'done' })
    },
  )

  it('keeps the doubt while there is no connection', async () => {
    add().mockRejectedValueOnce(new NetworkError('weg'))
    await sendItems(4, items(3))
    get().mockRejectedValueOnce(new NetworkError('weg'))
    expect(await sendItems(4, items(3))).toMatchObject({ reason: 'unsure' })
    stored(3)
    expect(await sendItems(4, items(3))).toMatchObject({ reason: 'changed' })
  })
})

describe('a takeover of which only a part arrived (#912)', () => {
  const failSecond = (error: Error) =>
    add()
      .mockImplementationOnce(async (_, batch) => stored(batch.length))
      .mockRejectedValueOnce(error)

  it.each([
    new NetworkError('weg'),
    new ApiError('nein', 400, 'BAD_REQUEST'),
    refusal('a list holds at most 500 items'),
  ])('asks before everything is sent again, although the list is unchanged (%s)', async (error) => {
    failSecond(error)
    expect(await sendItems(4, items(250))).toMatchObject({ status: 'failed', added: 200 })
    expect(await sendItems(4, items(250))).toMatchObject({ reason: 'changed', added: 0, list: { version: 2 } })
    expect(add()).toHaveBeenCalledTimes(2)

    expect(await sendItems(4, items(250), { confirmed: true })).toMatchObject({ status: 'done', added: 250 })
    expect(await sendItems(4, items(3))).toMatchObject({ status: 'done' })
  })

  it('sends the rest without asking, and asks again if that fails and everything is to be sent', async () => {
    failSecond(new NetworkError('weg'))
    await sendItems(4, items(250))
    add().mockRejectedValueOnce(new NetworkError('weg'))
    expect(await sendItems(4, items(50), { rest: true })).toMatchObject({ reason: 'unsure', added: 0 })
    expect(await sendItems(4, items(250))).toMatchObject({ reason: 'changed' })
    expect(await sendItems(4, items(50), { rest: true })).toMatchObject({ status: 'done', added: 50 })
    expect(await sendItems(4, items(3))).toMatchObject({ status: 'done' })
  })

  it('says that a part is there for sure, also when the list changed since', async () => {
    failSecond(new NetworkError('weg'))
    await sendItems(4, items(250))
    stored(50)
    const result = await sendItems(4, items(250))
    expect(result).toMatchObject({ reason: 'changed' })
    expect('message' in result && result.message).toContain('Ein Teil der Artikel steht schon auf der Liste.')
  })

  it('leaves other lists alone', async () => {
    failSecond(new NetworkError('weg'))
    await sendItems(4, items(250))
    expect(await sendItems(5, items(3))).toMatchObject({ status: 'done' })
  })
})
