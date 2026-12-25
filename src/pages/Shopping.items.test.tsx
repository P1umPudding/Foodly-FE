// The items of a list on the shopping page (#824): sections, ticking, adding, editing, clearing.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { toast, Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, foodly } from '../api'
import type { ShoppingItem, ShoppingList } from '../api/protocol'
import { SHOPPING_UNCHANGED } from '../api/shopping'
import * as items from '../shopping/items'
import { toSummary } from '../shopping/lists'
import { forgetDoubts } from '../shopping/sendItems'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => {
  const byId = {
    4: { id: 4, name: 'Zwiebel', plural: 'Zwiebeln', aliases: [], category: 'gemuese' },
    5: { id: 5, name: 'Butter', plural: null, aliases: [], category: 'milchprodukte_eier' },
  }
  return {
    useCurrentUserId: () => 1,
    useIngredients: () => ({ byId, status: 'ready' }),
    useTags: () => ({ byId: { Vegan: { id: 'Vegan', svg: null } } }),
    useUser: (id: number) => ({ id, name: id === 1 ? 'Kolja' : 'Daniel' }),
  }
})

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
  sources: [],
  ...patch,
})
const butter = item(1, 'Butter', {
  category: 'milchprodukte_eier',
  amount: 1.5,
  unit: 'kg',
  note: 'ungesalzen',
  sources: [
    { recipeId: 1, recipeName: '{Vegan} Kuchen', mealPlanEntryId: null },
    { recipeId: 2, recipeName: null, mealPlanEntryId: null },
    { recipeId: 3, recipeName: 'Sauce', mealPlanEntryId: 9 },
  ],
})
const seife = item(2, 'Seife')
const milch = item(3, 'Milch', { category: 'milchprodukte_eier', checked: true, checkedBy: 2 })

let server: ShoppingList
const change = (next: (items: ShoppingItem[]) => ShoppingItem[]) => {
  server = { ...server, version: server.version + 1, items: next(server.items) }
  return server
}
const withItems = (items: ShoppingItem[]) => {
  server = { id: 4, name: 'WG', groupId: 5, version: 3, createdBy: 1, updatedAt: '2026-12-16T18:00:00+00:00', items }
}

const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const names = (section: string) =>
  within(screen.getByRole('list', { name: section }))
    .getAllByRole('checkbox')
    .map((c) => c.getAttribute('aria-label'))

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
const plus = () => screen.getByRole('button', { name: 'Hinzufügen' })
async function chooseAdd(entry: string) {
  fireEvent.keyDown(plus(), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: entry }))
}
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

beforeEach(() => {
  localStorage.clear()
  setViewport(1200)
  withItems([butter, seife, milch])
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 5, name: 'WG', owner: 1, members: [2] }])
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => [toSummary(server)])
  vi.spyOn(foodly.shopping, 'get').mockImplementation(async () => server)
  vi.spyOn(foodly.shopping, 'updateItem').mockImplementation(async (_, id, patch) =>
    change((items) => items.map((i) => (i.id === id ? ({ ...i, ...patch } as ShoppingItem) : i))),
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  setCoarsePointer(false)
})

it('shows areas, sources, note, amount and who ticked', async () => {
  await renderPage()
  expect(names('Milchprodukte & Eier')).toEqual(['Butter'])
  expect(names('Sonstiges')).toEqual(['Seife'])
  expect(names('Erledigt')).toEqual(['Milch'])
  screen.getByText('Erstellt aus 3 Rezepten')
  // A tag token in a recipe's name reads as the tag.
  screen.getByText('für Vegan Kuchen, Sauce')
  screen.getByText('ungesalzen')
  screen.getByText('1,5 kg', { selector: '[aria-hidden]' })
  screen.getByText('abgehakt von Daniel')
})

it('shows neither „Erstellt aus“ nor, on a personal list, who ticked', async () => {
  withItems([seife, milch])
  server = { ...server, groupId: null }
  await renderPage()
  expect(screen.queryByText(/Erstellt aus/)).toBeNull()
  expect(screen.queryByText(/abgehakt von/)).toBeNull()
})

