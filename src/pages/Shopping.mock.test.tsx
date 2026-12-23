// /shopping inside the real app in mock mode (#823): create, rename and delete a personal and a group list.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const WAIT = { timeout: 3000 }
const title = (name: string) => screen.findByRole('heading', { level: 1, name }, WAIT)
// Queried anew each time: the page mounts afresh when /shopping forwards to a list.
const lists = () => within(screen.getByRole('navigation', { name: 'Listen' }))
const act = async (list: string, action: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Aktionen für „${list}“` }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

it.each([
  ['a personal', null],
  ['a group', 'Familie'],
])('creates, renames and deletes %s list', { timeout: 15_000 }, async (_, group) => {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/shopping']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  await title('WG-Einkauf')
  await lists().findByText('Gruppe WG Küche', {}, WAIT)

  fireEvent.click(screen.getByRole('button', { name: 'Neue Liste' }))
  const create = within(await screen.findByRole('dialog'))
  fireEvent.change(create.getByRole('textbox', { name: 'Name' }), { target: { value: 'Baumarkt' } })
  if (group) {
    fireEvent.keyDown(create.getByRole('button', { name: 'Gruppe wählen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: group }))
  }
  fireEvent.click(create.getByRole('button', { name: 'Anlegen' }))
  await title('Baumarkt')
  expect(lists().queryByText('Gruppe Familie') !== null).toBe(group !== null)

  await act('Baumarkt', 'Umbenennen')
  const rename = within(await screen.findByRole('dialog', { name: 'Liste umbenennen' }))
  fireEvent.change(rename.getByRole('textbox', { name: 'Name' }), { target: { value: 'Garten' } })
  fireEvent.click(rename.getByRole('button', { name: 'Speichern' }))
  await title('Garten')

  await act('Garten', 'Löschen')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await title('WG-Einkauf')
  await waitFor(() => expect(lists().queryByRole('link', { name: /Garten/ })).toBeNull())
})
