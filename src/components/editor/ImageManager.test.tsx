import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImageManager } from './ImageManager'
import { foodly } from '../../api'
import { addImage } from '../../editor/draft'
import type { ImageRef } from '../../api/protocol'
import { ref } from '../../test/images'
import { stubPhotos } from '../../test/photoCrop'
import { setViewport } from '../../test/viewport'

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

  describe('drag & drop by touch (narrow viewport)', () => {
    // jsdom has no layout: a 320 px wide phone column, the Titelbild 320 × 240 on top, the thumbnails (and the "+"
    // tile) 77 px squares in the row below, 3 px apart.
    const HERO = { left: 0, top: 0, width: 320, height: 240 }
    // The sensor swallows clicks for 50 ms after a drag ends; the next test's clicks must not land in that window.
    afterEach(() => new Promise((r) => setTimeout(r, 60)))
    const thumb = (i: number) => ({ left: (i - 1) * 80, top: 246, width: 77, height: 77 })
    const center = (r: { left: number; top: number; width: number; height: number }) => ({
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    })

    function layout() {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const grid = this.parentElement
        const i = grid?.hasAttribute('data-no-rubber-band') ? [...grid.children].indexOf(this) : -1
        // The overlay's content sits where dnd-kit placed the overlay (its transform aside, as in a browser measure).
        const overlay = this.parentElement?.style.position === 'fixed' ? this.parentElement.style : null
        const px = (v: string | undefined) => parseFloat(v ?? '0')
        const r =
          i === 0
            ? HERO
            : i > 0
              ? thumb(i)
              : overlay
                ? { left: px(overlay.left), top: px(overlay.top), width: px(overlay.width), height: px(overlay.height) }
                : { left: 0, top: 0, width: 0, height: 0 }
        const { left, top, width, height } = r
        return {
          left,
          top,
          width,
          height,
          x: left,
          y: top,
          right: left + width,
          bottom: top + height,
          toJSON: () => ({}),
        }
      })
    }

    const tile = (name: string) => screen.getByRole('button', { name }).parentElement as HTMLElement
    const point = (at: { clientX: number; clientY: number }) => ({ touches: [at], changedTouches: [at] })

    // Long press (TouchSensor: 250 ms), then move to `to`.
    async function pickUp(name: string, from: { clientX: number; clientY: number }, to: typeof from) {
      const button = screen.getByRole('button', { name })
      fireEvent.touchStart(button, point(from))
      await act(() => new Promise((r) => setTimeout(r, 300)))
      fireEvent.touchMove(button, point({ clientX: from.clientX + 1, clientY: from.clientY + 1 }))
      fireEvent.touchMove(button, point(to))
      await waitFor(() => expect(document.querySelectorAll('[data-drag-card]')).toHaveLength(1))
      return (at: typeof from) => fireEvent.touchEnd(button, point(at))
    }

    const card = () => document.querySelector<HTMLElement>('[data-drag-card]')!
    const transformed = () =>
      [...document.querySelectorAll<HTMLElement>('[data-no-rubber-band] > div')].filter((t) => t.style.transform)
    const marked = () => [...document.querySelectorAll('[data-drop-target]')].map((m) => m.parentElement)

    it('thumbnail on the Titelbild: one card at the Titelbild size, nothing else moves, the slot is framed', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2)])
      const original = tile('Bild 2')
      const hero = tile('Titelbild')

      const drop = await pickUp('Bild 2', center(thumb(1)), center(HERO))

      await waitFor(() => expect(card().style.width).toBe('320px'))
      expect(card().style.height).toBe('240px')
      // Grabbed in the middle, the card grows around the finger.
      expect([card().style.left, card().style.top]).toEqual(['-121.5px', '-81.5px'])
      expect(document.querySelectorAll('[data-drag-card] img')).toHaveLength(1)
      expect(transformed()).toEqual([])
      expect(marked()).toEqual([hero])
      expect(screen.getByRole('button', { name: 'Bild 2' }).className).toContain('opacity-30')
      expect(original.className).toContain('aspect-square')

      drop(center(HERO))
      await waitFor(() => expect(onChange).toHaveBeenCalledWith({ mainImage: ref(2), images: [ref(1)] }))
    })

    it('Titelbild on a thumbnail: the card takes the thumbnail size and the drop swaps them in order', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3)])

      const drop = await pickUp('Titelbild', center(HERO), center(thumb(2)))

      await waitFor(() => expect(card().style.width).toBe('77px'))
      expect(card().style.height).toBe('77px')
      expect([card().style.left, card().style.top]).toEqual(['121.5px', '81.5px'])
      expect(transformed()).toEqual([])
      expect(marked()).toEqual([tile('Bild 3')])

      drop(center(thumb(2)))
      await waitFor(() => expect(onChange).toHaveBeenCalledWith({ mainImage: ref(2), images: [ref(3), ref(1)] }))
    })

    it('thumbnail on a thumbnail: only the row slides, unscaled; the placeholder is the framed target', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3), ref(4)])
      const original = tile('Bild 4')

      const drop = await pickUp('Bild 4', center(thumb(3)), center(thumb(1)))

      await waitFor(() => expect(transformed()).toHaveLength(3))
      expect(card().style.width).toBe('77px')
      expect(transformed()).not.toContain(tile('Titelbild'))
      for (const t of transformed()) expect(t.style.transform).toContain('scaleX(1) scaleY(1)')
      expect(marked()).toEqual([original])

      drop(center(thumb(1)))
      await waitFor(() =>
        expect(onChange).toHaveBeenCalledWith({ mainImage: ref(1), images: [ref(4), ref(2), ref(3)] }),
      )
    })

    it('let go outside the images: nothing changes', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2)])
      const outside = { clientX: 160, clientY: 600 }

      const drop = await pickUp('Bild 2', center(thumb(1)), outside)

      await waitFor(() => expect(marked()).toEqual([]))
      // Over no slot the card keeps the dragged tile's size (it fills the overlay).
      expect(card().style.width).toBe('')
      drop(outside)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Bild 2' }).className).not.toContain('opacity-30'))
      expect(onChange).not.toHaveBeenCalled()
    })

    it('Escape cancels: nothing changes', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2)])

      await pickUp('Bild 2', center(thumb(1)), center(HERO))
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })

      await waitFor(() => expect(screen.getByRole('button', { name: 'Bild 2' }).className).not.toContain('opacity-30'))
      expect(onChange).not.toHaveBeenCalled()
    })

    it('by keyboard the card, the frame and the drop all go to the slot the arrow chose', async () => {
      layout()
      const onChange = setup(vi.fn(), ref(1), [ref(2), ref(3), ref(4)])
      const hero = screen.getByRole('button', { name: 'Titelbild' })
      hero.focus()
      const key = (code: string, k: string) => fireEvent.keyDown(document.activeElement ?? hero, { code, key: k })

      key('Space', ' ')
      await new Promise((r) => setTimeout(r, 0))
      key('ArrowDown', 'ArrowDown')

      // dnd-kit's arrow picks the thumbnail by its corners (here Bild 4) and puts the overlay's top-left on it; the card
      // shrinks from that corner.
      await waitFor(() => expect(marked()).toEqual([tile('Bild 4')]))
      const overlay = card().parentElement?.parentElement
      expect(overlay?.style.transform).toContain(`translate3d(${thumb(3).left}px, ${thumb(3).top}px`)
      expect([card().style.left, card().style.top, card().style.width]).toEqual(['0px', '0px', '77px'])

      key('Space', ' ')
      await waitFor(() =>
        expect(onChange).toHaveBeenCalledWith({ mainImage: ref(2), images: [ref(3), ref(4), ref(1)] }),
      )
    })

    it('reduced motion: the card changes size without a transition', async () => {
      layout()
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
      try {
        setup(vi.fn(), ref(1), [ref(2)])

        const drop = await pickUp('Bild 2', center(thumb(1)), center(HERO))

        await waitFor(() => expect(card().style.width).toBe('320px'))
        expect(card().className).not.toContain('transition')
        expect(card().parentElement?.parentElement?.style.transition).toBe('none')
        drop(center(HERO))
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('with motion the size change is animated', async () => {
      layout()
      setup(vi.fn(), ref(1), [ref(2)])

      const drop = await pickUp('Bild 2', center(thumb(1)), center(HERO))

      expect(card().className).toContain('duration-150')
      drop(center(HERO))
    })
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

  describe('on the phone', () => {
    beforeEach(() => setViewport(390))
    afterEach(() => setViewport(1024))

    it('removing an image while the upload is disabled moves the focus to the remaining one', async () => {
      render(
        <TooltipProvider>
          <Draft initial={{ mainImage: ref(1), images: [ref(2)] }} disabled />
        </TooltipProvider>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Bild 2' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))

      await waitFor(() => expect(screen.queryByRole('button', { name: 'Bild 2' })).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Titelbild' })))
    })
  })
})

describe('ImageManager: cutting a single photo (#867)', () => {
  afterEach(() => vi.unstubAllGlobals())

  function open(onUploadingChange = vi.fn()) {
    const upload = vi.spyOn(foodly, 'uploadImage').mockResolvedValue(ref(7))
    const onAdd = vi.fn()
    render(
      <TooltipProvider>
        <ImageManager
          mainImage={null}
          images={[]}
          onChange={vi.fn()}
          onAdd={onAdd}
          onUploadingChange={onUploadingChange}
        />
      </TooltipProvider>,
    )
    return { upload, onAdd, onUploadingChange }
  }
  const input = () => screen.getByLabelText('Fotos hinzufügen', { selector: 'input' })
  const pick = (...files: File[]) => fireEvent.change(input(), { target: { files } })
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('uploads nothing before the choice, then only the cut', async () => {
    const { cuts } = stubPhotos({ width: 1000, height: 500 })
    const { upload, onAdd, onUploadingChange } = open()
    pick(file())
    expect(screen.getByText('Foto wird geöffnet …')).toBeTruthy()
    await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
    expect(upload).not.toHaveBeenCalled()
    expect(screen.queryByText('Lädt hoch …')).toBeNull()
    // Leaving now would lose the photo.
    expect(onUploadingChange).toHaveBeenLastCalledWith(true)

    fireEvent.keyDown(screen.getByRole('group', { name: /^Ecke oben links/ }), { key: 'ArrowRight' })
    click('Übernehmen')
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(ref(7)))
    expect(cuts).toHaveLength(1)
    expect(await upload.mock.calls[0][0].text()).toBe('cut')
    expect(upload).toHaveBeenCalledTimes(1)
    expect(onUploadingChange).toHaveBeenLastCalledWith(false)
  })

  it('„Original verwenden“ uploads the photo as it is', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const { upload } = open()
    const photo = file()
    pick(photo)
    await screen.findByRole('dialog')
    click('Original verwenden')
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    expect(upload.mock.calls[0][0]).toBe(photo)
  })

  it('„Abbrechen“ adds nothing and leads back to the file input', async () => {
    stubPhotos({ width: 1000, height: 500 })
    const { upload, onUploadingChange } = open()
    pick(file())
    await screen.findByRole('dialog')
    click('Abbrechen')
    await waitFor(() => expect(document.activeElement).toBe(input()))
    expect(upload).not.toHaveBeenCalled()
    expect(onUploadingChange).toHaveBeenLastCalledWith(false)
  })

  it('several photos go up without the dialog, in the order picked', async () => {
    const { decode } = stubPhotos({ width: 1000, height: 500 })
    const { upload } = open()
    const photos = [file('a.png'), file('b.png')]
    pick(...photos)
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
    expect(upload.mock.calls.map(([photo]) => photo)).toEqual(photos)
    expect(decode).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a photo the browser can’t open goes up as before', async () => {
    stubPhotos(null)
    const { upload } = open()
    const photo = file('a.heic')
    pick(photo)
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    expect(upload.mock.calls[0][0]).toBe(photo)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
