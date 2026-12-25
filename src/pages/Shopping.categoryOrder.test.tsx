// „Kategorien sortieren“ of a shopping list (#857).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import type { IngredientCategory, ShoppingList } from '../api/protocol'
import { INGREDIENT_CATEGORIES } from '../catalog/ingredientCategories'
import { toSummary } from '../shopping/lists'
import { openResponsiveMenu } from '../test/menu'
import { stubSwiping, swipe } from '../test/swipe'
import { setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useIngredients: () => ({ byId: {} }),
  useTags: () => ({ byId: {} }),
  useUser: () => undefined,
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const item = (id: number, name: string, category: IngredientCategory) => ({
  id,
  position: id,
  name,
  ingredientId: null,
  category,
  amount: null,
  unit: null,
  note: null,
  checked: false,
  checkedBy: null,
  checkedAt: null,
  createdBy: 1,
  createdAt: '2026-12-16T18:00:00+00:00',
  sources: [],
})
const makeList = (groupId: number | null): ShoppingList => ({
  id: 4,
  name: 'Woche',
  groupId,
  version: 3,
  createdBy: 1,
  updatedAt: '2026-12-16T18:00:00+00:00',
  categoryOrder: INGREDIENT_CATEGORIES,
  items: [item(1, 'Möhre', 'gemuese'), item(2, 'Apfel', 'obst'), item(3, 'Lachs', 'fisch')],
})

let list: ShoppingList
beforeEach(() => {
  localStorage.clear()
  setViewport(1200)
  list = makeList(null)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 5, name: 'WG', owner: 1, members: [2] }])
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => [toSummary(list)])
  vi.spyOn(foodly.shopping, 'get').mockImplementation((async () => list) as typeof foodly.shopping.get)
})
afterEach(() => {
  vi.restoreAllMocks()
  network.offline = false
})