describe('ticking', () => {
  it('shows at once, sends the value and moves the focus on', async () => {
    let answer: () => void = () => {}
    vi.mocked(foodly.shopping.updateItem).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () =>
            resolve(change((items) => items.map((i) => (i.id === 1 ? { ...i, checked: true, checkedBy: 1 } : i))))
        }),
    )
    await renderPage()
    box('Butter').focus()
    fireEvent.click(box('Butter'))
    expect(names('Erledigt')).toEqual(['Butter', 'Milch'])
    screen.getByText('1 von 3 offen')
    screen.getByText('abgehakt von Kolja')
    expect(document.activeElement).toBe(box('Seife'))
    expect(foodly.shopping.updateItem).toHaveBeenCalledWith(4, 1, { checked: true })
    await act(async () => answer())
    expect(box('Butter').checked).toBe(true)
  })

  it('unticks with `checked: false`', async () => {
    await renderPage()
    await act(async () => void fireEvent.click(box('Milch')))
    expect(foodly.shopping.updateItem).toHaveBeenCalledWith(4, 3, { checked: false })
    expect(names('Milchprodukte & Eier')).toEqual(['Butter', 'Milch'])
  })

  it('ticks with a click on the row’s text', async () => {
    await renderPage()
    await act(async () => void fireEvent.click(screen.getByText('ungesalzen')))
    expect(names('Erledigt')).toEqual(['Butter', 'Milch'])
  })

  it('takes the tick back and says so when it fails', async () => {
    const toastError = vi.spyOn(toast, 'error')
    vi.mocked(foodly.shopping.updateItem).mockRejectedValue(new Error('kaputt'))
    await renderPage()
    fireEvent.click(box('Butter'))
    expect(box('Butter').checked).toBe(true)
    await waitFor(() => expect(box('Butter').checked).toBe(false))
    expect(toastError).toHaveBeenCalledWith('„Butter“ wurde nicht geändert: kaputt')
  })

  it('keeps the other ticks when one is answered', async () => {
    const answers: (() => void)[] = []
    vi.mocked(foodly.shopping.updateItem).mockImplementation(
      (_, id) =>
        new Promise((resolve) =>
          answers.push(() => resolve(change((items) => items.map((i) => (i.id === id ? { ...i, checked: true } : i))))),
        ),
    )
    await renderPage()
    fireEvent.click(box('Butter'))
    fireEvent.click(box('Seife'))
    await act(async () => answers[0]())
    expect(names('Erledigt')).toEqual(['Butter', 'Seife', 'Milch'])
    screen.getByText('Alles erledigt.')
  })

  it('sends the last value after the running request when ticked twice', async () => {
    let answer: () => void = () => {}
    vi.mocked(foodly.shopping.updateItem).mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(change((i) => i)))),
    )
    await renderPage()
    fireEvent.click(box('Butter'))
    fireEvent.click(box('Butter'))
    expect(foodly.shopping.updateItem).toHaveBeenCalledTimes(1)
    await act(async () => answer())
    expect(vi.mocked(foodly.shopping.updateItem).mock.calls.map((c) => c[2])).toEqual([
      { checked: true },
      { checked: false },
    ])
    expect(box('Butter').checked).toBe(false)
  })

  it('ignores an older answer that arrives late', async () => {
    const answers: (() => void)[] = []
    vi.mocked(foodly.shopping.updateItem).mockImplementation((_, id) => {
      const answer = change((items) => items.map((i) => (i.id === id ? { ...i, checked: true } : i)))
      return new Promise((resolve) => answers.push(() => resolve(answer)))
    })
    await renderPage()
    fireEvent.click(box('Butter'))
    fireEvent.click(box('Seife'))
    await act(async () => answers[1]())
    await act(async () => answers[0]())
    expect(names('Erledigt')).toEqual(['Butter', 'Seife', 'Milch'])
  })

  it('shows the gone state when the 404 on an item means the whole list', async () => {
    await renderPage()
    vi.mocked(foodly.shopping.updateItem).mockRejectedValue(new ApiError('Not found', 404))
    vi.mocked(foodly.shopping.get).mockRejectedValue(new ApiError('Not found', 404))
    fireEvent.click(box('Butter'))
    await screen.findByText('Diese Liste gibt es nicht mehr')
  })

  it('drops an item that is gone (404), loads the list again and says so', async () => {
    const toastError = vi.spyOn(toast, 'error')
    await renderPage()
    vi.mocked(foodly.shopping.updateItem).mockRejectedValue(new ApiError('Not found', 404))
    change((items) => [...items.filter((i) => i.id !== 1), item(8, 'Brot')])
    fireEvent.click(box('Butter'))
    await screen.findByRole('checkbox', { name: 'Brot' })
    expect(screen.queryByRole('checkbox', { name: 'Butter' })).toBeNull()
    expect(toastError).toHaveBeenCalledWith('Artikel wurde inzwischen entfernt')
  })
})

