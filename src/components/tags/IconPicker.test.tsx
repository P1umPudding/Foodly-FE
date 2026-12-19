import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IconPicker } from './IconPicker'
import { TriggerButton } from '../TriggerButton'
import { setViewport } from '../../test/viewport'
import { stubLayout } from '../../test/virtualLayout'
import type { IconCategory, IconEntry } from '../../api/tagIcons'

const loaders = vi.hoisted(() => ({
  loadIconCategories: vi.fn<() => Promise<IconCategory[]>>(),
  loadIconCategory: vi.fn<(id: string) => Promise<IconEntry[]>>(),
}))
vi.mock('../../api/tagIcons', () => loaders)

const category = (id: string, label: string, count: number): IconCategory => ({
  id,
  label,
  count,
  index: `index/${id}.0.json`,
})
const CATEGORIES = [
  category('essen-trinken', 'Essen & Trinken', 84),
  category('kochen', 'Kochen', 4),
  category('objekte', 'Objekte', 2000),
  category('symbole', 'Symbole', 40),
]

const entries = (id: string, count: number): IconEntry[] =>
  Array.from({ length: count }, (_, i) => ({ ref: `lucide:${id}-${i}`, label: `${id} ${i}` }))

const FOOD: IconEntry[] = [
  { ref: 'fluent:1f34e', label: 'red apple', labelDe: 'Roter Apfel', sub: 'food-fruit' },
  { ref: 'fluent:1f350', label: 'pear', labelDe: 'Birne', sub: 'food-fruit' },
  { ref: 'fluent:1f955', label: 'carrot', labelDe: 'Karotte', sub: 'food-vegetable' },
  { ref: 'fluent:1f964', label: 'cup with straw', labelDe: 'Becher mit Strohhalm', sub: 'drink' },
  ...entries('food', 80),
]

let layout: ReturnType<typeof stubLayout>

beforeEach(() => {
  setViewport(1024)
  layout = stubLayout()
  loaders.loadIconCategories.mockResolvedValue(CATEGORIES)
  loaders.loadIconCategory.mockImplementation((id) =>
    Promise.resolve(id === 'essen-trinken' ? FOOD : entries(id, CATEGORIES.find((c) => c.id === id)!.count)),
  )
})

afterEach(() => {
  layout.restore()
  vi.clearAllMocks()
})

function open({ current, onPick = vi.fn() }: { current?: string; onPick?: (ref: string | null) => void } = {}) {
  render(<IconPicker trigger={<TriggerButton>Symbol</TriggerButton>} current={current} onPick={onPick} />)
  const trigger = screen.getByRole('button', { name: 'Symbol' })
  fireEvent.click(trigger)
  return { trigger, onPick }
}

const cell = (name: string) => screen.findByRole('button', { name })

