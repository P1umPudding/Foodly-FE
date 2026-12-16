// QR code in the URL import (#405), web: the live camera, the picture as the way out, and the camera released on every
// way out of the scanner.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportRecipeDialog } from './ImportRecipeDialog'
import { foodly } from '../../api'
import * as qr from '../../import/qr'
import { setViewport } from '../../test/viewport'

vi.mock('../../import/qr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../import/qr')>()
  // The real decoders by default (one test reads through a stubbed BarcodeDetector); the rest steer them.
  return { ...actual, decodeQr: vi.fn(actual.decodeQr), decodeQrFile: vi.fn(actual.decodeQrFile) }
})

vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
}))

const decodeQr = vi.mocked(qr.decodeQr)
const decodeQrFile = vi.mocked(qr.decodeQrFile)

interface FakeTrack {
  stop: ReturnType<typeof vi.fn>
}
function fakeStream() {
  const tracks: FakeTrack[] = [{ stop: vi.fn() }]
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks }
}
const stopped = (tracks: FakeTrack[]) => tracks.every((t) => t.stop.mock.calls.length > 0)

let getUserMedia: ReturnType<typeof vi.fn>
function setCamera(media: { getUserMedia: typeof getUserMedia } | undefined) {
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true })
}

const onClose = vi.fn()
const onImported = vi.fn()
const view = () =>
  render(
    <TooltipProvider>
      <ImportRecipeDialog open onClose={onClose} onImported={onImported} />
    </TooltipProvider>,
  )

// Like RecipeEditor: the dialog only exists while open, so closing it unmounts the scanner.
function Opened() {
  const [open, setOpen] = useState(true)
  return (
    <TooltipProvider>
      {open ? <ImportRecipeDialog open onClose={() => setOpen(false)} onImported={onImported} /> : <p>zu</p>}
    </TooltipProvider>
  )
}

const previewHidden = () => screen.queryByLabelText('Kameravorschau')?.closest('[hidden]') != null
const scanButton = () => screen.queryByRole('button', { name: 'QR-Code scannen' })
const startScan = () => fireEvent.click(scanButton()!)
// jsdom plays no video: the preview reports its metadata by hand.
async function cameraReady() {
  const video = await screen.findByLabelText('Kameravorschau')
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled())
  await act(async () => {
    await Promise.resolve()
  })
  fireEvent(video, new Event('loadedmetadata'))
}
const status = () => screen.getAllByRole('status').map((s) => s.textContent ?? '')

beforeEach(() => {
  setViewport(1200)
  qr.resetQrForTests()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  getUserMedia = vi.fn()
  setCamera({ getUserMedia })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  decodeQr.mockReset()
  decodeQrFile.mockReset()
  onClose.mockReset()
  onImported.mockReset()
  setCamera(undefined)
})

