// The private note (#348) is readable in cook mode, but not editable there.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CookMode } from './CookMode'
import { foodly } from '../api'
import { TimerProvider } from '../timers/TimerProvider'
import type { Recipe } from '../api/protocol'

vi.mock('../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
}))

const RECIPE: Recipe = {
  id: 5,
  owner: 2,
  editors: [],
  viewers: [1],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Lasagne',
  tags: [],
  source: null,
  rating: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 4,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen'] }],
}

function renderCook() {
  return render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/5/cook']}>
        <TimerProvider userId={1}>
          <Routes>
            <Route path="/recipes/:id/cook" element={<CookMode />} />
          </Routes>
        </TimerProvider>
      </MemoryRouter>
    </TooltipProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('CookMode note', () => {
  it('shows my note read-only, also on a recipe I only view', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(RECIPE)
    vi.spyOn(foodly, 'getMyNote').mockResolvedValue('Ofen auf 180 °C')
    renderCook()

    fireEvent.click(await screen.findByRole('button', { name: 'Meine Notiz' }))
    expect(await screen.findByText('Ofen auf 180 °C')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(foodly.getMyNote).toHaveBeenCalledWith(5)
  })

  it('shows no note button without a note', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(RECIPE)
    vi.spyOn(foodly, 'getMyNote').mockResolvedValue('')
    renderCook()

    await screen.findByText('Kochen')
    expect(screen.queryByRole('button', { name: 'Meine Notiz' })).toBeNull()
  })

  // #453: ←/→ used to page the steps behind the open note.
  it('holds the arrow keys while the note is open', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue({
      ...RECIPE,
      sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen', 'Servieren'] }],
    })
    vi.spyOn(foodly, 'getMyNote').mockResolvedValue('Ofen auf 180 °C')
    renderCook()
    const subtitle = () => screen.getByText(/Schritt \d+ von \d+$/).textContent

    fireEvent.click(await screen.findByRole('button', { name: 'Meine Notiz' }))
    await screen.findByText('Ofen auf 180 °C')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' })
    expect(subtitle()).toContain('Schritt 1 von 2')

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Ofen auf 180 °C')).toBeNull())
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(subtitle()).toContain('Schritt 2 von 2')
  })
})
