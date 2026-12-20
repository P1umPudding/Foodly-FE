// #644 in the real app (mock mode): „Neues Rezept“ → „Aus Link“ opens the URL import, a successful import lands as a
// draft in the editor, and cancelling goes back to where the menu was opened.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'
import chefkoch from '../import/fixtures/chefkoch.html?raw'
import { fieldText } from '../test/tagField'

// Mock mode is decided when src/api loads, so the app is imported fresh with VITE_MOCK=1.
let App: typeof import('../App').default
let api: typeof import('../api')

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  setViewport(1024)
})

const SLOW = { timeout: 30_000 }
const WAIT = { timeout: 5000 }

async function chooseFromMenu(width: number, entry: string) {
  setViewport(width)
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/recipes']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  const trigger = await screen.findByRole('button', { name: 'Neues Rezept' }, WAIT)
  if (width > 760) {
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: entry }))
  } else {
    fireEvent.click(trigger)
    const sheet = await screen.findByRole('dialog', { name: 'Neues Rezept' })
    fireEvent.click(within(sheet).getByRole('menuitem', { name: entry }))
  }
}

it.each([1200, 375])('imports a recipe from a link into a new draft (%i px)', SLOW, async (width) => {
  vi.spyOn(api.foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
  vi.spyOn(api.foodly, 'importImage').mockRejectedValue(new Error('no image in this test'))
  await chooseFromMenu(width, 'Aus Link')

  const dialog = await screen.findByRole('dialog', { name: 'Aus URL importieren' }, WAIT)
  fireEvent.change(within(dialog).getByLabelText('Webadresse des Rezepts'), {
    target: { value: 'https://www.example.org/carbonara' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Importieren' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
  expect(fieldText(screen.getByLabelText('Titel'))).toBe('Spaghetti Carbonara')
})

it('goes back to the list when the import is cancelled', SLOW, async () => {
  await chooseFromMenu(1200, 'Aus Link')
  const dialog = await screen.findByRole('dialog', { name: 'Aus URL importieren' }, WAIT)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))

  await waitFor(() => expect(screen.queryByLabelText('Titel')).toBeNull(), WAIT)
  expect(screen.queryByRole('dialog')).toBeNull()
  await screen.findByRole('heading', { name: 'Rezepte' }, WAIT)
})
