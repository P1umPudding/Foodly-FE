// REST mode (the test default): there are no groups, so every group page is NotFound, without a request.
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { GroupPage } from './GroupPage'

describe('GroupPage (REST)', () => {
  it('renders NotFound without asking the API', () => {
    const get = vi.spyOn(foodly, 'getGroup')
    render(
      <MemoryRouter useTransitions={false} initialEntries={['/groups/1']}>
        <Routes>
          <Route path="/groups/:id" element={<GroupPage />} />
        </Routes>
      </MemoryRouter>,
    )
    screen.getByRole('heading', { level: 1, name: 'Seite nicht gefunden' })
    expect(get).not.toHaveBeenCalled()
  })
})
