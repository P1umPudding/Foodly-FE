import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { Glossary } from './Glossary'
import { ALL_ABBREVIATIONS } from '../glossary/units'

const catalog = vi.hoisted(() => ({ status: 'ready' as 'loading' | 'ready' | 'error', retry: () => {} }))
vi.mock('../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../test/ingredients')
  const byId = {
    1: ingredient(1, 'Zucker', { densityGPerMl: 0.85, unitWeights: [{ unit: 'el', grams: 12 }] }),
    2: ingredient(2, 'Puderzucker', { unitWeights: [{ unit: 'el', grams: 8 }] }),
    3: ingredient(3, 'Mehl', { unitWeights: [{ unit: 'tasse', grams: 90 }] }),
    4: ingredient(4, 'Reis', { unitWeights: [{ unit: 'tasse', grams: 140 }] }),
  }
  return { useIngredients: () => ({ byId, status: catalog.status, retry: catalog.retry }) }
})

function renderGlossary(units: Promise<string[]>) {
  vi.spyOn(foodly, 'listMyUnits').mockReturnValue(units)
  render(
    <MemoryRouter useTransitions={false}>
      <Glossary />
    </MemoryRouter>,
  )
}

const abbrSection = () => screen.getByRole('region', { name: 'Abkürzungen' })
const shownAbbr = () =>
  within(abbrSection())
    .queryAllByRole('term')
    .map((t) => t.textContent)
const onlyMine = () => screen.getByRole('switch', { name: 'Nur aus meinen Rezepten' })
const quantities = () => screen.getByRole('region', { name: 'Mengen' })
const rows = () =>
  within(quantities())
    .queryAllByRole('button')
    .filter((b) => b.hasAttribute('aria-expanded'))
const rowNames = () => rows().map((r) => r.textContent)
const row = (name: string) => rows().find((r) => r.firstElementChild?.textContent === name)!
const units = () =>
  within(quantities())
    .queryAllByRole('term')
    .map((t) => `${t.textContent}${t.nextElementSibling?.textContent}`)

afterEach(() => {
  vi.restoreAllMocks()
  catalog.status = 'ready'
})

describe('Glossary', () => {
  it('shows only the abbreviations of my recipes by default, all when switched off', async () => {
    renderGlossary(Promise.resolve(['g', 'Esslöffel', 'Prise', 'Handvoll', 'EL']))
    await within(abbrSection()).findByText('Gramm')
    expect(onlyMine().getAttribute('aria-checked')).toBe('true')
    expect(onlyMine().className.split(/\s+/)).toEqual(expect.arrayContaining(['relative', 'touch:after:-inset-y-3']))
    expect(shownAbbr()).toEqual(['EL', 'Pr.', 'g'])
    // The units come from the server now (#478): no demo hint.
    expect(screen.queryByText(/auf diesem Gerät geöffnet/)).toBeNull()

    fireEvent.click(onlyMine())
    expect(shownAbbr()).toEqual(ALL_ABBREVIATIONS.map((a) => a.abbr))
  })

  it('starts with all abbreviations when my recipes have none', async () => {
    renderGlossary(Promise.resolve([]))
    await within(abbrSection()).findByText('Messerspitze')
    expect(onlyMine().getAttribute('aria-checked')).toBe('false')

    fireEvent.click(onlyMine())
    expect(screen.getByText('Keine Abkürzungen in deinen Rezepten.')).toBeTruthy()
  })

  it('falls back to all abbreviations when my recipes fail to load', async () => {
    renderGlossary(Promise.reject(new Error('offline')))
    await screen.findByText(/konnten nicht geladen werden/)
    expect(onlyMine().getAttribute('aria-checked')).toBe('false')
    expect(shownAbbr()).toHaveLength(ALL_ABBREVIATIONS.length)
  })

  it('shows one closed row per ingredient that opens to its units, by click and keyboard (#742)', async () => {
    renderGlossary(Promise.resolve(['EL']))
    await within(abbrSection()).findByText('Esslöffel')
    expect(rowNames()).toEqual(['Mehl1 Menge', 'Puderzucker1 Menge', 'Reis1 Menge', 'Zucker2 Mengen'])
    expect(rows().every((r) => r.getAttribute('aria-expanded') === 'false')).toBe(true)
    expect(units()).toEqual([])

    const zucker = row('Zucker')
    fireEvent.click(zucker)
    expect(zucker.getAttribute('aria-expanded')).toBe('true')
    expect(units()).toEqual(['1 EL≈ 12 g', '1 TL≈ 4,3 g'])
    fireEvent.click(row('Mehl'))
    expect(units()).toHaveLength(3)

    fireEvent.click(zucker)
    expect(zucker.getAttribute('aria-expanded')).toBe('false')
    expect(units()).toEqual(['1 Tasse≈ 90 g'])
    // A native button: Enter and Space click it; the trigger is one.
    expect(zucker.tagName).toBe('BUTTON')
    expect(zucker.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'text-left']))
  })

  it('opens every hit of a search with only its matching units, all closed again once cleared', async () => {
    renderGlossary(Promise.resolve(['EL']))
    await within(abbrSection()).findByText('Esslöffel')
    const search = screen.getByRole('searchbox', { name: 'Mengen durchsuchen' })

    fireEvent.change(search, { target: { value: 'Zucker' } })
    expect(rowNames()).toEqual(['Puderzucker1 Menge', 'Zucker2 Mengen'])
    expect(rows().every((r) => r.getAttribute('aria-expanded') === 'true')).toBe(true)
    expect(units()).toEqual(['1 EL≈ 8 g', '1 EL≈ 12 g', '1 TL≈ 4,3 g'])

    fireEvent.change(search, { target: { value: 'el' } })
    expect(rowNames()).toEqual(['Puderzucker1 Menge', 'Zucker1 Menge'])
    expect(units()).toEqual(['1 EL≈ 8 g', '1 EL≈ 12 g'])

    // A hit can be closed during the search; a trailing space is the same search and keeps that.
    fireEvent.click(row('Zucker'))
    expect(units()).toEqual(['1 EL≈ 8 g'])
    fireEvent.change(search, { target: { value: 'el ' } })
    expect(units()).toEqual(['1 EL≈ 8 g'])

    fireEvent.change(search, { target: { value: 'tasse' } })
    expect(rowNames()).toEqual(['Mehl1 Menge', 'Reis1 Menge'])
    expect(units()).toEqual(['1 Tasse≈ 90 g', '1 Tasse≈ 140 g'])

    fireEvent.change(search, { target: { value: '  ' } })
    expect(rows()).toHaveLength(4)
    expect(units()).toEqual([])

    fireEvent.change(search, { target: { value: 'Trüffel' } })
    expect(rows()).toEqual([])
    expect(screen.getByText('Keine Treffer.')).toBeTruthy()
  })

  it('shows that the catalog is still loading', async () => {
    catalog.status = 'loading'
    renderGlossary(Promise.resolve(['EL']))
    expect(within(screen.getByRole('region', { name: 'Mengen' })).getByText('Lädt …')).toBeTruthy()
  })

  it('offers a retry when the catalog failed', async () => {
    catalog.status = 'error'
    const retry = vi.spyOn(catalog, 'retry')
    renderGlossary(Promise.resolve(['EL']))
    fireEvent.click(screen.getByRole('button', { name: /erneut/i }))
    expect(retry).toHaveBeenCalled()
  })
})
