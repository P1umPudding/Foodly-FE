import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { describe, it, expect, vi } from 'vitest'
import { IngredientLine } from './IngredientLine'
import type { RecipeIngredient } from '../../api/protocol'

// Tag rendering depends on the tag catalog; render the text verbatim instead.
vi.mock('../TagText', () => ({ TagText: ({ value }: { value: string }) => value }))
vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const byId = {
    4: ingredient(4, 'Zwiebel', { plural: 'Zwiebeln', weightPlural: true, aliases: ['Gemüsezwiebel'] }),
  }
  return { useIngredients: () => ({ byId }) }
})

function renderLine(amount: string | null, factor: number) {
  const line = { id: 1, ingredient: null, text: 'Salz', amount, amountPrefix: null, unit: null } as RecipeIngredient
  render(
    <table>
      <tbody>
        <IngredientLine line={line} factor={factor} />
      </tbody>
    </table>,
  )
}

describe('IngredientLine — "nicht skaliert" hint', () => {
  it('flags an amount it cannot scale when the factor is not 1', () => {
    renderLine('etwas', 2)
    expect(screen.getByText('etwas')).toBeTruthy()
    expect(screen.getByText('nicht skaliert').textContent).toBe('Menge nicht skaliert')
  })

  it('shows no hint at factor 1', () => {
    renderLine('etwas', 1)
    expect(screen.queryByText('nicht skaliert')).toBeNull()
  })

  it('scales a fraction without a hint', () => {
    renderLine('½', 2)
    expect(screen.getByText('1')).toBeTruthy()
    expect(screen.queryByText('nicht skaliert')).toBeNull()
  })

  it.each([null, '  '])('shows no hint for a missing or blank amount (%j)', (amount) => {
    renderLine(amount, 2)
    expect(screen.queryByText('nicht skaliert')).toBeNull()
  })
})

describe('IngredientLine — extra text', () => {
  function renderWith(over: Partial<RecipeIngredient>) {
    const line = { id: 1, ingredient: null, text: null, amount: null, amountPrefix: null, unit: null, ...over }
    render(
      <table>
        <tbody>
          <IngredientLine line={line as RecipeIngredient} />
        </tbody>
      </table>,
    )
  }

  it('mutes the extra text after a linked ingredient, not the name', () => {
    renderWith({ ingredient: { id: 5, name: 'Salz' }, text: 'nach Geschmack' })
    const extra = screen.getByText('nach Geschmack')
    expect(extra.className).toContain('text-muted-foreground')
    const cell = extra.closest('td')!
    expect(cell.textContent).toBe('Salz nach Geschmack')
    expect(cell.className).not.toContain('text-muted-foreground')
  })

  it.each([null, '', '  '])('shows only the name for a linked ingredient without extra text (%j)', (text) => {
    renderWith({ ingredient: { id: 5, name: 'Salz' }, text })
    expect(screen.getByText('Salz').querySelector('.text-muted-foreground')).toBeNull()
  })

  it('keeps free text in the normal colour', () => {
    renderWith({ text: 'Saft einer halben Zitrone' })
    expect(screen.getByText('Saft einer halben Zitrone').closest('.text-muted-foreground')).toBeNull()
  })
})

describe('IngredientLine — catalog name', () => {
  function renderLinked(over: Partial<RecipeIngredient>, factor = 1) {
    const line = { id: 1, ingredient: { id: 4, name: 'Gemüsezwiebel' }, text: null, amount: null, amountPrefix: null }
    render(
      <table>
        <tbody>
          <IngredientLine line={{ unit: null, ...line, ...over } as RecipeIngredient} factor={factor} />
        </tbody>
      </table>,
    )
    const cells = screen.getAllByRole('cell')
    return cells[cells.length - 1].textContent
  }

  it('shows the catalog name, not the wording the line was entered with, and keeps the Zusatz', () => {
    expect(renderLinked({ amount: '1', text: 'gewürfelt' })).toBe('Zwiebel gewürfelt')
  })

  it('uses the plural for the scaled amount', () => {
    expect(renderLinked({ amount: '1' }, 3)).toBe('Zwiebeln')
  })

  it('uses the plural with a container unit when weightPlural is set', () => {
    expect(renderLinked({ amount: '1', unit: 'Dose' })).toBe('Zwiebeln')
  })

  it('keeps the singular with a part unit', () => {
    expect(renderLinked({ amount: '3', unit: 'Scheiben' })).toBe('Zwiebel')
  })

  it('falls back to the inlined name for an entry missing from the catalog', () => {
    expect(renderLinked({ ingredient: { id: 99, name: 'Kapern' }, amount: '2' })).toBe('Kapern')
  })
})

describe('IngredientLine — unit tooltip', () => {
  function renderUnit(unit: string | null) {
    const line = { id: 1, ingredient: null, text: 'Zucker', amount: '2', amountPrefix: null, unit } as RecipeIngredient
    render(
      <TooltipProvider delayDuration={0}>
        <table>
          <tbody>
            <IngredientLine line={line} />
          </tbody>
        </table>
      </TooltipProvider>,
    )
  }

  it('shows the long form of a known unit on tap', async () => {
    renderUnit('EL')
    const trigger = screen.getByRole('button', { name: 'EL: Esslöffel' })
    // fireEvent, not userEvent: userEvent hovers first, which would open the tooltip without the tap.
    fireEvent.click(trigger)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Esslöffel')
    expect(trigger.closest('td')?.textContent).toBe('2 EL')
  })

  it('closes the tooltip on a second tap', async () => {
    renderUnit('TL')
    const trigger = screen.getByRole('button', { name: 'TL: Teelöffel' })
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    await screen.findByRole('tooltip')
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
  })

  it('leaves a unit that is already written out as plain text', () => {
    renderUnit('Prise')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('matches the unit however it is written', () => {
    renderUnit('El.')
    expect(screen.getByRole('button', { name: 'El.: Esslöffel' })).toBeTruthy()
  })

  it('leaves an unknown unit as plain text', () => {
    renderUnit('Handvoll')
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('2 Handvoll')).toBeTruthy()
  })
})
