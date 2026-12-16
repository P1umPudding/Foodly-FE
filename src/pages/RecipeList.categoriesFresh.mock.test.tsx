// #636 in the real app (mock mode): a recipe assigned to a category elsewhere, or on this device, shows under that
// category in the list without a restart.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { typeText } from '../test/tagField'
import type { UserCategory } from '../api/protocol'
import { UNKNOWN_RECIPE_REFRESH_MS } from '../catalog/CatalogProvider'

// Mock mode is decided when src/api loads, so the app is imported fresh with VITE_MOCK=1.
let App: typeof import('../App').default
let mocks: typeof import('../mocks')
let api: typeof import('../api')

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  mocks = await import('../mocks')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const WAIT = { timeout: 5000 }
const SLOW = { timeout: 30_000 }
// Mock data: „Meal Prep“ (4) holds recipes 7 and 11; recipe 4 „belongs to“ user 1 and is in no category.
const MEAL_PREP = 4

function mealPrep(): UserCategory {
  return mocks.mockData.categories.find((c) => c.id === MEAL_PREP)!
}

function renderAt(url: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  )
}

// The count in the list's group head (not the sidebar's).
async function expectGroupCount(name: string, count: number) {
  await waitFor(() => {
    const head = screen.getAllByTestId('group-name').find((el) => el.textContent === name)
    expect(head?.parentElement?.textContent).toBe(`${name}${count}`)
  }, WAIT)
}

const nav = () => within(screen.getByRole('navigation', { name: 'Hauptnavigation' }))

async function openList() {
  fireEvent.click(nav().getByRole('link', { name: 'Rezepte' }))
  await lazyPageLoaded()
}

it('shows a recipe assigned elsewhere in its category once the app is visible again', SLOW, async () => {
  const listCategories = vi.spyOn(api.foodly, 'listCategories')
  renderAt('/recipes')
  await lazyPageLoaded()
  await expectGroupCount('Meal Prep', 2)
  // The start load and the one the list's uncategorised recipes cause; afterwards the catalog stays as it is.
  await waitFor(() => expect(listCategories).toHaveBeenCalledTimes(2), WAIT)
  await Promise.all(listCategories.mock.results.map((r) => r.value as Promise<unknown>))

  // Another device puts recipe 4 into „Meal Prep“; the list already shows it, the catalog is behind.
  mealPrep().recipes.push(4)
  await new Promise((r) => setTimeout(r, 400))
  await expectGroupCount('Meal Prep', 2)
  expect(listCategories).toHaveBeenCalledTimes(2)

  document.dispatchEvent(new Event('visibilitychange'))
  await expectGroupCount('Meal Prep', 3)
})

it('shows a recipe created and assigned elsewhere in its category once a list loads it', SLOW, async () => {
  const realNow = Date.now.bind(Date)
  let offset = 0
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
  renderAt('/recipes')
  await lazyPageLoaded()
  await expectGroupCount('Meal Prep', 2)

  const source = mocks.mockData.recipes.find((r) => r.id === 4)!
  mocks.mockData.recipes.push({ ...structuredClone(source), id: 99, name: 'Von außen' })
  mealPrep().recipes.push(99)
  // Past the throttle of the reload the start may have caused (the mock data has recipes in no category).
  offset = UNKNOWN_RECIPE_REFRESH_MS

  fireEvent.click(nav().getByRole('link', { name: 'Start' }))
  await lazyPageLoaded()
  await openList()
  await screen.findByText('Von außen', {}, WAIT)
  await expectGroupCount('Meal Prep', 3)
})

it('shows a new recipe in the category chosen on its detail page (same device)', SLOW, async () => {
  renderAt('/recipes/new')
  await lazyPageLoaded()
  typeText(await screen.findByLabelText('Titel', {}, WAIT), 'Hier angelegt')
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await screen.findByRole('heading', { name: 'Hier angelegt' }, WAIT)

  fireEvent.click(await screen.findByRole('button', { name: 'Zu Kategorie hinzufügen' }, WAIT))
  const panel = within(await screen.findByRole('dialog', { name: 'Kategorien' }, WAIT))
  fireEvent.click(panel.getByRole('checkbox', { name: 'Meal Prep' }))
  await waitFor(() => expect(mealPrep().recipes).toHaveLength(3), WAIT)
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

  await openList()
  await screen.findByText('Hier angelegt', {}, WAIT)
  await expectGroupCount('Meal Prep', 3)
})

it('shows a copy in the categories of its source (same device)', SLOW, async () => {
  renderAt('/recipes/7')
  await lazyPageLoaded()
  const heading = await screen.findByRole('heading', { level: 1 }, WAIT)
  const name = heading.textContent!
  fireEvent.click(await screen.findByRole('button', { name: 'Kopie erstellen' }, WAIT))
  await lazyPageLoaded()
  fireEvent.click(await screen.findByRole('button', { name: 'Anlegen' }, WAIT))
  await waitFor(() => expect(mealPrep().recipes).toHaveLength(3), WAIT)
  await screen.findByRole('heading', { level: 1, name }, WAIT)

  await openList()
  await waitFor(() => expect(screen.getAllByText(name).length).toBeGreaterThanOrEqual(2), WAIT)
  await expectGroupCount('Meal Prep', 3)
})
