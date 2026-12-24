// „Foto zuschneiden“ (#867) through its hook: what each way out hands back.
import { useRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubPhotos } from '../../test/photoCrop'
import { usePhotoCrop } from './usePhotoCrop'

const file = new Blob(['original'], { type: 'image/jpeg' })
const SIZE = { width: 1000, height: 500 }
const results: (Blob | null)[] = []
let cancelCrop: () => void

function Probe() {
  const button = useRef<HTMLButtonElement>(null)
  const [runs, setRuns] = useState(0)
  const { crop, cancel, opening, dialog } = usePhotoCrop(() => button.current?.focus())
  cancelCrop = cancel
  return (
    <>
      <button
        ref={button}
        onClick={() => {
          setRuns(runs + 1)
          void crop(file).then((photo) => results.push(photo))
        }}
      >
        Foto
      </button>
      {opening && <p>öffnet</p>}
      {dialog}
    </>
  )
}
const start = () => {
  const view = render(<Probe />)
  fireEvent.click(screen.getByText('Foto'))
  return view
}
const button = (name: string) => screen.getByRole('button', { name })
const corner = (name: string) => screen.getByRole('group', { name: new RegExp(`^Ecke ${name}`) })
const open = async () => {
  const view = start()
  await screen.findByRole('dialog', { name: 'Foto zuschneiden' })
  return view
}

