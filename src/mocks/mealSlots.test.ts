import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import { addDays, localISODate } from '../planner/dates'
import type { Group, MealPlanCopyResult, MealPlanEntry, MealSlot } from '../api/protocol'

const day = (offset: number) => localISODate(addDays(new Date(), offset))
const slots = async (groupId: number | null) =>
  ((await mockRequest('mealPlan.slots.list')) as MealSlot[]).filter((s) => s.groupId === groupId)
const names = async (groupId: number | null) => (await slots(groupId)).map((s) => s.name)
const entries = (from: number, to: number) =>
  mockRequest('mealPlan.list', { from: day(from), to: day(to) }) as Promise<MealPlanEntry[]>
const plan = (input: object) => mockRequest('mealPlan.create', { input }) as Promise<MealPlanEntry>
const create = (input: object = {}) =>
  mockRequest('mealPlan.slots.create', {
    input: { name: 'Kaffee', icon: 'lucide:coffee', color: '#aa5500', ...input },
  }) as Promise<MealSlot>
const update = (id: number, patch: object) => mockRequest('mealPlan.slots.update', { id, patch }) as Promise<MealSlot>
const remove = (id: number, removal?: object) => mockRequest('mealPlan.slots.remove', { id, removal })
const reorder = (groupId: number | null, ids: number[]) =>
  mockRequest('mealPlan.slots.reorder', { groupId, ids }) as Promise<MealSlot[]>
const copy = (input: object) => mockRequest('mealPlan.copy', { input }) as Promise<MealPlanCopyResult>

// The mock's slots: personal 1 to 3, „WG Küche“ (1) 4 to 7 with „Snack“ (7), „Familie“ (2) 8 to 10, someone else's (3)
// 11 to 13.
const before = structuredClone(mockData)
afterEach(() => {
  mockData.mealPlan = structuredClone(before.mealPlan)
  mockData.mealSlots = structuredClone(before.mealSlots)
  mockData.groups.splice(0, mockData.groups.length, ...structuredClone(before.groups))
})

describe('slots', () => {
  it('lists the plans one after the other, with their entries counted', async () => {
    const all = (await mockRequest('mealPlan.slots.list')) as MealSlot[]
    expect(all.map((s) => s.groupId)).toEqual([null, null, null, 1, 1, 1, 1, 2, 2, 2])
    expect(await names(null)).toEqual(['Frühstück', 'Mittag', 'Abend'])
    expect(await names(1)).toEqual(['Frühstück', 'Mittag', 'Abend', 'Snack'])
    expect(all[2]).toEqual({
      id: 3,
      groupId: null,
      name: 'Abend',
      icon: 'lucide:moon',
      color: '#7c3aed',
      position: 2,
      time: null,
      defaultServings: null,
      entryCount: 4,
    })
  })

  it('a new group starts with the standard slots and takes them along when it goes', async () => {
    const group = (await mockRequest('groups.create', { input: { name: 'Neu', members: [] } })) as Group
    expect(await names(group.id)).toEqual(['Frühstück', 'Mittag', 'Abend'])
    await mockRequest('groups.delete', { id: group.id })
    expect(mockData.mealSlots.some((s) => s.groupId === group.id)).toBe(false)
  })

  it('creates one at the end, with a time before the first later one', async () => {
    await expect(create({ name: '  Kaffee ', color: '#AA5500', defaultServings: 2.345 })).resolves.toMatchObject({
      groupId: null,
      name: 'Kaffee',
      color: '#aa5500',
      position: 3,
      time: null,
      defaultServings: 2.35,
      entryCount: 0,
    })
    await update(1, { time: '08:00' })
    await update(3, { time: '18:00' })
    await create({ name: 'Snack', time: '10:00' })
    // Frühstück moved behind the slots without a time, nothing was later; the order by hand counts otherwise.
    expect(await names(null)).toEqual(['Mittag', 'Kaffee', 'Frühstück', 'Snack', 'Abend'])
    expect((await slots(null)).map((s) => s.position)).toEqual([0, 1, 2, 3, 4])
  })

  it('numbers the slots anew when one was deleted before', async () => {
    await remove(1, { moveTo: 2 })
    await expect(create()).resolves.toMatchObject({ position: 2 })
    expect((await slots(null)).map((s) => s.position)).toEqual([0, 1, 2])
  })

  it('only a new time moves a slot; null clears', async () => {
    await update(2, { time: '12:00', defaultServings: 4 })
    await reorder(null, [2, 1, 3])
    await expect(update(2, { time: '12:00', name: 'Lunch' })).resolves.toMatchObject({ name: 'Lunch', position: 0 })
    await expect(update(2, { time: null, defaultServings: null })).resolves.toMatchObject({
      time: null,
      defaultServings: null,
      position: 0,
    })
  })

  it('refuses fields like the backend', async () => {
    const bads = [
      { name: '  ' },
      { name: 'x'.repeat(31) },
      { icon: 'coffee' },
      { icon: 'svg:abc' },
      { color: '#abc' },
      { time: '' },
      { time: '24:00' },
      { time: '9:30' },
      { defaultServings: 0 },
    ]
    const refused = { status: 422, code: 'UNPROCESSABLE' }
    // All at once: one after the other, the mock's delays add up to nearly the time limit.
    await Promise.all(
      bads.flatMap((bad) => [
        expect(create(bad)).rejects.toMatchObject(refused),
        expect(update(1, bad)).rejects.toMatchObject(refused),
      ]),
    )
    expect(await names(null)).toHaveLength(3)
  })

  it('409 SLOT_NAME_TAKEN: a name is there once per plan, whatever the case', async () => {
    const taken = { status: 409, code: 'SLOT_NAME_TAKEN' }
    await expect(create({ name: 'mittag' })).rejects.toMatchObject(taken)
    await expect(update(1, { name: 'ABEND' })).rejects.toMatchObject(taken)
    await expect(update(1, { name: 'frühstück' })).resolves.toMatchObject({ name: 'frühstück' })
    await expect(create({ name: 'Snack' })).resolves.toMatchObject({ groupId: null })
  })

  it('409 TOO_MANY_SLOTS: the 13th', async () => {
    for (let i = 4; i <= 12; i++) await create({ name: `Slot ${i}` })
    await expect(create()).rejects.toMatchObject({ status: 409, code: 'TOO_MANY_SLOTS' })
  })

  it('409 SLOTS_CHANGED: an order has to name every slot of the plan once', async () => {
    expect((await reorder(null, [3, 1, 2])).map((s) => [s.id, s.position])).toEqual([
      [3, 0],
      [1, 1],
      [2, 2],
    ])
    for (const ids of [
      [1, 2],
      [1, 2, 2],
      [1, 2, 3, 4],
      [1, 2, 4],
    ])
      await expect(reorder(null, ids)).rejects.toMatchObject({ status: 409, code: 'SLOTS_CHANGED' })
  })

  it('404 for another one’s plan', async () => {
    const gone = { status: 404 }
    await expect(create({ groupId: 3 })).rejects.toMatchObject(gone)
    await expect(update(11, { name: 'x' })).rejects.toMatchObject(gone)
    await expect(remove(11)).rejects.toMatchObject(gone)
    await expect(reorder(3, [11, 12, 13])).rejects.toMatchObject(gone)
  })
})