describe('adding', () => {
  beforeEach(() => {
    vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (_, inputs) =>
      change((items) => [...items, ...inputs.map((input, i) => item(20 + items.length + i, input.name))]),
    )
  })
  const openAdd = async () => {
    await chooseAdd('Neuer Artikel')
    return within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
  }

  it('adds a catalog entry with amount and unit, then takes the next item', async () => {
    await renderPage()
    const dialog = await openAdd()
    const name = dialog.getByRole('combobox', { name: 'Name' })
    expect(document.activeElement).toBe(name)
    type(name, 'zwie')
    fireEvent.click(dialog.getByRole('option', { name: 'Zwiebel' }))
    type(dialog.getByRole('textbox', { name: 'Menge' }), '1,5')
    type(dialog.getByRole('combobox', { name: 'Einheit' }), 'kg')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    await dialog.findByText('„Zwiebel“ hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(4, [
      { name: 'Zwiebel', ingredientId: 4, amount: 1.5, unit: 'kg' },
    ])
    expect(document.activeElement).toBe(name)
    expect((name as HTMLInputElement).value).toBe('')

    type(name, ' Klopapier ')
    type(dialog.getByRole('textbox', { name: 'Notiz' }), 'dreilagig')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    await dialog.findByText('„Klopapier“ hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenLastCalledWith(4, [{ name: 'Klopapier', note: 'dreilagig' }])
    fireEvent.click(dialog.getByRole('button', { name: 'Fertig' }))
    await waitFor(() => expect(document.activeElement).toBe(plus()))
  })

  it('links a catalog name typed in full, and drops the link when the name changes', async () => {
    await renderPage()
    const dialog = await openAdd()
    const name = dialog.getByRole('combobox', { name: 'Name' })
    type(name, 'zwiebeln')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    await dialog.findByText('„Zwiebel“ hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenLastCalledWith(4, [{ name: 'Zwiebel', ingredientId: 4 }])
    type(name, 'But')
    fireEvent.click(dialog.getByRole('option', { name: 'Butter' }))
    type(name, 'Butterbrotpapier')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    await dialog.findByText('„Butterbrotpapier“ hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenLastCalledWith(4, [{ name: 'Butterbrotpapier' }])
  })

  it('asks for a name and a number, and keeps what was typed when saving fails', async () => {
    await renderPage()
    const dialog = await openAdd()
    type(dialog.getByRole('textbox', { name: 'Menge' }), 'etwas')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    dialog.getByText('Gib einen Namen ein.')
    dialog.getByText('Gib eine Zahl ein, z. B. 1,5.')
    expect(foodly.shopping.addItems).not.toHaveBeenCalled()
    type(dialog.getByRole('textbox', { name: 'Menge' }), '2')
    type(dialog.getByRole('combobox', { name: 'Name' }), 'Seife')
    vi.mocked(foodly.shopping.addItems).mockRejectedValueOnce(new Error('ging nicht'))
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('ging nicht')
    expect(dialog.getByRole<HTMLInputElement>('combobox', { name: 'Name' }).value).toBe('Seife')
  })

  it('keeps what is typed for the next item while the last one is saved', async () => {
    let answer: () => void = () => {}
    vi.mocked(foodly.shopping.addItems).mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(change((i) => i)))),
    )
    await renderPage()
    const dialog = await openAdd()
    const name = dialog.getByRole<HTMLInputElement>('combobox', { name: 'Name' })
    type(name, 'Seife')
    type(dialog.getByRole('textbox', { name: 'Menge' }), '2')
    fireEvent.click(dialog.getByRole('button', { name: 'Hinzufügen' }))
    type(name, 'Brot')
    await act(async () => answer())
    expect(name.value).toBe('Brot')
    expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'Menge' }).value).toBe('')
  })

  it('offers adding on an empty list, and on touch without the keyboard', async () => {
    setViewport(390)
    setCoarsePointer(true)
    withItems([])
    await renderPage()
    screen.getByText('Noch keine Artikel')
    fireEvent.click(screen.getByRole('button', { name: 'Artikel hinzufügen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Artikel hinzufügen' })
    await act(async () => {})
    expect(dialog.querySelector('input:focus')).toBeNull()
  })
})

