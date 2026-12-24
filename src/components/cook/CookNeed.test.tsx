import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { CookNeed } from './CookNeed'
import type { RecipeIngredient, RecipeIngredientId } from '../../api/protocol'

// Tag rendering depends on the tag catalog; render the text verbatim instead.
vi.mock('../TagText', () => ({ TagText: ({ value }: { value: string }) => value }))
vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const byId = { 11: ingredient(11, 'Sahne', { aliases: ['Rahm'] }) }
  return { useIngredients: () => ({ byId }), useTags: () => ({ byId: {} }) }
})

function renderChip(line: Partial<RecipeIngredient>, checked = false) {
  const ingredient = {
    id: 1,
    ingredient: null,
    text: 'Zucker',
    amount: '2',
    amountPrefix: null,
    unit: null,
    ...line,
  } as RecipeIngredient
  const checkedIds = new Set<RecipeIngredientId>(checked ? [ingredient.id] : [])
  render(<CookNeed ingredients={[ingredient]} factor={1} checkedIds={checkedIds} />)
  return screen.getByRole('listitem')
}

describe('CookNeed — quantity popover (#514)', () => {
  it('opens on a tap on the quantity and closes on a second tap', async () => {
    const chip = renderChip({ unit: 'EL' })
    expect(chip.textContent).toBe('2 EL Zucker')
    const trigger = screen.getByRole('button', { name: '2 EL (Esslöffel)' })
    fireEvent.click(trigger)
    const popover = await screen.findByRole('dialog')
    expect(popover.textContent).toContain('Esslöffel')
    expect(popover.textContent).toContain('30 ml')
    fireEvent.click(trigger)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('leaves an unknown unit as plain text', () => {
    const chip = renderChip({ unit: 'Handvoll' })
    expect(screen.queryByRole('button')).toBeNull()
    expect(chip.textContent).toBe('2 Handvoll Zucker')
  })

  it('shows only the name when there is no amount or unit', () => {
    const chip = renderChip({ amount: null, text: 'Salz' })
    expect(screen.queryByRole('button')).toBeNull()
    expect(chip.textContent).toBe('Salz')
  })

  it('keeps the popover on a ticked chip', () => {
    const chip = renderChip({ unit: 'TL' }, true)
    expect(screen.getByRole('button', { name: '2 TL (Teelöffel)' })).toBeTruthy()
    expect(chip.textContent).toBe('2 TL Zucker (abgehakt)')
  })

  it('marks a ticked chip without a name', () => {
    const chip = renderChip({ text: null, unit: 'EL' }, true)
    expect(chip.textContent).toBe('2 EL (abgehakt)')
  })
})

describe('CookNeed — alias (#608)', () => {
  it('shows the ingredient as entered', () => {
    const ingredient = { id: 7, name: 'Weizenmehl Type 405' }
    const chip = renderChip({ ingredient, text: null, amount: '200', unit: 'g', displayName: 'Mehl' })
    expect(chip.textContent).toBe('200 g Mehl')
  })
})

describe('CookNeed — chip layout (#425)', () => {
  // jsdom has no layout: the wrapping itself is checked in a real browser (PR screenshots); these pin the classes
  // that do it.
  it('lets a long amount wrap instead of outgrowing the chip', () => {
    const chip = renderChip({ amountPrefix: 'ca. 2 gehäufte bis 3 gestrichene, je nach Geschmack', unit: 'EL' })
    expect(chip.classList.contains('min-h-[30px]')).toBe(true)
    expect(chip.classList.contains('h-[30px]')).toBe(false)
    expect(chip.classList.contains('flex-wrap')).toBe(true)
    const trigger = screen.getByRole('button', { name: /EL \(Esslöffel\)$/ })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps the name on the first line without widening short names', () => {
    renderChip({ text: 'Ei', amount: '1' })
    const name = screen.getByText('Ei')
    expect(name.classList.contains('truncate')).toBe(true)
    for (const cls of ['basis-12', 'max-w-max', 'min-w-0'])
      expect(name.parentElement!.classList.contains(cls)).toBe(true)
  })
})

describe('CookNeed — the name opens the popover too (#615)', () => {
  const sahne = { ingredient: { id: 11, name: 'Sahne' }, text: null, displayName: null }

  it('with the content the quantity opens, also on a ticked chip', async () => {
    renderChip({ ...sahne, unit: 'EL' }, true)
    fireEvent.click(screen.getByRole('button', { name: 'Sahne, Details' }))
    const byName = (await screen.findByRole('dialog')).textContent
    expect(byName).toContain('auch: Rahm')
    fireEvent.click(screen.getByRole('button', { name: '2 EL (Esslöffel)' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sahne, Details' }).getAttribute('aria-expanded')).toBe('false'),
    )
    // The old popover hands its focus back in a timer; the new one has to survive that (#615).
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.getByRole('dialog').textContent).toBe(byName)
  })

  it('works without an amount', async () => {
    renderChip({ ...sahne, amount: null })
    fireEvent.click(screen.getByRole('button', { name: 'Sahne, Details' }))
    expect((await screen.findByRole('dialog', { name: 'Sahne' })).textContent).toBe('auch: Rahm')
  })

  it('stays plain text for free text', () => {
    renderChip({ unit: 'Handvoll' })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
