// QR code in the URL import, native (#405, #419): the live camera as on the web, and the photo prompt as the way out
// instead of the file picker.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportRecipeDialog } from './ImportRecipeDialog'
import { QrScanner } from './QrScanner'
import { foodly } from '../../api'
import * as qr from '../../import/qr'
import { setViewport } from '../../test/viewport'

const takeQrPhoto = vi.fn<() => Promise<Blob | null>>()
const decodeQr = vi.fn<typeof qr.decodeQr>()
const decodeQrFile = vi.fn<(file: Blob) => Promise<string[]>>()

vi.mock('../../native/platform', () => ({ isNative: () => true, platform: () => 'android' }))
vi.mock('../../native/camera', () => ({ takeQrPhoto: () => takeQrPhoto() }))
vi.mock('../../import/qr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../import/qr')>()),
  decodeQr: (...args: Parameters<typeof qr.decodeQr>) => decodeQr(...args),
  decodeQrFile: (file: Blob) => decodeQrFile(file),
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
}))

function fakeStream() {
  const tracks = [{ stop: vi.fn() }]
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks }
}
let getUserMedia: ReturnType<typeof vi.fn>
function setCamera(media: { getUserMedia: typeof getUserMedia } | undefined) {
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true })
}

const onClose = vi.fn()
const view = () =>
  render(
    <TooltipProvider>
      <ImportRecipeDialog open onClose={onClose} onImported={() => {}} />
    </TooltipProvider>,
  )
const scan = () => fireEvent.click(screen.getByRole('button', { name: 'QR-Code scannen' }))
const photoButton = () => screen.findByRole('button', { name: 'Foto aufnehmen oder wählen' })
const previewHidden = () => screen.queryByLabelText('Kameravorschau')?.closest('[hidden]') != null
const address = () => screen.getByLabelText('Webadresse des Rezepts') as HTMLInputElement
// jsdom plays no video: the preview reports its metadata by hand.
async function cameraReady() {
  const video = await screen.findByLabelText('Kameravorschau')
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled())
  await act(async () => {
    await Promise.resolve()
  })
  fireEvent(video, new Event('loadedmetadata'))
}
const photo = new Blob(['x'], { type: 'image/jpeg' })
const denied = () => Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })

beforeEach(() => {
  setViewport(1200)
  qr.resetQrForTests()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  getUserMedia = vi.fn()
  setCamera({ getUserMedia })
  decodeQr.mockResolvedValue([])
})
afterEach(() => {
  vi.restoreAllMocks()
  takeQrPhoto.mockReset()
  decodeQr.mockReset()
  decodeQrFile.mockReset()
  onClose.mockReset()
  setCamera(undefined)
})