describe('several at once (#838)', () => {
  const send = () => vi.mocked(foodly.shopping.addItems)
  beforeEach(() => {
    forgetDoubts()
    vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async () => server)
    vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (_, inputs) =>
      change((items) => [...items, ...inputs.map((input, i) => item(20 + items.length + i, input.name))]),
    )
  })
  const openQuick = async () => {
    await renderPage()
    await chooseAdd('Neuer Artikel')
    const dialog = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Mehrere auf einmal' }))
    return { dialog, text: dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'Artikel' }) }
  }

  it('shows what it read, sends the ticked ones at once and takes the next text', async () => {
    const { dialog, text } = await openQuick()
    expect(document.activeElement).toBe(text)
    expect(dialog.getByRole('button', { name: '0 Artikel hinzufügen' }).getAttribute('aria-disabled')).toBe('true')
    type(text, '500 Gramm Mehl, Butter und zwei Zwiebeln')
    dialog.getByText('3 Artikel erkannt')
    const rows = within(dialog.getByRole('list', { name: '3 Artikel erkannt' }))
    expect(rows.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual([
      'Mehl',
      'Butter',
      'Zwiebel',
    ])
    rows.getByText('500 g', { selector: '[aria-hidden]' })
    fireEvent.click(rows.getByRole('checkbox', { name: 'Butter' }))
    // Typing on doesn't tick it again.
    type(text, '500 Gramm Mehl, Butter und zwei Zwiebeln, Brot')
    fireEvent.click(dialog.getByRole('button', { name: '3 Artikel hinzufügen' }))
    await screen.findByText('3 Artikel hinzugefügt')
    expect(send().mock.calls).toEqual([
      [
        4,
        [{ name: 'Mehl', amount: 500, unit: 'g' }, { name: 'Zwiebel', ingredientId: 4, amount: 2 }, { name: 'Brot' }],
      ],
    ])
    await waitFor(() => expect(text.value).toBe(''))
    expect(document.activeElement).toBe(text)
  })

  it('keeps the text on an error, and says when the list is full', async () => {
    const { dialog, text } = await openQuick()
    type(text, 'Brot, Käse')
    send().mockRejectedValueOnce(new ApiError('a list holds at most 500 items', 422, 'UNPROCESSABLE', true))
    fireEvent.click(dialog.getByRole('button', { name: '2 Artikel hinzufügen' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('Die Liste ist voll, höchstens 500 Artikel.')
    expect(text.value).toBe('Brot, Käse')
    expect(text.readOnly).toBe(false)
  })

  it('never sends again by itself after a request without an answer, and asks if the list changed', async () => {
    const { dialog, text } = await openQuick()
    type(text, 'Brot, Käse')
    send().mockImplementationOnce(async () => {
      change((items) => [...items, item(30, 'Brot'), item(31, 'Käse')])
      throw new ApiError('Gateway', 504, 'HTTP')
    })
    fireEvent.click(dialog.getByRole('button', { name: '2 Artikel hinzufügen' }))
    await dialog.findByRole('alert')
    expect(send()).toHaveBeenCalledTimes(1)
    expect(text.value).toBe('Brot, Käse')
    fireEvent.click(dialog.getByRole('button', { name: '2 Artikel hinzufügen' }))
    const anyway = await dialog.findByRole('button', { name: 'Trotzdem hinzufügen' })
    expect(send()).toHaveBeenCalledTimes(1)
    fireEvent.click(anyway)
    await screen.findByText('2 Artikel hinzugefügt')
    expect(send()).toHaveBeenCalledTimes(2)
  })

  it('keeps the text locked after a partial send and sends only the rest', async () => {
    const { dialog, text } = await openQuick()
    type(text, Array.from({ length: 202 }, (_, i) => `Ding${i}`).join(','))
    send()
      .mockImplementationOnce(async () => change((items) => items))
      .mockRejectedValueOnce(new ApiError('nein', 400, 'BAD_REQUEST'))
    // By text: a role query over 200 rows takes seconds.
    fireEvent.click(dialog.getByText('202 Artikel hinzufügen'))
    await dialog.findByText(/^200 von 202 Artikeln sind schon hinzugefügt\./)
    expect(text.readOnly).toBe(true)
    fireEvent.click(dialog.getByText('2 Artikel hinzufügen'))
    await screen.findByText('202 Artikel hinzugefügt')
    expect(send().mock.calls.map(([, inputs]) => inputs.length)).toEqual([200, 2, 2])
    expect(text.value).toBe('')
    expect(text.readOnly).toBe(false)
  })

  it('closes when the list is gone', async () => {
    const { dialog, text } = await openQuick()
    type(text, 'Brot')
    vi.mocked(foodly.shopping.getLive).mockRejectedValue(new ApiError('Not found', 404))
    fireEvent.click(dialog.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('Diese Liste gibt es nicht mehr')
    expect(send()).not.toHaveBeenCalled()
  })

  it('goes on reading offline but doesn’t send', async () => {
    const { dialog, text } = await openQuick()
    vi.spyOn(foodly.offline, 'isOffline').mockReturnValue(true)
    type(text, 'Brot, Käse')
    dialog.getByText('2 Artikel erkannt')
    const button = dialog.getByRole('button', { name: '2 Artikel hinzufügen' })
    expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Hinzufügen ist offline nicht möglich.',
    )
    fireEvent.click(button)
    expect(send()).not.toHaveBeenCalled()
  })

  it('keeps both inputs when switching, and the keyboard shut on touch', async () => {
    setCoarsePointer(true)
    const { dialog, text } = await openQuick()
    expect(document.activeElement).not.toBe(text)
    type(text, 'Brot')
    fireEvent.click(dialog.getByRole('button', { name: 'Einzeln eingeben' }))
    type(dialog.getByRole('combobox', { name: 'Name' }), 'Wurst')
    fireEvent.click(dialog.getByRole('button', { name: 'Mehrere auf einmal' }))
    expect(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'Artikel' }).value).toBe('Brot')
    fireEvent.click(dialog.getByRole('button', { name: 'Einzeln eingeben' }))
    expect(dialog.getByRole<HTMLInputElement>('combobox', { name: 'Name' }).value).toBe('Wurst')
    fireEvent.click(dialog.getByRole('button', { name: 'Mehrere auf einmal' }))
    fireEvent.click(dialog.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(document.activeElement?.tagName).not.toBe('TEXTAREA')
  })
})

describe('the plus (#859)', () => {
  const ENTRIES = ['Neuer Artikel', 'Aus Rezept', 'Aus dem Plan']
  const DIALOGS = ['Artikel hinzufügen', 'Zutaten aus einem Rezept', 'Zutaten aus dem Plan']

  it.each([1200, 390])('is the one way in, and has the focus again after each dialog (%i px)', async (width) => {
    setViewport(width)
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    await renderPage()
    for (const name of ['Artikel', 'Rezept', 'Aus dem Plan']) expect(screen.queryByRole('button', { name })).toBeNull()
    for (const [i, entry] of ENTRIES.entries()) {
      if (width > 760) fireEvent.keyDown(plus(), { key: 'Enter' })
      else fireEvent.click(plus())
      const menu = await screen.findByRole('menu', { name: 'Hinzufügen' })
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((m) => m.textContent),
      ).toEqual(ENTRIES)
      fireEvent.click(within(menu).getByRole('menuitem', { name: entry }))
      const dialog = await screen.findByRole('dialog', { name: DIALOGS[i] })
      fireEvent.keyDown(dialog, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(plus()))
    }
  })

  it('floats outside the page on the phone, whose content may be moved by a transform', async () => {
    setViewport(390)
    await renderPage()
    expect(screen.getByRole('heading', { level: 1 }).closest('body > div')!.contains(plus())).toBe(false)
  })

  it('leaves no empty line above the list on the phone', async () => {
    setViewport(390)
    withItems([seife])
    await renderPage()
    const section = screen.getByRole('region', { name: 'Sonstiges' })
    expect(section.previousElementSibling).toBeNull()
    // The page's bottom padding that keeps the last row clear of the plus (#74).
    expect(section.closest('.phone\\:pb-24')).not.toBeNull()
  })

  it('is not there while the list loads, failed or is gone', async () => {
    setViewport(390)
    vi.mocked(foodly.shopping.get).mockRejectedValue(new Error('weg'))
    render(
      <MemoryRouter useTransitions={false} initialEntries={['/shopping/4']}>
        <TooltipProvider>
          <Routes>
            <Route path="/shopping/:id" element={<Shopping />} />
          </Routes>
        </TooltipProvider>
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull()
    await screen.findByText('Liste konnte nicht geladen werden')
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull()
    vi.mocked(foodly.shopping.get).mockRejectedValue(new ApiError('Not found', 404))
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await screen.findByText('Diese Liste gibt es nicht mehr')
    expect(screen.queryByRole('button', { name: 'Hinzufügen' })).toBeNull()
  })
})

describe('editing', () => {
  const openEdit = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `„${name}“ bearbeiten` }))
    return within(await screen.findByRole('dialog', { name: 'Artikel bearbeiten' }))
  }

  it('sends only what changed, and null for emptied fields', async () => {
    await renderPage()
    let dialog = await openEdit('Butter')
    expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'Menge' }).value).toBe('1,5')
    type(dialog.getByRole('textbox', { name: 'Name' }), 'Margarine')
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await screen.findByRole('checkbox', { name: 'Margarine' })
    expect(foodly.shopping.updateItem).toHaveBeenLastCalledWith(4, 1, { name: 'Margarine' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    dialog = await openEdit('Margarine')
    type(dialog.getByRole('textbox', { name: 'Menge' }), '')
    type(dialog.getByRole('combobox', { name: 'Einheit' }), '')
    type(dialog.getByRole('textbox', { name: 'Notiz' }), ' ')
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(foodly.shopping.updateItem).toHaveBeenLastCalledWith(4, 1, { amount: null, unit: null, note: null })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '„Margarine“ bearbeiten' }))
  })

  describe('the category (#858)', () => {
    const field = (dialog: ReturnType<typeof within>) => dialog.getByRole('combobox', { name: 'Kategorie' })
    const describedBy = (el: HTMLElement) =>
      el
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
    const choose = async (dialog: ReturnType<typeof within>, name: string) => {
      fireEvent.keyDown(field(dialog), { key: 'Enter' })
      fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' })
      await waitFor(() => expect(screen.queryByRole('option')).toBeNull())
    }
    const save = async (dialog: ReturnType<typeof within>) => {
      fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    const zwiebeln = [
      item(7, 'Zwiebel', { ingredientId: 4, category: 'gemuese', defaultCategory: 'gemuese' }),
      item(8, 'Zwiebel', { ingredientId: 4, category: 'gemuese', defaultCategory: 'gemuese', unit: 'Bund' }),
    ]
    const HINT = 'Gilt in dieser Liste auch, wenn du die Zutat wieder hinzufügst.'

    it('moves the ingredient’s items to the chosen area, and the focus with them', async () => {
      withItems([...zwiebeln, seife])
      server = { ...server, categoryOrder: ['fisch', 'gemuese'] }
      vi.mocked(foodly.shopping.updateItem).mockImplementation(async (_, __, patch) =>
        change((all) => all.map((i) => (i.ingredientId === 4 ? { ...i, category: patch.category! } : i))),
      )
      await renderPage()
      const dialog = await openEdit('Seife')
      expect(field(dialog).textContent).toBe('Sonstiges')
      fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      fireEvent.click(screen.getAllByRole('button', { name: '„Zwiebel“ bearbeiten' })[0])
      const edit = within(await screen.findByRole('dialog', { name: 'Artikel bearbeiten' }))
      expect(field(edit).textContent).toBe('Gemüse')
      expect(describedBy(field(edit))).toEqual([`${HINT} Gilt für alle Mitglieder der Gruppe.`])
      expect(edit.queryByText(/^Standard:/)).toBeNull()
      fireEvent.keyDown(field(edit), { key: 'Enter' })
      const options = (await screen.findAllByRole('option')).map((o) => o.textContent)
      expect(options).toHaveLength(18)
      expect(options.slice(0, 3)).toEqual(['Fisch', 'Gemüse', 'Obst'])
      fireEvent.keyDown(screen.getByRole('option', { name: 'Obst' }), { key: 'Enter' })
      await waitFor(() => expect(describedBy(field(edit))[0]).toBe('Standard: Gemüse'))
      await save(edit)
      expect(foodly.shopping.updateItem).toHaveBeenCalledExactlyOnceWith(4, 7, { category: 'obst' })
      expect(names('Obst')).toEqual(['Zwiebel', 'Zwiebel'])
      expect(screen.queryByRole('list', { name: 'Gemüse' })).toBeNull()
      expect(document.activeElement).toBe(screen.getAllByRole('button', { name: '„Zwiebel“ bearbeiten' })[0])
      expect(document.activeElement?.closest('ul')).toBe(screen.getByRole('list', { name: 'Obst' }))
    })

    it('„Zurücksetzen“ sends null, keeping the focus in the dialog', async () => {
      withItems([{ ...zwiebeln[0], category: 'obst' }])
      server = { ...server, groupId: null }
      await renderPage()
      const dialog = await openEdit('Zwiebel')
      expect(describedBy(field(dialog))).toEqual(['Standard: Gemüse', HINT])
      fireEvent.click(dialog.getByRole('button', { name: 'Kategorie zurücksetzen' }))
      expect(field(dialog).textContent).toBe('Gemüse')
      expect(document.activeElement).toBe(field(dialog))
      expect(dialog.queryByText(/^Standard:/)).toBeNull()
      await save(dialog)
      expect(foodly.shopping.updateItem).toHaveBeenCalledExactlyOnceWith(4, 7, { category: null })
    })

    it('sends name and category together, also for a copy without the default', async () => {
      await renderPage()
      const dialog = await openEdit('Seife')
      type(dialog.getByRole('textbox', { name: 'Name' }), 'Kernseife')
      await choose(dialog, 'Obst')
      expect(dialog.queryByText(/^Standard:/)).toBeNull()
      await save(dialog)
      expect(foodly.shopping.updateItem).toHaveBeenCalledExactlyOnceWith(4, 2, { name: 'Kernseife', category: 'obst' })
    })

    it('leaves alone what another member chose while the dialog was open', async () => {
      withItems([zwiebeln[0]])
      let put: (list: ShoppingList) => void = () => {}
      vi.spyOn(foodly.shopping, 'onListAnswer').mockImplementation((handler) => {
        put = handler
        return () => {}
      })
      await renderPage()
      const dialog = await openEdit('Zwiebel')
      act(() => put(change((all) => all.map((i) => ({ ...i, category: 'fisch' })))))
      type(dialog.getByRole('textbox', { name: 'Notiz' }), 'rot')
      await save(dialog)
      expect(foodly.shopping.updateItem).toHaveBeenCalledExactlyOnceWith(4, 7, { note: 'rot' })
      expect(names('Fisch')).toEqual(['Zwiebel'])
    })

    it('sends nothing for a category chosen and taken back, and offers none when adding', async () => {
      withItems([zwiebeln[0]])
      await renderPage()
      const dialog = await openEdit('Zwiebel')
      await choose(dialog, 'Obst')
      await choose(dialog, 'Gemüse')
      await save(dialog)
      expect(foodly.shopping.updateItem).not.toHaveBeenCalled()
      await chooseAdd('Neuer Artikel')
      const add = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
      expect(add.queryByRole('combobox', { name: 'Kategorie' })).toBeNull()
    })
  })

  it('deletes an item', async () => {
    const remove = vi.spyOn(foodly.shopping, 'removeItem').mockResolvedValue(undefined)
    await renderPage()
    const dialog = await openEdit('Seife')
    fireEvent.click(dialog.getByRole('button', { name: 'Artikel löschen' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Seife', hidden: true })).toBeNull())
    expect(remove).toHaveBeenCalledWith(4, 2)
    await waitFor(() => expect(document.activeElement).toBe(plus()))
  })

  it('closes and says so when the item is gone (404)', async () => {
    const toastError = vi.spyOn(toast, 'error')
    await renderPage()
    vi.mocked(foodly.shopping.updateItem).mockRejectedValue(new ApiError('Not found', 404))
    const dialog = await openEdit('Seife')
    type(dialog.getByRole('textbox', { name: 'Name' }), 'Kernseife')
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toastError).toHaveBeenCalledWith('Artikel wurde inzwischen entfernt')
    expect(screen.queryByRole('checkbox', { name: 'Seife' })).toBeNull()
  })
})

describe('clearing', () => {
  const openClear = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Erledigte entfernen' }))
    return within(await screen.findByRole('alertdialog', { name: 'Erledigte entfernen?' }))
  }
  let clear: MockInstance<typeof foodly.shopping.clearChecked>
  beforeEach(() => {
    clear = vi
      .spyOn(foodly.shopping, 'clearChecked')
      .mockImplementation(async () => change((items) => items.filter((i) => !i.checked)))
  })

  it('removes the ticked items after asking', async () => {
    await renderPage()
    const dialog = await openClear()
    dialog.getByText('Der abgehakte Artikel wird von der Liste gelöscht, für alle in der Gruppe.')
    expect(clear).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Erledigt' })).toBeNull())
    expect(clear).toHaveBeenCalledWith(4)
  })

  it('waits for running ticks, so an item just unticked stays', async () => {
    const answers: (() => void)[] = []
    vi.mocked(foodly.shopping.updateItem).mockImplementation(
      (_, id, patch) =>
        new Promise((resolve) =>
          answers.push(() =>
            resolve(change((items) => items.map((i) => (i.id === id ? ({ ...i, ...patch } as ShoppingItem) : i)))),
          ),
        ),
    )
    await renderPage()
    fireEvent.click(box('Butter'))
    fireEvent.click(box('Butter'))
    const dialog = await openClear()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await act(async () => answers[0]())
    expect(clear).not.toHaveBeenCalled()
    await act(async () => answers[1]())
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Erledigt' })).toBeNull())
    expect(server.items.map((i) => i.name)).toEqual(['Butter', 'Seife'])
  })

  it('removes nothing when a tick could not be saved', async () => {
    let fail: () => void = () => {}
    vi.mocked(foodly.shopping.updateItem).mockReturnValue(
      new Promise((_, reject) => (fail = () => reject(new Error('kaputt')))),
    )
    await renderPage()
    fireEvent.click(box('Butter'))
    const dialog = await openClear()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await act(async () => fail())
    await dialog.findByText('Ein Haken wurde nicht gespeichert, deshalb wurde nichts entfernt.')
    expect(clear).not.toHaveBeenCalled()
  })

  it('returns focus to its button after cancelling, and to the page when the list is gone', async () => {
    await renderPage()
    let dialog = await openClear()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Erledigte entfernen' })),
    )
    clear.mockRejectedValue(new ApiError('Not found', 404))
    dialog = await openClear()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    const gone = await screen.findByText('Diese Liste gibt es nicht mehr')
    await waitFor(() => expect(document.activeElement?.contains(gone)).toBe(true))
    expect(document.activeElement).not.toBe(document.body)
  })
})

