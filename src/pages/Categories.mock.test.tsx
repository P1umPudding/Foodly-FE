// The page inside the real app in mock mode: catalog, actions, shell and sidebar all real.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { SUGGESTED_COLORS } from '../lib/categoryColor'
import { setViewport } from '../test/viewport'

// Mock mode is decided when src/api loads, so the app is imported fresh with VITE_MOCK=1 — which also gives every test
// fresh mock data (creates and deletes mutate it).
let api: typeof import('../api')
let App: typeof import('../App').default

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  // Only the four unshared categories; the shared ones have their own tests (#877).
  const { mockData } = await import('../mocks')
  mockData.categories.splice(4)
  setViewport(1200)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

// Each mock call waits 250 ms, and the first render pays for the fresh module graph.
const SLOW = 10_000

async function renderPage() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/categories']}>
      <App />
    </MemoryRouter>,
  )
  const list = await screen.findByRole('list', { name: 'Meine Kategorien' }, { timeout: 3000 })
  return list
}

const main = () => screen.getByRole('main')
const sidebar = () => screen.getByRole('navigation', { name: 'Kategorien' })
const rowNames = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((li) => within(li).getAllByRole('link')[0].textContent)

const editor = (title: string) => screen.findByRole('form', { name: title })

function openMenu(name: string) {
  fireEvent.keyDown(within(main()).getByRole('button', { name: `Aktionen für „${name}“` }), { key: 'Enter' })
}

