// „Gemappt“ (#706) and „Freitexte“ (#707) against the mock data and the mock catalog, with foodly.admin spied on.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../../api'
import { ApiError } from '../../../api/http'
import type { AdminIngredientText, AdminIngredientUsage, Ingredient } from '../../../api/protocol'
import { groupIngredientTexts } from '../../../admin/ingredientGrouping'
import { INGREDIENT_CATEGORY_LABELS } from '../../../catalog/ingredientCategories'
import textsData from '../../../mocks/data/adminIngredientTexts.json'
import usageData from '../../../mocks/data/adminIngredientUsage.json'
import ingredientsData from '../../../mocks/data/ingredients.json'
import { setViewport } from '../../../test/viewport'
import { MAPPED_COLUMNS, MappedView, joinUsage, parseCategories, type MappedRow } from './MappedView'
import { TEXT_COLUMNS, TextsView, byLead } from './TextsView'
import { AMOUNT_HINT } from './TextGroupRow'
import { BAR_WIDTHS, barWidth } from './UsageBars'
import { byText, sortRows } from './analysisSort'

const catalog = ingredientsData as unknown as Ingredient[]
const texts = textsData as AdminIngredientText[]
const usage = usageData as AdminIngredientUsage[]

const state = vi.hoisted(() => ({ status: 'ready' as string, retry: vi.fn() }))
vi.mock('../../../catalog/CatalogProvider', async () => {
  const data = (await import('../../../mocks/data/ingredients.json')).default as unknown as Ingredient[]
  const byId = Object.fromEntries(data.map((i) => [i.id, i]))
  return { useIngredients: () => ({ byId, status: state.status, retry: state.retry }) }
})
vi.mock('../../../hooks/useOffline', () => ({ useOffline: () => false }))

function Where() {
  const { search } = useLocation()
  return <p data-testid="where">{search}</p>
}

function renderView(view: 'texts' | 'mapped', search = '') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[`/admin?tab=ingredients${search}`]}>
      <TooltipProvider>
        {view === 'texts' ? <TextsView /> : <MappedView />}
        <Where />
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent
const bodyRows = async (name: string) => {
  const table = await screen.findByRole('table', { name })
  return within(table).getAllByRole('row').slice(1)
}
const firstCells = async (name: string) => (await bodyRows(name)).map((r) => r.querySelector('td')?.textContent)
const bars = () => within(screen.getByRole('list', { name: /^Top 20/ })).getAllByRole('listitem')
const barClasses = () => screen.getAllByTestId('bar').map((b) => b.className.split(' ').find((c) => c.startsWith('w-')))

beforeEach(() => {
  setViewport(1200)
  state.status = 'ready'
  state.retry.mockClear()
})
afterEach(() => vi.restoreAllMocks())

describe('helpers', () => {
  it('rounds bars to 5 % steps of the largest, at least the first step', () => {
    expect(BAR_WIDTHS).toHaveLength(20)
    expect(barWidth(30, 30)).toBe('w-full')
    expect(barWidth(15, 30)).toBe('w-[50%]')
    expect(barWidth(1, 300)).toBe('w-[5%]')
    expect(barWidth(29, 30)).toBe('w-[95%]')
  })

  it('leaves out usage the catalog doesn’t know and unknown categories in the URL', () => {
    expect(joinUsage([...usage, { ingredientId: 999, lines: 5, recipes: 5 }], catalog)).toHaveLength(usage.length)
    expect(parseCategories('gemuese,toString,obst,')).toEqual(['gemuese', 'obst'])
  })

  it('sorts missing values last in both directions', () => {
    const rows = [{ u: null }, { u: 'g' }, { u: 'el' }]
    const column = {
      key: 'unit',
      label: 'Einheit',
      numeric: false,
      compare: (a: { u: string | null }, b: { u: string | null }) => byText(a.u ?? '', b.u ?? ''),
      missing: (r: { u: string | null }) => r.u === null,
    }
    expect(sortRows(rows, column, 'asc', () => 0).map((r) => r.u)).toEqual(['el', 'g', null])
    expect(sortRows(rows, column, 'desc', () => 0).map((r) => r.u)).toEqual(['g', 'el', null])
  })

  it('finds certain, uncertain and new suggestions in the mock data', () => {
    const kinds = groupIngredientTexts(texts, catalog).map((g) =>
      g.suggestion.kind === 'new' ? 'new' : g.suggestion.certain ? 'certain' : 'uncertain',
    )
    expect(new Set(kinds)).toEqual(new Set(['certain', 'uncertain', 'new']))
  })
})

