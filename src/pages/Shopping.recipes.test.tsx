// The shopping list grouped by recipes (#887).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { toast, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import type { ShoppingItem, ShoppingItemSource, ShoppingList } from '../api/protocol'
import { toSummary } from '../shopping/lists'
import { openResponsiveMenu } from '../test/menu'
import { setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useTags: () => ({ byId: {} }),
  useUser: () => undefined,
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const item = (id: number, name: string, patch: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id,
  position: id,
  name,
  ingredientId: null,
  category: 'sonstiges',
  amount: null,
  unit: null,
  note: null,
  checked: false,
  checkedBy: null,
  checkedAt: null,
  createdBy: 1,
  createdAt: '2026-12-16T18:00:00+00:00',
  manual: false,
  sources: [],
  ...patch,
})
const RECIPES: Record<number, string | null> = { 1: 'Auflauf', 2: 'Brot', 3: null }
const from = (recipeId: number, amount?: number | null, mealPlanEntryId: number | null = null): ShoppingItemSource => ({
  recipeId,
  recipeName: RECIPES[recipeId],
  mealPlanEntryId,
  ...(amount !== undefined && { amount, unit: amount === null ? null : 'g' }),
})
const g = (amount: number) => ({ amount, unit: 'g' })
const butter = item(1, 'Butter', { ...g(500), sources: [from(1, 200), from(2, 300)] })
const mehl = item(2, 'Mehl', { ...g(400), sources: [from(2, 400)] })
const salz = item(3, 'Salz', { ...g(10), sources: [from(1, 10)] })
const seife = item(4, 'Seife')

let list: ShoppingList
let push: (list: ShoppingList) => void
const withItems = (...items: ShoppingItem[]) => {
  list = {
    id: 4,
    name: 'Woche',
    groupId: null,
    version: 3,
    createdBy: 1,
    updatedAt: '2026-12-16T18:00:00+00:00',
    items,
  }
}

async function renderPage() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/shopping/4']}>
      <TooltipProvider>
        <Routes>
          <Route path="/shopping/:id" element={<Shopping />} />
          <Route path="/recipes/1" element={<p>Rezept 1</p>} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1, name: /Woche/ })
}
const toggle = () => screen.queryByRole('group', { name: 'Gruppieren nach' })
const choose = (name: string) => fireEvent.click(within(toggle()!).getByRole('radio', { name }))
async function byRecipes() {
  await renderPage()
  choose('Rezepte')
}
const section = (name: string) => screen.getByRole('list', { name })
const box = (name: string, inSection: string) =>
  within(section(inSection)).getByRole<HTMLInputElement>('checkbox', { name })
const titles = () => [...document.querySelectorAll('[data-section] h2')].map((h) => h.textContent)
// Each row as read out: name, amount, total.
const rows = (name: string) =>
  within(section(name))
    .getAllByRole('checkbox')
    .map((c) => {
      const details = document.getElementById(c.getAttribute('aria-describedby')!)!
      return [c.getAttribute('aria-label'), ...[...details.children].map((d) => d.textContent)].join(' | ')
    })