describe('deleting a slot', () => {
  it('409 SLOT_NOT_EMPTY until it is said what happens to the entries', async () => {
    await expect(remove(3)).rejects.toMatchObject({ status: 409, code: 'SLOT_NOT_EMPTY' })
    await expect(remove(7)).resolves.toBeUndefined()
    expect(await names(1)).toEqual(['Frühstück', 'Mittag', 'Abend'])
  })

  it('moves the entries to the end of the target, in their order', async () => {
    const lunch = await plan({ date: day(0), slotId: 2, text: 'schon da' })
    const second = await plan({ date: day(0), slotId: 3, text: 'zweites' })
    await remove(3, { moveTo: 2 })
    const today = (await entries(0, 0)).filter((e) => e.groupId === null && e.slotId === 2)
    expect(today.map((e) => [e.id, e.position, e.meal])).toEqual([
      [lunch.id, 0, 'lunch'],
      [2, 1, 'lunch'],
      [second.id, 2, 'lunch'],
    ])
  })

  it('deletes the entries with it', async () => {
    await remove(3, { entries: 'delete' })
    expect(mockData.mealPlan.some((e) => e.id === 2)).toBe(false)
    expect(mockData.mealPlan.some((e) => e.id === 1)).toBe(true)
  })

  it('refuses itself and another plan’s slot as the target', async () => {
    await expect(remove(3, { moveTo: 3 })).rejects.toMatchObject({ status: 422, code: 'UNPROCESSABLE' })
    await expect(remove(3, { moveTo: 6 })).rejects.toMatchObject({ status: 422, code: 'SLOT_NOT_IN_PLAN' })
  })

  it('409 LAST_SLOT: one stays', async () => {
    await remove(1, { moveTo: 3 })
    await remove(2, { moveTo: 3 })
    await expect(remove(3, { entries: 'delete' })).rejects.toMatchObject({ status: 409, code: 'LAST_SLOT' })
  })
})