describe('Gemappt', () => {
  beforeEach(() => {
    vi.spyOn(foodly.admin, 'ingredientUsage').mockResolvedValue(usage)
  })

  it('shows recipes, most first, by default; every column sorts both ways', async () => {
    renderView('mapped')
    const rows = await bodyRows('Verknüpfte Zutaten')
    expect(rows).toHaveLength(usage.length)
    expect(
      within(rows[0])
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Salz', 'Gewürze', '35', '30', ''])
    expect(screen.getByRole('columnheader', { name: /Rezepte/ }).getAttribute('aria-sort')).toBe('descending')

    fireEvent.click(screen.getByRole('button', { name: 'Zutat' }))
    expect(where()).toBe('?tab=ingredients&sort=name')
    const names = await firstCells('Verknüpfte Zutaten')
    expect(names).toEqual([...names].sort((a, b) => byText(a!, b!)))
    fireEvent.click(screen.getByRole('button', { name: 'Zutat' }))
    expect(where()).toBe('?tab=ingredients&sort=name&dir=desc')
    expect(await firstCells('Verknüpfte Zutaten')).toEqual([...names].reverse())

    const joined = joinUsage(usage, catalog)
    const byName = (a: MappedRow, b: MappedRow) => byText(a.name, b.name)
    for (const column of MAPPED_COLUMNS.filter((c) => c.key !== 'name')) {
      const natural = column.numeric ? 'desc' : 'asc'
      fireEvent.click(screen.getByRole('button', { name: column.label }))
      expect(where()).toBe(column.key === 'recipes' ? '?tab=ingredients' : `?tab=ingredients&sort=${column.key}`)
      expect(await firstCells('Verknüpfte Zutaten')).toEqual(
        sortRows(joined, column, natural, byName).map((r) => r.name),
      )
      fireEvent.click(screen.getByRole('button', { name: column.label }))
      expect(await firstCells('Verknüpfte Zutaten')).toEqual(
        sortRows(joined, column, natural === 'asc' ? 'desc' : 'asc', byName).map((r) => r.name),
      )
    }
  })

  it('sorts the lines column most first and shows the bars by lines then', async () => {
    renderView('mapped', '&sort=lines')
    const lines = (await bodyRows('Verknüpfte Zutaten')).map((r) => Number(r.querySelectorAll('td')[2].textContent))
    expect(lines).toEqual([...lines].sort((a, b) => b - a))
    expect(screen.getByRole('heading', { name: 'Top 20 nach Zeilen' })).toBeTruthy()
  })

  it('shows at most 20 bars, the largest full, only widths from the fixed list', async () => {
    renderView('mapped')
    await bodyRows('Verknüpfte Zutaten')
    expect(bars()).toHaveLength(20)
    const classes = barClasses()
    expect(classes[0]).toBe('w-full')
    expect(classes.every((c) => (BAR_WIDTHS as readonly string[]).includes(c!))).toBe(true)
  })

  it('filters table and bars by category, kept in the URL', async () => {
    renderView('mapped')
    await bodyRows('Verknüpfte Zutaten')
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Alle Kategorien' }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Gemüse' }))
    expect(where()).toBe('?tab=ingredients&cat=gemuese')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    const vegetables = joinUsage(usage, catalog).filter((r) => r.category === 'gemuese')
    const rows = await bodyRows('Verknüpfte Zutaten')
    expect(rows).toHaveLength(vegetables.length)
    expect(rows.every((r) => r.textContent?.includes(INGREDIENT_CATEGORY_LABELS.gemuese))).toBe(true)
    expect(bars()).toHaveLength(vegetables.length)
  })

  it('opens filtered from the URL', async () => {
    renderView('mapped', '&cat=fleisch,fisch')
    expect(await firstCells('Verknüpfte Zutaten')).toEqual(['Hackfleisch (Rind)', 'Hähnchenbrustfilet'])
    expect(screen.getByRole('button', { name: '2 Kategorien' })).toBeTruthy()
  })

  it('shows the empty state and an error with a retry', async () => {
    vi.spyOn(foodly.admin, 'ingredientUsage')
      .mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL', true))
      .mockResolvedValue([])
    renderView('mapped')
    expect(await screen.findByText('Zutaten konnten nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(await screen.findByText('Noch keine verknüpften Zutaten.')).toBeTruthy()
  })

  it('lists name, category and numbers on the phone, sorted by a select', async () => {
    setViewport(390)
    renderView('mapped')
    const items = within(await screen.findByRole('list', { name: 'Verknüpfte Zutaten' })).getAllByRole('listitem')
    expect(items[1].textContent).toBe('ZwiebelGemüse · 31 Zeilen · 24 RezepteSynonyme: Gemüsezwiebel')
    expect(screen.getByRole('combobox', { name: 'Sortieren nach' }).textContent).toBe('Rezepte')
    fireEvent.click(screen.getByRole('button', { name: 'Absteigend sortiert, umkehren' }))
    expect(where()).toBe('?tab=ingredients&dir=asc')
  })
})

