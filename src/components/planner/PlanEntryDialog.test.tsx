// „Einplanen“ (#667) against the API with foodly spied on: recipe or free text, day, meal, plan, servings, the group
// filter of the recipe list, the 422 for a recipe the group can't see, offline.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../../api'
import type { Group, MealPlanEntry, Recipe } from '../../api/protocol'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import { NOT_VISIBLE_TO_GROUP, PlanEntryDialog, type PlanEntryPreset } from './PlanEntryDialog'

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
  meal: 'lunch',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
}

const wednesdayLunch: PlanEntryPreset = { date: new Date(2026, 11, 16), meal: 'lunch', plan: 'me' }

function renderDialog(preset = wednesdayLunch, groups: Group[] = [wg]) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <PlanEntryDialog open preset={preset} groups={groups} onSaved={onSaved} onClose={onClose} />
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
    expect(screen.getByRole('radio', { name: 'Mittag' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    // A mouse goes straight into the search.
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Rezept suchen' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    expect(screen.getByText('4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mehr Portionen' }))
    fireEvent.click(submit())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved))
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', meal: 'lunch', recipeId: 3, servings: 5 })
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
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', meal: 'lunch', recipeId: 5, servings: null })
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
    fireEvent.click(screen.getByRole('radio', { name: 'Abend' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tag: Mi 16.12.' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fr 18.12.' }))
    expect(screen.getByRole('button', { name: 'Tag: Fr 18.12.' })).toBeTruthy()
    fireEvent.click(submit())
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({ date: '2026-12-18', meal: 'dinner', text: 'Essen gehen' })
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
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', meal: 'lunch', groupId: 4, recipeId: 3, servings: 4 })
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Back to „Ich“: the list is the user's own again.
    fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
    await waitFor(() => expect(search).toHaveBeenLastCalledWith({ sort: { field: 'name', order: 'asc' } }, 1))
  })

  it('clears an error on a change and starts the recipe over when a group is chosen', async () => {
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [pancakes], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockRejectedValueOnce(new Error('Server nicht erreichbar'))
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'Pfannkuchen' }))
    fireEvent.click(submit())
    await screen.findByRole('alert')
    expect(create).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('radio', { name: 'Abend' }))
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
    expect((submit() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Mehr Portionen' })).toBeNull()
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
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', meal: 'lunch', recipeId: 3, servings: 4 })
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