describe('ImportRecipeDialog · QR-Code, native', () => {
  it('#419 AC2: opens the live preview, not the photo prompt', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream)
    view()

    scan()
    await cameraReady()

    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment' }, audio: false })
    expect(previewHidden()).toBe(false)
    expect(takeQrPhoto).not.toHaveBeenCalled()
    // The photo prompt replaces the web's file picker.
    expect(await photoButton()).toBeTruthy()
    expect(screen.queryByText('Bild mit QR-Code wählen')).toBeNull()
  })

  it('#419 AC4: a link read live is imported as on the web', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValue(['https://www.example.org/linsen'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    scan()
    await cameraReady()

    await waitFor(() =>
      expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/linsen', expect.any(AbortSignal)),
    )
    // While scanning, the scanner replaces the form; under suite load the form can return after the fetch starts.
    await waitFor(() => expect(address().value).toBe('https://www.example.org/linsen'))
    expect(tracks[0].stop).toHaveBeenCalled()
    expect(takeQrPhoto).not.toHaveBeenCalled()
  })

  it('#419 AC3: without access, the hint offers the photo prompt, whose link is imported', async () => {
    getUserMedia.mockRejectedValue(denied())
    takeQrPhoto.mockResolvedValue(photo)
    decodeQrFile.mockResolvedValue(['https://www.example.org/linsen'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    scan()

    expect(
      await screen.findByText(
        'Kein Zugriff auf die Kamera. Du kannst ein Foto mit dem QR-Code aufnehmen oder wählen. Den Zugriff kannst du in den Einstellungen erlauben.',
      ),
    ).toBeTruthy()
    fireEvent.click(await photoButton())

    await waitFor(() =>
      expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/linsen', expect.any(AbortSignal)),
    )
    expect(decodeQrFile).toHaveBeenCalledWith(photo)
    expect(screen.queryByLabelText('Kameravorschau')).toBeNull()
  })

  it('#419 AC3: without a camera, the hint offers the photo prompt too', async () => {
    setCamera(undefined)
    takeQrPhoto.mockResolvedValue(null)
    view()

    scan()

    expect(
      await screen.findByText('Keine Kamera verfügbar. Du kannst ein Foto mit dem QR-Code aufnehmen oder wählen.'),
    ).toBeTruthy()
    fireEvent.click(await photoButton())
    await waitFor(() => expect(takeQrPhoto).toHaveBeenCalled())
  })

  it('the photo prompt from the live preview stops the camera first, then focuses the address', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    takeQrPhoto.mockResolvedValue(null)
    view()

    scan()
    await cameraReady()
    fireEvent.click(await photoButton())

    await waitFor(() => expect(takeQrPhoto).toHaveBeenCalled())
    expect(tracks[0].stop.mock.invocationCallOrder[0]).toBeLessThan(takeQrPhoto.mock.invocationCallOrder[0])
    await waitFor(() => expect(document.activeElement).toBe(address()))
    expect(decodeQrFile).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: 'QR-Code scannen' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('the scanner itself stops the camera before it hands over to the photo prompt', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    // Checked inside the call: the dialog's own unmount would stop the tracks later anyway.
    const stoppedAtCall: boolean[] = []
    const onPhoto = vi.fn(() => stoppedAtCall.push(tracks[0].stop.mock.calls.length > 0))
    render(<QrScanner onLink={() => {}} onCancel={() => {}} onPhoto={onPhoto} />)

    await cameraReady()
    fireEvent.click(await photoButton())

    expect(stoppedAtCall).toEqual([true])
  })

  it('a photo without a link says so under the address; „Anderes Foto“ asks again', async () => {
    getUserMedia.mockRejectedValue(denied())
    takeQrPhoto.mockResolvedValue(photo)
    decodeQrFile.mockResolvedValue(['WIFI:S:Küche;;'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    view()

    scan()
    fireEvent.click(await photoButton())

    expect(await screen.findByText('Der QR-Code enthält keinen Link.')).toBeTruthy()
    expect(fetchPage).not.toHaveBeenCalled()
    decodeQrFile.mockResolvedValue([])
    fireEvent.click(screen.getByRole('button', { name: 'Anderes Foto' }))
    expect(await screen.findByText('Kein QR-Code gefunden.')).toBeTruthy()
    expect(takeQrPhoto).toHaveBeenCalledTimes(2)
  })

  it('a camera failure in the photo prompt is a hint, not a crash', async () => {
    getUserMedia.mockRejectedValue(denied())
    takeQrPhoto.mockRejectedValue(new Error('Camera unavailable'))
    view()

    scan()
    fireEvent.click(await photoButton())

    expect(await screen.findByText('Die Kamera ließ sich nicht öffnen.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await waitFor(() => expect(takeQrPhoto).toHaveBeenCalledTimes(2))
  })

  it('a photo read after the dialog closed imports nothing', async () => {
    getUserMedia.mockRejectedValue(denied())
    takeQrPhoto.mockResolvedValue(photo)
    let read!: (texts: string[]) => void
    decodeQrFile.mockReturnValue(new Promise((resolve) => (read = resolve)))
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    const { unmount } = view()

    scan()
    fireEvent.click(await photoButton())
    await waitFor(() => expect(decodeQrFile).toHaveBeenCalled())
    unmount()
    await act(async () => read(['https://example.org/zu-spaet']))

    expect(fetchPage).not.toHaveBeenCalled()
  })
})