const dialog = () => screen.getByRole('dialog', { name: 'Kategorien sortieren' })
const rows = () =>
  within(within(dialog()).getByRole('list', { name: 'Kategorien' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent)
// `hidden`: the page behind the open dialog, too.
const areas = () =>
  screen
    .getAllByRole('heading', { level: 2, hidden: true })
    .map((h) => h.textContent)
    .filter((t) => /^(Gemüse|Obst|Fisch)/.test(t ?? ''))
const press = (name: string) => fireEvent.click(within(dialog()).getByRole('button', { name }))
const move = async (category: string, direction: 'Nach oben' | 'Nach unten') => {
  await openResponsiveMenu(within(dialog()).getByRole('button', { name: `„${category}“ verschieben` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: direction }))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
}
async function openDialog() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/shopping/4']}>
      <TooltipProvider>
        <Routes>
          <Route path="/shopping/:id" element={<Shopping />} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
  await openResponsiveMenu(await screen.findByRole('button', { name: 'Aktionen für „Woche“' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Kategorien sortieren' }))
  await screen.findByRole('dialog', { name: 'Kategorien sortieren' })
}
const spySave = () =>
  vi.spyOn(foodly.shopping, 'setCategoryOrder').mockImplementation(async (_, order) => {
    list = { ...list, version: list.version + 1, categoryOrder: order ?? INGREDIENT_CATEGORIES }
    return list
  })

describe.each([1200, 390])('at %i px', (width) => {
  beforeEach(() => setViewport(width))

  it('moves a category with the menu, announces it, and the list follows after saving', async () => {
    const save = spySave()
    await openDialog()
    expect(rows()).toHaveLength(18)
    expect(within(dialog()).queryByText('Gilt für alle Mitglieder der Gruppe.')).toBeNull()
    await move('Gemüse', 'Nach unten')
    expect(rows().slice(0, 3)).toEqual(['Obst', 'Gemüse', 'Kräuter'])
    expect(within(dialog()).getByRole('status').textContent).toBe('Gemüse ist jetzt an Position 2 von 18')
    expect(areas()).toEqual(['Gemüse', 'Obst', 'Fisch'])
    press('Speichern')
    await waitFor(() => expect(areas()).toEqual(['Obst', 'Gemüse', 'Fisch']))
    expect(save).toHaveBeenCalledExactlyOnceWith(4, ['obst', 'gemuese', ...INGREDIENT_CATEGORIES.slice(2)])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „Woche“' }))
  })
})

describe('on the phone', () => {
  const list = () => within(dialog()).getByRole('list', { name: 'Kategorien' })
  // Longer than the sheet takes to close.
  const settle = () => act(() => new Promise((r) => setTimeout(r, 700)))
  beforeEach(() => setViewport(390))
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a swipe over the rows closes the sheet', async () => {
    await openDialog()
    stubSwiping()
    swipe(list(), 300)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('once something is moved only a swipe on the handle does', async () => {
    await openDialog()
    await move('Gemüse', 'Nach unten')
    stubSwiping()
    swipe(list(), 300)
    await settle()
    expect(rows()[0]).toBe('Obst')
    swipe(dialog().querySelector('[data-vaul-handle]')!, 300)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('dragging a grip leaves the sheet where it is', async () => {
    await openDialog()
    stubSwiping()
    swipe(within(dialog()).getAllByTestId('category-grip')[0], 300)
    await settle()
    dialog()
  })

  it('„Speichern“ does nothing while the cancelled sheet slides out', async () => {
    const save = spySave()
    await openDialog()
    await move('Gemüse', 'Nach unten')
    // An animation keeps the closed sheet mounted.
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el, pseudo) =>
        new Proxy(real(el, pseudo), {
          get: (t, k) => (k === 'animationName' ? `slide-${el.getAttribute('data-state')}` : Reflect.get(t, k)),
        }),
    )
    const sheet = dialog()
    fireEvent.animationStart(sheet)
    press('Abbrechen')
    expect(sheet.dataset.state).toBe('closed')
    fireEvent.click(within(sheet).getByText('Speichern'))
    expect(save).not.toHaveBeenCalled()
  })
})

it('offers no way past either end', async () => {
  await openDialog()
  for (const [category, only] of [
    ['Gemüse', 'Nach unten'],
    ['Sonstiges', 'Nach oben'],
  ]) {
    await openResponsiveMenu(within(dialog()).getByRole('button', { name: `„${category}“ verschieben` }))
    expect((await screen.findAllByRole('menuitem')).map((i) => i.textContent)).toEqual([only])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
  dialog()
})

describe('dragging', () => {
  const regionScroll = vi.fn()
  const pointer = { pointerId: 1, isPrimary: true, button: 0 }
  const grab = (k: number, clientY: number) =>
    fireEvent.pointerDown(within(dialog()).getAllByTestId('category-grip')[k], { ...pointer, clientY })
  const moveTo = (clientY: number) => fireEvent.pointerMove(window, { ...pointer, clientY })
  const release = (clientY: number) => fireEvent.pointerUp(window, { ...pointer, clientY })
  const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))

  // jsdom has no layout: 18 rows of 40 px in a region 300 px high.
  beforeEach(() => {
    const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'LI') return box([...this.parentElement!.children].indexOf(this) * 40, 40)
      return this.tagName === 'UL' ? box(0, 720) : box(0, 300)
    })
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'LI' ? [...this.parentElement!.children].indexOf(this) * 40 : 0
    })
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo)
      return el.classList.contains('overflow-y-auto')
        ? new Proxy(style, { get: (t, k) => (k === 'overflowY' ? 'auto' : Reflect.get(t, k)) })
        : style
    })
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(720)
    HTMLElement.prototype.scrollBy = regionScroll.mockClear()
  })
  afterEach(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollBy
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate
  })

  it('drags by the grip and scrolls the dialog, not the page, near its edge', async () => {
    const pageScroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    await openDialog()
    grab(0, 20)
    moveTo(295)
    await wait(50)
    expect(regionScroll).toHaveBeenCalled()
    expect(pageScroll).not.toHaveBeenCalled()
    moveTo(105)
    release(105)
    await waitFor(() => expect(rows().slice(0, 4)).toEqual(['Obst', 'Kräuter', 'Gemüse', 'Gewürze']))
  })

  it('holding a row at the edge without moving it scrolls nothing', async () => {
    await openDialog()
    grab(6, 280)
    moveTo(282)
    await wait(50)
    expect(regionScroll).not.toHaveBeenCalled()
    release(282)
  })

  it('saves a row that still glides into its place', async () => {
    const save = spySave()
    await openDialog()
    grab(0, 20)
    moveTo(65)
    release(65)
    press('Speichern')
    expect(save).toHaveBeenCalledExactlyOnceWith(4, ['obst', 'gemuese', ...INGREDIENT_CATEGORIES.slice(2)])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Escape gives up the drag, not the dialog', async () => {
    await openDialog()
    grab(0, 20)
    moveTo(105)
    fireEvent.keyDown(dialog(), { key: 'Escape' })
    await wait(200)
    expect(rows()[0]).toBe('Gemüse')
  })

  it('slides the rows from the first move on', async () => {
    const animate = vi.fn()
    HTMLElement.prototype.animate = animate
    await openDialog()
    animate.mockClear()
    await move('Gemüse', 'Nach unten')
    expect(animate).toHaveBeenCalledWith([{ transform: 'translateY(-40px)' }, { transform: 'none' }], expect.anything())
  })
})

