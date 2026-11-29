import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import type { QueueEvent } from '../../api/offline/queue'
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

let aliases = new Map([[-1, 42]])
let listeners: ((event: QueueEvent) => void)[] = []

beforeEach(() => {
  aliases = new Map([[-1, 42]])
  listeners = []
  vi.spyOn(foodly.offline, 'sync').mockResolvedValue('skipped')
  vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => aliases.get(id) ?? id)
  vi.spyOn(foodly.offline, 'onQueueEvent').mockImplementation((fn) => {
    listeners.push(fn)
    return () => {}
  })
})
afterEach(() => vi.restoreAllMocks())

describe('OfflineSync', () => {
  it('moves an uploaded temp recipe URL to the real id', async () => {
    renderAt('/recipes/-1/cook?servings=2')
    expect(await screen.findByText('/recipes/42/cook?servings=2')).toBeTruthy()
  })

  it('follows the upload while the recipe is open', async () => {
    renderAt('/recipes/-2')
    await act(async () => {})
    expect(screen.getByTestId('where').textContent).toBe('/recipes/-2')
    aliases.set(-2, 7)
    act(() => listeners.forEach((fn) => fn({ type: 'idChanged', tempId: -2, realId: 7 })))
    expect(screen.getByTestId('where').textContent).toBe('/recipes/7')
  })

  it('leaves the editor on its temp id, so the draft is not reloaded', async () => {
    renderAt('/recipes/-1/edit')
    await act(async () => {})
    expect(screen.getByTestId('where').textContent).toBe('/recipes/-1/edit')
  })
})