describe('others’ changes (#825)', () => {
  // `online` asks at once, so the page needs no fake timers.
  const poll = () => act(async () => void window.dispatchEvent(new Event('online')))

  it('shows them, keeping an open dialog and what is typed in it', async () => {
    await renderPage()
    await chooseAdd('Neuer Artikel')
    const dialog = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
    type(dialog.getByRole('combobox', { name: 'Name' }), 'Bro')
    change((items) => items.map((i) => (i.id === 1 ? { ...i, checked: true, checkedBy: 2 } : i)))
    await poll()
    expect(foodly.shopping.get).toHaveBeenLastCalledWith(4, 3, expect.any(AbortSignal))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Butter', hidden: true }).checked).toBe(true)
    expect(dialog.getByRole<HTMLInputElement>('combobox', { name: 'Name' }).value).toBe('Bro')
  })

  it('does not render the items again on 304', async () => {
    await renderPage()
    vi.mocked(foodly.shopping.get).mockResolvedValue(SHOPPING_UNCHANGED as never)
    // The polling starts in an effect, which may run after the heading is there; an event before it asks nothing.
    await waitFor(async () => {
      await poll()
      expect(foodly.shopping.get).toHaveBeenLastCalledWith(4, 3, expect.any(AbortSignal))
    })
    vi.mocked(foodly.shopping.get).mockClear()
    const list = screen.getByRole('list', { name: 'Sonstiges' })
    const mutations: MutationRecord[] = []
    const observer = new MutationObserver((m) => mutations.push(...m))
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    const rendered = vi.spyOn(items, 'sectionItems')
    await poll()
    expect(foodly.shopping.get).toHaveBeenLastCalledWith(4, 3, expect.any(AbortSignal))
    expect(rendered).not.toHaveBeenCalled()
    expect(mutations).toEqual([])
    expect(list.isConnected).toBe(true)
    observer.disconnect()
    // Proves the spy sees a render when there is one.
    vi.mocked(foodly.shopping.get).mockResolvedValue(change((i) => i) as never)
    await poll()
    expect(rendered).toHaveBeenCalled()
  })

  it('does not take back a tick with an answer from before it', async () => {
    await renderPage()
    let answer: () => void = () => {}
    const before = { ...server }
    vi.mocked(foodly.shopping.get).mockReturnValueOnce(
      new Promise((resolve) => (answer = () => resolve(before as never))) as never,
    )
    await poll()
    await act(async () => void fireEvent.click(box('Butter')))
    await act(async () => answer())
    expect(box('Butter').checked).toBe(true)
  })

  it('keeps the focus on a row someone else ticks, and moves it off one they remove', async () => {
    await renderPage()
    box('Butter').focus()
    change((items) => items.map((i) => (i.id === 1 ? { ...i, checked: true, checkedBy: 2 } : i)))
    await poll()
    expect(names('Erledigt')).toContain('Butter')
    expect(document.activeElement).toBe(box('Butter'))
    change((items) => items.filter((i) => i.id !== 1))
    await poll()
    expect(document.activeElement).toBe(plus())
  })

  it('says so when the ticked items are gone before „Entfernen“', async () => {
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Erledigte entfernen' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    change((items) => items.filter((i) => !i.checked))
    await poll()
    dialog.getByText('Es ist nichts mehr abgehakt.')
    expect(dialog.getByRole('button', { name: 'Entfernen' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('shows the gone state once the list is deleted', async () => {
    await renderPage()
    vi.mocked(foodly.shopping.get).mockRejectedValue(new ApiError('Not found', 404))
    await poll()
    screen.getByText('Diese Liste gibt es nicht mehr')
  })
})