it('„Abbrechen“ and saving without a move send nothing', async () => {
  const save = spySave()
  await openDialog()
  await move('Gemüse', 'Nach unten')
  press('Abbrechen')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(areas()).toEqual(['Gemüse', 'Obst', 'Fisch'])

  await openResponsiveMenu(screen.getByRole('button', { name: 'Aktionen für „Woche“' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Kategorien sortieren' }))
  await screen.findByRole('dialog')
  expect(rows()[0]).toBe('Gemüse')
  press('Speichern')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(save).not.toHaveBeenCalled()
})

it('„Standard wiederherstellen“ takes effect with „Speichern“, as null', async () => {
  list = { ...list, categoryOrder: [...INGREDIENT_CATEGORIES].reverse() }
  const save = spySave()
  await openDialog()
  expect(rows()[0]).toBe('Sonstiges')
  press('Standard wiederherstellen')
  expect(rows()[0]).toBe('Gemüse')
  expect(areas()).toEqual(['Fisch', 'Obst', 'Gemüse'])
  press('Speichern')
  await waitFor(() => expect(areas()).toEqual(['Gemüse', 'Obst', 'Fisch']))
  expect(save).toHaveBeenCalledExactlyOnceWith(4, null)
})

it('keeps the started order when another member changes the group’s list', async () => {
  list = makeList(5)
  const listeners: ((l: ShoppingList) => void)[] = []
  vi.spyOn(foodly.shopping, 'onListAnswer').mockImplementation((handler) => {
    listeners.push(handler)
    return () => {}
  })
  await openDialog()
  within(dialog()).getByText('Gilt für alle Mitglieder der Gruppe.')
  await move('Gemüse', 'Nach unten')
  list = { ...list, version: 9, categoryOrder: [...INGREDIENT_CATEGORIES].reverse() }
  act(() => listeners.forEach((put) => put(list)))
  expect(areas()).toEqual(['Fisch', 'Obst', 'Gemüse'])
  expect(rows().slice(0, 2)).toEqual(['Obst', 'Gemüse'])
  const save = spySave()
  press('Speichern')
  await waitFor(() => expect(areas()).toEqual(['Obst', 'Gemüse', 'Fisch']))
  expect(save).toHaveBeenCalledExactlyOnceWith(4, ['obst', 'gemuese', ...INGREDIENT_CATEGORIES.slice(2)])
})

it('locks „Speichern“ with the hint once the network is gone', async () => {
  const save = spySave()
  await openDialog()
  network.offline = true
  await move('Gemüse', 'Nach unten')
  within(dialog()).getByText('Speichern ist offline nicht möglich.')
  expect(within(dialog()).getByRole('button', { name: 'Speichern' }).getAttribute('aria-disabled')).toBe('true')
  press('Speichern')
  expect(save).not.toHaveBeenCalled()
  dialog()
})

it('locks while saving, and keeps the order with the message on an error', async () => {
  let fail = (_: Error) => {}
  const save = vi
    .spyOn(foodly.shopping, 'setCategoryOrder')
    .mockReturnValue(new Promise((_, reject) => (fail = reject)))
  await openDialog()
  await move('Gemüse', 'Nach unten')
  press('Speichern')
  press('Speichern')
  expect(
    within(dialog())
      .getByRole('button', { name: /Speichern/ })
      .getAttribute('aria-disabled'),
  ).toBe('true')
  fireEvent.keyDown(dialog(), { key: 'Escape' })
  await act(async () => fail(new Error('kaputt')))
  expect(within(dialog()).getByRole('alert').textContent).toContain('kaputt')
  expect(rows().slice(0, 2)).toEqual(['Obst', 'Gemüse'])
  expect(save).toHaveBeenCalledTimes(1)
})

it('shows the gone state when the list no longer exists', async () => {
  vi.spyOn(foodly.shopping, 'setCategoryOrder').mockRejectedValue(new ApiError('gone', 404, 'NOT_FOUND', true))
  await openDialog()
  await move('Gemüse', 'Nach unten')
  press('Speichern')
  await screen.findByText('Diese Liste gibt es nicht mehr')
})
