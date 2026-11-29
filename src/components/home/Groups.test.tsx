// REST mode (the test default): no groups backend, so the tile is a static placeholder.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { Groups } from './Groups'
import { HomeSection } from './HomeSection'
import { HomeSectionsProvider, NothingToShow } from './HomeSections'

describe('Groups (REST)', () => {
  it('shows "Gruppen kommen bald" without asking the API and keeps "Noch nichts zu sehen"', () => {
    const list = vi.spyOn(foodly, 'listGroups')
    render(
      <MemoryRouter useTransitions={false}>
        <HomeSectionsProvider>
          <HomeSection title="Leer" state="empty" onRetry={() => {}} />
          <Groups />
          <NothingToShow />
        </HomeSectionsProvider>
      </MemoryRouter>,
    )
    const region = screen.getByRole('region', { name: 'Gruppen' })
    expect(region.tagName).toBe('SECTION')
    within(region).getByText('Gruppen kommen bald.')
    expect(within(region).queryByRole('link')).toBeNull()
    screen.getByText('Noch nichts zu sehen')
    expect(list).not.toHaveBeenCalled()
  })
})
