// "Entwurf verwerfen?" (#400): leaving a new recipe that isn't created yet asks first, through a real router.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useNavigate, type InitialEntry } from 'react-router'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditorRoute } from '../App'
import { NewRecipeMenu } from '../components/NewRecipeMenu'
import { TriggerButton } from '../components/TriggerButton'
import { setViewport } from '../test/viewport'
import { foodly } from '../api'
import type { ImageRef, Recipe } from '../api/protocol'
import { guardLeave } from '../editor/leaveGuard'
import { importedState } from '../editor/imported'
import { routerPath } from '../editor/useLeaveGuard'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { typeText, fieldText } from '../test/tagField'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({
    list: [
      { id: 7, user: 1, name: 'Suppen', recipes: [], order: null, color: '#16a34a', colorLight: null, colorDark: null },
    ],
    status: 'ready',
    error: null,
    retry: () => {},
  }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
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

// A way out that passes no app code, like the browser's own back button.
let browserNavigate: ReturnType<typeof useNavigate>
function BrowserNavigation() {
  browserNavigate = useNavigate()
  return null
}

async function renderAt(entries: InitialEntry[]) {
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={entries} initialIndex={entries.length - 1}>
        <Link to="/elsewhere">elsewhere</Link>
        <Link to="/recipes/new">new recipe</Link>
        <NewRecipeMenu trigger={<TriggerButton>Neues Rezept</TriggerButton>} />
        <a href="/elsewhere" target="_blank" onClick={(e) => e.preventDefault()}>
          new tab
        </a>
        <BackArrow />
        <BrowserNavigation />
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

const PASTA = {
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
} as Recipe

const title = () => fieldText(screen.getByLabelText('Titel'))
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
    typeText(screen.getByLabelText('Titel'), 'Eigenes')

    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(dialog()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    expect(await screen.findByText('List')).toBeTruthy()
  })

  it('a picked category alone counts as a draft; Verwerfen leaves without any category request (#637)', async () => {
    const list = vi.spyOn(foodly, 'listCategories')
    const assign = vi.spyOn(foodly, 'setCategoryRecipes')
    await renderAt(['/recipes', '/recipes/new'])

    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suppen' }))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(dialog()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))

    expect(await screen.findByText('List')).toBeTruthy()
    expect(list).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('a category picked and taken off again is no draft', async () => {
    await renderAt(['/recipes', '/recipes/new'])

    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suppen' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suppen' }))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(screen.getByLabelText('Zurück'))

    expect(await screen.findByText('List')).toBeTruthy()
    expect(dialog()).toBeNull()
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
    typeText(screen.getByLabelText('Titel'), 'Pasta neu')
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
    typeText(screen.getByLabelText('Titel'), 'Eigenes')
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

  // #644: the menu's entries are no links; they ask the guard themselves.
  it('the „Neues Rezept“ menu on a draft at risk asks first, and leaves on „Verwerfen“', async () => {
    setViewport(1200)
    await renderAt(['/recipes', imported])
    fireEvent.keyDown(screen.getByRole('button', { name: 'Neues Rezept' }), { key: 'Enter' })
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Leer anlegen' }))
    expect(dialog()).toBeTruthy()
    expect(title()).toBe('Linsensuppe')
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    await waitFor(() => expect(title()).toBe(''))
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

// #453: a photo still uploading was dropped when the editor was left (sidebar, back arrow, browser back).
describe('RecipeEditor · Fotos laden noch hoch', () => {
  function hangUpload() {
    let done!: (image: ImageRef) => void
    vi.spyOn(foodly, 'uploadImage').mockReturnValue(
      new Promise((r) => {
        done = r
      }),
    )
    return (id: number) => act(async () => done({ id } as unknown as ImageRef))
  }
  const pickPhoto = () =>
    fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), {
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    })

  it('holds in-app ways out with a toast while a new recipe uploads its first photo', async () => {
    const info = vi.spyOn(toast, 'info')
    const finish = hangUpload()
    await renderAt(['/recipes', '/recipes/new'])
    pickPhoto()
    await waitFor(() => expect(foodly.uploadImage).toHaveBeenCalled())

    fireEvent.click(screen.getByText('elsewhere'))
    expect(info).toHaveBeenCalledWith('Fotos werden noch hochgeladen – bitte warten.', { id: 'photos-uploading' })
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(info).toHaveBeenCalledTimes(2)
    // The Android back button asks the same guard.
    const go = vi.fn()
    expect(guardLeave(go)).toBe(true)
    expect(go).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledTimes(3)
    expect(screen.queryByText('Elsewhere')).toBeNull()
    expect(screen.queryByText('List')).toBeNull()
    expect(dialog()).toBeNull()

    await finish(7)
    // The photo is in the draft now, so it's a draft at risk: the usual question.
    fireEvent.click(screen.getByText('elsewhere'))
    expect(dialog()).toBeTruthy()
  })

  it('holds an existing recipe until the upload is done, then lets the link through', async () => {
    const info = vi.spyOn(toast, 'info')
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(PASTA)
    vi.spyOn(foodly, 'updateRecipe').mockResolvedValue({} as Recipe)
    const finish = hangUpload()
    await renderAt(['/recipes/5/edit'])
    await waitFor(() => expect(title()).toBe('Pasta'))
    pickPhoto()
    await waitFor(() => expect(foodly.uploadImage).toHaveBeenCalled())

    fireEvent.click(screen.getByText('elsewhere'))
    expect(info).toHaveBeenCalledWith('Fotos werden noch hochgeladen – bitte warten.', { id: 'photos-uploading' })
    expect(screen.queryByText('Elsewhere')).toBeNull()

    await finish(7)
    fireEvent.click(screen.getByText('elsewhere'))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
  })

  it('says the photos are lost when the browser leaves mid-upload', async () => {
    const info = vi.spyOn(toast, 'info')
    const error = vi.spyOn(toast, 'error')
    hangUpload()
    await renderAt(['/recipes', '/recipes/new'])
    pickPhoto()
    await waitFor(() => expect(foodly.uploadImage).toHaveBeenCalled())

    await act(async () => {
      void browserNavigate(-1)
    })
    expect(await screen.findByText('List')).toBeTruthy()
    expect(error).toHaveBeenCalledWith('Fotos nicht gespeichert – Upload lief noch.')
    expect(info).not.toHaveBeenCalled()
  })

  it('Verwerfen during an upload leaves without the photo toast', async () => {
    const error = vi.spyOn(toast, 'error')
    hangUpload()
    await renderAt(['/recipes', imported])
    pickPhoto()
    await waitFor(() => expect(foodly.uploadImage).toHaveBeenCalled())

    fireEvent.click(screen.getByText('elsewhere'))
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
    expect(await screen.findByText('Elsewhere')).toBeTruthy()
    expect(error).not.toHaveBeenCalled()
  })

  it('warns when the tab closes mid-upload', async () => {
    const finish = hangUpload()
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(PASTA)
    vi.spyOn(foodly, 'updateRecipe').mockResolvedValue({} as Recipe)
    await renderAt(['/recipes/5/edit'])
    await waitFor(() => expect(title()).toBe('Pasta'))
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(close()).toBe(false)
    pickPhoto()
    await waitFor(() => expect(foodly.uploadImage).toHaveBeenCalled())
    expect(close()).toBe(true)
    await finish(7)
    await waitFor(() => expect(close()).toBe(false))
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