beforeEach(() => {
  localStorage.clear()
  network.offline = false
  setViewport(1200)
  withItems(butter, mehl, salz, seife)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => [toSummary(list)])
  vi.spyOn(foodly.shopping, 'get').mockImplementation(async () => list)
  vi.spyOn(foodly.shopping, 'onListAnswer').mockImplementation((handler) => {
    push = handler
    return () => {}
  })
  vi.spyOn(foodly.shopping, 'updateItem').mockImplementation(async (_, id, patch) => {
    list = {
      ...list,
      version: list.version + 1,
      items: list.items.map((i) => (i.id === id ? ({ ...i, ...patch } as ShoppingItem) : i)),
    }
    return list
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

it('switches between the areas and the recipes with each one’s share', async () => {
  await renderPage()
  expect(titles()).toEqual(['Sonstiges'])
  expect(rows('Sonstiges')[0]).toBe('Butter | 500 g | für Auflauf, Brot')
  choose('Rezepte')
  expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
  expect(rows('Auflauf')).toEqual(['Butter | 200 g | insgesamt 500 g', 'Salz | 10 g'])
  expect(rows('Brot')).toEqual(['Butter | 300 g | insgesamt 500 g', 'Mehl | 400 g'])
  expect(rows('Ohne Rezept')).toEqual(['Seife'])
  choose('Kategorien')
  expect(titles()).toEqual(['Sonstiges'])
})

it('shows unknown shares, the rest added by hand, hidden recipes and two plan days', async () => {
  withItems(
    item(1, 'Alt', { ...g(500), sources: [from(1)] }),
    item(2, 'Rest', { ...g(500), manual: true, sources: [from(1, 200)] }),
    item(3, 'Ohne Rest', { ...g(500), manual: true, sources: [from(1, null)] }),
    item(4, 'Geheim', { ...g(50), sources: [from(3, 50)] }),
    item(5, 'Zweimal', { ...g(300), sources: [from(2, 100, 7), from(2, 200, 8)] }),
  )
  await byRecipes()
  expect(titles()).toEqual(['Auflauf', 'Brot', 'Rezepte ohne Zugriff', 'Ohne Rezept'])
  expect(rows('Auflauf')).toEqual([
    'Alt | insgesamt 500 g',
    'Rest | 200 g | insgesamt 500 g',
    'Ohne Rest | insgesamt 500 g',
  ])
  expect(rows('Brot')).toEqual(['Zweimal | 300 g'])
  expect(rows('Rezepte ohne Zugriff')).toEqual(['Geheim | 50 g'])
  expect(rows('Ohne Rezept')).toEqual(['Rest | 300 g | insgesamt 500 g', 'Ohne Rest | insgesamt 500 g'])
})

it('remembers the choice on the device', async () => {
  await byRecipes()
  cleanup()
  await renderPage()
  expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
  expect(within(toggle()!).getByRole('radio', { name: 'Rezepte' }).getAttribute('aria-checked')).toBe('true')
})

it('goes back to the areas without open recipe items, and hides the switch', async () => {
  withItems(salz, seife)
  await byRecipes()
  box('Salz', 'Auflauf').focus()
  await act(async () => void fireEvent.click(box('Salz', 'Auflauf')))
  expect(titles()).toEqual(['Sonstiges', 'Erledigt'])
  expect(toggle()).toBeNull()
  expect(document.activeElement).toBe(box('Seife', 'Sonstiges'))
  // The choice stays for the next recipe.
  await act(async () => void fireEvent.click(box('Salz', 'Erledigt')))
  expect(titles()).toEqual(['Auflauf', 'Ohne Rezept'])
})

it('switches with the keyboard', async () => {
  await renderPage()
  const [categories, recipes] = within(toggle()!).getAllByRole('radio')
  categories.focus()
  fireEvent.keyDown(categories, { key: 'ArrowRight' })
  await waitFor(() => expect(document.activeElement).toBe(recipes))
  // The browser clicks a button on Enter and Space.
  expect(recipes.tagName).toBe('BUTTON')
})

it('switches offline', async () => {
  network.offline = true
  await byRecipes()
  expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
})

it('shows what the quick entry adds (#838): a new item without a recipe, and the rest of one that merged', async () => {
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async () => list)
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async () => {
    const items = list.items.map((i) => (i.id === 2 ? { ...i, amount: 500, manual: true } : i))
    return (list = { ...list, version: list.version + 1, items: [...items, item(5, 'Brot')] })
  })
  await byRecipes()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Hinzufügen' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Neuer Artikel' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Mehrere auf einmal' }))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Artikel' }), { target: { value: '100 g Mehl, Brot' } })
  fireEvent.click(dialog.getByRole('button', { name: '2 Artikel hinzufügen' }))
  await waitFor(() => expect(list.items).toHaveLength(5))
  await act(async () => {})
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(rows('Brot')).toEqual(['Butter | 300 g | insgesamt 500 g', 'Mehl | 400 g | insgesamt 500 g'])
  expect(rows('Ohne Rezept')).toEqual(['Mehl | 100 g | insgesamt 500 g', 'Seife', 'Brot'])
})

it('sorts a recipe’s items by the list’s categories (#857, #858)', async () => {
  withItems({ ...butter, category: 'backzutaten' }, { ...salz, category: 'gemuese' }, { ...seife, category: 'obst' })
  list.categoryOrder = ['backzutaten', 'gemuese']
  await byRecipes()
  expect(rows('Auflauf').map((r) => r.split(' ')[0])).toEqual(['Butter', 'Salz'])
  cleanup()
  // As after moving the ingredient in the dialog.
  list.items[0] = { ...list.items[0], category: 'sonstiges' }
  await renderPage()
  expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
  expect(rows('Auflauf').map((r) => r.split(' ')[0])).toEqual(['Salz', 'Butter'])
})

