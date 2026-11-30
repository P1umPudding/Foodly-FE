// "Entwurf verwerfen?" (#400): leaving a new recipe that isn't created yet asks first, through a real router.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useNavigate, type InitialEntry } from 'react-router'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@postxl/ui-components'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditorRoute } from '../App'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'
import { importedState } from '../editor/imported'
import { routerPath } from '../editor/useLeaveGuard'
import { lazyPageLoaded } from '../test/lazyRoutes'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))

vi.mock('../catalog/CatalogProvider', () => ({
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
}))

afterEach(() => {
  vi.restoreAllMocks()
})
afterAll(() => vi.unstubAllEnvs())

const imported = {
  pathname: '/recipes/new',
  state: importedState({ draft: { name: 'Linsensuppe' }, info: { kind: 'photo' } }),
}

// Like the shell's back arrow: a link with a tooltip that walks back through history.
function BackArrow() {
  const navigate = useNavigate()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to="/recipes"
          aria-label="Zurück"
          onClick={(e) => {
            if (e.defaultPrevented) return
            e.preventDefault()
            void navigate(-1)
          }}
        >
          ←
        </Link>
      </TooltipTrigger>
      <TooltipContent>Zurück</TooltipContent>
    </Tooltip>
  )
}

async function renderAt(entries: InitialEntry[]) {
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={entries} initialIndex={entries.length - 1}>
        <Link to="/elsewhere">elsewhere</Link>
        <Link to="/recipes/new">new recipe</Link>
        <a href="/elsewhere" target="_blank" onClick={(e) => e.preventDefault()}>
          new tab
        </a>
        <BackArrow />
        <Routes>
          <Route path="/elsewhere" element={<p>Elsewhere</p>} />
          <Route path="/recipes" element={<p>List</p>} />
          <Route path="/recipes/new" element={<RecipeEditorRoute />} />
          <Route path="/recipes/:id" element={<p>Detail</p>} />
          <Route path="/recipes/:id/edit" element={<RecipeEditorRoute />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
  await lazyPageLoaded()
}

const title = () => (screen.getByLabelText('Titel') as HTMLInputElement).value
const dialog = () => screen.queryByRole('alertdialog', { name: 'Entwurf verwerfen?' })

describe('RecipeEditor · Entwurf verwerfen?', () => {
  it('asks before leaving an imported draft: Weiter bearbeiten stays, Verwerfen goes', async () => {
    await renderAt(['/recipes', imported])
    expect(title()).toBe('Linsensuppe')

    fireEvent.click(screen.getByText('elsewhere'))
    expect(dialog()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }))
    await waitFor(() => expect(dialog()).toBeNull())
    expect(title()).toBe('Linsensuppe')
    expect(screen.queryByText('Elsewhere')).toBeNull()

    fireEvent.click(screen.getByText('elsewhere'))
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
    expect(dialog()).toBeNull()
  })

  it('asks for a typed draft too, and on the back arrow goes back once agreed', async () => {
    await renderAt(['/recipes', '/recipes/new'])
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Eigenes' } })

    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(dialog()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    expect(await screen.findByText('List')).toBeTruthy()
  })

  it('Back from an imported draft to the empty new recipe shows that empty one after Verwerfen', async () => {
    await renderAt(['/recipes/new', imported])
    fireEvent.click(screen.getByLabelText('Zurück'))
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    await waitFor(() => expect(title()).toBe(''))
    // A fresh editor: leaving it asks nothing.
    fireEvent.click(screen.getByText('elsewhere'))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
  })

  it('an empty new recipe nobody touched leaves without asking', async () => {
    await renderAt(['/recipes/new'])
    fireEvent.click(screen.getByText('elsewhere'))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
    expect(dialog()).toBeNull()
  })

  it('an existing recipe saves by itself and never asks', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue({
      id: 5,
      owner: 1,
      editors: [],
      viewers: [],
      createdAt: null,
      updatedAt: null,
      myAccessSince: null,
      rating: [],
      name: 'Pasta',
      tags: [],
      source: null,
      time: null,
      workMinutes: null,
      overallMinutes: null,
      sizeNumber: 2,
      sizeText: '{Portionen}',
      notes: [],
      mainImage: null,
      images: [],
      sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen.'] }],
    } as Recipe)
    vi.spyOn(foodly, 'updateRecipe').mockResolvedValue({} as Recipe)
    await renderAt(['/recipes/5/edit'])
    await waitFor(() => expect(title()).toBe('Pasta'))
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Pasta neu' } })
    fireEvent.click(screen.getByText('elsewhere'))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
  })

  it('Anlegen leaves for the detail page without asking', async () => {
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
    await renderAt(['/recipes', imported])
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
    expect(await screen.findByText('Detail')).toBeTruthy()
    expect(dialog()).toBeNull()
  })

  it('warns when the tab closes with a draft at risk, not without', async () => {
    await renderAt(['/recipes/new'])
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(close()).toBe(false)
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Eigenes' } })
    await act(async () => {})
    expect(close()).toBe(true)
  })

  it('a link to a new tab or with a modifier is let through', async () => {
    await renderAt(['/recipes', imported])
    fireEvent.click(screen.getByText('new tab'))
    expect(dialog()).toBeNull()
    const ctrlClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    // Prevented up front, so jsdom doesn't try to open the page; the guard still sees the click and must ignore it.
    ctrlClick.preventDefault()
    fireEvent(screen.getByText('elsewhere'), ctrlClick)
    expect(dialog()).toBeNull()
  })

  it('„Neues Rezept“ on a draft at risk asks too: it would start over', async () => {
    await renderAt(['/recipes', imported])
    fireEvent.click(screen.getByText('new recipe'))
    expect(dialog()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }))
    await waitFor(() => expect(dialog()).toBeNull())
    expect(title()).toBe('Linsensuppe')
  })
})

describe('routerPath', () => {
  it('drops the base path the app runs under', () => {
    expect(routerPath(new URL('https://x.test/foo/recipes?q=1#a'), '/foo/')).toEqual({
      pathname: '/recipes',
      search: '?q=1',
      hash: '#a',
    })
    expect(routerPath(new URL('https://x.test/foo'), '/foo/')).toEqual({ pathname: '/foo', search: '', hash: '' })
    expect(routerPath(new URL('https://x.test/recipes'), '/')).toEqual({ pathname: '/recipes', search: '', hash: '' })
  })
})
