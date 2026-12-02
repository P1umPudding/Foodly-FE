import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Conflict } from '../../api/offline/conflicts'
import { OfflineConflicts } from './OfflineConflicts'

const conflict: Conflict = {
  id: '1-1',
  recipeId: 1,
  name: 'Linsensuppe',
  action: 'Rezept bearbeiten',
  message: 'Rezept wurde geändert',
  text: 'Linsensuppe\n\nZutaten:\n- 200 g rote Linsen',
  at: Date.UTC(2026, 10, 29, 12),
}

const writeText = vi.fn<(text: string) => Promise<void>>()

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  vi.spyOn(foodly.offline, 'conflicts').mockReturnValue([conflict])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  writeText.mockReset()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('OfflineConflicts', () => {
  it('names the recipe and what should have changed', () => {
    render(<OfflineConflicts />)
    expect(screen.getByText('Nicht übernommene Änderungen')).toBeTruthy()
    expect(screen.getByText('Linsensuppe')).toBeTruthy()
    expect(screen.getByText('Rezept bearbeiten: Rezept wurde geändert')).toBeTruthy()
  })

  it('AC2: „Meine Änderung kopieren“ puts the change on the clipboard', async () => {
    writeText.mockResolvedValue()
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 0)
    render(<OfflineConflicts />)
    fireEvent.click(screen.getByRole('button', { name: 'Meine Änderung kopieren: Linsensuppe' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('In die Zwischenablage kopiert'))
    expect(writeText).toHaveBeenCalledWith(conflict.text)
  })

  it('says so when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    render(<OfflineConflicts />)
    fireEvent.click(screen.getByRole('button', { name: 'Meine Änderung kopieren: Linsensuppe' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith('Kopieren nicht möglich'))
  })

  it('„Verwerfen“ dismisses the entry', () => {
    const dismiss = vi.spyOn(foodly.offline, 'dismissConflict').mockResolvedValue()
    render(<OfflineConflicts />)
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen: Linsensuppe' }))
    expect(dismiss).toHaveBeenCalledWith('1-1')
  })

  it('#432: both buttons get a 40 px tap target on touch', () => {
    render(<OfflineConflicts />)
    for (const name of ['Meine Änderung kopieren: Linsensuppe', 'Verwerfen: Linsensuppe'])
      expect(screen.getByRole('button', { name }).className.split(' ')).toEqual(
        expect.arrayContaining(['h-8', 'touch:h-10']),
      )
  })

  it('shows nothing without conflicts', () => {
    vi.spyOn(foodly.offline, 'conflicts').mockReturnValue([])
    const { container } = render(<OfflineConflicts />)
    expect(container.textContent).toBe('')
  })
})
