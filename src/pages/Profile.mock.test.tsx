import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Mock mode is decided when src/api loads, so the page is imported fresh with VITE_MOCK=1.
vi.mock('../catalog/CatalogProvider', () => ({
  useMe: () => ({ id: 1, name: 'Kim', profilePicture: null }),
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {} }),
  useIngredients: () => ({ byId: {} }),
}))
// The fresh import would bring its own ThemeProvider context, so the segment is left out here.
vi.mock('../components/ThemeMenu', () => ({ ThemeSegment: () => null }))

let Profile: typeof import('./Profile').Profile
let TooltipProvider: typeof import('@postxl/ui-components').TooltipProvider

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  ;({ Profile } = await import('./Profile'))
  // Fresh too, so the tooltip finds the provider of its own module instance.
  ;({ TooltipProvider } = await import('@postxl/ui-components'))
})

afterEach(() => {
  vi.unstubAllEnvs()
})

it('has no Abmelden in mock mode, the pen stands alone (#731)', () => {
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <Profile />
      </TooltipProvider>
    </MemoryRouter>,
  )
  screen.getByRole('link', { name: 'Kategorien' })
  expect(screen.queryByRole('button', { name: 'Abmelden' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Bearbeiten' }).parentElement!.children).toHaveLength(1)
})

it('offers the recipe export under „Daten“ (#646)', async () => {
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <Profile />
      </TooltipProvider>
    </MemoryRouter>,
  )
  const section = within(screen.getByRole('region', { name: 'Daten' }))
  fireEvent.click(section.getByRole('button', { name: 'Rezepte exportieren' }))
  expect(await screen.findByRole('dialog', { name: 'Rezepte exportieren' }, { timeout: 5000 })).toBeTruthy()
}, 15_000)