describe('Categories page (mock mode)', () => {
  // #243 AC1: a subpage — back arrow and title in the header, no back button in the content.
  it.each([1200, 390])(
    'shows back and title in the header, not in the content (%i px)',
    async (width) => {
      setViewport(width)
      await renderPage()
      const header = within(screen.getByRole('banner'))
      expect(header.getByRole('link', { name: 'Zurück' }).getAttribute('href')).toBe('/profile')
      header.getByText('Kategorien')
      expect(within(main()).queryByRole('link', { name: /Zurück/ })).toBeNull()
      expect(within(main()).queryByRole('button', { name: /Zurück/ })).toBeNull()
    },
    SLOW,
  )

  it(
    'lists the categories in their order with recipe counts',
    async () => {
      const list = await renderPage()
      expect(rowNames(list)).toEqual(['Favoriten', 'Schnelle Küche', 'Backen & Süßes', 'Meal Prep'])
      expect(within(list).getByText('4 Rezepte')).toBeTruthy()
      expect(within(list).getByText('2 Rezepte')).toBeTruthy()
      expect(within(list).getByRole('link', { name: 'Favoriten' }).getAttribute('href')).toBe('/categories/1')
    },
    SLOW,
  )

  it(
    'creates a category that shows on the page and in the sidebar',
    async () => {
      const list = await renderPage()
      fireEvent.click(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
      // Inline under the list, like the mockup; no dialog.
      const form = await editor('Neue Kategorie')
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(within(form).getByLabelText('Name'))
      fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Suppen' } })
      fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull(), { timeout: 3000 })
      expect(rowNames(list)).toContain('Suppen')
      expect(within(sidebar()).getByText('Suppen')).toBeTruthy()
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
    },
    SLOW,
  )

  it(
    'renames and recolours a category on submit',
    async () => {
      const list = await renderPage()
      const update = vi.spyOn(api.foodly, 'updateCategory')
      openMenu('Favoriten')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      const form = await editor('Kategorie bearbeiten')
      await waitFor(() => expect(document.activeElement).toBe(within(form).getByLabelText('Name')))
      fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Lieblinge' } })
      fireEvent.click(within(form).getByRole('radio', { name: 'Farbe 3' }))
      fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull(), { timeout: 3000 })
      expect(rowNames(list)[0]).toBe('Lieblinge')
      expect(update).toHaveBeenCalledTimes(1)
      expect(update.mock.calls[0][1]).toMatchObject({ name: 'Lieblinge', color: SUGGESTED_COLORS[2] })
      // The editor hands focus back to the row's ⋮ and leaves the page clickable.
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Aktionen für „Lieblinge“' }))
      expect(document.body.style.pointerEvents).not.toBe('none')
    },
    SLOW,
  )

  it(
    'saves the grey swatch as a neutral category',
    async () => {
      await renderPage()
      const create = vi.spyOn(api.foodly, 'createCategory')
      fireEvent.click(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
      const form = await editor('Neue Kategorie')
      fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Vorrat' } })
      fireEvent.click(within(form).getByRole('radio', { name: 'Farbe 12' }))
      fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull(), { timeout: 3000 })
      expect(create.mock.calls[0][0]).toMatchObject({ name: 'Vorrat', color: '#78716c' })
    },
    SLOW,
  )

  it(
    'cancels with Abbrechen or Escape, keeps one editor at a time, and returns focus',
    async () => {
      const list = await renderPage()
      const update = vi.spyOn(api.foodly, 'updateCategory')
      openMenu('Favoriten')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      let form = await editor('Kategorie bearbeiten')
      fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Verworfen' } })

      // Another Bearbeiten replaces the card and starts from that category.
      openMenu('Meal Prep')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      await waitFor(() =>
        expect((within(screen.getByRole('form')).getByLabelText('Name') as HTMLInputElement).value).toBe('Meal Prep'),
      )
      expect(screen.getAllByRole('form')).toHaveLength(1)

      form = screen.getByRole('form')
      fireEvent.click(within(form).getByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Aktionen für „Meal Prep“' }))

      openMenu('Favoriten')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      form = await editor('Kategorie bearbeiten')
      fireEvent.keyDown(within(form).getByLabelText('Name'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Aktionen für „Favoriten“' }))

      expect(update).not.toHaveBeenCalled()
      expect(rowNames(list)[0]).toBe('Favoriten')
    },
    SLOW,
  )

  it(
    'closes the editor when its category is deleted',
    async () => {
      await renderPage()
      openMenu('Meal Prep')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      await editor('Kategorie bearbeiten')
      openMenu('Meal Prep')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
      const dialog = await screen.findByRole('alertdialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), { timeout: 3000 })
      expect(screen.queryByRole('form')).toBeNull()
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
    },
    SLOW,
  )

  it(
    'lets nothing replace the editor while it saves',
    async () => {
      await renderPage()
      let finish!: () => void
      const real = api.foodly.updateCategory.bind(api.foodly)
      vi.spyOn(api.foodly, 'updateCategory').mockImplementationOnce(
        (...args) =>
          new Promise((resolve, reject) => {
            finish = () => void real(...args).then(resolve, reject)
          }),
      )
      openMenu('Favoriten')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
      const form = await editor('Kategorie bearbeiten')
      fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
      const newButton = within(main()).getByRole('button', { name: 'Neue Kategorie' }) as HTMLButtonElement
      await waitFor(() => expect(newButton.disabled).toBe(true))
      openMenu('Meal Prep')
      expect((await screen.findByRole('menuitem', { name: 'Bearbeiten' })).getAttribute('aria-disabled')).toBe('true')
      expect(screen.getByRole('menuitem', { name: 'Löschen' }).getAttribute('aria-disabled')).toBe('true')
      fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' })

      finish()
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull(), { timeout: 3000 })
      expect(newButton.disabled).toBe(false)
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Aktionen für „Favoriten“' }))
    },
    SLOW,
  )

  it(
    'deletes only after confirming',
    async () => {
      const list = await renderPage()
      openMenu('Meal Prep')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
      let dialog = await screen.findByRole('alertdialog')
      expect(within(dialog).getByText('„Meal Prep“ löschen?')).toBeTruthy()
      expect(within(dialog).getByText('Die Rezepte bleiben erhalten, nur die Sammlung verschwindet.')).toBeTruthy()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(rowNames(list)).toContain('Meal Prep')
      expect(document.body.style.pointerEvents).not.toBe('none')

      openMenu('Meal Prep')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
      dialog = await screen.findByRole('alertdialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), { timeout: 3000 })
      expect(rowNames(list)).not.toContain('Meal Prep')
      expect(within(sidebar()).queryByText('Meal Prep')).toBeNull()
      expect(document.activeElement).toBe(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
    },
    SLOW,
  )

  it(
    'keeps the editor open with the message when saving fails',
    async () => {
      await renderPage()
      vi.spyOn(api.foodly, 'createCategory').mockRejectedValue(new Error('Name already taken'))
      fireEvent.click(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
      const form = await editor('Neue Kategorie')
      fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Favoriten' } })
      fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
      expect((await within(form).findByRole('alert')).textContent).toContain('Name already taken')
      expect(screen.getByRole('form')).toBe(form)
      expect((within(form).getByLabelText('Name') as HTMLInputElement).value).toBe('Favoriten')
    },
    SLOW,
  )

  describe('reordering', () => {
    const ORIGINAL = ['Favoriten', 'Schnelle Küche', 'Backen & Süßes', 'Meal Prep']
    const sidebarNames = () =>
      within(sidebar())
        .getAllByRole('link')
        .map((link) => link.textContent?.trim() ?? '')
        .filter((text) => ORIGINAL.some((name) => text.includes(name)))
        .map((text) => ORIGINAL.find((name) => text.includes(name)))
    const trigger = (name: string) => within(main()).getByRole('button', { name: `Aktionen für „${name}“` })
    const moveDown = async (name: string) => {
      openMenu(name)
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach unten' }))
    }
    function pendingFailure() {
      let reject!: (error: Error) => void
      const promise = new Promise<void>((_, rej) => (reject = rej))
      return { promise, reject }
    }

    it(
      'moves the first category down on the page and in the sidebar, keeping focus on its ⋮',
      async () => {
        const list = await renderPage()
        expect(sidebarNames()).toEqual(ORIGINAL)
        const reorder = vi.spyOn(api.foodly, 'reorderCategories')
        await moveDown('Favoriten')
        const moved = ['Schnelle Küche', 'Favoriten', 'Backen & Süßes', 'Meal Prep']
        expect(rowNames(list)).toEqual(moved)
        // #381: the new place is announced politely.
        expect(within(main()).getByText('Favoriten ist jetzt an Position 2 von 4').closest('[aria-live]')).toBeTruthy()
        expect(sidebarNames()).toEqual(moved)
        await waitFor(() => expect(document.activeElement).toBe(trigger('Favoriten')))

        expect(reorder).toHaveBeenCalledTimes(1)
        await act(() => reorder.mock.results[0].value as Promise<void>)
        expect(rowNames(list)).toEqual(moved)
        expect(sidebarNames()).toEqual(moved)
        expect(screen.queryByText('Reihenfolge nicht gespeichert')).toBeNull()
      },
      SLOW,
    )

    it(
      'jumps back and says so when saving the order fails',
      async () => {
        const list = await renderPage()
        const call = pendingFailure()
        vi.spyOn(api.foodly, 'reorderCategories').mockReturnValue(call.promise)
        await moveDown('Favoriten')
        expect(rowNames(list)).toEqual(['Schnelle Küche', 'Favoriten', 'Backen & Süßes', 'Meal Prep'])
        await waitFor(() => expect(document.activeElement).toBe(trigger('Favoriten')))

        await act(async () => call.reject(new Error('boom')))
        await waitFor(() => expect(rowNames(list)).toEqual(ORIGINAL))
        expect(sidebarNames()).toEqual(ORIGINAL)
        expect(await screen.findByText('Reihenfolge nicht gespeichert')).toBeTruthy()
        expect(document.activeElement).toBe(trigger('Favoriten'))

        fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
        expect(screen.queryByText('Reihenfolge nicht gespeichert')).toBeNull()
        expect(document.activeElement).toBe(trigger('Favoriten'))
      },
      SLOW,
    )

    it(
      'keeps focus on the ⋮ when an upward move is rolled back',
      async () => {
        const list = await renderPage()
        const call = pendingFailure()
        vi.spyOn(api.foodly, 'reorderCategories').mockReturnValue(call.promise)
        openMenu('Schnelle Küche')
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach oben' }))
        expect(rowNames(list)).toEqual(['Schnelle Küche', 'Favoriten', 'Backen & Süßes', 'Meal Prep'])
        await waitFor(() => expect(document.activeElement).toBe(trigger('Schnelle Küche')))

        // The rollback re-inserts this row's <li> itself, which blurs its ⋮; React focuses it again after the commit.
        await act(async () => call.reject(new Error('boom')))
        await waitFor(() => expect(rowNames(list)).toEqual(ORIGINAL))
        expect(await screen.findByText('Reihenfolge nicht gespeichert')).toBeTruthy()
        expect(document.activeElement).toBe(trigger('Schnelle Küche'))
      },
      SLOW,
    )

    it(
      'returns focus to the ⋮ when the menu is closed with Escape',
      async () => {
        await renderPage()
        openMenu('Favoriten')
        fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' })
        await waitFor(() => expect(document.activeElement).toBe(trigger('Favoriten')))
      },
      SLOW,
    )

    it(
      'shows no message when an earlier move fails but the latest one is saved',
      async () => {
        const list = await renderPage()
        const first = pendingFailure()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories').mockImplementationOnce(() => first.promise)
        await moveDown('Favoriten')
        await waitFor(() => expect(document.activeElement).toBe(trigger('Favoriten')))
        await moveDown('Favoriten')
        const latest = ['Schnelle Küche', 'Backen & Süßes', 'Favoriten', 'Meal Prep']
        expect(rowNames(list)).toEqual(latest)

        await act(async () => first.reject(new Error('boom')))
        await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2))
        await act(() => reorder.mock.results[1].value as Promise<void>)
        expect(rowNames(list)).toEqual(latest)
        expect(screen.queryByText('Reihenfolge nicht gespeichert')).toBeNull()
      },
      SLOW,
    )

    // #184: dragging the grip. jsdom has no layout: the rows of „Meine Kategorien“ get 50 px each, everything else
    // an empty box.
    function stubRowRects() {
      const box = (top: number, height: number) =>
        ({
          top,
          height,
          bottom: top + height,
          left: 0,
          right: 600,
          width: 600,
          x: 0,
          y: top,
          toJSON: () => ({}),
        }) as DOMRect
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const list = this.parentElement
        if (this.tagName === 'LI' && list?.getAttribute('aria-label') === 'Meine Kategorien') {
          return box([...list.children].indexOf(this) * 50, 50)
        }
        return box(0, 0)
      })
    }
    const grip = (list: HTMLElement, name: string) =>
      within(within(list).getByRole('link', { name }).closest('li')!).getByTestId('category-grip')
    // Rows sit at 0–50, 50–100, …: y 140 is past the midpoints of rows 2 and 3, so the first row lands third.
    const dragFavoritenTo = (list: HTMLElement, ...ys: number[]) => {
      fireEvent.pointerDown(grip(list, 'Favoriten'), { pointerId: 1, isPrimary: true, button: 0, clientY: 25 })
      for (const y of ys) fireEvent.pointerMove(window, { pointerId: 1, clientY: y })
    }
    const release = (y: number) => fireEvent.pointerUp(window, { pointerId: 1, clientY: y })
    // While dragging, the DOM keeps its order and only the rows' offsets show where they'd land.
    const offsets = (list: HTMLElement) =>
      within(list)
        .getAllByRole('listitem')
        .map((row) => row.style.getPropertyValue('--drag-y'))
    const rowOf = (list: HTMLElement, name: string) => within(list).getByRole('link', { name }).closest('li')!
    const afterGlide = () => act(() => new Promise((r) => setTimeout(r, 200)))
    const reduceMotion = () => {
      const real = window.matchMedia
      vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
        query.includes('reduced-motion') ? ({ ...real(query), matches: true } as MediaQueryList) : real(query),
      )
    }
    const DRAGGED = ['Schnelle Küche', 'Backen & Süßes', 'Favoriten', 'Meal Prep']

    it(
      'drags the first category to the third place by its grip and saves once',
      async () => {
        const list = await renderPage()
        stubRowRects()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories')
        dragFavoritenTo(list, 60)
        // Its lower edge (85) has passed the middle of the second row, not yet the third's.
        expect(offsets(list)).toEqual(['35px', '-50px', '0px', '0px'])
        fireEvent.pointerMove(window, { pointerId: 1, clientY: 140 })
        expect(offsets(list)).toEqual(['115px', '-50px', '-50px', '0px'])
        expect(rowNames(list)).toEqual(ORIGINAL)
        // The dragged row sticks to the pointer, the others glide.
        expect(rowOf(list, 'Favoriten').className).toContain('translate-y-(--drag-y)')
        expect(rowOf(list, 'Favoriten').className).not.toContain('duration-150')
        expect(rowOf(list, 'Meal Prep').className).toContain('duration-150')
        release(140)
        // First it glides into its place, then the new order counts.
        expect(offsets(list)[0]).toBe('100px')
        expect(rowOf(list, 'Favoriten').className).toContain('duration-150')
        expect(rowNames(list)).toEqual(ORIGINAL)
        expect(reorder).not.toHaveBeenCalled()
        await waitFor(() => expect(rowNames(list)).toEqual(DRAGGED))
        expect(offsets(list)).toEqual(['', '', '', ''])
        expect(sidebarNames()).toEqual(DRAGGED)
        expect(within(main()).getByText('Favoriten ist jetzt an Position 3 von 4').closest('[aria-live]')).toBeTruthy()
        await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1))
        const idOf = (name: string) =>
          Number(within(list).getByRole('link', { name }).getAttribute('href')?.split('/').pop())
        expect(reorder).toHaveBeenCalledWith(DRAGGED.map(idOf))
        await act(() => reorder.mock.results[0].value as Promise<void>)
        expect(rowNames(list)).toEqual(DRAGGED)
        expect(reorder).toHaveBeenCalledTimes(1)
      },
      SLOW,
    )

    it(
      'follows the pointer with reduced motion too, but nothing glides',
      async () => {
        const list = await renderPage()
        stubRowRects()
        reduceMotion()
        dragFavoritenTo(list, 140)
        expect(offsets(list)).toEqual(['115px', '-50px', '-50px', '0px'])
        expect(list.innerHTML).not.toContain('duration-150 ease-out')
        release(140)
        expect(rowNames(list)).toEqual(DRAGGED)
      },
      SLOW,
    )

    it(
      'keeps the row within half its height of the list, or the page would grow with it',
      async () => {
        const list = await renderPage()
        stubRowRects()
        dragFavoritenTo(list, 5000)
        expect(offsets(list)).toEqual(['175px', '-50px', '-50px', '-50px'])
        fireEvent.pointerMove(window, { pointerId: 1, clientY: -5000 })
        expect(offsets(list)).toEqual(['-25px', '0px', '0px', '0px'])
        fireEvent.keyDown(window, { key: 'Escape' })
        // Back by gliding, too.
        expect(offsets(list)).toEqual(['0px', '0px', '0px', '0px'])
        expect(rowOf(list, 'Favoriten').className).toContain('duration-150')
        await waitFor(() => expect(offsets(list)).toEqual(['', '', '', '']))
      },
      SLOW,
    )

    it(
      'saves the drop when the page is left while the row still glides',
      async () => {
        const list = await renderPage()
        stubRowRects()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories')
        dragFavoritenTo(list, 140)
        release(140)
        fireEvent.click(within(list).getByRole('link', { name: 'Favoriten' }))
        await waitFor(() => expect(list.isConnected).toBe(false))
        await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1))
      },
      SLOW,
    )

    it(
      'scrolls along near the bottom edge and moves the target with the scroll, without a pointer move (#380)',
      async () => {
        const list = await renderPage()
        // The list starts at 600 in a window band 60–700; scrolling moves it (and its 50 px rows) up.
        let scrolled = 0
        const box = (top: number, height: number) =>
          ({
            top,
            height,
            bottom: top + height,
            left: 0,
            right: 600,
            width: 600,
            x: 0,
            y: top,
            toJSON: () => ({}),
          }) as DOMRect
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          if (this.classList.contains('site-header')) return box(0, 60)
          if (this.classList.contains('tab-bar')) return box(700, 64)
          if (this.getAttribute('aria-label') === 'Meine Kategorien') return box(600 - scrolled, 200)
          const parent = this.parentElement
          if (this.tagName === 'LI' && parent?.getAttribute('aria-label') === 'Meine Kategorien') {
            return box(600 - scrolled + [...parent.children].indexOf(this) * 50, 50)
          }
          return box(0, 0)
        })
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(700)
        const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(((options: ScrollToOptions) => {
          scrolled += options.top ?? 0
        }) as typeof window.scrollBy)
        let frame: FrameRequestCallback | null = null
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
          frame = cb
          return 1
        })
        const cancel = vi.spyOn(window, 'cancelAnimationFrame')
        const runFrame = () => act(() => frame?.(performance.now()))

        fireEvent.pointerDown(grip(list, 'Favoriten'), { pointerId: 1, isPrimary: true, button: 0, clientY: 648 })
        // 30 px above the tab bar: inside the zone, but 22 px down, its lower edge is still above the second row's middle.
        fireEvent.pointerMove(window, { pointerId: 1, clientY: 670 })
        expect(offsets(list)).toEqual(['22px', '0px', '0px', '0px'])

        runFrame()
        expect(scrollBy).toHaveBeenLastCalledWith({ top: 3, behavior: 'instant' })
        runFrame()
        // 6 px scrolled: the row stayed under the pointer and has passed the middle, though the pointer never moved.
        expect(offsets(list)).toEqual(['28px', '-50px', '0px', '0px'])

        release(670)
        expect(cancel).toHaveBeenCalled()
        const calls = scrollBy.mock.calls.length
        runFrame()
        expect(scrollBy).toHaveBeenCalledTimes(calls)
      },
      SLOW,
    )

    it(
      'jumps back and says so when saving a dragged order fails',
      async () => {
        const list = await renderPage()
        stubRowRects()
        const call = pendingFailure()
        vi.spyOn(api.foodly, 'reorderCategories').mockReturnValue(call.promise)
        dragFavoritenTo(list, 140)
        release(140)
        await waitFor(() => expect(rowNames(list)).toEqual(DRAGGED))

        expect(screen.getByText('Favoriten ist jetzt an Position 3 von 4')).toBeTruthy()

        await act(async () => call.reject(new Error('boom')))
        await waitFor(() => expect(rowNames(list)).toEqual(ORIGINAL))
        expect(sidebarNames()).toEqual(ORIGINAL)
        expect(await screen.findByText('Reihenfolge nicht gespeichert')).toBeTruthy()
        // The rolled-back position is no longer announced.
        expect(screen.queryByText(/ist jetzt an Position/)).toBeNull()
      },
      SLOW,
    )

    it.each([
      [
        'dropped back on its own place',
        () => {
          fireEvent.pointerMove(window, { pointerId: 1, clientY: 20 })
          release(20)
        },
      ],
      ['cancelled with Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
      ['cancelled by the browser', () => fireEvent.pointerCancel(window, { pointerId: 1 })],
    ])(
      'saves nothing when %s',
      async (_, end) => {
        const list = await renderPage()
        stubRowRects()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories')
        dragFavoritenTo(list, 140)
        expect(offsets(list)[1]).toBe('-50px')
        end()
        // A later release must not save either.
        release(140)
        await waitFor(() => expect(offsets(list)).toEqual(['', '', '', '']))
        expect(rowNames(list)).toEqual(ORIGINAL)
        expect(reorder).not.toHaveBeenCalled()
      },
      SLOW,
    )

    it(
      'drops the drag when the list changes under it (an earlier move rolled back)',
      async () => {
        const list = await renderPage()
        const call = pendingFailure()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories').mockReturnValueOnce(call.promise)
        await moveDown('Favoriten')
        stubRowRects()
        // Favoriten is second now; drag it to the end while the first save is still out.
        fireEvent.pointerDown(grip(list, 'Favoriten'), { pointerId: 1, isPrimary: true, button: 0, clientY: 75 })
        fireEvent.pointerMove(window, { pointerId: 1, clientY: 190 })

        await act(async () => call.reject(new Error('boom')))
        await waitFor(() => expect(rowNames(list)).toEqual(ORIGINAL))
        expect(offsets(list)).toEqual(['', '', '', ''])
        release(190)
        await afterGlide()
        expect(rowNames(list)).toEqual(ORIGINAL)
        expect(reorder).toHaveBeenCalledTimes(1)
      },
      SLOW,
    )

    it(
      'gives the drop up when the list changes while the row still glides',
      async () => {
        const list = await renderPage()
        const call = pendingFailure()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories').mockReturnValueOnce(call.promise)
        await moveDown('Favoriten')
        stubRowRects()
        fireEvent.pointerDown(grip(list, 'Favoriten'), { pointerId: 1, isPrimary: true, button: 0, clientY: 75 })
        fireEvent.pointerMove(window, { pointerId: 1, clientY: 190 })
        release(190)
        await act(async () => call.reject(new Error('boom')))
        await afterGlide()
        expect(rowNames(list)).toEqual(ORIGINAL)
        expect(offsets(list)).toEqual(['', '', '', ''])
        expect(reorder).toHaveBeenCalledTimes(1)
      },
      SLOW,
    )

    it(
      'starts the next drag from the new order while the last row still glides',
      async () => {
        const list = await renderPage()
        stubRowRects()
        const reorder = vi.spyOn(api.foodly, 'reorderCategories')
        dragFavoritenTo(list, 140)
        release(140)
        // Favoriten lands at once; „Schnelle Küche“ is first now and goes to the end.
        fireEvent.pointerDown(grip(list, 'Schnelle Küche'), { pointerId: 1, isPrimary: true, button: 0, clientY: 25 })
        expect(rowNames(list)).toEqual(DRAGGED)
        fireEvent.pointerMove(window, { pointerId: 1, clientY: 190 })
        release(190)
        await waitFor(() =>
          expect(rowNames(list)).toEqual(['Backen & Süßes', 'Favoriten', 'Meal Prep', 'Schnelle Küche']),
        )
        await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2))
      },
      SLOW,
    )

    it(
      'stays under the pointer when something else moves the list',
      async () => {
        const list = await renderPage()
        stubRowRects()
        let frame: FrameRequestCallback | null = null
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
          frame = cb
          return 1
        })
        dragFavoritenTo(list, 40)
        expect(offsets(list)[0]).toBe('15px')
        // The mouse wheel scrolls the page by 30 px.
        vi.spyOn(list, 'getBoundingClientRect').mockReturnValue({ top: -30 } as DOMRect)
        act(() => frame?.(performance.now()))
        expect(offsets(list).slice(0, 2)).toEqual(['45px', '-50px'])
      },
      SLOW,
    )

    it(
      'slides nothing again at the drop, only when a failed save puts the row back',
      async () => {
        const list = await renderPage()
        stubRowRects()
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
          return this.parentElement ? [...this.parentElement.children].indexOf(this) * 50 : 0
        })
        const animate = vi.fn()
        Object.assign(HTMLElement.prototype, { animate })
        onTestFinished(() => {
          delete (HTMLElement.prototype as Partial<HTMLElement>).animate
        })
        const call = pendingFailure()
        vi.spyOn(api.foodly, 'reorderCategories').mockReturnValue(call.promise)
        // Once before, so the list's places are known.
        dragFavoritenTo(list, 20)
        release(20)
        await waitFor(() => expect(offsets(list)[0]).toBe(''))
        dragFavoritenTo(list, 140)
        release(140)
        await waitFor(() => expect(rowNames(list)).toEqual(DRAGGED))
        expect(offsets(list)).toEqual(['', '', '', ''])
        expect(animate).not.toHaveBeenCalled()
        await act(async () => call.reject(new Error('boom')))
        await waitFor(() => expect(rowNames(list)).toEqual(ORIGINAL))
        expect(animate).toHaveBeenCalled()
      },
      SLOW,
    )

    it(
      'cancels the drag with Escape without closing the open editor',
      async () => {
        const list = await renderPage()
        stubRowRects()
        fireEvent.click(within(main()).getByRole('button', { name: 'Neue Kategorie' }))
        await editor('Neue Kategorie')
        dragFavoritenTo(list, 140)
        fireEvent.keyDown(within(main()).getByRole('textbox', { name: /Name/ }), { key: 'Escape' })
        expect(rowNames(list)).toEqual(ORIGINAL)
        expect(screen.getByRole('form', { name: 'Neue Kategorie' })).toBeTruthy()
      },
      SLOW,
    )
  })
})
