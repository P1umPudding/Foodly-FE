// Uploads that are never saved are deleted (#555): on Verwerfen, after a save without them, and at Anlegen.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { RecipeEditorRoute } from '../App'
import { foodly } from '../api'
import type { ImageRef, Recipe } from '../api/protocol'
import { importedState } from '../editor/imported'
import { handOverPhoto } from '../editor/photoHandoff'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { typeText } from '../test/tagField'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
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

const ref = (id: number): ImageRef => ({ id, hash: `h${id}`, name: null })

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
  mainImage: ref(10),
  images: [],
  sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen.'] }],
} as Recipe

async function renderAt(path: string | { pathname: string; state: unknown }) {
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={[path]}>
        <Link to="/elsewhere">elsewhere</Link>
        <Routes>
          <Route path="/elsewhere" element={<p>Elsewhere</p>} />
          <Route path="/recipes/new" element={<RecipeEditorRoute />} />
          <Route path="/recipes/:id" element={<p>Detail</p>} />
          <Route path="/recipes/:id/edit" element={<RecipeEditorRoute />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
  await lazyPageLoaded()
}

function mocks(...uploads: number[]) {
  const upload = vi.spyOn(foodly, 'uploadImage')
  for (const id of uploads) upload.mockResolvedValueOnce(ref(id))
  return vi.spyOn(foodly, 'deleteImage').mockResolvedValue()
}

async function addPhotos(count: number, images: number) {
  const files = Array.from(
    { length: count },
    (_, i) => new File([new Uint8Array([i])], `${i}.png`, { type: 'image/png' }),
  )
  fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), { target: { files } })
  const name = images === 1 ? 'Titelbild' : `Bild ${images}`
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeTruthy())
  await waitFor(() => expect(screen.queryByText('Lädt hoch …')).toBeNull())
}

async function remove(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))
}

it('new recipe: Verwerfen deletes both uploads', async () => {
  const del = mocks(1, 2)
  await renderAt('/recipes/new')
  await addPhotos(2, 2)
  expect(del).not.toHaveBeenCalled()

  fireEvent.click(screen.getByText('elsewhere'))
  fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }))
  expect(await screen.findByText('Elsewhere')).toBeTruthy()
  await waitFor(() => expect(del.mock.calls.map(([hash]) => hash).sort()).toEqual(['h1', 'h2']))
})

it('new recipe: Anlegen keeps the uploads it sends and deletes the one removed before', async () => {
  const del = mocks(1, 2)
  const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
  await renderAt('/recipes/new')
  typeText(screen.getByLabelText('Titel'), 'Neu')
  await addPhotos(2, 2)
  await remove('Bild 2')

  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  expect(await screen.findByText('Detail')).toBeTruthy()
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: 1, images: [] }))
  await waitFor(() => expect(del.mock.calls).toEqual([['h2']]))
})

it('existing recipe: an upload removed again goes after the save without it; saved images never', async () => {
  const del = mocks(77)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(PASTA)
  const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(PASTA)
  await renderAt('/recipes/5/edit')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy())

  await addPhotos(1, 2)
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
  expect(update).toHaveBeenLastCalledWith(
    5,
    expect.objectContaining({ mainImage: 10, images: [77] }),
    expect.anything(),
  )
  expect(del).not.toHaveBeenCalled()

  await remove('Bild 2')
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2), { timeout: 3000 })
  expect(update).toHaveBeenLastCalledWith(5, expect.objectContaining({ mainImage: 10, images: [] }), expect.anything())
  await waitFor(() => expect(del.mock.calls).toEqual([['h77']]))

  // Removing the saved Titelbild and leaving saves without it, but it is no upload of this session.
  await remove('Titelbild')
  fireEvent.click(screen.getByText('elsewhere'))
  expect(await screen.findByText('Elsewhere')).toBeTruthy()
  await waitFor(() => expect(update).toHaveBeenCalledTimes(3))
  await new Promise((r) => setTimeout(r, 0))
  expect(del.mock.calls).toEqual([['h77']])
})

it('existing recipe: leaving keeps an upload the unmount flush saves', async () => {
  const del = mocks(77)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(PASTA)
  const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(PASTA)
  await renderAt('/recipes/5/edit')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy())
  await addPhotos(1, 2)

  fireEvent.click(screen.getByText('elsewhere'))
  expect(await screen.findByText('Elsewhere')).toBeTruthy()
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update).toHaveBeenLastCalledWith(5, expect.objectContaining({ images: [77] }), expect.anything())
  await new Promise((r) => setTimeout(r, 0))
  expect(del).not.toHaveBeenCalled()
})

it('existing recipe: an upload whose save failed goes when the editor is left', async () => {
  const del = mocks(77)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(PASTA)
  vi.spyOn(foodly, 'updateRecipe').mockRejectedValue(new Error('500'))
  await renderAt('/recipes/5/edit')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy())
  await addPhotos(1, 2)

  fireEvent.click(screen.getByText('elsewhere'))
  expect(await screen.findByText('Elsewhere')).toBeTruthy()
  await waitFor(() => expect(del.mock.calls).toEqual([['h77']]))
})

it('leaving while Anlegen still uploads the photo deletes nothing the create sends', async () => {
  const del = mocks(1)
  let photoUploaded!: (image: ImageRef) => void
  vi.mocked(foodly.uploadImage).mockReturnValueOnce(new Promise((resolve) => (photoUploaded = resolve)))
  const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
  const photoId = handOverPhoto(new Blob(['jpeg'], { type: 'image/jpeg' }))
  await renderAt({
    pathname: '/recipes/new',
    state: importedState({ draft: { name: 'Linsensuppe' }, info: { kind: 'photo' }, photoId }),
  })
  await addPhotos(1, 1)

  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  fireEvent.click(screen.getByText('elsewhere'))
  expect(await screen.findByText('Elsewhere')).toBeTruthy()
  photoUploaded(ref(2))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: 1, images: [2] })))
  await new Promise((r) => setTimeout(r, 0))
  expect(del).not.toHaveBeenCalled()
})
