import { fireEvent, render, screen } from '@testing-library/react'
import jsQR from 'jsqr'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as qr from '../../lib/qrCode'
import { setViewport } from '../../test/viewport'
import { QrCodeDialog } from './QrCodeDialog'

const URL = 'https://foodly.stortox.de/invite/0123456789abcdefghijklmnopqrstuvwxyzABCDEFG'

// The drawn code as pixels, `SCALE` per module, dark modules black on white.
const SCALE = 4
function read(svg: Element): string | undefined {
  const modules = Number(svg.getAttribute('viewBox')!.split(' ')[2])
  const side = modules * SCALE
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (const [, x, y] of svg
    .querySelector('path')!
    .getAttribute('d')!
    .matchAll(/M(\d+) (\d+)h1v1h-1z/g))
    for (let i = 0; i < SCALE * SCALE; i++) {
      const at = ((Number(y) * SCALE + Math.floor(i / SCALE)) * side + Number(x) * SCALE + (i % SCALE)) * 4
      pixels.fill(0, at, at + 3)
    }
  return jsQR(pixels, side, side, { inversionAttempts: 'dontInvert' })?.data
}

const open = () =>
  render(<QrCodeDialog open onClose={onClose} onCloseAutoFocus={() => {}} url={URL} title="Suppe" text="Betrachter" />)
const onClose = vi.fn()
const code = () => screen.findByRole('img', { name: 'QR-Code zu „Suppe“' })

describe('QrCodeDialog (#875)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    onClose.mockClear()
  })

  it.each([
    ['dialog', 1280, false],
    ['sheet', 390, true],
  ])('draws a code that reads as exactly the address, with title and text (%s)', async (_, width, sheet) => {
    setViewport(width)
    open()
    expect(read(await code())).toBe(URL)
    const dialog = screen.getByRole('dialog', { name: 'QR-Code' })
    expect(dialog.querySelector('[data-vaul-handle]') !== null).toBe(sheet) // the grip
    expect(screen.getByText('Suppe')).toBeTruthy()
    expect(screen.getByText('Betrachter')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps a quiet zone of four modules and dark on light in every theme', async () => {
    setViewport(1280)
    open()
    const svg = await code()
    const [, , size] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    const at = [
      ...svg
        .querySelector('path')!
        .getAttribute('d')!
        .matchAll(/M(\d+) (\d+)/g),
    ].flatMap(([, x, y]) => [Number(x), Number(y)])
    expect(Math.min(...at)).toBe(4)
    expect(Math.max(...at)).toBe(size - 5)
    expect(svg.getAttribute('class')).toContain('bg-white')
    expect(svg.querySelector('path')!.getAttribute('class')).toBe('fill-black')
  })

  it('offers another try when the library does not load', async () => {
    setViewport(1280)
    vi.spyOn(qr, 'qrCode').mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }))
    expect(await code()).toBeTruthy()
  })
})
