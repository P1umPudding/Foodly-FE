import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { IngredientLine } from './IngredientLine'
import type { RecipeIngredient } from '../../api/protocol'

// Tag rendering depends on the tag catalog; render the text verbatim instead.
vi.mock('../TagText', () => ({ TagText: ({ value }: { value: string }) => value }))
vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const byId = {
    4: ingredient(4, 'Zwiebel', { plural: 'Zwiebeln', weightPlural: true, aliases: ['Gemüsezwiebel'] }),
    10: ingredient(10, 'Zucker', { unitWeights: [{ unit: 'el', grams: 12 }] }),
    11: ingredient(11, 'Sahne', {
      densityGPerMl: 1,
      aliases: ['Schlagsahne', 'Rahm', 'Schlagrahm', 'süße Sahne', 'Obers'],
      nutritionPer100g: {
        kcal: 300,
        fat: 30,
        saturatedFat: 20,
        carbs: 3,
        sugar: 3,
        protein: 2.5,
        fiber: null,
        salt: 0.1,
      },
    }),
  }
  return { useIngredients: () => ({ byId }), useTags: () => ({ byId: {} }) }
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

describe('IngredientLine — alias (#608)', () => {
  it('shows the ingredient as entered, unchanged by the amount', () => {
    const line = {
      id: 1,
      ingredient: { id: 4, name: 'Zwiebel' },
      text: 'rot',
      amount: '3',
      displayName: 'Gemüsezwiebel',
    }
    render(
      <table>
        <tbody>
          <IngredientLine line={line as RecipeIngredient} />
        </tbody>
      </table>,
    )
    expect(screen.getAllByRole('cell')[1].textContent).toBe('Gemüsezwiebel rot')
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

describe('IngredientLine — quantity popover (#514)', () => {
  function renderQuantity(over: Partial<RecipeIngredient>, { factor = 1, checkable = false } = {}) {
    const onToggle = vi.fn()
    const line = { id: 1, ingredient: null, text: 'Zucker', amount: '2', amountPrefix: null, unit: null, ...over }
    render(
      <table>
        <tbody>
          <IngredientLine line={line as RecipeIngredient} factor={factor} checkable={checkable} onToggle={onToggle} />
        </tbody>
      </table>,
    )
    return { onToggle }
  }
  const zucker = { ingredient: { id: 10, name: 'Zucker' }, text: null }
  const sahne = { ingredient: { id: 11, name: 'Sahne' }, text: null }

  async function open(name: string | RegExp) {
    const trigger = screen.getByRole('button', { name })
    fireEvent.click(trigger)
    return { trigger, popover: await screen.findByRole('dialog') }
  }

  it('shows the long form and conversions for "2 EL Zucker"', async () => {
    renderQuantity({ ...zucker, unit: 'EL' })
    const { trigger, popover } = await open('2 EL (Esslöffel)')
    expect(trigger.closest('td')?.textContent).toBe('2 EL')
    expect(within(popover).getByText('Esslöffel')).toBeTruthy()
    expect(within(popover).getByText('30 ml')).toBeTruthy()
    expect(within(popover).getByText('≈ 24 g')).toBeTruthy()
  })

  it('converts the scaled amount', async () => {
    renderQuantity({ ...zucker, unit: 'EL' }, { factor: 2 })
    const { popover } = await open('4 EL (Esslöffel)')
    expect(within(popover).getByText('60 ml')).toBeTruthy()
    expect(within(popover).getByText('≈ 48 g')).toBeTruthy()
  })

  it('shows "500 g" as "0,5 kg" and "1 l" as "1000 ml" and "4 Tassen"', async () => {
    renderQuantity({ amount: '500', unit: 'g' })
    expect(within((await open(/^500 g/)).popover).getByText('0,5 kg')).toBeTruthy()
    cleanup()
    renderQuantity({ amount: '1', unit: 'l' })
    const { popover } = await open(/^1 l/)
    expect(within(popover).getByText('1000 ml')).toBeTruthy()
    expect(within(popover).getByText('4 Tassen')).toBeTruthy()
  })

  it('has no popover for "2 Scheiben" without a long form or catalog entry', () => {
    renderQuantity({ unit: 'Scheiben' })
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('2 Scheiben')).toBeTruthy()
  })

  it('shows only the long form for "2 Zehen" without a catalog entry', async () => {
    renderQuantity({ unit: 'Zehen', text: 'Knoblauch' })
    const { popover } = await open('2 Zehen (Knoblauchzehe)')
    expect(popover.textContent).toBe('Knoblauchzehe')
  })

  it('leaves a unit that is already written out as plain text', () => {
    renderQuantity({ unit: 'Prise' })
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('matches the unit however it is written', () => {
    renderQuantity({ unit: 'El.' })
    expect(screen.getByRole('button', { name: '2 El. (Esslöffel)' })).toBeTruthy()
  })

  it('shows the nutrients of "200 g Sahne" and per 100 g', async () => {
    renderQuantity({ ...sahne, amount: '200', unit: 'g' })
    const { popover } = await open(/^200 g/)
    expect(
      within(popover).getByText(
        '600 kcal · 60 g Fett (davon 40 g ges.) · 6 g Kohlenhydrate · 5 g Eiweiß · 6 g Zucker · 0,2 g Salz',
      ),
    ).toBeTruthy()
    expect(
      within(popover).getByText(
        'pro 100 g: 300 kcal · 30 g Fett (davon 20 g ges.) · 3 g Kohlenhydrate · 2,5 g Eiweiß · 3 g Zucker · 0,1 g Salz',
      ),
    ).toBeTruthy()
  })

  it('says the nutrients are estimated in the heading, not with a „≈“ per number (#617)', async () => {
    renderQuantity({ ...sahne, amount: '200', unit: 'g' })
    const { popover } = await open(/^200 g/)
    expect(within(popover).getByText(/^Nährwerte für .* \(geschätzt\)$/)).toBeTruthy()
    expect(within(popover).queryByText(/kcal.*≈|≈.*kcal/)).toBeNull()
  })

  it('doubles the nutrients with the portions', async () => {
    renderQuantity({ ...sahne, amount: '100', unit: 'g' }, { factor: 2 })
    const { popover } = await open(/^200 g/)
    expect(within(popover).getByText(/^600 kcal · 60 g Fett \(davon 40 g ges\.\)/)).toBeTruthy()
  })

  it('shows only "pro 100 g" when the grams are unknown', async () => {
    renderQuantity({ ...sahne, amount: '1', unit: 'Becher' })
    const { popover } = await open(/^1 Becher/)
    expect(within(popover).queryByText(/^\d+ kcal/)).toBeNull()
    expect(within(popover).getByText(/^pro 100 g: 300 kcal/)).toBeTruthy()
  })

  it('lists at most four synonyms', async () => {
    renderQuantity({ ...sahne, amount: '200', unit: 'g' })
    const { popover } = await open(/^200 g/)
    expect(within(popover).getByText('auch: Schlagsahne, Rahm, Schlagrahm, süße Sahne')).toBeTruthy()
  })

  it('closes on Escape and on a tap outside', async () => {
    renderQuantity({ ...zucker, unit: 'EL' })
    const { trigger } = await open('2 EL (Esslöffel)')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
    await open('2 EL (Esslöffel)')
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens from the keyboard: the trigger is a focusable button', () => {
    renderQuantity({ ...zucker, unit: 'EL' })
    const trigger = screen.getByRole('button', { name: '2 EL (Esslöffel)' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('in cook mode a tap on the quantity only opens the popover; the checkbox still ticks the row', async () => {
    const { onToggle } = renderQuantity({ ...zucker, unit: 'EL' }, { checkable: true })
    await open('2 EL (Esslöffel)')
    expect(onToggle).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(onToggle).toHaveBeenCalledWith(1)
  })
})

describe('IngredientLine — the name opens the popover too (#615)', () => {
  function renderLine(over: Partial<RecipeIngredient>, checkable = false, checked = false) {
    const onToggle = vi.fn()
    const line = { id: 1, text: null, amount: '200', amountPrefix: null, unit: 'g', displayName: null, ...over }
    render(
      <table>
        <tbody>
          <IngredientLine line={line as RecipeIngredient} checkable={checkable} checked={checked} onToggle={onToggle} />
        </tbody>
      </table>,
    )
    return onToggle
  }
  const sahne = { ingredient: { id: 11, name: 'Sahne' } }
  const nameButton = () => screen.getByRole('button', { name: 'Sahne, Details' })

  it('with the content the quantity opens, one popover at a time', async () => {
    renderLine(sahne)
    fireEvent.click(nameButton())
    const byName = (await screen.findByRole('dialog')).textContent
    expect(byName).toContain('Nährwerte für 200 g (geschätzt)')

    fireEvent.click(screen.getByRole('button', { name: '200 g (Gramm)' }))
    await waitFor(() => expect(nameButton().getAttribute('aria-expanded')).toBe('false'))
    // The old popover hands its focus back in a timer; the new one has to survive that (#615).
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    const byQuantity = screen.getByRole('dialog')
    expect(byQuantity.textContent).toBe(byName)
    expect(byQuantity.contains(document.activeElement)).toBe(true)
  })

  it('without an amount: nutrients per 100 g and synonyms', async () => {
    renderLine({ ...sahne, amount: null, unit: null, text: 'nach Geschmack' })
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(nameButton())
    const popover = await screen.findByRole('dialog', { name: 'Sahne' })
    expect(within(popover).getByText(/^pro 100 g: 300 kcal/)).toBeTruthy()
    expect(within(popover).getByText(/^auch: Schlagsahne/)).toBeTruthy()
    expect(within(popover).queryByText(/Nährwerte für/)).toBeNull()
  })

  it('is plain text for free text and for an entry with nothing to show', () => {
    renderLine({ ingredient: null, text: 'Kapern', amount: '500' })
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['500 g'])
    cleanup()
    renderLine({ ingredient: { id: 10, name: 'Zucker' }, amount: null, unit: null })
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('in cook mode it never ticks the row, also on a ticked one', async () => {
    const onToggle = renderLine(sahne, true, true)
    fireEvent.click(nameButton())
    await screen.findByRole('dialog')
    expect(onToggle).not.toHaveBeenCalled()
    expect(screen.getByText('Sahne').className).toContain('line-through')
    fireEvent.click(screen.getByRole('checkbox', { hidden: true }))
    expect(onToggle).toHaveBeenCalledWith(1)
  })

  it('Escape closes it and returns the focus to the name', async () => {
    renderLine(sahne)
    fireEvent.click(nameButton())
    await screen.findByRole('dialog')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(nameButton())
  })
})