describe('Freitexte', () => {
  beforeEach(() => {
    vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
  })

  it('shows groups by recipes with „bis zu“, the top unit and the suggestion', async () => {
    renderView('texts')
    const rows = await bodyRows('Freitext-Gruppen')
    const cells = within(rows[0])
      .getAllByRole('cell')
      .map((c) => c.textContent)
    expect(cells.slice(0, 5)).toEqual(['Zwiebeln5 Schreibweisen', '29', 'bis zu 26', 'stück', 'Vorschlag: → Zwiebel'])
    const single = rows.find((r) => r.textContent?.startsWith('Salz und'))!
    expect(
      within(single)
        .getAllByRole('cell')
        .map((c) => c.textContent)
        .slice(0, 5),
    ).toEqual(['Salz und  Pfeffer', '9', '9', 'ohne', 'Unsicherer Vorschlag: → Salz?'])
    expect(screen.getAllByText('Neuer Eintrag').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Top 20 nach Rezepten (bis zu)' })).toBeTruthy()
  })

  it('opens a group to its spellings; one with an amount says it won’t be linked', async () => {
    renderView('texts')
    await bodyRows('Freitext-Gruppen')
    expect(screen.queryByRole('list', { name: 'Schreibweisen' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Schreibweisen von „Zwiebeln“' })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const members = within(screen.getByRole('list', { name: 'Schreibweisen' })).getAllByRole('listitem')
    expect(members).toHaveLength(5)
    const withAmount = members.find((m) => m.textContent?.startsWith('2 Zwiebeln'))!
    expect(withAmount.textContent).toBe(`2 Zwiebeln · 4 Zeilen · 4 Rezepte${AMOUNT_HINT}`)
    expect(members.filter((m) => m.textContent?.includes(AMOUNT_HINT))).toHaveLength(1)
  })

  it('sorts by unit with the unit-less groups last, and by lines with the bars by lines', async () => {
    renderView('texts', '&sort=unit')
    const units = (await bodyRows('Freitext-Gruppen')).map((r) => r.querySelectorAll('td')[3].textContent)
    const firstOhne = units.indexOf('ohne')
    expect(units.slice(firstOhne).every((u) => u === 'ohne')).toBe(true)
    expect(units.slice(0, firstOhne)).toEqual([...units.slice(0, firstOhne)].sort(byText))

    fireEvent.click(screen.getByRole('button', { name: 'Zeilen' }))
    expect(where()).toBe('?tab=ingredients&sort=lines')
    expect(screen.getByRole('heading', { name: 'Top 20 nach Zeilen' })).toBeTruthy()
    expect(barClasses()[0]).toBe('w-full')
    expect(bars().length).toBeLessThanOrEqual(20)
  })

  it('shows the empty state and an error with a retry', async () => {
    vi.spyOn(foodly.admin, 'ingredientTexts')
      .mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL', true))
      .mockResolvedValue([])
    renderView('texts')
    expect(await screen.findByText('Freitexte konnten nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(await screen.findByText('Keine Freitext-Zutaten – alles ist verknüpft.')).toBeTruthy()
  })

  it('sorts every column both ways', async () => {
    renderView('texts')
    await bodyRows('Freitext-Gruppen')
    const groups = groupIngredientTexts(texts, catalog)
    const leads = async () =>
      (await bodyRows('Freitext-Gruppen')).map((r) => r.querySelector('td span.font-medium')?.textContent)
    for (const column of TEXT_COLUMNS) {
      const natural = column.numeric ? 'desc' : 'asc'
      for (const dir of [natural, natural === 'asc' ? 'desc' : 'asc'] as const) {
        fireEvent.click(screen.getByRole('button', { name: column.label }))
        expect(await leads()).toEqual(sortRows(groups, column, dir, byLead).map((g) => g.lead.text))
      }
    }
  })

  it('shows a catalog failure with a retry through the catalog', async () => {
    state.status = 'error'
    renderView('texts')
    expect(await screen.findByText('Freitexte konnten nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(state.retry).toHaveBeenCalledTimes(1)
  })

  it('waits for the catalog the suggestions need', async () => {
    state.status = 'loading'
    renderView('texts')
    expect((await screen.findByTestId('admin-list-skeleton')).parentElement?.getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('lists groups on the phone with their numbers and opens them', async () => {
    setViewport(390)
    renderView('texts')
    const items = within(await screen.findByRole('list', { name: 'Freitext-Gruppen' })).getAllByRole('listitem')
    expect(items[0].textContent).toContain('29 Zeilen · bis zu 26 Rezepte · Einheit: stück')
    fireEvent.click(screen.getByRole('button', { name: '5 Schreibweisen von „Zwiebeln“' }))
    expect(within(screen.getByRole('list', { name: 'Schreibweisen' })).getAllByRole('listitem')).toHaveLength(5)
  })
})
