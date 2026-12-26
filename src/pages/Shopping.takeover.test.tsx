// „Aus Rezept“ and „Aus dem Plan“ on the shopping page (#826): source, preview, what is sent, and what can go wrong.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { MealPlanEntry, Recipe, RecipeIngredient, ShoppingList } from '../api/protocol'
import { toSummary } from '../shopping/lists'
import { forgetDoubts } from '../shopping/sendItems'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => {
  const byId = {
    1: { id: 1, name: 'Mehl', plural: null, aliases: [], category: 'sonstiges' },
    2: { id: 2, name: 'Oregano', plural: null, aliases: [], category: 'gewuerze' },
  }
  return {
    useCurrentUserId: () => 1,
    useIngredients: () => ({ byId, status: 'ready' }),
    useTags: () => ({ byId: {} }),
    useUser: () => undefined,
    useNoteListedRecipes: () => () => {},
  }
})
vi.mock('../catalog/listedRecipes', () => ({ useNoteListedRecipes: () => () => {} }))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))

const line = (id: number, over: object) =>
  ({ id, amount: null, amountPrefix: null, unit: null, text: null, ingredient: null, ...over }) as RecipeIngredient
const recipe = (id: number, name: string, ingredients: RecipeIngredient[]): Recipe =>
  ({
    id,
    name,
    owner: 1,
    editors: [],
    viewers: [],
    tags: [],
    sizeNumber: 4,
    sections: [{ ingredients, steps: [] }],
  }) as unknown as Recipe
const pizza = recipe(3, 'Pizza', [
  line(1, { amount: '500', unit: 'g', ingredient: { id: 1, name: 'Mehl' } }),
  line(2, { amount: '2', unit: 'TL', ingredient: { id: 2, name: 'Oregano' } }),
])
const suppe = recipe(5, 'Suppe', [line(1, { amount: '3', text: 'Möhren' })])
const kuchen: Recipe = {
  ...recipe(6, 'Kuchen', [line(1, { amount: '200', unit: 'g', ingredient: { id: 1, name: 'Mehl' } })]),
  sizeNumber: null,
  sizeText: '1 Blech',
}
const recipes: Record<number, Recipe> = { 3: pizza, 5: suppe, 6: kuchen }

const planned = (id: number, over: Partial<MealPlanEntry>): MealPlanEntry => ({
  id,
  groupId: 5,
  date: '2026-12-17',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
  ...over,
})

let server: ShoppingList
const add = () => vi.mocked(foodly.shopping.addItems)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))
const tick = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })

async function chooseAdd(entry: string) {
  fireEvent.keyDown(button('Hinzufügen'), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: entry }))
}

