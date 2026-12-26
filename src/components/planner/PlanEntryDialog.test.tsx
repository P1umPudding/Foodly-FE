// „Einplanen“ (#667) against the API with foodly spied on: recipe or free text, day, meal, plan, servings, the group
// filter of the recipe list, the 422 for a recipe the group can't see, offline.
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../../api'
import type { Group, MealPlanEntry, Recipe } from '../../api/protocol'
import { chooseSlot, mealSlots, slotField, slotsRequest } from '../../test/mealSlots'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import {
  NOT_VISIBLE,
  NOT_VISIBLE_TO_GROUP,
  PlanEntryDialog,
  SLOT_GONE,
  type PlanEntryPreset,
  type SlotsRequest,
} from './PlanEntryDialog'

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => network.offline }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useNoteListedRecipes: () => () => {},
}))
vi.mock('../../catalog/listedRecipes', () => ({ useNoteListedRecipes: () => () => {} }))

const recipe = (id: number, name: string, sizeNumber: number | null): Recipe =>
  ({ id, name, owner: 1, editors: [], viewers: [], tags: [], sections: [], sizeNumber }) as unknown as Recipe

const pancakes = recipe(3, 'Pfannkuchen', 4)
const toast = recipe(5, 'Toast', null)
const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }

const saved: MealPlanEntry = {
  id: 99,
  groupId: null,
  date: '2026-12-16',
  slotId: 2,
  meal: 'lunch',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
}

const wednesdayLunch: PlanEntryPreset = { date: new Date(2026, 11, 16), slot: 'Mittag', plan: 'me' }

function renderDialog(preset = wednesdayLunch, groups: Group[] = [wg], slots: SlotsRequest = slotsRequest) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <PlanEntryDialog open preset={preset} groups={groups} slots={slots} onSaved={onSaved} onClose={onClose} />
      </TooltipProvider>
    </MemoryRouter>,
  )
  return { onSaved, onClose }
}

const submit = () => screen.getByRole('button', { name: 'Einplanen' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 9, 30))
  network.offline = false
  setViewport(1200)
  setCoarsePointer(false)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setCoarsePointer(false)
})

