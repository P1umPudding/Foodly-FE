import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@postxl/ui-components'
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
let onTypeChange: (type: 'wifi' | 'mobile') => void = () => {}
const unsubscribeType = vi.fn()

beforeEach(() => {
  aliases = new Map([[-1, 42]])
  listeners = []
  vi.spyOn(foodly.offline, 'sync').mockResolvedValue('skipped')
  unsubscribeType.mockClear()
  vi.spyOn(foodly.offline, 'onConnectionTypeChange').mockImplementation((fn) => {
    onTypeChange = fn
    return unsubscribeType
  })
  vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => aliases.get(id) ?? id)
  vi.spyOn(foodly.offline, 'onQueueEvent').mockImplementation((fn) => {
    listeners.push(fn)
    return () => {}
  })
})
afterEach(() => vi.restoreAllMocks())

describe('OfflineSync', () => {
  it('syncs again on a switch to Wi-Fi, not to mobile, until unmounted', () => {
    const { unmount } = render(
      <MemoryRouter useTransitions={false}>
        <OfflineSync />
      </MemoryRouter>,
    )
    expect(foodly.offline.sync).toHaveBeenCalledOnce()
    onTypeChange('mobile')
    expect(foodly.offline.sync).toHaveBeenCalledOnce()
    onTypeChange('wifi')
    expect(foodly.offline.sync).toHaveBeenCalledTimes(2)
    unmount()
    expect(unsubscribeType).toHaveBeenCalledOnce()
  })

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

  it('reports a conflict with a toast that leads to the profile', async () => {
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    renderAt('/recipes')
    await act(async () => {})
    const conflict = {
      id: '1',
      recipeId: 1,
      name: 'Linsensuppe',
      action: 'Rezept bearbeiten',
      message: 'geändert',
      text: '',
      at: 0,
    }
    act(() => listeners.forEach((fn) => fn({ type: 'conflict', conflict, kind: 'update' })))
    expect(error).toHaveBeenCalledWith(
      '„Linsensuppe“ wurde nicht übernommen',
      expect.objectContaining({ description: 'geändert' }),
    )
    const { action } = error.mock.calls[0][1] as unknown as { action: { onClick: () => void } }
    act(() => action.onClick())
    expect(screen.getByTestId('where').textContent).toBe('/profile')
  })
})
