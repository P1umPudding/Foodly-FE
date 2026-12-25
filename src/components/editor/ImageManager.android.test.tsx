// „Fotos hinzufügen“ on Android (#962): a menu with camera and gallery, in the app and in the browser.
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { addImage } from '../../editor/draft'
import type { ImageRef } from '../../api/protocol'
import { ref } from '../../test/images'
import { stubPhotos } from '../../test/photoCrop'
import { setViewport } from '../../test/viewport'
import { ImageManager } from './ImageManager'

const mocks = vi.hoisted(() => ({ getPhoto: vi.fn(), offline: false }))
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto: mocks.getPhoto },
  CameraResultType: { DataUrl: 'dataUrl' },
  CameraSource: { Prompt: 'PROMPT', Camera: 'CAMERA' },
}))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => mocks.offline }))

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36'
const onAndroid = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ANDROID)
const inApp = (name: string) => vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => name })

const onUploadingChange = vi.fn()

function Draft({ images = [], disabled = false }: { images?: ImageRef[]; disabled?: boolean }) {
  const [draft, setDraft] = useState<{ mainImage: ImageRef | null; images: ImageRef[] }>({
    mainImage: images[0] ?? null,
    images: images.slice(1),
  })
  return (
    <TooltipProvider>
      <ImageManager
        {...draft}
        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
        onAdd={(image) => setDraft((d) => addImage(d, image))}
        onUploadingChange={onUploadingChange}
        disabled={disabled}
      />
    </TooltipProvider>
  )
}

const add = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Fotos hinzufügen' })
const gallery = () => document.querySelector<HTMLInputElement>('input[multiple]')!
const camera = () => document.querySelector<HTMLInputElement>('input[capture]')
const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' })
const choose = async (entry: string) => {
  fireEvent.click(add())
  fireEvent.click(await screen.findByRole('menuitem', { name: entry }))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
}

beforeEach(() => {
  setViewport(390)
  mocks.offline = false
  mocks.getPhoto.mockReset()
  onUploadingChange.mockReset()
})
afterEach(() => {
  setViewport(1024)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('in the app', () => {
  beforeEach(() => inApp('android'))

  it('„Foto aufnehmen“ goes straight to the camera, then to the cut, and only then up', async () => {
    stubPhotos({ width: 1000, height: 500 })
    mocks.getPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAEC' })
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValue(ref(7))
    render(<Draft />)
    fireEvent.click(add())
    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Foto aufnehmen', 'Aus Galerie wählen'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Foto aufnehmen' }))

    await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
    expect(mocks.getPhoto).toHaveBeenCalledTimes(1)
    expect(mocks.getPhoto).toHaveBeenCalledWith(expect.objectContaining({ source: 'CAMERA' }))
    expect(upload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Original verwenden' }))
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    expect(upload.mock.calls[0][0].size).toBe(3)
    expect(await screen.findByRole('button', { name: 'Titelbild' })).toBeTruthy()
  })

  it('leaving waits for the camera; a cancelled one changes nothing and gives the focus back', async () => {
    let cancel!: () => void
    mocks.getPhoto.mockReturnValue(
      new Promise((_, reject) => (cancel = () => reject(new Error('User cancelled photos app')))),
    )
    const error = vi.spyOn(toast, 'error')
    const upload = vi.spyOn(foodly, 'uploadImage')
    render(<Draft images={[ref(1)]} />)
    await choose('Foto aufnehmen')
    await waitFor(() => expect(mocks.getPhoto).toHaveBeenCalled())
    expect(onUploadingChange).toHaveBeenLastCalledWith(true)
    expect(add().disabled).toBe(true)
    expect(screen.getByText('Warten auf die Kamera …')).toBeTruthy()
    await act(async () => cancel())

    await waitFor(() => expect(document.activeElement).toBe(add()))
    expect(onUploadingChange).toHaveBeenLastCalledWith(false)
    expect(error).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  })

  it.each([
    ['User denied access to camera', 'Kein Zugriff auf die Kamera. Du kannst ein Foto aus der Galerie wählen.'],
    ['Unable to process image', 'Foto konnte nicht aufgenommen werden: Unable to process image'],
  ])('„%s“ is reported, and the gallery still works', async (message, hint) => {
    mocks.getPhoto.mockRejectedValue(new Error(message))
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    render(<Draft />)
    await choose('Foto aufnehmen')
    await waitFor(() => expect(error).toHaveBeenCalledWith(hint))
    expect(error).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(document.activeElement).toBe(add()))

    const click = vi.spyOn(gallery(), 'click')
    await choose('Aus Galerie wählen')
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
  })
})