describe('ImportRecipeDialog · QR-Code', () => {
  it('offers the scan next to the address, not when pasting the source', () => {
    view()
    expect(scanButton()).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Quelltext einfügen' }))
    expect(scanButton()).toBeNull()
  })

  it('a code with a link fills the address and imports it, read by the browser detector', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    const detect = vi.fn().mockResolvedValue([{ rawValue: ' https://www.example.org/linsen ' }])
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = () => Promise.resolve(['qr_code'])
        detect = detect
      },
    )
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    startScan()
    await cameraReady()

    await waitFor(() =>
      expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/linsen', expect.any(AbortSignal)),
    )
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment' }, audio: false })
    expect(detect).toHaveBeenCalledWith(expect.any(HTMLVideoElement))
    expect((screen.getByLabelText('Webadresse des Rezepts') as HTMLInputElement).value).toBe(
      'https://www.example.org/linsen',
    )
    expect(stopped(tracks)).toBe(true)
    expect(screen.queryByLabelText('Kameravorschau')).toBeNull()
  })

  it('keeps looking until a code shows up', async () => {
    const { stream } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValueOnce([]).mockResolvedValue(['https://example.org/r'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    startScan()
    await cameraReady()

    await waitFor(() => expect(fetchPage).toHaveBeenCalledWith('https://example.org/r', expect.any(AbortSignal)))
    expect(decodeQr).toHaveBeenCalledTimes(2)
    expect(decodeQr).toHaveBeenCalledWith(expect.any(HTMLVideoElement), { live: true })
  })

  it('a code without a link says so, imports nothing, and can scan again', async () => {
    const first = fakeStream()
    const second = fakeStream()
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream)
    decodeQr.mockResolvedValue(['WIFI:S:Küche;T:WPA;P:geheim;;'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    view()

    startScan()
    await cameraReady()

    expect(await screen.findByText('Der QR-Code enthält keinen Link.')).toBeTruthy()
    expect(fetchPage).not.toHaveBeenCalled()
    expect(stopped(first.tracks)).toBe(true)
    // Paused: no flickering hint while the code stays in view.
    expect(decodeQr).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Erneut scannen' }))
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2))
    expect(await screen.findByLabelText('Kameravorschau')).toBeTruthy()
  })

  it('without access to the camera, a picture with the code imports it', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    decodeQrFile.mockResolvedValue(['https://example.org/aus-dem-bild'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    startScan()
    expect(await screen.findByText(/Kein Zugriff auf die Kamera/)).toBeTruthy()
    expect(previewHidden()).toBe(true)

    const file = new File(['x'], 'qr.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Bild mit QR-Code wählen'), { target: { files: [file] } })

    await waitFor(() =>
      expect(fetchPage).toHaveBeenCalledWith('https://example.org/aus-dem-bild', expect.any(AbortSignal)),
    )
    expect(decodeQrFile).toHaveBeenCalledWith(file)
  })

  it('without a camera at all (no mediaDevices, e.g. plain http) the picture is the way', async () => {
    setCamera(undefined)
    decodeQrFile.mockResolvedValue([])
    view()

    startScan()
    expect(await screen.findByText(/Keine Kamera verfügbar/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Bild mit QR-Code wählen'), {
      target: { files: [new File(['x'], 'leer.png', { type: 'image/png' })] },
    })
    expect(await screen.findByText('Kein QR-Code gefunden.')).toBeTruthy()
  })

  it('Scan abbrechen releases the camera and returns to the address', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValue([])
    view()

    startScan()
    await cameraReady()
    fireEvent.click(screen.getByRole('button', { name: 'Scan abbrechen' }))

    await waitFor(() => expect(screen.getByLabelText('Webadresse des Rezepts')).toBeTruthy())
    expect(stopped(tracks)).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement?.id).toBe('import-url'))
  })

  it.each([
    ['Abbrechen', () => fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))],
    ['Escape', () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
  ])('closing the dialog with %s while scanning releases the camera', async (_way, close) => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValue([])
    render(<Opened />)

    startScan()
    await cameraReady()
    close()

    expect(await screen.findByText('zu')).toBeTruthy()
    expect(stopped(tracks)).toBe(true)
  })

  it('moves the focus to what the scanner says, also after Erneut scannen', async () => {
    const { stream } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValue(['kein Link'])
    view()

    startScan()
    const said = () => document.activeElement?.getAttribute('role')
    await waitFor(() => expect(said()).toBe('status'))
    await cameraReady()
    fireEvent.click(await screen.findByRole('button', { name: 'Erneut scannen' }))
    expect(said()).toBe('status')
  })

  it('a camera that opens only after Scan abbrechen is stopped at once', async () => {
    let grant!: (s: MediaStream) => void
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)))
    const { stream, tracks } = fakeStream()
    view()

    startScan()
    await waitFor(() => expect(getUserMedia).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Scan abbrechen' }))
    await act(async () => grant(stream))

    expect(stopped(tracks)).toBe(true)
  })

  it('a code read after Scan abbrechen imports nothing', async () => {
    const { stream } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    let read!: (texts: string[]) => void
    decodeQr.mockReturnValue(new Promise((resolve) => (read = resolve)))
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    view()

    startScan()
    await cameraReady()
    await waitFor(() => expect(decodeQr).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Scan abbrechen' }))
    await act(async () => read(['https://example.org/zu-spaet']))

    expect(fetchPage).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Webadresse des Rezepts') as HTMLInputElement).value).toBe('')
  })

  it('switching to the source ends the scan and releases the camera', async () => {
    const { stream, tracks } = fakeStream()
    getUserMedia.mockResolvedValue(stream)
    decodeQr.mockResolvedValue([])
    view()

    startScan()
    await cameraReady()
    expect(status().some((s) => s.includes('Halte den QR-Code'))).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Quelltext einfügen' }))

    expect(stopped(tracks)).toBe(true)
    expect(screen.queryByLabelText('Kameravorschau')).toBeNull()
  })
})
