import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { NutritionSection } from './NutritionSection'
import { NutrientTable } from './NutrientTable'
import { NUTRIENT_PARENT } from '../../nutrition/compute'
import type { Recipe } from '../../api/protocol'

const catalog = vi.hoisted(() => ({ status: 'ready' as 'loading' | 'ready' | 'error', retry: () => {} }))
vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const nutrition = { kcal: 348, fat: 1, saturatedFat: 0.2, carbs: 72, sugar: 0.7, protein: 10, fiber: 4, salt: 0 }
  const byId = { 1: ingredient(1, 'Mehl', { nutritionPer100g: nutrition }) }
  return { useIngredients: () => ({ byId, status: catalog.status, retry: catalog.retry }) }
})

const ingredient = (id: number, name: string, amount: string | null, unit: string | null) => ({
  id,
  ingredient: { id, name },
  text: null,
  amount,
  amountPrefix: null,
  displayName: null,
  unit,
})

const recipe: Pick<Recipe, 'sections' | 'sizeNumber'> = {
  sizeNumber: 2,
  sections: [
    {
      id: 1,
      name: null,
      steps: [],
      ingredients: [ingredient(1, 'Mehl', '200', 'g'), ingredient(2, 'Vanillezucker', '1', 'Päckchen')],
    },
  ],
}

afterEach(() => {
  catalog.status = 'ready'
  vi.restoreAllMocks()
})

describe('NutritionSection', () => {
  it('is closed by default and loads the panel on open', async () => {
    render(<NutritionSection recipe={recipe} factor={1} />)
    expect(screen.queryByText('pro Portion')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('pro Portion')).toBeTruthy()
    // 200 g Mehl = 696 kcal for 2 portions (348 kcal per 100 g in the catalog); no „≈“ on the numbers (#617).
    expect(screen.getByText('348 kcal')).toBeTruthy()
    expect(screen.getByText('696 kcal')).toBeTruthy()
    expect(screen.getByText('Geschätzt aus den Zutaten.')).toBeTruthy()
    expect(screen.queryByText(/≈/)).toBeNull()
    expect(screen.getByText('Ohne 1 Zutat berechnet')).toBeTruthy()
    expect(screen.getByText('Ohne Nährwerte im Katalog: Vanillezucker')).toBeTruthy()
  })

  it('orders the rows like the EU label and indents „davon Zucker“ under the carbohydrates (#617)', async () => {
    render(<NutritionSection recipe={recipe} factor={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))
    await screen.findByText('pro Portion')

    const rows = screen.getAllByRole('rowheader')
    expect(rows.map((r) => r.textContent)).toEqual([
      'Energie',
      'Fett',
      'davon gesättigte Fettsäuren',
      'Kohlenhydrate',
      'davon Zucker',
      'Ballaststoffe',
      'Eiweiß',
    ])
    expect(rows.map((r) => r.className.includes('pl-4'))).toEqual([false, false, true, false, true, false, false])
  })

  it('indents any row the parent map names, without a change to the table (#617)', async () => {
    NUTRIENT_PARENT.fiber = 'carbs'
    try {
      render(<NutritionSection recipe={recipe} factor={1} />)
      fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))
      await screen.findByText('pro Portion')
      expect(screen.getByRole('rowheader', { name: 'Ballaststoffe' }).className).toContain('pl-4')
    } finally {
      delete NUTRIENT_PARENT.fiber
    }
  })

  it('does not indent „davon Zucker“ in a table without carbs (#617)', () => {
    render(<NutrientTable keys={['kcal', 'sugar']} columns={[{ label: 'gesamt', values: { kcal: 300, sugar: 5 } }]} />)
    expect(screen.getByRole('rowheader', { name: 'davon Zucker' }).className).not.toContain('pl-4')
  })

  it('computes from the ingredients although an older copy still has values of its own (#972)', async () => {
    const old = { ...recipe, nutrition: { kcal: 300, fat: 10, carbs: 40, protein: 8 } }
    render(<NutritionSection recipe={old} factor={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('348 kcal')).toBeTruthy()
    expect(screen.queryByText('300 kcal')).toBeNull()
    expect(screen.getByText('Geschätzt aus den Zutaten.')).toBeTruthy()
  })

  it('says when nothing can be computed', async () => {
    render(
      <NutritionSection
        recipe={{
          ...recipe,
          sections: [{ ...recipe.sections[0], ingredients: [ingredient(3, 'Gewürz X', '1', null)] }],
        }}
        factor={1}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('Keine Nährwerte berechenbar.')).toBeTruthy()
    expect(screen.getByText('Nicht berechenbar')).toBeTruthy()
    expect(screen.getByText('Ohne Nährwerte im Katalog: Gewürz X')).toBeTruthy()
  })

  it('names every cause on its own line, the fixable ones highlighted, in order, without empty groups (#616)', async () => {
    const free = {
      id: 9,
      ingredient: null,
      text: 'Gemüsebrühe',
      amount: '1',
      amountPrefix: null,
      displayName: null,
      unit: 'Würfel',
    }
    render(
      <NutritionSection
        recipe={{
          ...recipe,
          sections: [
            {
              ...recipe.sections[0],
              ingredients: [
                ingredient(1, 'Mehl', '200', 'g'),
                ingredient(1, 'Mehl', '3', 'Stangen'),
                free,
                ingredient(1, 'Mehl', null, null),
                ingredient(2, 'Vanillezucker', '1', 'Päckchen'),
              ],
            },
          ],
        }}
        factor={1}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    const total = await screen.findByText('Ohne 3 Zutaten berechnet')
    const lines = [...total.parentElement!.children]
    expect(lines.map((n) => n.textContent)).toEqual([
      'Ohne 3 Zutaten berechnet',
      'Nicht umrechenbar: Mehl (3 Stangen)',
      'Nicht im Katalog: Gemüsebrühe',
      'Ohne Mengenangabe: Mehl',
      'Ohne Nährwerte im Katalog: Vanillezucker',
    ])
    expect(lines[1].className).toContain('text-foreground')
    expect(lines[2].className).toContain('text-foreground')
    expect(lines[3].className).toContain('text-muted-foreground')
    expect(lines[4].className).toContain('text-muted-foreground')
  })

  it('offers a retry instead of computing when the catalog failed to load', async () => {
    catalog.status = 'error'
    const retry = vi.spyOn(catalog, 'retry')
    render(<NutritionSection recipe={recipe} factor={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('Zutaten konnten nicht geladen werden')).toBeTruthy()
    expect(screen.queryByText(/Nicht berechenbar/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /erneut/i }))
    expect(retry).toHaveBeenCalled()
  })

  it('renders nothing for a recipe without ingredients, also when an older copy has values', () => {
    const old = { ...recipe, nutrition: { kcal: 300, fat: 10, carbs: 40, protein: 8 } }
    const { container } = render(
      <NutritionSection recipe={{ ...old, sections: [{ ...recipe.sections[0], ingredients: [] }] }} factor={1} />,
    )
    expect(container.innerHTML).toBe('')
  })
})
