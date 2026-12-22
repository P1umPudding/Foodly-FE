import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { ShoppingItem, ShoppingList } from '../api/protocol'
import { useShoppingList } from './useShoppingList'

const list = (id: number, version: number, checked: boolean): ShoppingList => ({
  id,
  name: `L${id}`,
  groupId: null,
  version,
  createdBy: 1,
  updatedAt: '',
  items: [{ id: id * 10, name: 'Butter', checked } as ShoppingItem],
})

afterEach(() => vi.restoreAllMocks())

it('keeps a saved tick when the list is loaded again with the state before it', async () => {
  const loads: ((l: ShoppingList) => void)[] = []
  vi.spyOn(foodly.shopping, 'get').mockImplementation(
    (() => new Promise((resolve) => loads.push(resolve))) as typeof foodly.shopping.get,
  )
  let answer: (l: ShoppingList) => void = () => {}
  vi.spyOn(foodly.shopping, 'updateItem').mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const { result, rerender } = renderHook(({ id }) => useShoppingList(id, 1), { initialProps: { id: 4 } })
  await act(async () => loads[0](list(4, 1, false)))
  act(() => result.current.setChecked(4, { id: 40, name: 'Butter' }, true))
  rerender({ id: 2 })
  rerender({ id: 4 })
  await act(async () => answer(list(4, 2, true)))
  await act(async () => loads[2](list(4, 1, false)))
  await waitFor(() => expect(result.current.data?.items[0].checked).toBe(true))
})
