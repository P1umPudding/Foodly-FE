import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ImageManager } from './ImageManager'
import { foodly } from '../../api'
import { addImage } from '../../editor/draft'
import type { ImageRef } from '../../api/protocol'
import { ref } from '../../test/images'

afterEach(() => vi.restoreAllMocks())

const file = (name = 'a.png') => new File([new Uint8Array([1])], name, { type: 'image/png' })

function setup(onChange = vi.fn(), mainImage: ImageRef | null = ref(1), images: ImageRef[] = [ref(2)]) {
  render(
    <TooltipProvider>
      <ImageManager mainImage={mainImage} images={images} onChange={onChange} onAdd={vi.fn()} />
    </TooltipProvider>,
  )
  return onChange
}

// Holds the images like the editor draft does: uploads go through addImage on the current state.
function Draft({
  initial = { mainImage: null, images: [] },
  disabled = false,
}: {
  initial?: { mainImage: ImageRef | null; images: ImageRef[] }
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(initial)
  return (
    <ImageManager
      {...draft}
      onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
      onAdd={(image) => setDraft((d) => addImage(d, image))}
      disabled={disabled}
    />
  )
}

const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' })

describe('ImageManager', () => {
  it('REST: previews the images from the backend', () => {
    const { container } = render(
      <TooltipProvider>
        <ImageManager mainImage={ref(1)} images={[]} onChange={vi.fn()} onAdd={vi.fn()} />
      </TooltipProvider>,
    )

    expect(container.querySelector('img')?.getAttribute('src')).toBe('/api/v1/images/h1')
    expect(screen.getByText('Titelbild')).toBeTruthy()
  })

  it('without photos shows the drop area', () => {
    setup(vi.fn(), null, [])

    expect(screen.getByText('Fotos hinzufügen')).toBeTruthy()
    expect(screen.queryByText(/Hauptbild|Titelbild/)).toBeNull()
    expect(screen.queryByText('Ziehen zum Sortieren, antippen für weitere Aktionen.')).toBeNull()
  })

  it('with photos shows the Titelbild, the other images and the hint', () => {
    const { container } = render(
      <TooltipProvider>
        <ImageManager mainImage={ref(1)} images={[ref(2)]} onChange={vi.fn()} onAdd={vi.fn()} />
      </TooltipProvider>,
    )

    expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bild 2' })).toBeTruthy()
    expect(screen.getByText('Ziehen zum Sortieren, antippen für weitere Aktionen.')).toBeTruthy()
    expect(container.textContent).not.toContain('Hauptbild')
  })

  it('without a main image the first image takes position 1', () => {
    setup(vi.fn(), null, [ref(2), ref(3)])

    expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bild 2' })).toBeTruthy()
  })

  it('shows an uploaded image right away', async () => {
    vi.spyOn(foodly, 'uploadImage').mockResolvedValue({ id: 5, hash: 'ef56', name: null })
    const { container } = render(
      <TooltipProvider>
        <Draft />
      </TooltipProvider>,
    )

    fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), { target: { files: [file()] } })

    await waitFor(() => expect(container.querySelector('img[src="/api/v1/images/ef56"]')).toBeTruthy())
  })

  it('uploads several files one after another: the first becomes main, the rest join the gallery', async () => {
    const upload = vi
      .spyOn(foodly, 'uploadImage')
      .mockResolvedValueOnce(ref(7))
      .mockResolvedValueOnce(ref(8))
      .mockResolvedValueOnce(ref(9))
    const onAdd = vi.fn()
    render(
      <TooltipProvider>
        <ImageManager mainImage={null} images={[]} onChange={vi.fn()} onAdd={onAdd} />
      </TooltipProvider>,
    )

    const files = [file('a.png'), file('b.png'), file('c.png')]
    fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), { target: { files } })

    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(3))
    expect(upload.mock.calls.map(([f]) => (f as File).name)).toEqual(['a.png', 'b.png', 'c.png'])
    expect(onAdd.mock.calls.map(([image]) => image)).toEqual([ref(7), ref(8), ref(9)])
  })

  it('keeps the other uploads when one fails', async () => {
    vi.spyOn(foodly, 'uploadImage')
      .mockResolvedValueOnce(ref(7))
      .mockRejectedValueOnce(new Error('zu groß'))
      .mockResolvedValueOnce(ref(9))
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    const { container } = render(
      <TooltipProvider>
        <Draft />
      </TooltipProvider>,
    )

    fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), {
      target: { files: [file('a.png'), file('b.png'), file('c.png')] },
    })

    await waitFor(() => expect(container.querySelector('img[src="/api/v1/images/h9"]')).toBeTruthy())
    expect(container.querySelector('img[src="/api/v1/images/h7"]')).toBeTruthy()
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0][0]).toContain('zu groß')
  })

  it('"Als Titelbild" moves the image to position 1, the old Titelbild follows it', async () => {
    const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])

    openMenu('Bild 3')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Als Titelbild' }))

    expect(onChange).toHaveBeenCalledWith({ mainImage: ref(3), images: [ref(1), ref(2)] })
  })

  it('"Nach vorn" and "Nach hinten" move the image one place', async () => {
    const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach hinten' }))
    expect(onChange).toHaveBeenLastCalledWith({ mainImage: ref(1), images: [ref(3), ref(2)] })

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach vorn' }))
    expect(onChange).toHaveBeenLastCalledWith({ mainImage: ref(2), images: [ref(1), ref(3)] })
  })

  it('the Titelbild can only move back, the last image only forward', async () => {
    setup(vi.fn(), ref(1), [ref(2)])
    const disabled = (name: string) => screen.getByRole('menuitem', { name }).getAttribute('data-disabled') !== null

    openMenu('Titelbild')
    await screen.findByRole('menuitem', { name: 'Entfernen' })
    expect(screen.queryByRole('menuitem', { name: 'Als Titelbild' })).toBeNull()
    expect(disabled('Nach vorn')).toBe(true)
    expect(disabled('Nach hinten')).toBe(false)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    openMenu('Bild 2')
    await screen.findByRole('menuitem', { name: 'Entfernen' })
    expect(disabled('Nach vorn')).toBe(false)
    expect(disabled('Nach hinten')).toBe(true)
  })

  it('removing the Titelbild makes the next image the Titelbild', async () => {
    const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])

    openMenu('Titelbild')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

    expect(onChange).toHaveBeenCalledWith({ mainImage: ref(2), images: [ref(3)] })
  })

  it('removes the last image', async () => {
    const onChange = setup(vi.fn(), ref(1), [])

    openMenu('Titelbild')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

    expect(onChange).toHaveBeenCalledWith({ mainImage: null, images: [] })
  })

  it('removes another image', async () => {
    const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

    expect(onChange).toHaveBeenCalledWith({ mainImage: ref(1), images: [ref(3)] })
  })

  it('a click opens the menu', async () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: 'Bild 2' }))

    expect(await screen.findByRole('menuitem', { name: 'Als Titelbild' })).toBeTruthy()
  })

  it('after "Als Titelbild" focus stays on the moved image, now the Titelbild', async () => {
    render(
      <TooltipProvider>
        <Draft initial={{ mainImage: ref(1), images: [ref(2)] }} />
      </TooltipProvider>,
    )
    const moved = screen.getByRole('button', { name: 'Bild 2' })

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Als Titelbild' }))

    await waitFor(() => expect(document.activeElement).toBe(moved))
    expect(moved.getAttribute('aria-label')).toBe('Titelbild')
  })

  it('after "Nach hinten" focus stays on the moved image', async () => {
    render(
      <TooltipProvider>
        <Draft initial={{ mainImage: ref(1), images: [ref(2), ref(3)] }} />
      </TooltipProvider>,
    )
    const moved = screen.getByRole('button', { name: 'Bild 2' })

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach hinten' }))

    await waitFor(() => expect(document.activeElement).toBe(moved))
    expect(moved.getAttribute('aria-label')).toBe('Bild 3')
  })

  it('after "Entfernen" focus lands on the upload, not the page', async () => {
    render(
      <TooltipProvider>
        <Draft initial={{ mainImage: ref(1), images: [ref(2)] }} />
      </TooltipProvider>,
    )

    openMenu('Bild 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Fotos hinzufügen')))
  })

  it('drag & drop by keyboard: dropped on position 1 the image becomes the Titelbild', async () => {
    // jsdom has no layout: the tiles sit in one row, 100 px apart, in their DOM order.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const tiles = [...(this.parentElement?.children ?? [])]
      const left = Math.max(0, tiles.indexOf(this)) * 100
      return { left, x: left, top: 0, y: 0, width: 90, height: 90, right: left + 90, bottom: 90, toJSON: () => ({}) }
    })
    const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])
    const tile = screen.getByRole('button', { name: 'Bild 3' })
    tile.focus()
    const key = (code: string, k: string) => fireEvent.keyDown(document.activeElement ?? tile, { code, key: k })

    key('Space', ' ')
    // The sensor listens from the next tick on.
    await new Promise((r) => setTimeout(r, 0))
    key('ArrowLeft', 'ArrowLeft')
    key('ArrowLeft', 'ArrowLeft')
    key('Space', ' ')

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ mainImage: ref(3), images: [ref(1), ref(2)] }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('a disabled manager takes no uploads', () => {
    render(
      <TooltipProvider>
        <ImageManager mainImage={null} images={[]} onChange={vi.fn()} onAdd={vi.fn()} disabled />
      </TooltipProvider>,
    )

    expect(screen.getByLabelText('Fotos hinzufügen').matches(':disabled')).toBe(true)
  })

  it('removing the main image while the upload is disabled keeps focus in the image block', async () => {
    const { container } = render(
      <TooltipProvider>
        <Draft initial={{ mainImage: ref(1), images: [] }} disabled />
      </TooltipProvider>,
    )
    const block = container.querySelector('.group\\/images')

    openMenu('Titelbild')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

    await waitFor(() => expect(document.activeElement).toBe(block))
  })
})
