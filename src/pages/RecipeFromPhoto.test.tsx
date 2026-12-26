import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { Draft } from '../editor/draft'
import type { ImportedDraft } from '../editor/imported'
import { handedPhoto, handOverPhoto } from '../editor/photoHandoff'
import { sharedPhotoState } from '../editor/sharedPhoto'
import { stubPhotos } from '../test/photoCrop'
import { RecipeFromPhoto } from './RecipeFromPhoto'

vi.mock('../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: { 7: { id: 7, name: 'Rote Linsen' } }, status: 'ready' }),
}))

let handedOver: Draft | undefined
let handedImport: ImportedDraft | undefined
function EditorProbe() {
  handedImport = (useLocation().state as { imported?: ImportedDraft } | null)?.imported
  handedOver = handedImport?.draft as Draft | undefined
  return <p>Editor</p>
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/recipes/new/photo']} useTransitions={false}>
      <Routes>
        <Route path="/recipes/new/photo" element={<RecipeFromPhoto />} />
        <Route path="/recipes/new" element={<EditorProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const choosePhoto = () =>
  fireEvent.change(screen.getByLabelText('Foto auswählen'), {
    target: { files: [new File(['x'], 'rezept.jpg', { type: 'image/jpeg' })] },
  })

beforeEach(() => {
  handedOver = undefined
  handedImport = undefined
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => vi.restoreAllMocks())

describe('RecipeFromPhoto', () => {
  it('„Foto als Rezeptbild verwenden“ is off by default, and then hands over no photo (#400)', async () => {
    vi.spyOn(foodly, 'recognizeRecipe').mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    renderPage()
    choosePhoto()
    const toggle = await screen.findByRole('switch', { name: 'Foto als Rezeptbild verwenden' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(toggle.className.split(/\s+/)).toEqual(expect.arrayContaining(['relative', 'touch:after:-inset-y-3']))

    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    expect(await screen.findByText('Editor')).toBeTruthy()
    expect(handedImport?.photoId).toBeUndefined()
  })

  it('switched on, the photo travels to the editor beside the router state (#400)', async () => {
    vi.spyOn(foodly, 'recognizeRecipe').mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    renderPage()
    choosePhoto()
    fireEvent.click(await screen.findByRole('switch', { name: 'Foto als Rezeptbild verwenden' }))
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    expect(await screen.findByText('Editor')).toBeTruthy()
    const id = handedImport?.photoId
    expect(typeof id).toBe('string')
    const photo = handedPhoto(id!)
    expect(photo).toBeInstanceOf(Blob)
    expect((photo as File).name).toBe('rezept.jpg')
  })

  it('AC1: a chosen photo leads to the review with the recognised data, then to an editor draft', async () => {
    let finish!: () => void
    vi.spyOn(foodly, 'recognizeRecipe').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({ name: 'Linsensuppe', ingredients: ['200 g rote Linsen', 'Salz'], steps: ['Kochen', 'Würzen'] })
        }),
    )
    renderPage()
    choosePhoto()
    expect(await screen.findByText('Text wird erkannt …')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Rezeptfoto' }).getAttribute('src')).toBe('blob:photo')
    finish()

    const name = (await screen.findByLabelText('Titel')) as HTMLInputElement
    expect(name.value).toBe('Linsensuppe')
    expect((screen.getByLabelText('Zutaten (eine pro Zeile)') as HTMLTextAreaElement).value).toBe(
      '200 g rote Linsen\nSalz',
    )
    // Everything stays editable.
    fireEvent.change(screen.getByLabelText('Schritte (einer pro Zeile)'), { target: { value: 'Kochen\nServieren' } })
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    expect(await screen.findByText('Editor')).toBeTruthy()
    expect(handedOver?.name).toBe('Linsensuppe')
    const [section] = handedOver!.sections
    expect(section.ingredients.map((i) => [i.ingredient, i.amount, i.unit, i.text])).toEqual([
      [7, '200', 'g', ''],
      [null, '', '', 'Salz'],
    ])
    expect(section.steps.map((s) => s.text)).toEqual(['Kochen', 'Servieren'])
  })

  it('AC2: the REST stub shows its hint and leaves the fields to fill in by hand', async () => {
    // Tests run in REST mode, so this is the real stub.
    renderPage()
    choosePhoto()
    const name = (await screen.findByLabelText('Titel')) as HTMLInputElement
    expect(screen.getByText('Texterkennung kommt mit dem Backend – bitte selbst ausfüllen')).toBeTruthy()
    expect(name.value).toBe('')
    fireEvent.change(name, { target: { value: 'Omas Kuchen' } })
    fireEvent.change(screen.getByLabelText('Zutaten (eine pro Zeile)'), { target: { value: '3 Eier' } })
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(handedOver?.name).toBe('Omas Kuchen'))
    expect(handedOver?.sections[0].ingredients[0]).toMatchObject({ amount: '3', text: 'Eier' })
  })

  it('a failed recognition offers a retry and the manual form', async () => {
    const recognize = vi.spyOn(foodly, 'recognizeRecipe').mockRejectedValueOnce(new Error('Server nicht erreichbar'))
    renderPage()
    choosePhoto()
    expect(await screen.findByText('Text konnte nicht erkannt werden')).toBeTruthy()
    expect(screen.getByText('Server nicht erreichbar')).toBeTruthy()
    recognize.mockResolvedValueOnce({ name: 'Suppe', ingredients: [], steps: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(((await screen.findByLabelText('Titel')) as HTMLInputElement).value).toBe('Suppe')
  })

  it('a photo chosen after typing keeps what was typed', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Foto selbst ausfüllen' }))
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Omas Kuchen' } })
    choosePhoto()
    await waitFor(() => expect(screen.getByLabelText('Titel')).toBeTruthy())
    await waitFor(() => expect(screen.queryByText('Text wird erkannt …')).toBeNull())
    expect((screen.getByLabelText('Titel') as HTMLInputElement).value).toBe('Omas Kuchen')
  })
})

describe('RecipeFromPhoto · native', () => {
  it('takes the photo with the camera and reports a camera failure without leaving the page', async () => {
    vi.resetModules()
    const takeRecipePhoto = vi.fn().mockRejectedValueOnce(new Error('Kein Zugriff'))
    vi.doMock('../native/platform', () => ({ isNative: () => true, isAndroid: () => true }))
    vi.doMock('../native/camera', () => ({ takeRecipePhoto }))
    const [{ RecipeFromPhoto: Page }, { toast }, api] = await Promise.all([
      import('./RecipeFromPhoto'),
      import('@postxl/ui-components'),
      import('../api'),
    ])
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    vi.spyOn(api.foodly, 'recognizeRecipe').mockResolvedValue({ name: 'Suppe', ingredients: [], steps: [] })
    render(
      <MemoryRouter useTransitions={false}>
        <Page />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Foto aufnehmen' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Kamera nicht verfügbar: Kein Zugriff'))
    expect(screen.getByRole('button', { name: 'Ohne Foto selbst ausfüllen' })).toBeTruthy()

    takeRecipePhoto.mockResolvedValueOnce(new Blob(['x'], { type: 'image/jpeg' }))
    fireEvent.click(screen.getByRole('button', { name: 'Foto aufnehmen' }))
    expect(((await screen.findByLabelText('Titel')) as HTMLInputElement).value).toBe('Suppe')

    // The camera's photo is cut too (#867).
    stubPhotos({ width: 1000, height: 500 })
    takeRecipePhoto.mockResolvedValueOnce(new Blob(['x'], { type: 'image/jpeg' }))
    fireEvent.click(screen.getByRole('button', { name: 'Foto aufnehmen' }))
    fireEvent.keyDown(await screen.findByRole('group', { name: /^Ecke oben links/ }), { key: 'ArrowRight' })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(api.foodly.recognizeRecipe).toHaveBeenCalledTimes(2))
    expect(await vi.mocked(api.foodly.recognizeRecipe).mock.calls[1][0].text()).toBe('cut')
    vi.unstubAllGlobals()
    vi.doUnmock('../native/platform')
    vi.doUnmock('../native/camera')
  })
})

describe('RecipeFromPhoto · browser on Android (#962)', () => {
  afterEach(() => vi.unstubAllGlobals())
  const camera = () => document.querySelector<HTMLInputElement>('input[capture]')

  it('„Foto aufnehmen“ opens the camera; the photo is cut, then recognised', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 10; K) Chrome/140.0.0.0')
    stubPhotos({ width: 1000, height: 500 })
    const recognize = vi
      .spyOn(foodly, 'recognizeRecipe')
      .mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    renderPage()
    const input = camera()!
    expect([input.getAttribute('capture'), input.accept, input.multiple]).toEqual(['environment', 'image/*', false])
    const click = vi.spyOn(input, 'click')
    const button = screen.getByRole('button', { name: 'Foto aufnehmen' })
    fireEvent.click(button)
    expect(click).toHaveBeenCalledTimes(1)
    const take = () =>
      fireEvent.change(input, { target: { files: [new File(['x'], 'kamera.jpg', { type: 'image/jpeg' })] } })

    take()
    await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(button))
    expect(recognize).not.toHaveBeenCalled()

    take()
    fireEvent.keyDown(await screen.findByRole('group', { name: /^Ecke oben links/ }), { key: 'ArrowRight' })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Übernehmen' }))
    await waitFor(() => expect(recognize).toHaveBeenCalledTimes(1))
    expect(await recognize.mock.calls[0][0].text()).toBe('cut')
  })

  it('elsewhere there is only the file picker', () => {
    renderPage()
    expect(camera()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Foto aufnehmen' })).toBeNull()
  })
})