describe('PlanEntryDialog', () => {
  it('plans a recipe for the preset day and meal with the servings from its size', async () => {
    const search = vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes, toast], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    const { onSaved } = renderDialog()
    expect(search).toHaveBeenCalledWith({ sort: { field: 'name', order: 'asc' } }, 1)
    expect(screen.getByRole('button', { name: 'Tag: Mi 16.12.' })).toBeTruthy()
    expect(slotField().textContent).toBe('Mittag')
    expect(screen.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    // A mouse goes straight into the search.
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Rezept suchen' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    expect(screen.getByText('4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mehr Portionen' }))
    fireEvent.click(submit())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved, 'Mittag'))
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 2, recipeId: 3, servings: 5 })
  })

  it('searches the loaded recipes by name in the browser', async () => {
    const search = vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes, toast], cursor: null })
    renderDialog()
    await screen.findByRole('button', { name: 'Toast' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Rezept suchen' }), { target: { value: 'pfann' } })
    expect(screen.queryByRole('button', { name: 'Toast' })).toBeNull()
    screen.getByRole('button', { name: 'Pfannkuchen' })
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('has no servings for a recipe without a portion count and sends null', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes, toast], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Toast' }))
    expect(screen.queryByRole('button', { name: 'Mehr Portionen' })).toBeNull()
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 2, recipeId: 5, servings: null })
  })

  describe('the slot’s standard servings (#850)', () => {
    // Mittag for 2, Abend for 6, Frühstück without.
    const slots: SlotsRequest = {
      ...slotsRequest,
      data: mealSlots.map((s) => ({ ...s, defaultServings: s.id === 2 ? 2 : s.id === 3 ? 6 : null })),
    }
    const shown = (servings: string) => within(screen.getByRole('group', { name: 'Portionen' })).getByText(servings)
    const more = () => fireEvent.click(screen.getByRole('button', { name: 'Mehr Portionen' }))

    it('come before the recipe’s and follow the slot until the count is changed', async () => {
      vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes, toast], cursor: null })
      const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
      renderDialog(wednesdayLunch, [wg], slots)
      fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
      shown('2')
      await chooseSlot('Abend')
      shown('6')
      await chooseSlot('Frühstück')
      shown('4')
      await chooseSlot('Mittag')
      more()
      shown('3')
      await chooseSlot('Abend')
      shown('3')
      fireEvent.click(submit())
      await waitFor(() => expect(create).toHaveBeenCalled())
      expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 3, recipeId: 3, servings: 3 })
    })

    it('don’t give a recipe without a portion count any', async () => {
      vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes, toast], cursor: null })
      const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
      renderDialog(wednesdayLunch, [wg], slots)
      fireEvent.click(await screen.findByRole('button', { name: 'Toast' }))
      expect(screen.queryByRole('group', { name: 'Portionen' })).toBeNull()
      fireEvent.click(submit())
      await waitFor(() => expect(create).toHaveBeenCalled())
      expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 2, recipeId: 5, servings: null })
    })
  })

  it('plans a free text of up to 120 characters, with a changed day and meal', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    renderDialog()
    fireEvent.click(screen.getByRole('radio', { name: 'Freitext' }))
    const field = screen.getByRole('textbox', { name: 'Freitext' })
    expect(field.getAttribute('maxlength')).toBe('120')
    fireEvent.change(field, { target: { value: '   ' } })
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(field, { target: { value: '  Essen gehen ' } })
    await chooseSlot('Abend')
    fireEvent.click(screen.getByRole('button', { name: 'Tag: Mi 16.12.' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fr 18.12.' }))
    expect(screen.getByRole('button', { name: 'Tag: Fr 18.12.' })).toBeTruthy()
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({ date: '2026-12-18', slotId: 3, text: 'Essen gehen' })
  })

  it('offers only the group’s recipes for a group plan and keeps the dialog open on the 422', async () => {
    const search = vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    const create = vi
      .spyOn(foodly.mealPlan, 'create')
      .mockRejectedValue(new ApiError('not visible', 422, 'RECIPE_NOT_VISIBLE_TO_GROUP', true))
    const { onSaved, onClose } = renderDialog({ ...wednesdayLunch, plan: 4 })
    expect(screen.getByRole('radio', { name: 'WG' }).getAttribute('aria-checked')).toBe('true')
    expect(search).toHaveBeenCalledWith({ sort: { field: 'name', order: 'asc' }, filters: { group: 4 } }, 1)
    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    fireEvent.click(submit())
    expect((await screen.findByRole('alert')).textContent).toBe(NOT_VISIBLE_TO_GROUP)
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 42, groupId: 4, recipeId: 3, servings: 4 })
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Back to „Ich“: the list is the user's own again.
    fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
    await waitFor(() => expect(search).toHaveBeenLastCalledWith({ sort: { field: 'name', order: 'asc' } }, 1))
  })

  it('says so when the user can no longer see the recipe (422 in the personal plan)', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    vi.spyOn(foodly.mealPlan, 'create').mockRejectedValue(new ApiError('not visible', 422, 'RECIPE_NOT_VISIBLE', true))
    const { onSaved } = renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    fireEvent.click(submit())
    expect((await screen.findByRole('alert')).textContent).toBe(NOT_VISIBLE)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('clears an error on a change and starts the recipe over when a group is chosen', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockRejectedValueOnce(new Error('Server nicht erreichbar'))
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    fireEvent.click(submit())
    await screen.findByRole('alert')
    expect(create).toHaveBeenCalledTimes(1)
    await chooseSlot('Abend')
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Mehr Portionen' })).toBeNull()
  })

  it('takes the plan’s last slot without a preset, and keeps the slot’s name when the plan changes (#845)', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const snack = { ...mealSlots[3], id: 44, name: 'Snack', position: 3 }
    renderDialog({ ...wednesdayLunch, slot: undefined, plan: 4 }, [wg], {
      ...slotsRequest,
      data: [...mealSlots, snack],
    })
    expect(slotField().textContent).toBe('Snack')
    // „Ich“ has no „Snack“: its first slot.
    fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
    expect(slotField().textContent).toBe('Frühstück')
    await chooseSlot('Abend')
    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
    expect(slotField().textContent).toBe('Abend')
  })

  it('plans without a slot, offered last, and keeps that for another plan (#847)', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue({ ...saved, slotId: null })
    renderDialog({ ...wednesdayLunch, recipe: pancakes })
    fireEvent.keyDown(slotField(), { key: 'Enter' })
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Frühstück',
      'Mittag',
      'Abend',
      'Ohne Slot',
    ])
    fireEvent.keyDown(screen.getByRole('option', { name: 'Ohne Slot' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
    expect(slotField().textContent).toBe('Ohne Slot')
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ slotId: null, groupId: 4 })))
  })

  it('shows the group it plans for even when the groups are missing (#847)', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    renderDialog({ ...wednesdayLunch, plan: 4 }, [])
    expect(screen.getByRole('radio', { name: 'Gruppe' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
    expect(screen.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
  })

  it('loads the slots again and asks for another one when the chosen slot was deleted meanwhile', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const create = vi
      .spyOn(foodly.mealPlan, 'create')
      .mockRejectedValueOnce(new ApiError('slotId: not a slot of this plan', 422, 'SLOT_NOT_IN_PLAN', true))
      .mockResolvedValue(saved)
    function Host() {
      const [data, setData] = useState(mealSlots)
      return (
        <MemoryRouter useTransitions={false}>
          <TooltipProvider>
            <PlanEntryDialog
              open
              preset={{ ...wednesdayLunch, recipe: pancakes }}
              groups={[wg]}
              slots={{ ...slotsRequest, data, reload: () => setData(mealSlots.filter((s) => s.id !== 2)) }}
              onSaved={() => {}}
              onClose={() => {}}
            />
          </TooltipProvider>
        </MemoryRouter>
      )
    }
    render(<Host />)
    fireEvent.click(submit())
    expect((await screen.findByRole('alert')).textContent).toBe(SLOT_GONE)
    expect(slotField().textContent).toBe('Mahlzeit wählen')
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    await chooseSlot('Abend')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ slotId: 3 })))
  })

  it('offers a retry when the slots can’t be loaded', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const reload = vi.fn()
    renderDialog({ ...wednesdayLunch, recipe: pancakes }, [wg], {
      ...slotsRequest,
      key: '1',
      status: 'error',
      data: null,
      error: new Error('weg'),
      reload,
    })
    await act(async () => {})
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(reload).toHaveBeenCalled()
  })

  it('stops Enter in the search from reaching the form', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    renderDialog()
    await screen.findByRole('button', { name: 'Pfannkuchen' })
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    screen.getByRole('textbox', { name: 'Rezept suchen' }).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('blocks „Einplanen“ offline and says why', async () => {
    network.offline = true
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create')
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    const button = submit()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const hint = document.getElementById(button.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toBe('Einplanen ist offline nicht möglich.')
    fireEvent.click(button)
    expect(create).not.toHaveBeenCalled()
  })

  it('opens with a preset recipe (P7)', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    renderDialog({ ...wednesdayLunch, recipe: pancakes })
    await act(async () => {})
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 2, recipeId: 3, servings: 4 })
  })

  it('keeps the keyboard shut on touch and shows the calendar inline on the phone', async () => {
    setViewport(390)
    setCoarsePointer(true)
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    renderDialog()
    await screen.findByRole('button', { name: 'Pfannkuchen' })
    expect(document.activeElement?.tagName).not.toBe('INPUT')
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    const day = within(screen.getByRole('dialog')).getByRole('button', { name: 'Mi 16.12., heute, ausgewählt' })
    expect(day).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Do 17.12.' }))
    expect(screen.getByText('Do 17.12.', { selector: 'span' })).toBeTruthy()
  })
})

