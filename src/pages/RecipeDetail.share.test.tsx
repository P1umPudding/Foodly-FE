import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import { setViewport } from '../test/viewport'
import type { Recipe } from '../api/protocol'

vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '5' }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

const me = vi.hoisted(() => ({ id: 1 }))
const USERS = [
  { id: 1, name: 'Kolja', profilePicture: null },
  { id: 2, name: 'Mara', profilePicture: null },
]
vi.mock('../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => vi.fn(),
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
  me.id = 1
  offline.value = false
})
afterEach(() => vi.restoreAllMocks())

describe('RecipeDetail Teilen (#480)', () => {
  // AC 1
  it.each([
    ['editor', recipe({ owner: 2, editors: [1] })],
    ['viewer', recipe({ owner: 2, viewers: [1] })],
  ])('shows no Teilen button to an %s', async (_role, r) => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
    renderDetail()
    await screen.findByRole('heading', { level: 1, name: 'Suppe' })
    expect(screen.queryByRole('button', { name: 'Teilen' })).toBeNull()
  })

  it('puts Teilen first in the head for the owner and shows the new state after saving', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    vi.spyOn(foodly, 'searchUsers').mockResolvedValue([USERS[1]])
    vi.spyOn(foodly, 'setEditors').mockResolvedValue({ editors: [2], viewers: [] })
    vi.spyOn(foodly, 'setViewers').mockResolvedValue({ editors: [2], viewers: [] })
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

  it('takes the recipe the handover returns: Teilen goes, the focus lands on the title (#553)', async () => {
    const getRecipe = vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ editors: [2] }))
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    const transfer = vi.spyOn(foodly, 'transferOwnership').mockResolvedValue(recipe({ owner: 2, editors: [1] }))
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }))
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Zum Besitzer machen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Zum Besitzer machen' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Teilen' })).toBeNull())
    expect(transfer).toHaveBeenCalledWith(5, 2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Suppe' })))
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

describe('RecipeDetail Link teilen (#513)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['editor', recipe({ owner: 2, editors: [1] })],
    ['viewer', recipe({ owner: 2, viewers: [1] })],
  ])('copies the web link for the %s on the desktop', async (_role, r) => {
    vi.stubEnv('VITE_APP_URL', 'https://foodly.kolja-kempe.com')
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
    renderDetail()
    const link = await screen.findByRole('button', { name: 'Link teilen' })
    const copy = screen.getByRole('button', { name: 'Kopie erstellen' })
    expect(link.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Teilen' })).toBeNull()
    fireEvent.click(link)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://foodly.kolja-kempe.com/recipes/5'))
  })

  it.each([
    ['desktop', 1200],
    ['phone', 390],
  ])(
    'has no Link teilen in the head for the owner on the %s (#653); it stays in the Teilen dialog',
    async (_layout, width) => {
      setViewport(width)
      vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
      renderDetail()
      const share = await screen.findByRole('button', { name: 'Teilen' })
      expect(screen.queryByRole('button', { name: 'Link teilen' })).toBeNull()
      fireEvent.click(share)
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByRole('button', { name: 'Link teilen' })).toBeTruthy()
    },
  )

  it('has no Link teilen in a native build without VITE_APP_URL', async () => {
    vi.stubEnv('VITE_APP_URL', '')
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    renderDetail()
    await screen.findByRole('button', { name: 'Teilen' })
    expect(screen.queryByRole('button', { name: 'Link teilen' })).toBeNull()
  })

  it('is an icon button on the phone', async () => {
    setViewport(390)
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ owner: 2, viewers: [1] }))
    renderDetail()
    const link = await screen.findByRole('button', { name: 'Link teilen' })
    expect(link.className).toContain('phone:size-10')
    expect(link.querySelector('.phone\\:hidden')?.textContent).toBe('Link teilen')
  })
})
