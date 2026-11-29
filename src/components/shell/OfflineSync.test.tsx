import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { OfflineSync } from './OfflineSync'

vi.mock('../../catalog/CatalogProvider', () => ({ useRefreshCategories: () => () => {} }))

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]} useTransitions={false}>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
      <OfflineSync />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.spyOn(foodly.offline, 'sync').mockResolvedValue('skipped')
  vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => (id === -1 ? 42 : id))
})
afterEach(() => vi.restoreAllMocks())

describe('OfflineSync', () => {
  it('moves an uploaded temp recipe URL to the real id', () => {
    renderAt('/recipes/-1/cook?servings=2')
    expect(screen.getByTestId('where').textContent).toBe('/recipes/42/cook?servings=2')
  })

  it('leaves the editor on its temp id, so the draft is not reloaded', () => {
    renderAt('/recipes/-1/edit')
    expect(screen.getByTestId('where').textContent).toBe('/recipes/-1/edit')
  })
})
