// Adding recipes to a category from its page (#899), inside the real app in mock mode.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STATE } from '../list/state'
import { loadPersisted, savePersisted } from '../list/persistence'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { stubSwiping, swipe } from '../test/swipe'
import { lazyPageLoaded } from '../test/lazyRoutes'

// Fresh mock data for every test, as in CategoryPage.mock.test.
let api: typeof import('../api')
let App: typeof import('../App').default

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  setCoarsePointer(false)
  localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const SLOW = 15_000
const WAIT = { timeout: 3000 }

let location = ''
function Probe() {
  const { pathname, search } = useLocation()
  location = pathname + search
  return null
}

async function renderAt(path: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
      <Probe />
    </MemoryRouter>,
  )
  await screen.findByRole('main', {}, WAIT)
  await lazyPageLoaded()
  await within(main()).findByRole('heading', { level: 1 }, WAIT)
}

const main = () => screen.getByRole('main')
const dialog = () => screen.getByRole('dialog', { name: /^Rezepte zu/ })
const row = (name: string) => within(dialog()).getByRole<HTMLInputElement>('checkbox', { name })
const names = () =>
  within(dialog())
    .getAllByRole<HTMLInputElement>('checkbox')
    // The checkbox brings an empty label of its own.
    .map((box) => Array.from(box.labels ?? [], (label) => label.textContent).join(''))
const add = () => within(dialog()).getByRole<HTMLButtonElement>('button', { name: /hinzufügen$/ })
const search = (value: string) =>
  fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Rezepte suchen' }), { target: { value } })
async function openDialog(opener = within(main()).getByRole('button', { name: 'Rezepte hinzufügen' })) {
  fireEvent.click(opener)
  await screen.findByRole('dialog', { name: /^Rezepte zu/ })
  await within(dialog()).findByRole('checkbox', { name: 'Guacamole' }, WAIT)
  return opener
}
// Filter panels are modal over the dialog, which is hidden from the tree until they close.
async function pickFilter(label: string, option: RegExp) {
  fireEvent.click(within(dialog()).getByRole('button', { name: label }))
  const panel = await screen.findByRole('dialog', { name: label })
  fireEvent.click((await within(panel).findAllByRole('checkbox', { name: option }))[0])
  fireEvent.keyDown(panel, { key: 'Escape' })
  await screen.findByRole('dialog', { name: /^Rezepte zu/ })
}
const recipesOf = async (id: number) => (await api.foodly.listCategories()).find((c) => c.id === id)!.recipes

