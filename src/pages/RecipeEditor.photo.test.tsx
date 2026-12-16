// „Foto als Rezeptbild verwenden“ (#400): the photo handed over from „Rezept aus Foto“ is uploaded at Anlegen and
// becomes the recipe image; a failed upload still creates the recipe.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import type { ImageRef, Recipe } from '../api/protocol'
import { importedState, type ImportedDraft } from '../editor/imported'
import { handOverPhoto, handedPhoto } from '../editor/photoHandoff'
import { setViewport } from '../test/viewport'

const navigate = vi.fn()
let locationState: unknown = null

vi.mock('react-router', () => ({
  useParams: () => ({}),
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'default', pathname: '/recipes/new', search: '', hash: '', state: locationState }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useTag: () => undefined,
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useIngredient: () => undefined,
  useCurrentUserId: () => 1,
}))

const photo = new Blob(['jpeg'], { type: 'image/jpeg' })
const uploaded: ImageRef = { id: 'img-photo', width: 800, height: 600 } as unknown as ImageRef

function startFrom(imported: Partial<ImportedDraft>) {
  locationState = importedState({ draft: { name: 'Linsensuppe' }, info: { kind: 'photo' }, ...imported })
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )
}
const anlegen = () => fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
const HINT = 'Das Foto wird beim Anlegen als Rezeptbild hochgeladen.'

beforeEach(() => setViewport(1200))
afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
  locationState = null
})

describe('RecipeEditor · Foto als Rezeptbild', () => {
  it('uploads the photo at Anlegen and creates the recipe with it as the main image', async () => {
    const photoId = handOverPhoto(photo)
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValue(uploaded)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
    startFrom({ photoId })
    expect(screen.getByText(HINT)).toBeTruthy()
    expect(upload).not.toHaveBeenCalled()

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
    expect(upload).toHaveBeenCalledWith(photo)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: 'img-photo', images: [] }))
    // Used up: it doesn't wait in memory for nothing.
    expect(handedPhoto(photoId)).toBeNull()
  })

  it('still creates the recipe when the upload fails, and says so', async () => {
    const photoId = handOverPhoto(photo)
    vi.spyOn(foodly, 'uploadImage').mockRejectedValue(new Error('offline'))
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 43 } as Recipe)
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    startFrom({ photoId })

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/43', { replace: true }))
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: null }))
    expect(error).toHaveBeenCalledWith('Rezept angelegt, das Foto konnte nicht hochgeladen werden.')
  })

  it('a failed create tries again without uploading the photo twice', async () => {
    const photoId = handOverPhoto(photo)
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValue(uploaded)
    const create = vi
      .spyOn(foodly, 'createRecipe')
      .mockRejectedValueOnce(new Error('500'))
      .mockResolvedValueOnce({ id: 44 } as Recipe)
    vi.spyOn(toast, 'error').mockImplementation(() => 0)
    startFrom({ photoId })

    anlegen()
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Anlegen' }).getAttribute('aria-busy')).toBe('false'))
    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/44', { replace: true }))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ mainImage: 'img-photo' }))
  })

  it('joins the other images when the draft already has a main image', async () => {
    const photoId = handOverPhoto(photo)
    vi.spyOn(foodly, 'uploadImage').mockResolvedValue(uploaded)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 45 } as Recipe)
    const own = { id: 'img-own', width: 10, height: 10 } as unknown as ImageRef
    startFrom({ photoId, draft: { name: 'Linsensuppe', mainImage: own } })

    anlegen()

    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: 'img-own', images: ['img-photo'] }))
  })

  it('without the switch (no photo handed over) nothing is uploaded', async () => {
    const upload = vi.spyOn(foodly, 'uploadImage')
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 46 } as Recipe)
    startFrom({})
    expect(screen.queryByText(HINT)).toBeNull()

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/46', { replace: true }))
    expect(upload).not.toHaveBeenCalled()
  })

  it('after a reload the photo is gone: no hint, no upload', async () => {
    const upload = vi.spyOn(foodly, 'uploadImage')
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 47 } as Recipe)
    startFrom({ photoId: 'photo-from-before-the-reload' })
    expect(screen.queryByText(HINT)).toBeNull()

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(upload).not.toHaveBeenCalled()
  })
})
