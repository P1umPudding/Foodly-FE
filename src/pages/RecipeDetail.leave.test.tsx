// „Aus meiner Liste entfernen“ (#544): editors and viewers take a shared recipe off their list, the owner never sees it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { RecipeDetail } from './RecipeDetail'
import { ApiError, foodly } from '../api'
import { setViewport } from '../test/viewport'
import type { Recipe, UserCategory } from '../api/protocol'

vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

const navigate = vi.fn()
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '5' }),
  useNavigate: () => navigate,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

const catalog = vi.hoisted(() => ({ categories: [] as UserCategory[], status: 'ready' }))
const refreshCategories = vi.hoisted(() => vi.fn())
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: catalog.categories, status: catalog.status }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: (ids: number[]) => (ids.includes(2) ? [{ id: 2, name: 'Mara', profilePicture: null }] : []),
}))

// A small store, so a connection dropping while a dialog is open re-renders like the real hook.
const network = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  let offline = false
  return {
    get offline() {
      return offline
    },
    set offline(next: boolean) {
      offline = next
      listeners.forEach((l) => l())
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
})
vi.mock('../hooks/useOffline', async (original) => {
  const { useSyncExternalStore } = await import('react')
  return {
    ...(await original<typeof import('../hooks/useOffline')>()),
    useOffline: () => useSyncExternalStore(network.subscribe, () => network.offline),
  }
})

const toast = vi.hoisted(() => ({ success: vi.fn() }))
vi.mock('@postxl/ui-components', async (original) => ({
  ...(await original<typeof import('@postxl/ui-components')>()),
  toast,
}))

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 2,
    editors: [],
    viewers: [1],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Linsensuppe',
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

async function renderDetail(r: Recipe) {
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
  render(
    <TooltipProvider>
      <RecipeDetail />
    </TooltipProvider>,
  )
  await waitFor(() => screen.getByRole('heading', { name: r.name }))
}

const menuButton = () => screen.getByRole('button', { name: 'Weitere Aktionen' })
async function openMenu() {
  void openResponsiveMenu(menuButton())
  return within(await screen.findByRole('menu'))
}
async function openDialog() {
  fireEvent.click((await openMenu()).getByRole('menuitem', { name: 'Aus meiner Liste entfernen' }))
  return within(await screen.findByRole('alertdialog'))
}

beforeEach(() => {
  setViewport(1200)
  network.offline = false
  catalog.categories = []
  catalog.status = 'ready'
})
afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
  refreshCategories.mockClear()
  toast.success.mockClear()
})

describe('RecipeDetail „Aus meiner Liste entfernen“', () => {
  it.each([
    ['an editor', { editors: [1], viewers: [] }],
    ['a viewer', { viewers: [1] }],
  ])('is offered to %s behind ⋯', async (_, over) => {
    await renderDetail(recipe(over))
    expect((await openMenu()).getByRole('menuitem', { name: 'Aus meiner Liste entfernen' })).toBeTruthy()
  })

  it('is not offered to the owner', async () => {
    await renderDetail(recipe({ owner: 1, viewers: [] }))
    expect((await openMenu()).queryByRole('menuitem', { name: 'Aus meiner Liste entfernen' })).toBeNull()
  })

  it('sits behind ⋯ with the other entries on phones', async () => {
    setViewport(390)
    await renderDetail(recipe())
    void openResponsiveMenu(screen.getByRole('button', { name: 'Weitere Aktionen' }))
    const menu = within(await screen.findByRole('menu'))
    fireEvent.click(menu.getByRole('menuitem', { name: 'Aus meiner Liste entfernen' }))
    await screen.findByRole('alertdialog')
  })

  it('names the recipe and the owner in the confirmation; cancelling does nothing and returns focus', async () => {
    const leave = vi.spyOn(foodly, 'leaveRecipe').mockResolvedValue()
    await renderDetail(recipe())
    const dialog = await openDialog()
    expect(dialog.getByRole('heading').textContent).toBe('‚Linsensuppe‘ aus deiner Liste entfernen?')
    dialog.getByText('Du verlierst den Zugriff. Mara müsste es dir erneut freigeben. Eigene Kopien bleiben erhalten.')
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(menuButton()))
    expect(leave).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('confirming leaves, toasts and goes to the list', async () => {
    const leave = vi.spyOn(foodly, 'leaveRecipe').mockResolvedValue()
    await renderDetail(recipe())
    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes', { replace: true }))
    expect(leave).toHaveBeenCalledWith(5, { keepCopy: false })
    expect(toast.success).toHaveBeenCalledWith('Aus deiner Liste entfernt')
    expect(refreshCategories).toHaveBeenCalled()
  })

  it('keeps the dialog open with the error when leaving fails', async () => {
    vi.spyOn(foodly, 'leaveRecipe').mockRejectedValue(new Error('down'))
    await renderDetail(recipe())
    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await dialog.findByRole('alert')
    expect(navigate).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('disables the menu entry offline', async () => {
    network.offline = true
    setViewport(390)
    await renderDetail(recipe())
    void openResponsiveMenu(screen.getByRole('button', { name: 'Weitere Aktionen' }))
    const item = within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Aus meiner Liste entfernen' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')).toBeTruthy()
    fireEvent.click(item)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('holds the confirm of a dialog opened online once the connection drops', async () => {
    const leave = vi.spyOn(foodly, 'leaveRecipe').mockResolvedValue()
    await renderDetail(recipe())
    await openDialog()
    act(() => {
      network.offline = true
    })
    const confirm = screen.getByRole('button', { name: 'Entfernen' })
    expect(confirm.getAttribute('aria-disabled')).toBe('true')
    screen.getByText('Entfernen ist offline nicht möglich.')
    fireEvent.click(confirm)
    expect(leave).not.toHaveBeenCalled()
  })
})

describe('access through a group (#600)', () => {
  it('only through a group: nothing to leave, the export gets its own button', async () => {
    await renderDetail(recipe({ viewers: [], viewerGroups: [4], myRole: 'viewer' }))
    screen.getByRole('button', { name: 'Als Datei exportieren' })
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
  })

  it('directly and through a group of mine: says so, stays on the recipe and keeps its offline copy', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 4, name: 'WG', owner: 2, members: [1] }])
    const leave = vi.spyOn(foodly, 'leaveRecipe').mockResolvedValue()
    await renderDetail(recipe({ viewerGroups: [4, 9], myRole: 'viewer' }))
    const dialog = await openDialog()
    await dialog.findByText('Du siehst das Rezept weiter über die Gruppe WG, solange du in ihr bist.')
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Direkte Freigabe entfernt', {
        description: 'Du siehst das Rezept weiter über die Gruppe WG.',
      }),
    )
    expect(leave).toHaveBeenCalledWith(5, { keepCopy: true })
    expect(navigate).not.toHaveBeenCalled()
    expect(foodly.getRecipe).toHaveBeenCalledTimes(2)
  })
})