describe('IconPicker', () => {
  it('loads only „Essen & Trinken“ on open, grouped by its subsections, the line icons last (AC 1)', async () => {
    open()
    expect(await cell('Roter Apfel')).toBeTruthy()
    expect(loaders.loadIconCategory).toHaveBeenCalledTimes(1)
    expect(loaders.loadIconCategory).toHaveBeenCalledWith('essen-trinken')
    const heads = screen.getAllByRole('heading').map((h) => h.textContent)
    expect(heads.slice(0, 5)).toEqual(['Essen & Trinken', 'Obst', 'Gemüse', 'Getränke', 'Weitere Symbole'])
    expect(screen.getByRole('dialog', { name: 'Symbol wählen' })).toBeTruthy()
  })

  it('jumps to a section from the bar: loads it and scrolls there (AC 2)', async () => {
    open()
    await cell('Roter Apfel')
    const bar = screen.getByRole('group', { name: 'Kategorien' })
    expect(within(bar).getByRole('button', { name: 'Essen & Trinken' }).getAttribute('aria-current')).toBe('true')
    layout.scrollTo.mockClear()
    fireEvent.click(within(bar).getByRole('button', { name: 'Objekte' }))
    expect(loaders.loadIconCategory).toHaveBeenCalledWith('objekte')
    expect(layout.scrollTo).toHaveBeenCalled()
    await waitFor(() =>
      expect(within(bar).getByRole('button', { name: 'Objekte' }).getAttribute('aria-current')).toBe('true'),
    )
    expect(within(bar).getByRole('button', { name: 'Essen & Trinken' }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByTestId('icon-picker-sticky').textContent).toBe('Objekte')
  })

  it('keeps at most ~200 cells in the DOM, even in a section of 2 000 (AC 4)', async () => {
    open()
    await cell('Roter Apfel')
    fireEvent.click(within(screen.getByRole('group', { name: 'Kategorien' })).getByRole('button', { name: 'Objekte' }))
    expect(await cell('objekte 0')).toBeTruthy()
    const cells = screen.getByRole('group', { name: 'Symbole' }).querySelectorAll('[data-ref]')
    expect(cells.length).toBeGreaterThan(0)
    expect(cells.length).toBeLessThanOrEqual(200)
  })

  it('moves with the arrow keys (roving tabindex), picks with Enter and closes (AC 3)', async () => {
    const { trigger, onPick } = open()
    const apple = await cell('Roter Apfel')
    expect(apple.getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('button', { name: 'Birne' }).getAttribute('tabindex')).toBe('-1')
    apple.focus()
    fireEvent.keyDown(apple, { key: 'ArrowRight' })
    const pear = screen.getByRole('button', { name: 'Birne' })
    await waitFor(() => expect(document.activeElement).toBe(pear))
    expect(pear.getAttribute('tabindex')).toBe('0')
    // Down: the first cell of the next row (Gemüse has its own row), the column clamped.
    fireEvent.keyDown(pear, { key: 'ArrowDown' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Karotte' })))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Roter Apfel' })))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' }) // nothing before the first cell
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Roter Apfel' }))

    const carrot = screen.getByRole('button', { name: 'Karotte' })
    carrot.focus()
    fireEvent.keyDown(carrot, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('fluent:1f955')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  it('closes on Escape and gives the focus back to the trigger (AC 3)', async () => {
    const { trigger, onPick } = open()
    const apple = await cell('Roter Apfel')
    apple.focus()
    fireEvent.keyDown(apple, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(onPick).not.toHaveBeenCalled()
  })

  it('keeps a rendered tab stop after a jump, so Tab lands in the grid', async () => {
    open()
    await cell('Roter Apfel')
    fireEvent.click(within(screen.getByRole('group', { name: 'Kategorien' })).getByRole('button', { name: 'Objekte' }))
    await cell('objekte 0')
    const stops = screen.getByRole('group', { name: 'Symbole' }).querySelectorAll('[data-ref][tabindex="0"]')
    expect([...stops].map((el) => el.getAttribute('aria-label'))).toEqual(['objekte 0'])
  })

  it('goes on with the keys into the next section, loading it, and back', async () => {
    open()
    const apple = await cell('Roter Apfel')
    expect(loaders.loadIconCategory).not.toHaveBeenCalledWith('kochen')
    apple.focus()
    const label = () => document.activeElement?.getAttribute('aria-label') ?? ''
    for (let i = 0; i < 20 && !label().startsWith('kochen'); i++) {
      const before = label()
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      await waitFor(() => expect(label()).not.toBe(before))
    }
    expect(label()).toBe('kochen 0')
    expect(loaders.loadIconCategory).toHaveBeenCalledWith('kochen')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    await waitFor(() => expect(label()).toBe('food 72'))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    await waitFor(() => expect(label()).toBe('food 73'))
  })

  it('fits whole cells into the width without the padding (360 px sheet: 8, not 9)', async () => {
    layout.restore()
    layout = stubLayout({ width: 360 })
    open()
    await cell('food 0')
    const row = screen.getByRole('button', { name: 'food 0' }).parentElement!
    expect(row.querySelectorAll('[data-ref]')).toHaveLength(8)
  })

  it('makes the last, short section active when jumped to', async () => {
    open()
    await cell('Roter Apfel')
    const bar = screen.getByRole('group', { name: 'Kategorien' })
    fireEvent.click(within(bar).getByRole('button', { name: 'Symbole' }))
    await waitFor(() =>
      expect(within(bar).getByRole('button', { name: 'Symbole' }).getAttribute('aria-current')).toBe('true'),
    )
    expect(screen.getByTestId('icon-picker-sticky').textContent).toBe('Symbole')
  })

  it('marks the current symbol and makes it the tab stop', async () => {
    open({ current: 'fluent:1f955' })
    const carrot = await cell('Karotte')
    expect(carrot.getAttribute('aria-current')).toBe('true')
    expect(carrot.className).toContain('bg-sidebar-accent')
    expect(carrot.getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('button', { name: 'Roter Apfel' }).getAttribute('aria-current')).toBeNull()
  })

  it('draws line icons from their sprite and emoji as lazy images', async () => {
    open()
    const apple = await cell('Roter Apfel')
    expect(apple.querySelector('img')?.getAttribute('src')).toBe('/tag-icons/fluent/1f34e.svg')
    expect(apple.querySelector('img')?.getAttribute('loading')).toBe('lazy')
    const line = screen.getByRole('button', { name: 'food 0' })
    expect(line.querySelector('use')?.getAttribute('href')).toBe('/tag-icons/lucide/f.svg#i-food-0')
  })

  describe('loading and errors (AC 5)', () => {
    it('shows a skeleton grid while the catalogue loads', async () => {
      let resolve!: (c: IconCategory[]) => void
      loaders.loadIconCategories.mockReturnValue(new Promise((r) => (resolve = r)))
      open()
      expect(screen.getByTestId('icon-picker-loading').getAttribute('aria-busy')).toBe('true')
      await act(async () => resolve(CATEGORIES))
      expect(await cell('Roter Apfel')).toBeTruthy()
    })

    it('shows skeleton rows for a section still loading', async () => {
      loaders.loadIconCategory.mockReturnValue(new Promise(() => {}))
      open()
      await waitFor(() => expect(screen.getAllByTestId('icon-picker-skeleton-row').length).toBeGreaterThan(0))
      expect(screen.queryByRole('button', { name: 'Roter Apfel' })).toBeNull()
    })

    it('retries the catalogue after an error', async () => {
      loaders.loadIconCategories.mockRejectedValueOnce(new Error('offline'))
      open()
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('Symbole konnten nicht geladen werden')
      fireEvent.click(within(alert).getByRole('button', { name: 'Erneut versuchen' }))
      expect(await cell('Roter Apfel')).toBeTruthy()
      expect(loaders.loadIconCategories).toHaveBeenCalledTimes(2)
    })

    it('gives a failed one-row section the full height of an error row', async () => {
      loaders.loadIconCategory.mockImplementation((id) =>
        id === 'kochen' ? Promise.reject(new Error('offline')) : Promise.resolve(id === 'essen-trinken' ? FOOD : []),
      )
      open()
      await cell('Roter Apfel')
      fireEvent.click(within(screen.getByRole('group', { name: 'Kategorien' })).getByRole('button', { name: 'Kochen' }))
      const alert = await screen.findByRole('alert')
      const errorRow = alert.closest<HTMLElement>('.absolute')!
      const next = screen.getByRole('heading', { name: 'Objekte' }).closest<HTMLElement>('.absolute')!
      const y = (el: HTMLElement) => parseFloat(/translateY\((.+)px\)/.exec(el.style.transform)![1])
      expect(y(next) - y(errorRow)).toBe(132)
    })

    it('shows a compact error in a section that failed, and retries only it', async () => {
      loaders.loadIconCategory.mockRejectedValueOnce(new Error('offline'))
      open()
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('„Essen & Trinken“ konnte nicht geladen werden')
      fireEvent.click(within(alert).getByRole('button', { name: 'Erneut versuchen' }))
      expect(await cell('Roter Apfel')).toBeTruthy()
      // Its error row is small, so the next sections come into view and load; „Essen & Trinken“ is asked again once.
      expect(loaders.loadIconCategory.mock.calls.filter(([id]) => id === 'essen-trinken')).toHaveLength(2)
    })
  })

  it('is a sheet titled „Symbol wählen“ on the phone', async () => {
    setViewport(390)
    open()
    expect(await screen.findByRole('dialog', { name: 'Symbol wählen' })).toBeTruthy()
    expect(await cell('Roter Apfel')).toBeTruthy()
  })
})
