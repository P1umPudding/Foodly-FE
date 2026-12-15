import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { describe, it, expect, vi } from 'vitest'
import { CookNeed } from './CookNeed'
import type { RecipeIngredient, RecipeIngredientId } from '../../api/protocol'

// Tag rendering depends on the tag catalog; render the text verbatim instead.
vi.mock('../TagText', () => ({ TagText: ({ value }: { value: string }) => value }))
vi.mock('../../catalog/CatalogProvider', () => ({ useIngredients: () => ({ byId: {} }) }))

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
  render(
    <TooltipProvider delayDuration={0}>
      <CookNeed ingredients={[ingredient]} factor={1} checkedIds={checkedIds} />
    </TooltipProvider>,
  )
  return screen.getByRole('listitem')
}

describe('CookNeed — unit tooltip', () => {
  it('shows the long form of a known unit on tap and closes it on a second tap', async () => {
    const chip = renderChip({ unit: 'EL' })
    expect(chip.textContent).toBe('2 EL Zucker')
    const trigger = screen.getByRole('button', { name: 'EL: Esslöffel' })
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Esslöffel')
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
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

  it('keeps the tooltip on a ticked chip', () => {
    const chip = renderChip({ unit: 'TL' }, true)
    expect(screen.getByRole('button', { name: 'TL: Teelöffel' })).toBeTruthy()
    expect(chip.textContent).toBe('2 TL Zucker (abgehakt)')
  })

  it('marks a ticked chip without a name', () => {
    const chip = renderChip({ text: null, unit: 'EL' }, true)
    expect(chip.textContent).toBe('2 EL (abgehakt)')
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
    const trigger = screen.getByRole('button', { name: 'EL: Esslöffel' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps the name on the first line without widening short names', () => {
    renderChip({ text: 'Ei', amount: '1' })
    const name = screen.getByText('Ei')
    for (const cls of ['basis-12', 'max-w-max', 'min-w-0', 'truncate']) expect(name.classList.contains(cls)).toBe(true)
  })
})
