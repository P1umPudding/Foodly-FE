import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import { RecipeLoadError } from './RecipeLoadError'

function renderError(error: Error | null) {
  const onRetry = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <RecipeLoadError error={error} onRetry={onRetry} />
    </MemoryRouter>,
  )
  return onRetry
}

describe('RecipeLoadError', () => {
  // The pages cover 403, 404 and network errors; these are the statuses no page test reaches.
  it.each([new ApiError('Unauthorized', 401), new ApiError('Server', 500), null])(
    'only a 403 is "Kein Zugriff" (%s)',
    (error) => {
      const onRetry = renderError(error)
      expect(screen.getByText('Rezept konnte nicht geladen werden')).toBeTruthy()
      expect(screen.queryByText('Kein Zugriff')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
      expect(onRetry).toHaveBeenCalledOnce()
    },
  )

  it('shows a 403 as a settled state, not an alert', () => {
    renderError(new ApiError('Forbidden', 403))
    expect(screen.getByText('Kein Zugriff')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  // #513: someone opened a link to a recipe that isn't shared with them.
  it('tells a 403 how to get access, without a name', () => {
    renderError(new ApiError('Forbidden', 403))
    expect(screen.getByText('Dieses Rezept wurde nicht mit dir geteilt.')).toBeTruthy()
    expect(
      screen.getByText('Bitte die Person, die dir den Link geschickt hat, dich im Rezept unter „Teilen“ hinzuzufügen.'),
    ).toBeTruthy()
  })
})
