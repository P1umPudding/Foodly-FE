import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import { setViewport } from '../test/viewport'
import type { Recipe, UserCategory } from '../api/protocol'
import { membersOf } from '../api/views'

vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '5' }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

const catalog = vi.hoisted(() => ({ categories: [] as UserCategory[], refresh: vi.fn() }))
const me = vi.hoisted(() => ({ id: 1 }))
const USERS = [
  { id: 1, name: 'Kolja', profilePicture: null },
  { id: 2, name: 'Mara', profilePicture: null },
]
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: catalog.categories, status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => catalog.refresh,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => me.id,
  useUsers: () => [],
  useUserLookup: (id: number) => ({ user: USERS.find((u) => u.id === id), unknown: false }),
  useUsersSettled: (ids: number[]) => ({ users: USERS.filter((u) => ids.includes(u.id)), settled: true }),
}))

const offline = vi.hoisted(() => ({ value: false }))
vi.mock('../hooks/useOffline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useOffline')>()),
  useOffline: () => offline.value,
}))

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Suppe',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...over,
  }
}

function renderDetail() {
  render(
    <TooltipProvider>
      <RecipeDetail />
    </TooltipProvider>,
  )
}

beforeEach(() => {
  setViewport(1200)
  vi.spyOn(foodly, 'getRecipeShares').mockResolvedValue({
    editors: [],
    viewers: [],
    editorGroups: [],
    viewerGroups: [],
  })
  catalog.categories = []
  catalog.refresh.mockClear()
  me.id = 1
  offline.value = false
})
afterEach(() => vi.restoreAllMocks())

