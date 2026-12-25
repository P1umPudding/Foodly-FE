// The standard slots of the personal plan (1 to 3) and of the groups 4 (41 to 43) and 5 (51 to 53).
import { fireEvent, screen } from '@testing-library/react'
import { standardSlots } from '../api/mealPlan'
import type { Meal, MealSlot } from '../api/protocol'
import { slotRows } from '../planner/slots'

const slotsOf = (groupId: number | null, from: number): MealSlot[] =>
  standardSlots(groupId, () => from++).map(({ standardMeal: _, ...slot }) => ({ ...slot, entryCount: 0 }))

export const mealSlots: MealSlot[] = [...slotsOf(null, 1), ...slotsOf(4, 41), ...slotsOf(5, 51)]

export const slotIdOf = (meal: Meal, groupId: number | null = null) =>
  mealSlots.filter((s) => s.groupId === groupId)[['breakfast', 'lunch', 'dinner'].indexOf(meal)].id

// The rows of the personal plan and of „Alle“, and the slots as a finished request.
export const myRows = slotRows(mealSlots, ['me'], [])
export const allRows = slotRows(mealSlots, 'all', [4, 5])
export const slotsRequest = {
  key: '1',
  status: 'ready' as const,
  data: mealSlots,
  error: null,
  reload: () => {},
  change: () => {},
  run: <T>(send: () => Promise<T>) => send(),
  reorder: () => Promise.resolve(),
}

// The dialog's „Mahlzeit“ field.
export const slotField = () => screen.getByRole('combobox', { name: 'Mahlzeit' })
export async function chooseSlot(name: string) {
  fireEvent.keyDown(slotField(), { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' })
}