describe('in the browser', () => {
  beforeEach(() => void onAndroid())

  it.each([390, 1024])('each entry opens its own input (%i px)', async (width) => {
    setViewport(width)
    render(<Draft />)
    expect([camera()!.getAttribute('capture'), camera()!.accept, camera()!.multiple]).toEqual([
      'environment',
      'image/*',
      false,
    ])
    const openCamera = vi.spyOn(camera()!, 'click')
    const openGallery = vi.spyOn(gallery(), 'click')
    const pick = async (entry: string) => {
      fireEvent.keyDown(add(), { key: 'Enter' })
      if (width < 1024) fireEvent.click(add())
      fireEvent.click(await screen.findByRole('menuitem', { name: entry }))
      await waitFor(() => expect(document.activeElement).toBe(add()))
    }
    await pick('Foto aufnehmen')
    expect([openCamera.mock.calls.length, openGallery.mock.calls.length]).toEqual([1, 0])
    await pick('Aus Galerie wählen')
    expect([openCamera.mock.calls.length, openGallery.mock.calls.length]).toEqual([1, 1])
    expect(mocks.getPhoto).not.toHaveBeenCalled()
  })

  it('a photo from the camera is cut; cancelled there, the focus returns to the tile', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const upload = vi.spyOn(foodly, 'uploadImage')
    render(<Draft />)
    fireEvent.change(camera()!, { target: { files: [file('a.jpg')] } })
    await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(add()))
    expect(upload).not.toHaveBeenCalled()
  })

  it('several photos from the gallery go up in the order picked', async () => {
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValueOnce(ref(7)).mockResolvedValueOnce(ref(8))
    render(<Draft />)
    fireEvent.change(gallery(), { target: { files: [file('b.jpg'), file('a.jpg')] } })
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
    expect(upload.mock.calls.map(([f]) => (f as File).name)).toEqual(['b.jpg', 'a.jpg'])
  })

  it('offline, while saving and during an upload the menu stays shut', async () => {
    mocks.offline = true
    const { unmount } = render(<Draft />)
    expect(add().disabled).toBe(true)
    const hint = document.getElementById(add().getAttribute('aria-describedby')!)
    expect(hint?.textContent).toBe('Fotos hinzufügen ist offline nicht möglich.')
    fireEvent.click(add())
    expect(screen.queryByRole('menu')).toBeNull()
    unmount()

    mocks.offline = false
    const saving = render(<Draft disabled />)
    expect(add().disabled).toBe(true)
    saving.unmount()

    let done!: (image: ImageRef) => void
    vi.spyOn(foodly, 'uploadImage').mockReturnValue(new Promise((resolve) => (done = resolve)))
    render(<Draft />)
    fireEvent.change(gallery(), { target: { files: [file('a.jpg')] } })
    await waitFor(() => expect(add().disabled).toBe(true))
    await act(async () => done(ref(7)))
    await waitFor(() => expect(add().disabled).toBe(false))
  })

  it('locked while the menu is open: the entries do nothing', async () => {
    const { rerender } = render(<Draft />)
    const click = vi.spyOn(camera()!, 'click')
    fireEvent.click(add())
    const entry = await screen.findByRole('menuitem', { name: 'Foto aufnehmen' })
    rerender(<Draft disabled />)
    fireEvent.click(entry)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(click).not.toHaveBeenCalled()
  })

  it('locked while the menu is open: „Aus Galerie wählen“ keeps the focus in the image block', async () => {
    const { rerender, container } = render(<Draft />)
    const click = vi.spyOn(gallery(), 'click')
    fireEvent.click(add())
    const entry = await screen.findByRole('menuitem', { name: 'Aus Galerie wählen' })
    rerender(<Draft disabled />)
    fireEvent.click(entry)
    await waitFor(() => expect(document.activeElement).toBe(container.querySelector('[tabindex="-1"]')))
    expect(click).not.toHaveBeenCalled()
  })

  // E.g. the photo of an imported recipe.
  it.each([false, true])('the first image arriving keeps focus and menu (open: %s)', async (open) => {
    const image = ref(5)
    const props = { onChange: vi.fn(), onAdd: vi.fn(), images: [] }
    const ui = (mainImage: ImageRef | null) => (
      <TooltipProvider>
        <ImageManager {...props} mainImage={mainImage} />
      </TooltipProvider>
    )
    const { rerender } = render(ui(null))
    act(() => add().focus())
    if (open) {
      fireEvent.click(add())
      await screen.findByRole('menu')
    }
    rerender(ui(image))
    if (open) {
      const click = vi.spyOn(camera()!, 'click')
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Foto aufnehmen' }))
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    }
    await waitFor(() => expect(document.activeElement).toBe(add()))
  })
})

it.each(['ios', 'desktop'])('%s: no menu, the tile is the label of the file input', (where) => {
  if (where === 'ios') inApp('ios')
  render(<Draft />)
  expect(screen.queryByRole('button', { name: 'Fotos hinzufügen' })).toBeNull()
  expect(camera()).toBeNull()
  expect(screen.getByLabelText('Fotos hinzufügen')).toBe(gallery())
  expect(screen.getByText('Fotos hinzufügen').closest('label')?.htmlFor).toBe(gallery().id)
})
