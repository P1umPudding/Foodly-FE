import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MyNote } from './MyNote'
import { foodly } from '../../api'

let stored: Record<number, string>

beforeEach(() => {
  // Before any render: the autosave debounce must start on the fake clock.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  stored = {}
  vi.spyOn(foodly, 'getMyNote').mockImplementation(async (id) => stored[id] ?? '')
  vi.spyOn(foodly, 'setMyNote').mockImplementation(async (id, text) => {
    if (text.trim() === '') delete stored[id]
    else stored[id] = text
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('MyNote', () => {
  it('adds a note and shows it after "Fertig"', async () => {
    render(<MyNote recipeId={5} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Notiz hinzufügen' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Meine Notiz' }), { target: { value: 'Weniger Salz' } })
    expect(screen.getByText('12 / 5000')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))

    expect(await screen.findByText('Weniger Salz')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(stored[5]).toBe('Weniger Salz')
  })

  it('autosaves while typing', async () => {
    render(<MyNote recipeId={5} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Notiz hinzufügen' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Meine Notiz' }), { target: { value: 'Entwurf' } })
    await act(() => vi.advanceTimersByTimeAsync(800))
    await waitFor(() => expect(stored[5]).toBe('Entwurf'))
  })

  it('opens an existing note without writing it back, and clearing it shows the empty state', async () => {
    stored[5] = 'Alt'
    render(<MyNote recipeId={5} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    expect((screen.getByRole('textbox', { name: 'Meine Notiz' }) as HTMLTextAreaElement).value).toBe('Alt')
    await act(() => vi.advanceTimersByTimeAsync(900))
    expect(foodly.setMyNote).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('textbox', { name: 'Meine Notiz' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
    expect(await screen.findByRole('button', { name: 'Notiz hinzufügen' })).toBeTruthy()
    expect(stored[5]).toBeUndefined()
  })

  it('keeps the heading while loading', () => {
    vi.mocked(foodly.getMyNote).mockReturnValue(new Promise(() => {}))
    render(<MyNote recipeId={5} />)
    const heading = screen.getByRole('heading', { name: 'Meine Notiz' })
    expect(heading.closest('section')!.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByTestId('my-note-skeleton')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Notiz hinzufügen' })).toBeNull()
  })

  it('offers a retry when loading fails', async () => {
    vi.mocked(foodly.getMyNote).mockRejectedValueOnce(new Error('weg'))
    render(<MyNote recipeId={5} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Notiz konnte nicht geladen werden')
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByRole('button', { name: 'Notiz hinzufügen' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(foodly.getMyNote).toHaveBeenCalledTimes(2)
  })

  it('stays in the editor when the save fails', async () => {
    vi.mocked(foodly.setMyNote).mockRejectedValue(new Error('Konnte nicht im Browser gespeichert werden'))
    render(<MyNote recipeId={5} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Notiz hinzufügen' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Meine Notiz' }), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Nicht gespeichert')
    expect(screen.getByRole('textbox', { name: 'Meine Notiz' })).toBeTruthy()
  })
})