describe('ticking', () => {
  it('ticks the item in every section with one request and shows it once below, with its whole amount', async () => {
    await byRecipes()
    await act(async () => void fireEvent.click(box('Butter', 'Auflauf')))
    expect(rows('Auflauf')).toEqual(['Salz | 10 g'])
    expect(rows('Brot')).toEqual(['Mehl | 400 g'])
    expect(rows('Erledigt')).toEqual(['Butter | 500 g | für Auflauf, Brot'])
    expect(foodly.shopping.updateItem).toHaveBeenCalledExactlyOnceWith(4, 1, { checked: true })
  })

  it('comes back in both sections when it fails', async () => {
    vi.mocked(foodly.shopping.updateItem).mockRejectedValue(new Error('kaputt'))
    await byRecipes()
    fireEvent.click(box('Butter', 'Brot'))
    expect(rows('Brot')).toEqual(['Mehl | 400 g'])
    await waitFor(() => expect(rows('Brot')).toHaveLength(2))
    expect(rows('Auflauf')).toHaveLength(2)
  })

  it('keeps the focus in the section, on the next row or else the one before', async () => {
    await byRecipes()
    box('Butter', 'Brot').focus()
    await act(async () => void fireEvent.click(box('Butter', 'Brot')))
    expect(document.activeElement).toBe(box('Mehl', 'Brot'))
  })

  it('at a section’s end the focus goes up, not on to the next recipe', async () => {
    await byRecipes()
    box('Salz', 'Auflauf').focus()
    await act(async () => void fireEvent.click(box('Salz', 'Auflauf')))
    expect(document.activeElement).toBe(box('Butter', 'Auflauf'))
  })

  it('goes up to this section’s copy of an item that stands in two', async () => {
    await byRecipes()
    box('Mehl', 'Brot').focus()
    await act(async () => void fireEvent.click(box('Mehl', 'Brot')))
    expect(document.activeElement).toBe(box('Butter', 'Brot'))
  })

  it('never aims at the other row of the ticked item', async () => {
    withItems(butter, seife)
    await byRecipes()
    box('Butter', 'Auflauf').focus()
    await act(async () => void fireEvent.click(box('Butter', 'Auflauf')))
    expect(document.activeElement).toBe(box('Seife', 'Sonstiges'))
  })
})

describe('a change by someone else', () => {
  const answer = async (change: (items: ShoppingItem[]) => ShoppingItem[]) => {
    list = { ...list, version: list.version + 1, items: change(list.items) }
    await act(async () => push(list))
  }

  it('leaves the focus on the same row of an item that stands in two', async () => {
    await byRecipes()
    box('Butter', 'Brot').focus()
    await answer((items) => items.map((i) => (i.id === 3 ? { ...i, checked: true } : i)))
    expect(rows('Auflauf')).toHaveLength(1)
    expect(document.activeElement).toBe(box('Butter', 'Brot'))
  })

  it('follows a ticked item to „Erledigt“, and goes to the plus when it is gone', async () => {
    await byRecipes()
    box('Butter', 'Brot').focus()
    await answer((items) => items.map((i) => (i.id === 1 ? { ...i, checked: true } : i)))
    expect(document.activeElement).toBe(box('Butter', 'Erledigt'))
    await answer((items) => items.filter((i) => i.id !== 1))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hinzufügen' }))
  })

  it('moves the focus from the switch to the plus when the switch goes', async () => {
    await byRecipes()
    within(toggle()!).getByRole('radio', { name: 'Rezepte' }).focus()
    await answer((items) => items.filter((i) => i.sources.length === 0))
    expect(toggle()).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hinzufügen' }))
  })
})