describe('RecipeFromPhoto: cutting the photo first (#867)', () => {
  afterEach(() => vi.unstubAllGlobals())
  const cut = () => {
    fireEvent.keyDown(screen.getByRole('group', { name: /^Ecke oben links/ }), { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
  }

  it('the recognition gets the cut, and so does the recipe image', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const recognize = vi
      .spyOn(foodly, 'recognizeRecipe')
      .mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    renderPage()
    choosePhoto()
    expect(screen.getByText('Foto wird geöffnet …')).toBeTruthy()
    await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
    expect(recognize).not.toHaveBeenCalled()
    cut()

    fireEvent.click(await screen.findByRole('switch', { name: 'Foto als Rezeptbild verwenden' }))
    const recognized = recognize.mock.calls[0][0]
    expect(await recognized.text()).toBe('cut')
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    expect(await screen.findByText('Editor')).toBeTruthy()
    expect(handedPhoto(handedImport!.photoId!)).toBe(recognized)
  })

  it('„Abbrechen“ leaves the page as it was, with the focus back on the choice', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const recognize = vi.spyOn(foodly, 'recognizeRecipe')
    renderPage()
    choosePhoto()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Foto auswählen')))
    expect(recognize).not.toHaveBeenCalled()
    expect(screen.queryByRole('img', { name: 'Rezeptfoto' })).toBeNull()
  })

  it('a photo the browser can’t open is recognised as it is', async () => {
    stubPhotos(null)
    const recognize = vi
      .spyOn(foodly, 'recognizeRecipe')
      .mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    renderPage()
    choosePhoto()
    await waitFor(() => expect(recognize).toHaveBeenCalledTimes(1))
    expect((recognize.mock.calls[0][0] as File).name).toBe('rezept.jpg')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a photo shared from another app replaces one still being cut, and is not cut itself', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const recognize = vi
      .spyOn(foodly, 'recognizeRecipe')
      .mockResolvedValue({ name: 'Linsensuppe', ingredients: [], steps: [] })
    const shared = new Blob(['shared'], { type: 'image/jpeg' })
    let go!: ReturnType<typeof useNavigate>
    function Shell() {
      go = useNavigate()
      return <RecipeFromPhoto />
    }
    render(
      <MemoryRouter useTransitions={false}>
        <Shell />
      </MemoryRouter>,
    )
    choosePhoto()
    await screen.findByRole('dialog')
    act(() => void go('/', { state: sharedPhotoState(handOverPhoto(shared)) }))
    await waitFor(() => expect(recognize).toHaveBeenCalledTimes(1))
    expect(recognize.mock.calls[0][0]).toBe(shared)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
