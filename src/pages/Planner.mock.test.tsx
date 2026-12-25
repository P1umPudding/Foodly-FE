// /planner inside the real app in mock mode (#664): the mock plan's entries are relative to today.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { slotField, slotsRequest } from '../test/mealSlots'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { formatDayLabel } from '../planner/dates'

let App: typeof import('../App').default

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('shows the current week’s entries from the mock', { timeout: 10_000 }, async () => {
  setViewport(1200)
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/planner']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  // Today's breakfast in the mock data: American Pancakes (recipe 9).
  const breakfast = await screen.findByRole(
    'group',
    { name: `${formatDayLabel(new Date())}, Frühstück` },
    { timeout: 3000 },
  )
  const link = await within(breakfast).findByRole('link', { name: 'American Pancakes' }, { timeout: 3000 })
  expect(link.getAttribute('href')).toBe('/recipes/9')
  // Not the mock's „Demo“ hint: nothing is stubbed in mock mode.
  expect(screen.queryByText(/nur in diesem Browser/)).toBeNull()
})

const planIn = async (cell: string) => {
  const group = await screen.findByRole('group', { name: cell }, { timeout: 3000 })
  fireEvent.click(within(group).getByRole('button', { name: `${cell}: einplanen` }))
  return within(await screen.findByRole('dialog'))
}

it('plans a free text at the end of a meal (#667)', { timeout: 10_000 }, async () => {
  setViewport(1200)
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/planner']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  const cell = `${formatDayLabel(new Date())}, Abend`
  const dialog = await planIn(cell)
  expect(dialog.getByRole('button', { name: `Tag: ${formatDayLabel(new Date())}` })).toBeTruthy()
  await waitFor(() => expect(slotField().textContent).toBe('Abend'))
  fireEvent.click(dialog.getByRole('radio', { name: 'Freitext' }))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Essen gehen' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const dinner = screen.getByRole('group', { name: cell })
  // Two entries were planned for today's dinner already: the new one is the third, behind „+1 weitere“.
  fireEvent.click(await within(dinner).findByRole('button', { name: /weitere/ }))
  const last = within(dinner).getByText('Essen gehen')
  expect(last.closest('a')).toBeNull()
  const texts = [...dinner.querySelectorAll('span.line-clamp-3')].map((s) => s.textContent)
  expect(texts[texts.length - 1]).toBe('Essen gehen')
})

// The UI only offers a group the recipes it may see; a recipe given from outside (P7, from the recipe) can still miss.
it('keeps the dialog open with the hint when the group can’t see the recipe (#667)', { timeout: 10_000 }, async () => {
  setViewport(1200)
  const { foodly } = await import('../api')
  const { CatalogProvider } = await import('../catalog/CatalogProvider')
  const { PlanEntryDialog } = await import('../components/planner/PlanEntryDialog')
  const { TooltipProvider } = await import('@postxl/ui-components')
  // Ofengemüse is the user's own, shared with nobody; WG Küche is group 1.
  const recipe = await foodly.getRecipe(4)
  const onSaved = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <CatalogProvider>
        <TooltipProvider>
          <PlanEntryDialog
            open
            preset={{ date: new Date(), slot: 'Mittag', plan: 1, recipe }}
            slots={{ ...slotsRequest, data: await foodly.mealPlan.slots.list() }}
            groups={await foodly.listGroups()}
            onSaved={onSaved}
            onClose={() => {}}
          />
        </TooltipProvider>
      </CatalogProvider>
    </MemoryRouter>,
  )
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))
  expect((await dialog.findByRole('alert')).textContent).toBe(
    'Nicht alle in der Gruppe sehen dieses Rezept. Teile es zuerst mit der Gruppe.',
  )
  expect(onSaved).not.toHaveBeenCalled()
})