describe('entries in slots', () => {
  it('sorts by slot, with considerations last', async () => {
    const note = await plan({ date: day(1), slotId: null, text: 'Überlegung' })
    const breakfast = await plan({ date: day(1), slotId: 1, text: 'Müsli' })
    const snack = await plan({ groupId: 1, date: day(1), slotId: 7, text: 'Kekse' })
    expect(note).toMatchObject({ slotId: null, meal: 'dinner', position: 0 })
    // Entry 5 is Familie's Abend at position 2 as well: the id decides.
    expect((await entries(1, 1)).map((e) => e.id)).toEqual([breakfast.id, 4, 5, snack.id, note.id])
    await reorder(null, [2, 1, 3])
    expect((await entries(1, 1)).map((e) => e.id)).toEqual([4, breakfast.id, 5, snack.id, note.id])
  })

  it('gives older apps the meal of the standard slot before', async () => {
    await expect(plan({ groupId: 1, date: day(1), slotId: 7, text: 'x' })).resolves.toMatchObject({ meal: 'dinner' })
    await reorder(1, [7, 4, 5, 6])
    await expect(plan({ groupId: 1, date: day(1), slotId: 7, text: 'x' })).resolves.toMatchObject({ meal: 'breakfast' })
    await remove(1, { moveTo: 2 })
    const own = await create()
    await remove(2, { entries: 'delete' })
    await remove(3, { entries: 'delete' })
    await expect(plan({ date: day(1), slotId: own.id, text: 'x' })).resolves.toMatchObject({ meal: 'dinner' })
  })

  it('moves into and out of a slot', async () => {
    await expect(mockRequest('mealPlan.update', { id: 4, patch: { slotId: null } })).resolves.toMatchObject({
      slotId: null,
      meal: 'lunch',
    })
    await expect(mockRequest('mealPlan.update', { id: 4, patch: { slotId: 3 } })).resolves.toMatchObject({
      slotId: 3,
      meal: 'dinner',
    })
    await expect(mockRequest('mealPlan.update', { id: 4, patch: { date: day(2) } })).resolves.toMatchObject({
      slotId: 3,
      position: 1,
    })
  })

  it('422 SLOT_NOT_IN_PLAN, and 422 without any slot', async () => {
    const other = { status: 422, code: 'SLOT_NOT_IN_PLAN' }
    await expect(plan({ date: day(1), slotId: 4, text: 'x' })).rejects.toMatchObject(other)
    await expect(plan({ groupId: 1, date: day(1), slotId: 1, text: 'x' })).rejects.toMatchObject(other)
    await expect(mockRequest('mealPlan.update', { id: 4, patch: { slotId: 4 } })).rejects.toMatchObject(other)
    await expect(plan({ date: day(1), text: 'x' })).rejects.toMatchObject({ status: 422, code: 'UNPROCESSABLE' })
  })
})

describe('copying into another plan', () => {
  const range = { from: day(30), to: day(36), targetFrom: day(37) }

  it('takes the slot of the same name, else none; assignments go first', async () => {
    await update(9, { name: 'MITTAG' })
    const lunch = await plan({ groupId: 1, date: day(30), slotId: 5, text: 'Mittag' })
    const snack = await plan({ groupId: 1, date: day(30), slotId: 7, text: 'Snack' })
    const dinner = await plan({ groupId: 1, date: day(31), slotId: 6, text: 'Abend' })
    const assignments = [{ entryId: dinner.id, date: day(43), slotId: 8 }]
    const { data } = await copy({ groupId: 1, ...range, target: { groupId: 2 }, assignments })
    expect(data.map((e) => [e.text, e.groupId, e.date, e.slotId, e.meal])).toEqual([
      ['Mittag', 2, day(37), 9, 'lunch'],
      ['Snack', 2, day(37), null, 'dinner'],
      ['Abend', 2, day(43), 8, 'breakfast'],
    ])
    expect(data.some((e) => [lunch.id, snack.id, dinner.id].includes(e.id))).toBe(false)
  })

  it('stays in the plan without a target, considerations too', async () => {
    await plan({ date: day(30), slotId: null, text: 'Idee' })
    const { data } = await copy(range)
    expect(data.map((e) => [e.text, e.groupId, e.date, e.slotId])).toEqual([['Idee', null, day(37), null]])
  })

  it('counts recipes the target may not hold as skipped', async () => {
    // Recipe 4 is only user 1's.
    await plan({ date: day(30), slotId: 1, recipeId: 4 })
    await expect(copy({ ...range, target: { groupId: 1 } })).resolves.toEqual({ data: [], skipped: 1 })
  })

  it('refuses assignments that don’t fit', async () => {
    const { id } = await plan({ date: day(30), slotId: 1, text: 'x' })
    const fits = { entryId: id, date: day(37), slotId: 8 }
    for (const [assignments, code] of [
      [[{ ...fits, date: day(44) }], 'UNPROCESSABLE'],
      [[{ ...fits, date: day(36) }], 'UNPROCESSABLE'],
      [[fits, fits], 'UNPROCESSABLE'],
      [[{ ...fits, entryId: 1 }], 'UNPROCESSABLE'],
      [[{ ...fits, slotId: 1 }], 'SLOT_NOT_IN_PLAN'],
    ] as const)
      await expect(copy({ ...range, target: { groupId: 2 }, assignments })).rejects.toMatchObject({ status: 422, code })
    await expect(copy({ ...range, target: { groupId: 3 } })).rejects.toMatchObject({ status: 404 })
  })
})