async function renderPage() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/shopping/4']}>
      <TooltipProvider>
        <Routes>
          <Route path="/shopping/:id" element={<Shopping />} />
        </Routes>
        <Toaster />
      </TooltipProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1, name: /WG/ })
}
async function previewPlan(entries: MealPlanEntry[]) {
  vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(entries)
  await renderPage()
  await chooseAdd('Aus dem Plan')
  click('Weiter')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 9, 30))
  localStorage.clear()
  forgetDoubts()
  network.offline = false
  setViewport(1200)
  setCoarsePointer(false)
  server = { id: 4, name: 'WG', groupId: 5, version: 3, createdBy: 1, updatedAt: '', items: [] }
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 5, name: 'WG', owner: 1, members: [2] }])
  vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({
    // As the server lists them: without their ingredients.
    items: [pizza, suppe, kuchen].map((r) => ({ ...r, sections: [] })),
    cursor: null,
  })
  vi.spyOn(foodly, 'getRecipe').mockImplementation(async (id) => {
    if (!recipes[id]) throw new ApiError('nein', 403, 'FORBIDDEN')
    return recipes[id]
  })
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => [toSummary(server)])
  vi.spyOn(foodly.shopping, 'get').mockImplementation(async () => server)
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async () => server)
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async () => {
    server = { ...server, version: server.version + 1 }
    return server
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('„Aus Rezept“', () => {
  const choosePizza = async () => {
    await renderPage()
    await chooseAdd('Aus Rezept')
    fireEvent.click(await screen.findByRole('button', { name: 'Pizza' }))
  }

  it('scales to the servings, leaves the pantry out and sends the recipe', async () => {
    await choosePizza()
    click('Weniger')
    click('Weniger')
    click('Weiter')
    const preview = await screen.findByRole('group', { name: 'Vorschau' })
    expect(document.activeElement).toBe(preview)
    within(preview).getByRole('heading', { name: 'Pizza' })
    within(preview).getByText('250 g', { selector: '[aria-hidden]' })
    within(preview).getByText('Vorrat', { selector: '[aria-hidden]' })
    expect(tick('Mehl').checked).toBe(true)
    expect(tick('Oregano').checked).toBe(false)

    click('1 Artikel hinzufügen')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(add()).toHaveBeenCalledWith(4, [{ name: 'Mehl', ingredientId: 1, amount: 250, unit: 'g', recipeId: 3 }])
    await screen.findByText('1 Artikel hinzugefügt')
    await waitFor(() => expect(document.activeElement).toBe(button('Hinzufügen')))
  })

  describe('a recipe without portions (#889)', () => {
    const chooseKuchen = async () => {
      await renderPage()
      await chooseAdd('Aus Rezept')
      fireEvent.click(await screen.findByRole('button', { name: 'Kuchen' }))
    }
    const field = () => screen.getByLabelText<HTMLInputElement>('Mengen-Faktor')
    const type = (value: string) => {
      fireEvent.change(field(), { target: { value } })
      fireEvent.blur(field())
    }

    it('takes a multiplier into preview and request', async () => {
      await chooseKuchen()
      within(screen.getByRole('dialog')).getByText('Menge')
      screen.getByText('1 Blech')
      expect(field().value).toBe('1')
      click('Mehr')
      expect(field().value).toBe('1,5')
      click('Weiter')
      within(await screen.findByRole('group', { name: 'Vorschau' })).getByText('300 g', { selector: '[aria-hidden]' })
      click('1 Artikel hinzufügen')
      await waitFor(() => expect(add()).toHaveBeenCalled())
      expect(add().mock.calls[0][1]).toEqual([{ name: 'Mehl', ingredientId: 1, amount: 300, unit: 'g', recipeId: 6 }])
    })

    it('leaves the amounts alone at ×1', async () => {
      await chooseKuchen()
      click('Weiter')
      within(await screen.findByRole('group', { name: 'Vorschau' })).getByText('200 g', { selector: '[aria-hidden]' })
    })

    it('keeps the size when going back, also when the same recipe is chosen again, and drops it for another one', async () => {
      await chooseKuchen()
      type('2,25')
      click('Weiter')
      within(await screen.findByRole('group', { name: 'Vorschau' })).getByText('450 g', { selector: '[aria-hidden]' })
      click('Anderes Rezept')
      expect(field().value).toBe('2,25')

      fireEvent.click(await screen.findByRole('button', { name: 'Pizza' }))
      expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Portionen' }).value).toBe('4')
      fireEvent.click(await screen.findByRole('button', { name: 'Kuchen' }))
      expect(field().value).toBe('1')
    })

    it('Enter in the field confirms the size and stays on the step', async () => {
      await chooseKuchen()
      fireEvent.change(field(), { target: { value: '3' } })
      expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false)
      expect(field().value).toBe('3')
    })
  })

  it('counts a typed size also when „Weiter“ leaves the focus in the field, as on iOS', async () => {
    await choosePizza()
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Portionen' })
    field.focus()
    fireEvent.change(field, { target: { value: '2,5' } })
    click('Weiter')
    const preview = await screen.findByRole('group', { name: 'Vorschau' })
    within(preview).getByText('312,5 g', { selector: '[aria-hidden]' })
    click('Anderes Rezept')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Portionen' }).value).toBe('2,5')
  })

  it('keeps the chosen servings when the recipe has another size by now', async () => {
    vi.mocked(foodly.getRecipe).mockResolvedValue({ ...pizza, sizeNumber: 2 })
    await choosePizza()
    click('Mehr')
    click('Mehr')
    click('Weiter')
    // 6 servings of a recipe that is for 2 now.
    within(await screen.findByRole('group', { name: 'Vorschau' })).getByText('1.500 g', { selector: '[aria-hidden]' })
    click('Anderes Rezept')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Portionen' }).value).toBe('6')
  })

  it('sends a pantry item once it is ticked', async () => {
    await choosePizza()
    click('Weiter')
    await screen.findByRole('group', { name: 'Vorschau' })
    fireEvent.click(tick('Oregano'))
    click('2 Artikel hinzufügen')
    await waitFor(() => expect(add()).toHaveBeenCalled())
    expect(add().mock.calls[0][1].map((i) => i.name)).toEqual(['Mehl', 'Oregano'])
  })

  it('goes back to another recipe and starts the ticks afresh', async () => {
    await choosePizza()
    click('Weiter')
    await screen.findByRole('group', { name: 'Vorschau' })
    fireEvent.click(tick('Mehl'))
    expect(button('0 Artikel hinzufügen').getAttribute('aria-disabled')).toBe('true')
    click('Anderes Rezept')
    fireEvent.click(await screen.findByRole('button', { name: 'Suppe' }))
    click('Weiter')
    await screen.findByRole('heading', { name: 'Suppe' })
    expect(tick('Möhren').checked).toBe(true)
  })
})

