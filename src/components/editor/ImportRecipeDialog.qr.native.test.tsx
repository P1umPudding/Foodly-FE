// QR code in the URL import (#405), native: the camera prompt takes a photo, whose code goes into the address.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportRecipeDialog } from './ImportRecipeDialog'
import { foodly } from '../../api'
import { setViewport } from '../../test/viewport'

const takeQrPhoto = vi.fn<() => Promise<Blob | null>>()
const decodeQrFile = vi.fn<(file: Blob) => Promise<string[]>>()

vi.mock('../../native/platform', () => ({ isNative: () => true, platform: () => 'android' }))
vi.mock('../../native/camera', () => ({ takeQrPhoto: () => takeQrPhoto() }))
vi.mock('../../import/qr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../import/qr')>()),
  decodeQrFile: (file: Blob) => decodeQrFile(file),
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
}))

const onClose = vi.fn()
const view = () =>
  render(
    <TooltipProvider>
      <ImportRecipeDialog open onClose={onClose} onImported={() => {}} />
    </TooltipProvider>,
  )
const scan = () => fireEvent.click(screen.getByRole('button', { name: 'QR-Code scannen' }))
const photo = new Blob(['x'], { type: 'image/jpeg' })

beforeEach(() => setViewport(1200))
afterEach(() => {
  vi.restoreAllMocks()
  takeQrPhoto.mockReset()
  decodeQrFile.mockReset()
  onClose.mockReset()
})

describe('ImportRecipeDialog · QR-Code, native', () => {
  it('opens the camera prompt right away and imports the link of the photo', async () => {
    takeQrPhoto.mockResolvedValue(photo)
    decodeQrFile.mockResolvedValue(['https://www.example.org/linsen'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise(() => {}))
    view()

    scan()

    await waitFor(() =>
      expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/linsen', expect.any(AbortSignal)),
    )
    expect(decodeQrFile).toHaveBeenCalledWith(photo)
    expect((screen.getByLabelText('Webadresse des Rezepts') as HTMLInputElement).value).toBe(
      'https://www.example.org/linsen',
    )
    expect(screen.queryByLabelText('Kameravorschau')).toBeNull()
  })

  it('a cancelled prompt changes nothing', async () => {
    takeQrPhoto.mockResolvedValue(null)
    view()

    scan()

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'QR-Code scannen' }) as HTMLButtonElement).disabled).toBe(false),
    )
    expect(decodeQrFile).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('a code without a link says so under the address and can scan again', async () => {
    takeQrPhoto.mockResolvedValue(photo)
    decodeQrFile.mockResolvedValue(['WIFI:S:Küche;;'])
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    view()

    scan()

    expect(await screen.findByText('Der QR-Code enthält keinen Link.')).toBeTruthy()
    expect(fetchPage).not.toHaveBeenCalled()
    decodeQrFile.mockResolvedValue([])
    fireEvent.click(screen.getByRole('button', { name: 'Erneut scannen' }))
    expect(await screen.findByText('Kein QR-Code gefunden.')).toBeTruthy()
    expect(takeQrPhoto).toHaveBeenCalledTimes(2)
  })

  it('a camera failure is a hint, not a crash', async () => {
    takeQrPhoto.mockRejectedValue(new Error('Camera unavailable'))
    view()

    scan()

    expect(await screen.findByText('Kamera nicht verfügbar: Camera unavailable')).toBeTruthy()
  })

  it('a photo read after the dialog closed imports nothing', async () => {
    takeQrPhoto.mockResolvedValue(photo)
    let read!: (texts: string[]) => void
    decodeQrFile.mockReturnValue(new Promise((resolve) => (read = resolve)))
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    const { unmount } = view()

    scan()
    await waitFor(() => expect(decodeQrFile).toHaveBeenCalled())
    unmount()
    await act(async () => read(['https://example.org/zu-spaet']))

    expect(fetchPage).not.toHaveBeenCalled()
  })
})