describe('Category page: add recipes', () => {
  it(
    'adds several recipes in one step to the end, keeps the selection over searches and returns the focus',
    async () => {
      const set = vi.spyOn(api.foodly, 'addToCategory')
      await renderAt('/categories/2')
      const opener = await openDialog()
      expect(document.activeElement).toBe(within(dialog()).getByRole('textbox', { name: 'Rezepte suchen' }))
      expect(add().textContent).toBe('Rezepte hinzufügen')
      expect(add().disabled).toBe(true)

      // Already in the category: ticked, locked and said so.
      expect(row('Guacamole').checked).toBe(true)
      expect(row('Guacamole').disabled).toBe(true)
      expect(document.getElementById(row('Guacamole').getAttribute('aria-describedby')!)?.textContent).toBe(
        'Schon in der Kategorie',
      )

      fireEvent.click(row('Ofengemüse'))
      expect(add().textContent).toBe('1 Rezept hinzufügen')
      search('Caesar')
      await waitFor(() => expect(names()).toEqual(['Caesar Salad']))
      fireEvent.click(row('Caesar Salad'))
      expect(add().textContent).toBe('2 Rezepte hinzufügen')
      expect(within(dialog()).getByRole('status').textContent).toBe('2 ausgewählt')
      search('')
      expect(row('Ofengemüse').checked).toBe(true)

      fireEvent.click(add())
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
      expect(set.mock.calls).toEqual([
        [2, 4],
        [2, 10],
      ])
      expect(await recipesOf(2)).toEqual([3, 5, 8, 12, 14, 4, 10])
      expect(within(main()).getByText('7 Rezepte · nur für dich sichtbar')).toBeTruthy()
      expect(await within(main()).findByRole('link', { name: /Ofengemüse/ }, WAIT)).toBeTruthy()
      expect(document.activeElement).toBe(opener)
    },
    SLOW,
  )

  it(
    'finds what the list finds, without touching the URL or the stored list state',
    async () => {
      savePersisted(1, { ...DEFAULT_STATE, sortKey: 'work', detail: 'tiles', role: 'owner' })
      const before = loadPersisted(1)
      const searchRecipes = vi.spyOn(api.foodly, 'searchRecipes')
      await renderAt('/categories/2')
      await openDialog()
      // Starts without the stored filters.
      expect(searchRecipes.mock.lastCall![0]).toEqual({ sort: { field: 'name', order: 'asc' } })

      fireEvent.click(row('Ofengemüse'))
      await pickFilter('Kategorie', /Meal Prep/)
      await waitFor(() => expect(names()).toEqual(['Hähnchen-Curry mit Reis', 'Rindergulasch']))
      expect(add().textContent).toBe('1 Rezept hinzufügen')
      expect(within(dialog()).getByText('2 Rezepte')).toBeTruthy()

      expect(location).toBe('/categories/2')
      expect(loadPersisted(1)).toEqual(before)

      await pickFilter('Tags', /./)
      await waitFor(() => expect(searchRecipes.mock.lastCall![0]).toHaveProperty('filters.tags'))
      expect(location).toBe('/categories/2')
      expect(loadPersisted(1)).toEqual(before)

      // Turned from landscape to portrait: the filters and the selection stay.
      setViewport(400)
      expect(within(dialog()).getByRole('button', { name: 'Kategorie: Meal Prep' })).toBeTruthy()
      expect(add().textContent).toBe('1 Rezept hinzufügen')
      setViewport(1200)

      search('zzz')
      expect(await within(dialog()).findByText('Nichts gefunden', {}, WAIT)).toBeTruthy()
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Filter zurücksetzen' }))
      await waitFor(() => expect(names().length).toBeGreaterThan(2))
      expect(location).toBe('/categories/2')
    },
    SLOW,
  )

  it(
    'builds on the category as it is when saving, and keeps dialog and selection on an error',
    async () => {
      await renderAt('/categories/2')
      await openDialog()
      fireEvent.click(row('Ofengemüse'))
      vi.spyOn(api.foodly, 'addToCategory').mockRejectedValueOnce(new Error('Server weg'))
      fireEvent.click(add())
      // Locked while saving: neither a second click nor Escape gets through.
      expect(add().getAttribute('aria-disabled')).toBe('true')
      fireEvent.keyDown(dialog(), { key: 'Escape' })
      expect((await within(dialog()).findByRole('alert', {}, WAIT)).textContent).toContain('Server weg')
      expect(row('Ofengemüse').checked).toBe(true)

      // Another tab moved the category on.
      await act(async () => {
        await api.foodly.removeFromCategory(2, 5)
        await api.foodly.addToCategory(2, 1)
      })
      fireEvent.click(add())
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
      expect(await recipesOf(2)).toEqual([3, 8, 12, 14, 1, 4])
    },
    SLOW,
  )

  it(
    'opens from the header on phones, as a sheet without the keyboard',
    async () => {
      setViewport(400)
      await renderAt('/categories/2')
      const plus = within(document.querySelector<HTMLElement>('.site-header')!).getByRole('button', {
        name: 'Rezepte hinzufügen',
      })
      fireEvent.focus(plus)
      expect((await screen.findByRole('tooltip')).textContent).toContain('Rezepte hinzufügen')
      await openDialog(plus)
      expect(document.activeElement?.tagName).not.toBe('INPUT')
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Sortieren' }))
      const sheet = await screen.findByRole('dialog', { name: 'Sortieren' })
      expect(within(sheet).queryByText('Ansicht')).toBeNull()
      fireEvent.keyDown(sheet, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sortieren' })).toBeNull())
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(document.activeElement).toBe(plus))
    },
    SLOW,
  )

  it.each([
    ['desktop', false],
    ['tablet', true],
  ])(
    'puts the focus into the search with a mouse, on touch not (#639): %s',
    async (_name, touch) => {
      setCoarsePointer(touch)
      await renderAt('/categories/2')
      await openDialog()
      const field = within(dialog()).getByRole('textbox', { name: 'Rezepte suchen' })
      expect(document.activeElement).toBe(touch ? dialog() : field)
      search('gibt es nicht')
      fireEvent.click(await within(dialog()).findByRole('button', { name: /zurücksetzen/i }, WAIT))
      expect(dialog().contains(document.activeElement)).toBe(true)
      expect(document.activeElement === field).toBe(!touch)
    },
    SLOW,
  )

  it(
    'on the phone a swipe closes it, but not over ticked recipes nor while saving (#655)',
    async () => {
      setViewport(390)
      await renderAt('/categories/2')
      await openDialog(
        within(document.querySelector<HTMLElement>('.site-header')!).getByRole('button', {
          name: 'Rezepte hinzufügen',
        }),
      )
      stubSwiping()
      const grip = () => dialog().querySelector('[data-vaul-handle]')!
      const list = () => within(dialog()).getByRole('group', { name: 'Rezepte' })
      const settle = () => act(() => new Promise((done) => setTimeout(done, 700)))

      fireEvent.click(row('Ofengemüse'))
      swipe(list(), 300)
      await settle()
      expect(row('Ofengemüse').checked).toBe(true)

      let fail = () => {}
      vi.spyOn(api.foodly, 'addToCategory').mockReturnValue(
        new Promise((_, reject) => (fail = () => reject(new Error('Server weg')))),
      )
      fireEvent.click(add())
      swipe(grip(), 300)
      await settle()
      expect(dialog()).toBeTruthy()

      await act(async () => fail())
      fireEvent.click(row('Ofengemüse'))
      swipe(list(), 300)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
    },
    SLOW,
  )

  it(
    'opens from the empty state; the focus then goes to the head, as that button is gone',
    async () => {
      const created = await api.foodly.createCategory({
        name: 'Suppen',
        color: '#0ea5e9',
        colorLight: null,
        colorDark: null,
      })
      await renderAt(`/categories/${created.id}`)
      const title = await within(main()).findByText('Noch nichts in „Suppen“', {}, WAIT)
      await openDialog(within(title.parentElement!).getByRole('button', { name: 'Rezepte hinzufügen' }))
      fireEvent.click(row('Kürbissuppe'))
      fireEvent.click(add())
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
      expect(await recipesOf(created.id)).toEqual([6])
      expect(await within(main()).findByRole('link', { name: /Kürbissuppe/ }, WAIT)).toBeTruthy()
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Rezepte hinzufügen' }))
    },
    SLOW,
  )

  it(
    'offers a retry when the recipes fail',
    async () => {
      await renderAt('/categories/2')
      await within(main()).findByRole('link', { name: /Guacamole/ }, WAIT)
      vi.spyOn(api.foodly, 'searchRecipes').mockRejectedValueOnce(new Error('Server weg'))
      fireEvent.click(within(main()).getByRole('button', { name: 'Rezepte hinzufügen' }))
      expect(within(dialog()).getByTestId('add-recipes-skeleton')).toBeTruthy()
      expect((await within(dialog()).findByRole('alert')).textContent).toContain('Rezepte konnten nicht geladen werden')
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Erneut versuchen' }))
      expect(await within(dialog()).findByRole('checkbox', { name: 'Guacamole' }, WAIT)).toBeTruthy()
    },
    SLOW,
  )

  it(
    'loads more on scrolling, and offers a retry when that fails',
    async () => {
      const reach: (() => void)[] = []
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(private cb: IntersectionObserverCallback) {}
          observe() {
            reach.push(() =>
              this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver),
            )
          }
          unobserve() {}
          disconnect() {}
        },
      )
      await renderAt('/categories/2')
      await within(main()).findByRole('link', { name: /Guacamole/ }, WAIT)
      const all = await api.foodly.searchRecipes({}, 1)
      const first = { ...all, items: all.items.slice(0, 2), cursor: 2 }
      vi.spyOn(api.foodly, 'searchRecipes')
        .mockResolvedValueOnce(first)
        .mockRejectedValueOnce(new Error('Server weg'))
        .mockResolvedValueOnce({ ...all, items: all.items.slice(2), cursor: null })
      fireEvent.click(within(main()).getByRole('button', { name: 'Rezepte hinzufügen' }))
      await waitFor(() => {
        expect(names()).toHaveLength(2)
        // Observed in an effect, which may run after the rows are there.
        expect(reach).not.toHaveLength(0)
      })
      act(() => reach[reach.length - 1]())
      expect((await within(dialog()).findByRole('alert')).textContent).toContain(
        'Weitere Rezepte konnten nicht geladen werden',
      )
      expect(names()).toHaveLength(2)
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Erneut versuchen' }))
      await waitFor(() => expect(names()).toHaveLength(all.items.length))
    },
    SLOW,
  )

  it(
    'leads to a new recipe when there is none yet',
    async () => {
      await renderAt('/categories/2')
      await within(main()).findByRole('link', { name: /Guacamole/ }, WAIT)
      const all = await api.foodly.searchRecipes({}, 1)
      vi.spyOn(api.foodly, 'searchRecipes').mockResolvedValue({ ...all, items: [], cursor: null })
      fireEvent.click(within(main()).getByRole('button', { name: 'Rezepte hinzufügen' }))
      expect(await within(dialog()).findByText('Noch keine Rezepte')).toBeTruthy()
      expect(within(dialog()).getByRole('button', { name: 'Neues Rezept' })).toBeTruthy()
    },
    SLOW,
  )
})