afterEach(() => {
  results.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('usePhotoCrop', () => {
  it('„Übernehmen“ cuts exactly the frame from the full photo, then gives the focus back', async () => {
    const { cuts, bitmap } = stubPhotos(SIZE)
    await open()
    expect(document.activeElement).toBe(button('Übernehmen'))
    // Without layout one screen pixel is one photo pixel.
    const at = (x: number, y: number) => ({ pointerId: 1, clientX: x, clientY: y, button: 0 })
    fireEvent.pointerDown(corner('oben links'), at(0, 0))
    fireEvent.pointerMove(corner('oben links'), at(200, 100))
    fireEvent.pointerUp(corner('oben links'), at(200, 100))
    fireEvent.pointerMove(corner('oben links'), at(400, 400))
    const edge = screen.getByTestId('crop-edge-right')
    fireEvent.pointerDown(edge, at(1000, 200))
    fireEvent.pointerMove(edge, at(900, 444))
    fireEvent.pointerUp(edge, at(900, 444))
    fireEvent.pointerDown(screen.getByTestId('crop-frame'), at(500, 250))
    fireEvent.pointerMove(screen.getByTestId('crop-frame'), at(450, 200))
    fireEvent.pointerUp(screen.getByTestId('crop-frame'), at(450, 200))

    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(results).toHaveLength(1))
    expect(cuts).toEqual([{ width: 700, height: 400, drawn: [150, 50, 700, 400, 0, 0, 700, 400] }])
    expect(await results[0]!.text()).toBe('cut')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bitmap!.close).toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Foto')))
  })

  it('a second finger doesn’t pull the frame', async () => {
    const { cuts } = stubPhotos(SIZE)
    await open()
    const frame = corner('oben links')
    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 0, clientY: 0, button: 0 })
    fireEvent.pointerDown(corner('unten rechts'), { pointerId: 2, clientX: 1000, clientY: 500, button: 0 })
    fireEvent.pointerMove(corner('unten rechts'), { pointerId: 2, clientX: 500, clientY: 300 })
    fireEvent.pointerMove(frame, { pointerId: 1, clientX: 100, clientY: 0 })
    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(cuts).toHaveLength(1))
    expect(cuts[0].drawn.slice(0, 4)).toEqual([100, 0, 900, 500])
  })

  it('corners and frame follow the arrow keys, and the size is read out', async () => {
    const { cuts } = stubPhotos(SIZE)
    await open()
    // 2 % of the shorter edge, 10 % with Shift.
    fireEvent.keyDown(corner('oben links'), { key: 'ArrowRight' })
    fireEvent.keyDown(corner('unten rechts'), { key: 'ArrowUp', shiftKey: true })
    expect(screen.getByText('Ausschnitt 990 mal 450 Pixel, 10 von links, 0 von oben')).toBeTruthy()
    fireEvent.keyDown(screen.getByTestId('crop-frame'), { key: 'ArrowDown' })
    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(cuts).toHaveLength(1))
    expect(cuts[0].drawn.slice(0, 4)).toEqual([10, 10, 990, 450])
  })

  it('an unchanged frame is the original, not encoded again', async () => {
    const { cuts } = stubPhotos(SIZE)
    await open()
    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(results).toEqual([file]))
    expect(results[0]).toBe(file)
    expect(cuts).toEqual([])
  })

  it('„Original verwenden“ ignores the frame', async () => {
    const { cuts } = stubPhotos(SIZE)
    await open()
    fireEvent.keyDown(corner('oben links'), { key: 'ArrowRight' })
    fireEvent.click(button('Original verwenden'))
    await waitFor(() => expect(results).toHaveLength(1))
    expect(results[0]).toBe(file)
    expect(cuts).toEqual([])
  })

  it.each(['Abbrechen', 'Escape'])('%s drops the photo', async (way) => {
    stubPhotos(SIZE)
    await open()
    if (way === 'Escape') fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    else fireEvent.click(button(way))
    await waitFor(() => expect(results).toEqual([null]))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a photo that can’t be opened goes on without the dialog', async () => {
    stubPhotos(null)
    start()
    expect(screen.getByText('öffnet')).toBeTruthy()
    await waitFor(() => expect(results).toHaveLength(1))
    expect(results[0]).toBe(file)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('öffnet')).toBeNull()
  })

  it('a failed cut says so and keeps the dialog; trying again and the original both work', async () => {
    const { state } = stubPhotos(SIZE, { failing: true })
    await open()
    fireEvent.keyDown(corner('oben links'), { key: 'ArrowRight' })
    fireEvent.click(button('Übernehmen'))
    expect((await screen.findByRole('alert')).textContent).toContain('Zuschneiden hat nicht geklappt')
    expect(results).toEqual([])
    state.failing = false
    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(results).toHaveLength(1))
    expect(await results[0]!.text()).toBe('cut')
  })

  it('a cut above 4096 px is scaled down, which Safari’s canvas needs', async () => {
    const { cuts } = stubPhotos({ width: 8000, height: 6000 })
    await open()
    fireEvent.keyDown(corner('oben links'), { key: 'ArrowRight' })
    fireEvent.click(button('Übernehmen'))
    await waitFor(() => expect(cuts).toHaveLength(1))
    expect(cuts[0]).toMatchObject({ width: 4096, height: 3119 })
    expect(cuts[0].drawn.slice(0, 4)).toEqual([120, 0, 7880, 6000])
  })

  it('a cut that ends after its photo was cancelled doesn’t touch the next one', async () => {
    const { state, cuts } = stubPhotos(SIZE)
    await open()
    let release!: () => void
    state.hold = new Promise((resolve) => (release = resolve))
    fireEvent.keyDown(corner('oben links'), { key: 'ArrowRight' })
    fireEvent.click(button('Übernehmen'))
    fireEvent.click(button('Abbrechen'))
    await waitFor(() => expect(results).toEqual([null]))
    fireEvent.click(screen.getByText('Foto'))
    await screen.findByRole('dialog')
    await act(async () => {
      release()
      await vi.waitFor(() => expect(cuts).toHaveLength(1))
    })
    expect(results).toEqual([null])
    fireEvent.click(button('Original verwenden'))
    await waitFor(() => expect(results).toHaveLength(2))
    expect(results[1]).toBe(file)
  })

  it('cancel and leaving the page settle the photo as dropped, also while it still opens', async () => {
    const { bitmap } = stubPhotos(SIZE)
    const { unmount } = start()
    act(() => cancelCrop())
    await waitFor(() => expect(results).toEqual([null]))
    await waitFor(() => expect(bitmap!.close).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByText('Foto'))
    await screen.findByRole('dialog')
    unmount()
    await waitFor(() => expect(results).toEqual([null, null]))
    expect(bitmap!.close).toHaveBeenCalledTimes(2)
  })
})