describe('„Aus dem Plan“', () => {
  it('takes today to Sunday of the list’s group and sends the entry', async () => {
    await previewPlan([
      planned(9, { servings: 2, recipe: { id: 3, name: 'Pizza', mainImage: null } }),
      planned(10, { text: 'Essen gehen' }),
      planned(11, { recipe: { id: 8, name: null, mainImage: null } }),
      planned(12, { groupId: null, recipe: { id: 5, name: 'Suppe', mainImage: null } }),
    ])
    await screen.findByRole('heading', { name: 'Pizza · Do 17.12.' })
    expect(foodly.mealPlan.list).toHaveBeenCalledWith({ from: '2026-12-16', to: '2026-12-20' })
    screen.getByText('Ein Rezept fehlt, weil du keinen Zugriff darauf hast.')
    expect(screen.queryByRole('heading', { name: /Suppe/ })).toBeNull()
    click('1 Artikel hinzufügen')
    await waitFor(() => expect(add()).toHaveBeenCalled())
    expect(add().mock.calls[0][1]).toEqual([
      { name: 'Mehl', ingredientId: 1, amount: 250, unit: 'g', recipeId: 3, mealPlanEntryId: 9 },
    ])
  })

  it('counts a recipe the server refuses as missing', async () => {
    await previewPlan([
      planned(9, { recipe: { id: 5, name: 'Suppe', mainImage: null } }),
      planned(10, { recipe: { id: 77, name: 'Geheim', mainImage: null } }),
    ])
    await screen.findByText('Ein Rezept fehlt, weil du keinen Zugriff darauf hast.')
  })

  it('says when nothing or only free text is planned', async () => {
    await previewPlan([])
    await screen.findByText('In diesem Zeitraum ist nichts geplant.')
    vi.mocked(foodly.mealPlan.list).mockResolvedValue([planned(10, { text: 'Essen gehen' })])
    click('Weiter')
    await screen.findByText('In diesem Zeitraum sind nur Freitexte geplant, keine Rezepte.')
  })

  describe('with „Überlegungen“ (#846)', () => {
    const ref = (r: Recipe) => ({ recipe: { id: r.id, name: r.name, mainImage: null } })
    const pizzaDay = planned(1, { ...ref(pizza), servings: 4 })
    const soupIdea = planned(2, { ...ref(suppe), servings: 8, slotId: null, date: '2026-12-16' })
    const box = (n: number) => tick(`Auch Überlegungen (${n})`)

    it('leaves them out until ticked, keeps the ticks, and sends what is shown', async () => {
      await previewPlan([soupIdea, pizzaDay, planned(3, { text: 'Essen gehen', slotId: null })])
      await screen.findByRole('heading', { name: 'Pizza · Do 17.12.' })
      expect(box(1).checked).toBe(false)
      expect(screen.queryByText(/Suppe/)).toBeNull()
      fireEvent.click(tick('Mehl'))
      fireEvent.click(tick('Oregano'))

      fireEvent.click(box(1))
      screen.getByRole('heading', { name: 'Suppe · Mi 16.12., Überlegung' })
      expect([tick('Mehl').checked, tick('Oregano').checked, tick('Möhren').checked]).toEqual([false, true, true])
      fireEvent.click(box(1))
      expect(screen.queryByText(/Suppe/)).toBeNull()
      button('1 Artikel hinzufügen')

      fireEvent.click(box(1))
      click('2 Artikel hinzufügen')
      await waitFor(() => expect(add()).toHaveBeenCalled())
      expect(add().mock.calls[0][1].map((i) => [i.name, i.amount, i.mealPlanEntryId])).toEqual([
        ['Oregano', 2, 1],
        ['Möhren', 6, 2],
      ])
    })

    it('says when there is nothing else, and offers them', async () => {
      await previewPlan([soupIdea])
      await screen.findByText('In diesem Zeitraum sind nur Überlegungen geplant.')
      expect(button('0 Artikel hinzufügen').getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(box(1))
      expect(screen.queryByText(/nur Überlegungen/)).toBeNull()
      expect(button('1 Artikel hinzufügen').getAttribute('aria-disabled')).toBeNull()
    })

    it('offers them beside free text, and starts without them again for another period', async () => {
      await previewPlan([soupIdea, planned(3, { text: 'Essen gehen' })])
      await screen.findByText('Außer Überlegungen ist in diesem Zeitraum kein Rezept mit Zutaten geplant.')
      fireEvent.click(box(1))
      screen.getByRole('heading', { name: /Suppe/ })
      click('Anderer Zeitraum')
      click('Weiter')
      await screen.findByRole('group', { name: 'Vorschau' })
      expect(box(1).checked).toBe(false)
    })

    it('has no tick for free text only, or without any', async () => {
      await previewPlan([pizzaDay, planned(3, { text: 'Essen gehen', slotId: null })])
      await screen.findByRole('heading', { name: /Pizza/ })
      expect(screen.queryByRole('checkbox', { name: /Überlegungen/ })).toBeNull()
    })
  })

  it('refuses a period that ends before it starts or is too long', async () => {
    await renderPage()
    await chooseAdd('Aus dem Plan')
    const to = screen.getByLabelText('Bis')
    fireEvent.change(to, { target: { value: '2026-12-15' } })
    screen.getByText('„Bis“ liegt vor „Von“.')
    expect(button('Weiter').getAttribute('aria-disabled')).toBe('true')
    fireEvent.change(to, { target: { value: '2027-03-01' } })
    screen.getByText('Höchstens 62 Tage auf einmal.')
  })
})

describe('when sending fails', () => {
  const many = recipe(
    3,
    'Buffet',
    Array.from({ length: 202 }, (_, i) => line(i, { text: `Zutat ${i}` })),
  )
  const openSuppe = async () => {
    await previewPlan([planned(9, { recipe: { id: 5, name: 'Suppe', mainImage: null } })])
    await screen.findByRole('group', { name: 'Vorschau' })
  }

  it('says how many are on the list and sends only the rest again', async () => {
    vi.mocked(foodly.getRecipe).mockResolvedValue(many)
    await previewPlan([planned(9, { recipe: { id: 3, name: 'Buffet', mainImage: null } })])
    await screen.findByText('Zutat 201')
    add()
      .mockResolvedValueOnce(server)
      .mockRejectedValueOnce(new ApiError('kaputt', 400, 'BAD_REQUEST'))
    // By text: a role query over 200 rows takes seconds.
    fireEvent.click(screen.getByText('202 Artikel hinzufügen'))
    await screen.findByText(/200 von 202 Artikeln sind schon hinzugefügt\./)
    expect(screen.getAllByText('schon hinzugefügt')).toHaveLength(200)
    fireEvent.click(screen.getByText('2 Artikel hinzufügen'))
    await screen.findByText('202 Artikel hinzugefügt')
    expect(add().mock.calls.map(([, items]) => items.length)).toEqual([200, 2, 2])
  })

  it('asks after closing the dialog in between, as a part is on the list already (#912)', async () => {
    vi.mocked(foodly.getRecipe).mockResolvedValue(many)
    await previewPlan([planned(9, { recipe: { id: 3, name: 'Buffet', mainImage: null } })])
    await screen.findByText('Zutat 201')
    add().mockResolvedValueOnce(server).mockRejectedValueOnce(new NetworkError('weg'))
    fireEvent.click(screen.getByText('202 Artikel hinzufügen'))
    await screen.findByText(/200 von 202 Artikeln sind schon hinzugefügt\./)
    fireEvent.click(screen.getByText('Abbrechen'))
    await waitFor(() => expect(screen.queryByText('Zutat 201')).toBeNull())

    await chooseAdd('Aus dem Plan')
    fireEvent.click(await screen.findByText('Weiter'))
    await screen.findByText('Zutat 201')
    fireEvent.click(screen.getByText('202 Artikel hinzufügen'))
    await screen.findByText(/Ein Teil der Artikel steht schon auf der Liste\./)
    expect(add()).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByText('Trotzdem hinzufügen'))
    await screen.findByText('202 Artikel hinzugefügt')
    expect(add().mock.calls.map(([, items]) => items.length)).toEqual([200, 2, 200, 2])
  })

  it('says when the list is full', async () => {
    await openSuppe()
    add().mockRejectedValueOnce(new ApiError('a list holds at most 500 items', 422, 'UNPROCESSABLE', true))
    click('1 Artikel hinzufügen')
    expect((await screen.findByRole('alert')).textContent).toBe('Die Liste ist voll, höchstens 500 Artikel.')
  })

  it('never repeats a broken-off request by itself, and asks even after closing the dialog', async () => {
    await openSuppe()
    add().mockRejectedValueOnce(new NetworkError('weg'))
    click('1 Artikel hinzufügen')
    expect((await screen.findByRole('alert')).textContent).toContain('Vielleicht ist ein Teil schon auf der Liste.')
    expect(add()).toHaveBeenCalledTimes(1)
    click('Abbrechen')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // It was stored after all.
    server = { ...server, version: server.version + 1, name: 'WG neu' }
    await chooseAdd('Aus dem Plan')
    click('Weiter')
    await screen.findByRole('group', { name: 'Vorschau' })
    click('1 Artikel hinzufügen')
    await screen.findByRole('button', { name: 'Liste ansehen' })
    expect(add()).toHaveBeenCalledTimes(1)
    // The page behind already shows the list the person is to judge.
    screen.getByRole('heading', { level: 1, name: 'WG neu', hidden: true })
    click('Trotzdem hinzufügen')
    await screen.findByText('1 Artikel hinzugefügt')
    expect(add()).toHaveBeenCalledTimes(2)
  })

  it('sends an amount that rounds to 0 without it, along with the others', async () => {
    recipes[5] = recipe(5, 'Suppe', [
      line(1, { amount: '0,0001', text: 'Safran' }),
      line(2, { amount: '3', text: 'Möhren' }),
    ])
    await openSuppe()
    recipes[5] = suppe
    click('2 Artikel hinzufügen')
    await waitFor(() => expect(add()).toHaveBeenCalled())
    expect(add().mock.calls[0][1]).toEqual([
      { name: 'Safran', recipeId: 5, mealPlanEntryId: 9 },
      { name: 'Möhren', amount: 3, recipeId: 5, mealPlanEntryId: 9 },
    ])
  })
})

it('can’t be opened offline', async () => {
  network.offline = true
  await renderPage()
  button('Hinzufügen').focus()
  expect(document.activeElement).toBe(button('Hinzufügen'))
  fireEvent.keyDown(button('Hinzufügen'), { key: 'Enter' })
  expect(screen.queryByRole('menu')).toBeNull()
  setViewport(390)
  click('Hinzufügen')
  expect(screen.queryByRole('dialog')).toBeNull()
})