describe('access through a category (#880)', () => {
  const category = (id: number, name: string, over: Partial<UserCategory> = {}): UserCategory => ({
    id,
    user: 2,
    name,
    recipes: [5],
    order: id,
    color: '#16a34a',
    colorLight: null,
    colorDark: null,
    myRole: 'viewer',
    shared: true,
    myRecipes: [],
    ...over,
  })
  const own = { user: 1, myRole: 'owner' as const }
  const notDirect = { viewers: [], myRole: 'viewer' as const }

  it.each([
    [
      'one of someone else',
      [category(7, 'Familie')],
      'Du siehst das Rezept nur über die Kategorie „Familie“. Um es zu entfernen, musst du die Kategorie verlassen.',
      ['Zur Kategorie', '/categories/7'],
    ],
    [
      'an own one, put there by someone else',
      [category(7, 'Gäste', own)],
      'Du siehst das Rezept nur über deine Kategorie „Gäste“. Um es zu entfernen, nimm es aus der Kategorie.',
      ['Zur Kategorie', '/categories/7'],
    ],
    [
      'several',
      [category(7, 'Familie'), category(8, 'Laufen'), category(9, 'Selbst hinzugefügt', { myRecipes: [5] })],
      'Du siehst das Rezept über die Kategorie „Familie“ und die Kategorie „Laufen“. Es verschwindet erst aus deiner Liste, wenn du es über keinen dieser Wege mehr siehst.',
      ['Zu den Kategorien', '/categories'],
    ],
  ] as const)(
    'only through %s: explains and leads there, nothing to confirm',
    async (_, categories, text, [link, to]) => {
      catalog.categories = [...categories]
      await renderDetail(recipe(notDirect))
      const dialog = await openDialog()
      dialog.getByText(text)
      expect(dialog.getByRole('link', { name: link }).getAttribute('href')).toBe(to)
      expect(dialog.queryByRole('button', { name: 'Entfernen' })).toBeNull()
      fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    },
  )

  it('directly and through a category: says it stays, and so does the toast', async () => {
    catalog.categories = [category(7, 'Familie')]
    const leave = vi.spyOn(foodly, 'leaveRecipe').mockResolvedValue()
    await renderDetail(recipe({ myRole: 'viewer' }))
    const dialog = await openDialog()
    dialog.getByText('Du siehst das Rezept weiter über die Kategorie „Familie“, solange du in ihr bist.')
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Direkte Freigabe entfernt', {
        description: 'Du siehst das Rezept weiter über die Kategorie „Familie“.',
      }),
    )
    expect(leave).toHaveBeenCalledWith(5, { keepCopy: true })
    expect(navigate).not.toHaveBeenCalled()
    expect(refreshCategories).toHaveBeenCalled()
  })

  it('a category the user put it into themselves keeps nothing', async () => {
    catalog.categories = [category(7, 'Gäste', { ...own, myRecipes: [5] })]
    await renderDetail(recipe({ myRole: 'viewer' }))
    ;(await openDialog()).getByText(/^Du verlierst den Zugriff\./)
  })

  it('promises nothing while the categories are unknown', async () => {
    catalog.status = 'loading'
    await renderDetail(recipe())
    const dialog = await openDialog()
    dialog.getByText('Zugriff wird geprüft …')
    expect(dialog.getByRole('button', { name: 'Entfernen' }).getAttribute('aria-disabled')).toBe('true')
    cleanup()
    catalog.status = 'error'
    await renderDetail(recipe())
    ;(await openDialog()).getByText(/^Deine direkte Freigabe endet\..*ließ sich nicht prüfen\.$/)
  })

  it('explains it too when only the server knows', async () => {
    vi.spyOn(foodly, 'leaveRecipe').mockRejectedValue(new ApiError('via category', 409, 'ACCESS_VIA_CATEGORY'))
    await renderDetail(recipe())
    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Entfernen' }))
    await dialog.findByText('Du siehst das Rezept nur über eine Kategorie. Um es zu entfernen, musst du sie verlassen.')
    expect(dialog.getByRole('link', { name: 'Zu den Kategorien' }).getAttribute('href')).toBe('/categories')
    expect(dialog.queryByRole('alert')).toBeNull()
    expect(refreshCategories).toHaveBeenCalled()
  })
})
