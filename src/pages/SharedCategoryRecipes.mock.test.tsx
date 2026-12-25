// Recipes someone sees only through a shared category (#877), in the real app in mock mode: they appear where every other
// recipe does, and only an editor can change them. Mock data: 15 comes with „Familienrezepte“ (editor), 16 with
// „Läuferküche“ (viewer); neither is shared directly.
import { createRef } from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let mocks: typeof import('../mocks')

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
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
const SLOW = { timeout: 20_000 }
const EDITABLE = 'Omas Kartoffelsalat'
const READ_ONLY = 'Nudelpfanne für Langläufer'

async function renderAt(path: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  await screen.findByRole('main', {}, WAIT)
  await lazyPageLoaded()
}

const recipeLinks = async (name: string) => {
  await within(screen.getByRole('main')).findAllByText(name, {}, WAIT)
}

it('lists them among all recipes', SLOW, async () => {
  // Ungrouped: the catalog still holds only the own categories (#878), so 16 would sit in the folded „Ohne Kategorie“.
  await renderAt('/recipes?group=0')
  await recipeLinks(EDITABLE)
  await recipeLinks(READ_ONLY)
})

it('offers them when planning', SLOW, async () => {
  const [{ RecipePicker }, { CatalogProvider }] = await Promise.all([
    import('../components/planner/RecipePicker'),
    import('../catalog/CatalogProvider'),
  ])
  render(
    <CatalogProvider>
      <RecipePicker group={undefined} value={null} onChange={() => {}} searchRef={createRef<HTMLInputElement>()} />
    </CatalogProvider>,
  )
  await screen.findByText(EDITABLE, {}, WAIT)
  await screen.findByText(READ_ONLY, {}, WAIT)
})

it('shows what others added on the own category’s page', SLOW, async () => {
  // Without the two foreign categories, „Für Gäste“ is the only way to them: Mara owns 15 and only views 16.
  const { categories, recipes } = mocks.mockData
  mocks.mockData.categories = categories.filter((c) => c.user === mocks.CURRENT_USER_ID)
  Object.assign(mocks.mockData.categories.find((c) => c.id === 7)!, { recipes: [15, 16], addedBy: { 15: 2, 16: 2 } })
  recipes.find((r) => r.id === 16)!.viewers = [2]

  await renderAt('/categories/7')
  await recipeLinks(EDITABLE)
  await recipeLinks(READ_ONLY)
})

it('lets an editor change the recipe', SLOW, async () => {
  await renderAt('/recipes/15')
  await screen.findByRole('heading', { level: 1, name: EDITABLE }, WAIT)
  expect(screen.getByRole('link', { name: 'Bearbeiten' }).getAttribute('href')).toBe('/recipes/15/edit')
})

it('opens it in the editor', SLOW, async () => {
  await renderAt('/recipes/15/edit')
  await screen.findByLabelText('Titel', {}, WAIT)
})

it('lets a viewer only read it', SLOW, async () => {
  await renderAt('/recipes/16')
  await screen.findByRole('heading', { level: 1, name: READ_ONLY }, WAIT)
  expect(screen.queryByRole('link', { name: 'Bearbeiten' })).toBeNull()
})

it('keeps a viewer out of the editor', SLOW, async () => {
  await renderAt('/recipes/16/edit')
  await within(screen.getByRole('main')).findByText(/Kein Zugriff|nicht bearbeiten/, {}, WAIT)
  expect(screen.queryByLabelText('Titel')).toBeNull()
})

it.each([15, 16])('cooks recipe %i', SLOW, async (id) => {
  await renderAt(`/recipes/${id}/cook`)
  await screen.findAllByText(id === 15 ? /noch warm pellen/ : /Nudeln kochen und abgießen/, {}, WAIT)
})