// „Eintrag bearbeiten“ (#668): the same dialog with an entry.
describe('PlanEntryDialog editing an entry', () => {
  const recipeEntry: MealPlanEntry = {
    ...saved,
    id: 7,
    groupId: 4,
    slotId: 42,
    servings: 4,
    recipe: { id: 3, name: 'Pfannkuchen', mainImage: null },
  }
  const textEntry: MealPlanEntry = { ...saved, id: 8, text: 'Essen gehen' }

  function renderEdit(entry: MealPlanEntry, slots: SlotsRequest = slotsRequest) {
    const handlers = { onSaved: vi.fn(), onClose: vi.fn(), onDeleted: vi.fn(), onGone: vi.fn() }
    render(
      <MemoryRouter useTransitions={false}>
        <TooltipProvider>
          <PlanEntryDialog open entry={entry} groups={[wg]} slots={slots} {...handlers} />
        </TooltipProvider>
      </MemoryRouter>,
    )
    return handlers
  }
  const save = () => screen.getByRole('button', { name: 'Speichern' }) as HTMLButtonElement

  it('keeps its own servings, whatever the slot’s standard is (#850)', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(recipeEntry)
    renderEdit(recipeEntry, { ...slotsRequest, data: mealSlots.map((s) => ({ ...s, defaultServings: 9 })) })
    within(screen.getByRole('group', { name: 'Portionen' })).getByText('4')
    await chooseSlot('Frühstück')
    within(screen.getByRole('group', { name: 'Portionen' })).getByText('4')
    fireEvent.click(save())
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(7, { slotId: 41 }))
  })

  it('shows plan and recipe read-only, links the recipe and saves changed servings only', async () => {
    const search = vi.spyOn(foodly, 'searchRecipes')
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue({ ...recipeEntry, servings: 5 })
    const { onSaved } = renderEdit(recipeEntry)
    within(screen.getByRole('dialog')).getByRole('heading', { name: 'Eintrag bearbeiten' })
    expect(search).not.toHaveBeenCalled()
    expect(screen.queryByRole('radio', { name: 'Freitext' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Rezept suchen' })).toBeNull()
    expect(screen.queryByRole('radio', { name: 'Ich' })).toBeNull()
    within(screen.getByRole('group', { name: 'Plan' })).getByText('WG')
    within(screen.getByRole('group', { name: 'Rezept' })).getByText('Pfannkuchen')
    expect(screen.getByRole('link', { name: 'Rezept öffnen' }).getAttribute('href')).toBe('/recipes/3')
    // Nothing changed yet: nothing to save.
    expect(save().disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Mehr Portionen' }))
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(update).toHaveBeenCalledWith(7, { servings: 5 })
  })

  it('moves an entry to another day and meal', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(recipeEntry)
    renderEdit(recipeEntry)
    fireEvent.click(screen.getByRole('button', { name: 'Tag: Mi 16.12.' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Fr 18\.12\./ }))
    await chooseSlot('Abend')
    fireEvent.click(save())
    await waitFor(() => expect(update).toHaveBeenCalledWith(7, { date: '2026-12-18', slotId: 43 }))
  })

  it('leaves an entry without a slot there until one is chosen (#845)', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(textEntry)
    renderEdit({ ...textEntry, slotId: null })
    expect(slotField().textContent).toBe('Ohne Slot')
    expect(save().disabled).toBe(true)
    await chooseSlot('Mittag')
    fireEvent.click(save())
    await waitFor(() => expect(update).toHaveBeenCalledWith(8, { slotId: 2 }))
  })

  it('takes an entry out of its slot (#847)', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(textEntry)
    const { onSaved } = renderEdit(textEntry)
    await chooseSlot('Ohne Slot')
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(textEntry, 'Überlegung'))
    expect(update).toHaveBeenCalledWith(8, { slotId: null })
  })

  it('asks for a slot when the entry’s own is unknown, and leaves it otherwise', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(textEntry)
    renderEdit({ ...textEntry, slotId: 99 })
    expect(slotField().textContent).toBe('Mahlzeit wählen')
    expect(save().disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Pizza' } })
    fireEvent.click(save())
    await waitFor(() => expect(update).toHaveBeenCalledWith(8, { text: 'Pizza' }))
  })

  it('doesn’t save the rest of an edit while the chosen slot is gone', async () => {
    const update = vi
      .spyOn(foodly.mealPlan, 'update')
      .mockRejectedValue(new ApiError('slotId: not a slot of this plan', 422, 'SLOT_NOT_IN_PLAN', true))
    function Host() {
      const [data, setData] = useState(mealSlots)
      const slots = { ...slotsRequest, data, reload: () => setData(mealSlots.filter((s) => s.id !== 3)) }
      return (
        <MemoryRouter useTransitions={false}>
          <TooltipProvider>
            <PlanEntryDialog open entry={textEntry} groups={[wg]} slots={slots} onSaved={vi.fn()} onClose={vi.fn()} />
          </TooltipProvider>
        </MemoryRouter>
      )
    }
    render(<Host />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Pizza' } })
    await chooseSlot('Abend')
    fireEvent.click(save())
    await screen.findByText(SLOT_GONE)
    expect(save().disabled).toBe(true)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('changes a free text, never to an empty one', async () => {
    const update = vi.spyOn(foodly.mealPlan, 'update').mockResolvedValue(textEntry)
    renderEdit(textEntry)
    const input = screen.getByRole('textbox', { name: 'Freitext' })
    expect((input as HTMLInputElement).value).toBe('Essen gehen')
    expect(screen.queryByRole('link', { name: 'Rezept öffnen' })).toBeNull()
    within(screen.getByRole('group', { name: 'Plan' })).getByText('Ich')
    fireEvent.change(input, { target: { value: '  ' } })
    expect(save().disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'Pizza bestellen ' } })
    fireEvent.click(save())
    await waitFor(() => expect(update).toHaveBeenCalledWith(8, { text: 'Pizza bestellen' }))
  })

  it('deletes after asking', async () => {
    const remove = vi.spyOn(foodly.mealPlan, 'remove').mockResolvedValue(undefined)
    const { onDeleted } = renderEdit(textEntry)
    fireEvent.click(screen.getByRole('button', { name: 'Löschen' }))
    const confirm = within(await screen.findByRole('alertdialog', { name: 'Eintrag löschen?' }))
    expect(remove).not.toHaveBeenCalled()
    fireEvent.click(confirm.getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(remove).toHaveBeenCalledWith(8)
  })

  it('reports an entry the server no longer knows, on save and on delete', async () => {
    const gone = new ApiError('Not found', 404, 'NOT_FOUND', true)
    vi.spyOn(foodly.mealPlan, 'update').mockRejectedValue(gone)
    vi.spyOn(foodly.mealPlan, 'remove').mockRejectedValue(gone)
    const { onGone, onSaved } = renderEdit(textEntry)
    fireEvent.change(screen.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Pizza' } })
    fireEvent.click(save())
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1))
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Löschen' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(2))
  })

  it('keeps the dialog open on another error and clears it on a change', async () => {
    vi.spyOn(foodly.mealPlan, 'update').mockRejectedValue(new ApiError('Boom', 500, 'INTERNAL', true))
    const { onGone, onSaved } = renderEdit(recipeEntry)
    fireEvent.click(screen.getByRole('button', { name: 'Mehr Portionen' }))
    fireEvent.click(save())
    await screen.findByRole('alert')
    expect(onGone).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Weniger Portionen' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('puts a mouse straight into a free text’s field', () => {
    renderEdit(textEntry)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Freitext' }))
  })

  it('keeps a recipe it can no longer see as „Kein Zugriff“, without a link', () => {
    renderEdit({ ...recipeEntry, recipe: { id: 3, name: null, mainImage: null } })
    within(screen.getByRole('group', { name: 'Rezept' })).getByText('Kein Zugriff')
    expect(screen.queryByRole('link')).toBeNull()
  })
})

it('offers a recipe shared only with a group of mine (#600)', async () => {
  const viaGroup: Recipe = { ...recipe(8, 'Linsensuppe', 2), owner: 2, viewerGroups: [4], myRole: 'viewer' }
  vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [viaGroup], cursor: null })
  renderDialog()
  await screen.findByRole('button', { name: 'Linsensuppe' })
})