describe('RecipeDetail Teilen (#480)', () => {
  // #600
  it.each([
    ['editor', recipe({ owner: 2, editors: [1] })],
    ['viewer', recipe({ owner: 2, viewers: [1] })],
    ['viewer through a group', recipe({ owner: 2, viewerGroups: [4], myRole: 'viewer' })],
  ])('shows Teilen to the %s, with „Link zum Rezept“ only in its dialog', async (_role, r) => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
    renderDetail()
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    const share = await screen.findByRole('button', { name: 'Teilen' })
    expect(screen.queryByRole('button', { name: 'Link zum Rezept' })).toBeNull()
    fireEvent.click(share)
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Link zum Rezept' })
  })

  it('reads the recipe again when an editor through a group took that group out', async () => {
    const mine = recipe({ owner: 2, editorGroups: [4], myRole: 'editor' })
    const getRecipe = vi.spyOn(foodly, 'getRecipe').mockResolvedValueOnce(mine)
    getRecipe.mockResolvedValue({ ...mine, editorGroups: [], viewers: [1], myRole: 'viewer' })
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 4, name: 'WG', owner: 2, members: [1] }])
    vi.mocked(foodly.getRecipeShares).mockResolvedValue({
      editors: [],
      viewers: [1],
      editorGroups: [4],
      viewerGroups: [],
    })
    vi.spyOn(foodly, 'setGroupShares').mockResolvedValue({
      editors: [],
      viewers: [1],
      editorGroups: [],
      viewerGroups: [],
    })
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'WG entfernen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(getRecipe).toHaveBeenCalledTimes(2))
    await screen.findByRole('heading', { level: 1, name: 'Suppe' })
    expect(screen.queryByText('Bearbeiten')).toBeNull()
  })

  it('reads the recipe again when an editor through a category took out who put it there (#880)', async () => {
    catalog.categories = [
      {
        id: 7,
        user: 3,
        name: 'Familie',
        recipes: [5],
        order: 0,
        color: '#16a34a',
        colorLight: null,
        colorDark: null,
        myRole: 'editor',
        shared: true,
        myRecipes: [],
      },
    ]
    const mine = recipe({ owner: 3, editors: [2], myRole: 'editor' })
    const getRecipe = vi.spyOn(foodly, 'getRecipe').mockResolvedValue(mine)
    const nobody = { editors: [], viewers: [], editorGroups: [], viewerGroups: [] }
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    vi.spyOn(foodly, 'recipeAccess').mockResolvedValue([{ ownerId: 3, addedBy: 2, role: 'editor', personCount: 3 }])
    vi.mocked(foodly.getRecipeShares).mockResolvedValue({ ...nobody, editors: [2] })
    vi.spyOn(foodly, 'setEditors').mockResolvedValue(nobody)
    // The dialog is still up for the second request.
    vi.spyOn(foodly, 'setViewers').mockImplementation(() => {
      expect(getRecipe).toHaveBeenCalledTimes(1)
      return Promise.resolve(nobody)
    })
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(getRecipe).toHaveBeenCalledTimes(2))
    expect(foodly.setViewers).toHaveBeenCalled()
    expect(catalog.refresh).toHaveBeenCalled()
  })

  it.each([
    ['editor', true],
    ['viewer', false],
  ] as const)('an %s through a group: Bearbeiten %s (#600)', async (myRole, editable) => {
    const groups = myRole === 'editor' ? { editorGroups: [4] } : { viewerGroups: [4] }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ owner: 2, ...groups, myRole }))
    renderDetail()
    await screen.findByRole('heading', { level: 1, name: 'Suppe' })
    expect(screen.queryByText('Bearbeiten') !== null).toBe(editable)
  })

  it('puts Teilen first in the head for the owner and shows the new state after saving', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    vi.spyOn(foodly, 'searchUsers').mockResolvedValue([USERS[1]])
    vi.spyOn(foodly, 'setEditors').mockResolvedValue({ editors: [2], viewers: [], editorGroups: [], viewerGroups: [] })
    vi.spyOn(foodly, 'setViewers').mockResolvedValue({ editors: [2], viewers: [], editorGroups: [], viewerGroups: [] })
    renderDetail()
    const share = await screen.findByRole('button', { name: 'Teilen' })
    const copy = screen.getByRole('button', { name: 'Kopie erstellen' })
    expect(share.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('img', { name: 'kollaborativ' })).toBeNull()

    fireEvent.click(share)
    fireEvent.change(await screen.findByLabelText('Person hinzufügen'), { target: { value: 'ma' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Mara hinzufügen' }, { timeout: 2000 }))
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: /^Bearbeiter/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    screen.getByRole('img', { name: 'kollaborativ' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Teilen' })))
  })

  it('takes the recipe the handover returns; Teilen stays and gets the focus back (#553, #600)', async () => {
    const getRecipe = vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ editors: [2] }))
    vi.spyOn(foodly, 'getRecipeShares').mockResolvedValue(membersOf(recipe({ editors: [2] })))
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    const transfer = vi.spyOn(foodly, 'transferOwnership').mockResolvedValue(recipe({ owner: 2, editors: [1] }))
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }))
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Zum Besitzer machen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Zum Besitzer machen' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(transfer).toHaveBeenCalledWith(5, 2)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Teilen' })))
    expect(getRecipe).toHaveBeenCalledTimes(1)
  })

  it('keeps Teilen visible but inert offline, with the reason', async () => {
    offline.value = true
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    renderDetail()
    const share = await screen.findByRole('button', { name: 'Teilen' })
    expect(share.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(share.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Teilen geht nur online.',
    )
    fireEvent.click(share)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is an icon button on the phone', async () => {
    setViewport(390)
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    renderDetail()
    const share = await screen.findByRole('button', { name: 'Teilen' })
    expect(share.className).toContain('phone:size-10')
    expect(share.querySelector('.phone\\:hidden')?.textContent).toBe('Teilen')
  })
})

describe('RecipeDetail Link zum Rezept (#513)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['editor', recipe({ owner: 2, editors: [1] })],
    ['viewer', recipe({ owner: 2, viewers: [1] })],
  ])('copies the web link for the %s on the desktop, from the Teilen dialog', async (_role, r) => {
    vi.stubEnv('VITE_APP_URL', 'https://foodly.kolja-kempe.com')
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Link zum Rezept' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://foodly.kolja-kempe.com/recipes/5'))
  })

  it.each([
    ['desktop', 1200],
    ['phone', 390],
  ])(
    'has no Link zum Rezept in the head for the owner on the %s (#653); it stays in the Teilen dialog',
    async (_layout, width) => {
      setViewport(width)
      vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
      renderDetail()
      const share = await screen.findByRole('button', { name: 'Teilen' })
      expect(screen.queryByRole('button', { name: 'Link zum Rezept' })).toBeNull()
      fireEvent.click(share)
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByRole('button', { name: 'Link zum Rezept' })).toBeTruthy()
    },
  )

  it('has no Link zum Rezept in a native build without VITE_APP_URL', async () => {
    vi.stubEnv('VITE_APP_URL', '')
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    renderDetail()
    await screen.findByRole('button', { name: 'Teilen' })
    expect(screen.queryByRole('button', { name: 'Link zum Rezept' })).toBeNull()
  })
})