describe('editing', () => {
  const edit = async (name: string, inSection: string) => {
    fireEvent.click(within(section(inSection)).getByRole('button', { name: `„${name}“ bearbeiten` }))
    return within(await screen.findByRole('dialog', { name: 'Artikel bearbeiten' }))
  }

  it('says that the amount is the whole one, and returns the focus to the row it came from', async () => {
    await byRecipes()
    const dialog = await edit('Butter', 'Brot')
    const amount = dialog.getByRole<HTMLInputElement>('textbox', { name: 'Menge' })
    expect(amount.value).toBe('500')
    expect(document.getElementById(amount.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Gilt für die Gesamtmenge aus allen Rezepten.',
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(within(section('Brot')).getByRole('button', { name: '„Butter“ bearbeiten' })),
    )
  })

  it('returns the focus there after saving, and to the plus after deleting', async () => {
    vi.spyOn(foodly.shopping, 'removeItem').mockResolvedValue(undefined)
    await byRecipes()
    let dialog = await edit('Butter', 'Brot')
    fireEvent.change(dialog.getByRole('textbox', { name: 'Menge' }), { target: { value: '600' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(within(section('Brot')).getByRole('button', { name: '„Butter“ bearbeiten' })),
    )
    expect(rows('Brot')[0]).toBe('Butter | 300 g | insgesamt 600 g')
    dialog = await edit('Butter', 'Brot')
    fireEvent.click(dialog.getByRole('button', { name: 'Artikel löschen' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hinzufügen' })))
    expect(rows('Brot')).toEqual(['Mehl | 400 g'])
  })

  it('says nothing of the kind with one recipe', async () => {
    await byRecipes()
    const dialog = await edit('Mehl', 'Brot')
    expect(dialog.queryByText(/Gesamtmenge/)).toBeNull()
  })
})

describe('taking a recipe off (#888)', () => {
  const menuButton = (recipe: string) => screen.getByRole('button', { name: `Aktionen für „${recipe}“` })
  const choose = async (recipe: string, entry: string) => {
    await openResponsiveMenu(menuButton(recipe))
    fireEvent.click(await screen.findByRole('menuitem', { name: entry }))
  }
  const ask = async (recipe: string) => {
    await choose(recipe, 'Von der Liste entfernen')
    return within(await screen.findByRole('alertdialog', { name: `„${recipe}“ von der Liste entfernen?` }))
  }
  // What the server answers without recipe 1.
  const spyRemove = (items: ShoppingItem[]) =>
    vi.spyOn(foodly.shopping, 'removeRecipe').mockImplementation(async () => {
      list = { ...list, version: list.version + 1, items }
      return list
    })
  const closed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

  it('has a menu per recipe, none for the collecting sections, and opens the recipe', async () => {
    withItems(butter, seife, item(9, 'Geheim', { sources: [from(3, 50)] }))
    await byRecipes()
    expect(document.querySelectorAll('[data-section] [data-menu]')).toHaveLength(2)
    await choose('Auflauf', 'Rezept ansehen')
    await screen.findByText('Rezept 1')
  })

  it.each([1200, 390])('removes it, shows the answer and goes on to the next section (%i px)', async (width) => {
    setViewport(width)
    const success = vi.spyOn(toast, 'success')
    const remove = spyRemove([{ ...butter, ...g(300), sources: [from(2, 300)] }, mehl, seife])
    await byRecipes()
    const dialog = await ask('Auflauf')
    expect(dialog.queryByText(/nicht bekannt/)).toBeNull()
    expect(dialog.queryByText(/Gruppe/)).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await closed()
    expect(remove).toHaveBeenCalledExactlyOnceWith(4, 1)
    expect(success).toHaveBeenCalledWith('„Auflauf“ entfernt')
    expect(titles()).toEqual(['Brot', 'Ohne Rezept'])
    expect(rows('Brot')).toEqual(['Butter | 300 g', 'Mehl | 400 g'])
    await waitFor(() => expect(document.activeElement).toBe(menuButton('Brot')))
  })

  it('goes to a section without a menu, back to the areas, or to „Artikel hinzufügen“ on an empty list', async () => {
    // „Erledigt“ stays too, but the open items come first.
    const eier = item(8, 'Eier', { checked: true })
    withItems(mehl, seife, eier)
    spyRemove([seife, eier])
    await byRecipes()
    fireEvent.click((await ask('Brot')).getByRole('button', { name: 'Entfernen' }))
    await closed()
    await waitFor(() => expect(document.activeElement).toBe(box('Seife', 'Sonstiges')))
    cleanup()
    withItems(salz)
    spyRemove([])
    await renderPage()
    fireEvent.click((await ask('Auflauf')).getByRole('button', { name: 'Entfernen' }))
    await closed()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Artikel hinzufügen' })))
  })

  it('waits for a tick still being saved, whether that works or not', async () => {
    let fail: () => void = () => {}
    vi.mocked(foodly.shopping.updateItem).mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new Error('ging nicht')))),
    )
    const remove = spyRemove([seife])
    withItems(mehl, salz, seife)
    await byRecipes()
    fireEvent.click(box('Mehl', 'Brot'))
    fireEvent.click((await ask('Auflauf')).getByRole('button', { name: 'Entfernen' }))
    await act(async () => {})
    expect(remove).not.toHaveBeenCalled()
    await act(async () => fail())
    await closed()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('cancelling sends nothing and returns to the menu', async () => {
    const remove = spyRemove([])
    await byRecipes()
    fireEvent.click((await ask('Brot')).getByRole('button', { name: 'Abbrechen' }))
    await closed()
    expect(remove).not.toHaveBeenCalled()
    expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
    await waitFor(() => expect(document.activeElement).toBe(menuButton('Brot')))
  })

  it('says how many shared items keep their amount, and that it goes for the group', async () => {
    withItems(
      item(1, 'Alt', { ...g(500), sources: [from(1), from(2, 100)] }),
      item(2, 'Hand', { ...g(500), manual: true, checked: true, sources: [from(1, null)] }),
      // Goes with the recipe; has no amount to keep; has a known share.
      item(3, 'Allein', { ...g(500), sources: [from(1)] }),
      item(4, 'Salz', { sources: [from(1, null), from(2, null)] }),
      butter,
    )
    list = { ...list, groupId: 5 }
    await byRecipes()
    const dialog = await ask('Auflauf')
    dialog.getByText('Bei 2 Artikeln ist die Menge für dieses Rezept nicht bekannt. Sie bleibt unverändert.')
    dialog.getByText('Gilt für alle Mitglieder der Gruppe.')
  })

  it('locks the buttons while it runs, and keeps the dialog with the message when it fails', async () => {
    let fail: () => void = () => {}
    const remove = vi
      .spyOn(foodly.shopping, 'removeRecipe')
      .mockImplementation(() => new Promise((_, reject) => (fail = () => reject(new Error('ging nicht')))))
    await byRecipes()
    const dialog = await ask('Auflauf')
    const confirm = dialog.getByRole('button', { name: 'Entfernen' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(remove).toHaveBeenCalled())
    expect(remove).toHaveBeenCalledTimes(1)
    expect(confirm.getAttribute('aria-disabled')).toBe('true')
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Abbrechen' }).disabled).toBe(true)
    await act(async () => fail())
    expect(dialog.getByRole('alert').textContent).toBe('ging nicht')
    expect(confirm.getAttribute('aria-disabled')).toBe('false')
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await closed()
    expect(titles()).toEqual(['Auflauf', 'Brot', 'Ohne Rezept'])
  })

  it('loads the list again and says so when the recipe is already off (404)', async () => {
    const toastError = vi.spyOn(toast, 'error')
    vi.spyOn(foodly.shopping, 'removeRecipe').mockRejectedValue(new ApiError('Not found', 404))
    await byRecipes()
    const dialog = await ask('Auflauf')
    list = { ...list, version: 9, items: [mehl, seife] }
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await closed()
    expect(toastError).toHaveBeenCalledExactlyOnceWith('Das Rezept steht nicht mehr auf der Liste')
    expect(titles()).toEqual(['Brot', 'Ohne Rezept'])
    await waitFor(() => expect(document.activeElement).toBe(menuButton('Brot')))
  })

  it('shows the gone state when the 404 means the whole list', async () => {
    const toastError = vi.spyOn(toast, 'error')
    vi.spyOn(foodly.shopping, 'removeRecipe').mockRejectedValue(new ApiError('Not found', 404))
    await byRecipes()
    const dialog = await ask('Auflauf')
    vi.mocked(foodly.shopping.get).mockRejectedValue(new ApiError('Not found', 404))
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await screen.findByText('Diese Liste gibt es nicht mehr')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('is blocked offline, looking at the recipe is not', async () => {
    network.offline = true
    await byRecipes()
    await openResponsiveMenu(menuButton('Auflauf'))
    const entry = await screen.findByRole('menuitem', { name: 'Von der Liste entfernen' })
    expect(entry.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(entry.getAttribute('aria-describedby')!)).not.toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Rezept ansehen' }).getAttribute('aria-disabled')).toBeNull()
  })
})
