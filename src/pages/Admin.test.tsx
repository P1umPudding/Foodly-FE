// The admin page (#603) against the API (REST, the test default), with foodly.admin spied on.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { foodly } from '../api'
import { ApiError } from '../api/http'
import type { AdminGroup, AdminInvite, AdminUser } from '../api/protocol'
import { setViewport } from '../test/viewport'
import { Admin, TAB_PARAMS } from './Admin'
import { VIEW_PARAMS } from '../components/admin/ingredients/IngredientsTab'

const catalog = vi.hoisted(() => ({ me: { id: 1, name: 'Kolja', profilePicture: null, isAdmin: true } as unknown }))
const NAMES: Record<number, string> = { 1: 'Kolja', 2: 'Mara', 3: 'Jonas' }
const userOf = (id: number) => (NAMES[id] ? { id, name: NAMES[id], profilePicture: null } : undefined)
vi.mock('../catalog/CatalogProvider', () => ({
  useMe: () => catalog.me,
  useCurrentUserId: () => (catalog.me as { id: number } | null)?.id ?? null,
  useUser: (id: number) => userOf(id),
  useUsers: (ids: number[]) => ids.map(userOf).filter(Boolean),
  useUserLookup: (id: number) => ({ user: userOf(id), unknown: false }),
  useUsersSettled: (ids: number[]) => ({ users: ids.map(userOf).filter(Boolean), settled: true }),
  useIngredients: () => catalogIngredients,
}))
const catalogIngredients = vi.hoisted(() => ({
  byId: { 4: { id: 4, name: 'Zwiebel', plural: 'Zwiebeln', aliases: [], category: 'gemuese' } } as Record<
    number,
    unknown
  >,
  status: 'ready',
  retry: () => {},
}))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => false }))

// Keeps the latest observer callback, so a test decides when the sentinel scrolls into view.
let intersect: IntersectionObserverCallback | null = null
class CapturingIO {
  constructor(cb: IntersectionObserverCallback) {
    intersect = cb
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

const user = (id: number, extra: Partial<AdminUser> = {}): AdminUser => ({
  id,
  name: NAMES[id] ?? `Person ${id}`,
  email: `p${id}@example.com`,
  createdAt: '2026-10-01T09:00:00+00:00',
  disabledAt: null,
  recipeCount: 2,
  groupCount: 1,
  isAdmin: id === 1,
  ...extra,
})
const group = (id: number, extra: Partial<AdminGroup> = {}): AdminGroup => ({
  id,
  name: `Gruppe ${id}`,
  ownerId: 2,
  memberIds: [3],
  recipeCount: 4,
  ...extra,
})
const invite = (code: string, extra: Partial<AdminInvite> = {}): AdminInvite => ({
  code,
  note: null,
  createdAt: '2026-10-02T09:00:00+00:00',
  usedBy: null,
  usedAt: null,
  ...extra,
})

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

function renderAt(path = '/admin') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <TooltipProvider>
        <Routes>
          <Route path="/admin" element={<Admin />} />
        </Routes>
        <Where />
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const rows = async (name: string) => within(await screen.findByRole('list', { name })).getAllByRole('listitem')
const openMenu = (name: string) =>
  void openResponsiveMenu(screen.getByRole('button', { name: `Aktionen für „${name}“` }))
const menuItems = () => screen.getAllByRole('menuitem').map((i) => i.textContent)
const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))

beforeEach(() => {
  setViewport(1200)
  catalog.me = { id: 1, name: 'Kolja', profilePicture: null, isAdmin: true }
  intersect = null
})
afterEach(() => vi.restoreAllMocks())

describe('Admin access', () => {
  it('shows NotFound to a non-admin without asking the admin API', () => {
    catalog.me = { id: 2, name: 'Mara', profilePicture: null, isAdmin: false }
    const list = vi.spyOn(foodly.admin, 'listUsers')
    renderAt()
    expect(screen.getByText('Seite nicht gefunden')).toBeTruthy()
    expect(list).not.toHaveBeenCalled()
  })

  it('shows NotFound, not an error, when the API answers 403 ADMIN_ONLY', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockRejectedValue(new ApiError('Admins only', 403, 'ADMIN_ONLY', true))
    renderAt()
    expect(await screen.findByText('Seite nicht gefunden')).toBeTruthy()
    expect(screen.queryByText('Personen konnten nicht geladen werden')).toBeNull()
  })

  it('shows another failure as a retryable error', async () => {
    const list = vi
      .spyOn(foodly.admin, 'listUsers')
      .mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL', true))
      .mockResolvedValue({ items: [user(1)], cursor: null })
    renderAt()
    expect(await screen.findByText('Personen konnten nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(await rows('Personen')).toHaveLength(1)
    expect(list).toHaveBeenCalledTimes(2)
  })
})

describe('Admin access from a dialog', () => {
  it('shows NotFound when a save meets 403 ADMIN_ONLY', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(2)], cursor: null })
    vi.spyOn(foodly.admin, 'disableUser').mockRejectedValue(new ApiError('Admins only', 403, 'ADMIN_ONLY', true))
    renderAt()
    await rows('Personen')
    openMenu('Mara')
    choose('Sperren')
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sperren' }))
    expect(await screen.findByText('Seite nicht gefunden')).toBeTruthy()
  })
})

describe('Admin tabs', () => {
  it('keeps the tab in the URL; people is the default without a parameter', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(1)], cursor: null })
    const groups = vi.spyOn(foodly.admin, 'listGroups').mockResolvedValue({ items: [group(4)], cursor: null })
    vi.spyOn(foodly.admin, 'listInvites').mockResolvedValue([invite('AAAA')])
    renderAt()
    await rows('Personen')
    expect(screen.getByTestId('where').textContent).toBe('/admin')

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Gruppen' }), { button: 0 })
    expect(await rows('Gruppen')).toHaveLength(1)
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=groups')
    expect(groups).toHaveBeenCalledWith('', 1)

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Einladungen' }), { button: 0 })
    expect(await rows('Einladungen')).toHaveLength(1)
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=invites')
  })

  it('opens the tab named in the URL', async () => {
    vi.spyOn(foodly.admin, 'listInvites').mockResolvedValue([])
    renderAt('/admin?tab=invites')
    expect(await screen.findByText('Noch keine Einladungen')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Einladungen' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('Admin ingredients', () => {
  const texts = [{ key: 'zwiebeln', text: 'Zwiebeln', lines: 3, recipes: 2, units: [] }]
  const usage = [{ ingredientId: 4, lines: 9, recipes: 7 }]

  it('opens on „Freitexte“; the tab and the view go into the URL and leave it with the tab', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(1)], cursor: null })
    const textsSpy = vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
    const usageSpy = vi.spyOn(foodly.admin, 'ingredientUsage').mockResolvedValue(usage)
    renderAt()
    await rows('Personen')

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Zutaten' }), { button: 0 })
    expect(await screen.findByRole('table', { name: 'Freitext-Gruppen' })).toBeTruthy()
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=ingredients')
    expect(screen.getByRole('radio', { name: 'Freitexte' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('radio', { name: 'Gemappt' }))
    expect(await screen.findByRole('table', { name: 'Verknüpfte Zutaten' })).toBeTruthy()
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=ingredients&view=mapped')
    expect(textsSpy).toHaveBeenCalledTimes(1)
    expect(usageSpy).toHaveBeenCalledTimes(1)

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Personen' }), { button: 0 })
    expect(screen.getByTestId('where').textContent).toBe('/admin')
  })

  it('drops the view’s sorting and filter with the view and with the tab', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(1)], cursor: null })
    vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
    vi.spyOn(foodly.admin, 'ingredientUsage').mockResolvedValue(usage)
    renderAt('/admin?tab=ingredients&view=mapped&sort=name&dir=desc&cat=obst')
    await screen.findByRole('button', { name: '1 Kategorie' })
    fireEvent.click(screen.getByRole('radio', { name: 'Freitexte' }))
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=ingredients')

    fireEvent.click(screen.getByRole('radio', { name: 'Gemappt' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Zutat' }))
    expect(screen.getByTestId('where').textContent).toBe('/admin?tab=ingredients&view=mapped&sort=name')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Personen' }), { button: 0 })
    expect(screen.getByTestId('where').textContent).toBe('/admin')
    // Admin.tsx can't import VIEW_PARAMS (the tab loads lazily); the two lists must stay the same.
    expect(TAB_PARAMS).toEqual(VIEW_PARAMS)
  })

  it('opens the view named in the URL, as after a reload', async () => {
    const textsSpy = vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
    vi.spyOn(foodly.admin, 'ingredientUsage').mockResolvedValue([])
    renderAt('/admin?tab=ingredients&view=mapped')
    expect(await screen.findByText('Noch keine verknüpften Zutaten.')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Zutaten' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Gemappt' }).getAttribute('aria-checked')).toBe('true')
    expect(textsSpy).not.toHaveBeenCalled()
  })

  it('shows NotFound when the analysis answers 403 ADMIN_ONLY, another failure with a retry', async () => {
    vi.spyOn(foodly.admin, 'ingredientTexts')
      .mockRejectedValueOnce(new ApiError('boom', 500, 'INTERNAL', true))
      .mockResolvedValue([])
    vi.spyOn(foodly.admin, 'ingredientUsage').mockRejectedValue(new ApiError('Admins only', 403, 'ADMIN_ONLY', true))
    renderAt('/admin?tab=ingredients')
    expect(await screen.findByText('Freitexte konnten nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(await screen.findByText('Keine Freitext-Zutaten – alles ist verknüpft.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Gemappt' }))
    expect(await screen.findByText('Seite nicht gefunden')).toBeTruthy()
  })
})

describe('Admin people', () => {
  it('shows name, email, since, counts and the disabled hint per row', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({
      items: [user(1), user(2, { disabledAt: '2026-11-01T09:00:00+00:00', recipeCount: 1, groupCount: 0 })],
      cursor: null,
    })
    renderAt()
    const [kolja, mara] = await rows('Personen')
    expect(kolja.textContent).toContain('Admin')
    expect(mara.textContent).toContain('Maragesperrt')
    expect(mara.textContent).toContain('p2@example.com')
    expect(mara.textContent).toContain('seit 01.10.2026 · 1 Rezept · 0 Gruppen')
  })

  it('searches by name or email and pages on when the list end comes into view', async () => {
    vi.stubGlobal('IntersectionObserver', CapturingIO)
    const list = vi
      .spyOn(foodly.admin, 'listUsers')
      .mockImplementation((q, page) =>
        Promise.resolve(
          q === 'mara'
            ? { items: [user(2)], cursor: null }
            : page === 1
              ? { items: [user(1)], cursor: 2 }
              : { items: [user(3)], cursor: null },
        ),
      )
    renderAt()
    expect(await rows('Personen')).toHaveLength(1)
    await act(async () => {
      intersect?.([{ isIntersecting: true } as IntersectionObserverEntry], null as unknown as IntersectionObserver)
    })
    expect((await rows('Personen')).map((r) => r.textContent?.slice(0, 5))).toEqual(['Kolja', 'Jonas'])
    expect(list).toHaveBeenLastCalledWith('', 2)

    fireEvent.change(screen.getByRole('textbox', { name: 'Name oder E-Mail suchen' }), { target: { value: 'mara ' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith('mara', 1))
    await waitFor(async () => expect((await rows('Personen')).map((r) => r.textContent?.slice(0, 4))).toEqual(['Mara']))
    vi.unstubAllGlobals()
  })

  it('does not show a row twice when a later page brings it again', async () => {
    vi.stubGlobal('IntersectionObserver', CapturingIO)
    vi.spyOn(foodly.admin, 'listUsers').mockImplementation((_q, page) =>
      Promise.resolve(
        page === 1 ? { items: [user(1), user(2)], cursor: 2 } : { items: [user(2), user(3)], cursor: null },
      ),
    )
    renderAt()
    await rows('Personen')
    await act(async () => {
      intersect?.([{ isIntersecting: true } as IntersectionObserverEntry], null as unknown as IntersectionObserver)
    })
    await waitFor(async () =>
      expect((await rows('Personen')).map((r) => r.textContent?.slice(0, 4))).toEqual(['Kolj', 'Mara', 'Jona']),
    )
    vi.unstubAllGlobals()
  })

  it('opens its dialogs as a bottom sheet on the phone', async () => {
    setViewport(390)
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(2)], cursor: null })
    renderAt()
    await rows('Personen')
    openMenu('Mara')
    // The menu is a sheet itself; the dialog follows once that has closed (#597).
    choose('Bearbeiten')
    const sheet = await screen.findByRole('dialog', { name: 'Person bearbeiten' })
    // The sheet's own „Schließen“ (the desktop dialog has none) and the name focused, not the ✕.
    expect(within(sheet).getByRole('button', { name: 'Schließen' })).toBeTruthy()
    expect(document.activeElement).toBe(within(sheet).getByLabelText('Name'))
  })

  it('has no „Sperren“ for the own account', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(1), user(2)], cursor: null })
    renderAt()
    await rows('Personen')
    openMenu('Kolja')
    expect(menuItems()).toEqual(['Bearbeiten', 'Passwort zurücksetzen'])
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    openMenu('Mara')
    expect(menuItems()).toEqual(['Bearbeiten', 'Passwort zurücksetzen', 'Sperren'])
  })

  it('edits name and email; a taken email is a field error', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(2)], cursor: null })
    const update = vi
      .spyOn(foodly.admin, 'updateUser')
      .mockRejectedValueOnce(new ApiError('email is already in use', 409, 'CONFLICT', true))
      .mockResolvedValue(user(2, { name: 'Mara B.', email: 'mara@example.com' }))
    renderAt()
    await rows('Personen')
    openMenu('Mara')
    choose('Bearbeiten')
    const dialog = await screen.findByRole('dialog', { name: 'Person bearbeiten' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' Mara B. ' } })
    fireEvent.change(within(dialog).getByLabelText('E-Mail'), { target: { value: 'mara@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    expect(await within(dialog).findByText('Diese E-Mail ist schon vergeben.')).toBeTruthy()
    expect(update).toHaveBeenCalledWith(2, { name: 'Mara B.', email: 'mara@example.com' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await rows('Personen'))[0].textContent).toContain('Mara B.mara@example.com')
  })

  it('resets the password and shows the temporary one once, with a copy button', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(2)], cursor: null })
    const reset = vi
      .spyOn(foodly.admin, 'resetPassword')
      .mockResolvedValue({ temporaryPassword: 'x7Kq2mPz9vLw4nRt8sYa' })
    renderAt()
    await rows('Personen')
    openMenu('Mara')
    choose('Passwort zurücksetzen')
    const confirm = await screen.findByRole('alertdialog', { name: 'Passwort zurücksetzen?' })
    expect(reset).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Zurücksetzen' }))

    const shown = await screen.findByRole('dialog', { name: 'Neues Passwort' })
    expect(reset).toHaveBeenCalledWith(2)
    expect(within(shown).getByText('x7Kq2mPz9vLw4nRt8sYa')).toBeTruthy()
    expect(within(shown).getByText(/nur jetzt angezeigt/)).toBeTruthy()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    fireEvent.click(within(shown).getByRole('button', { name: 'Passwort kopieren' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('x7Kq2mPz9vLw4nRt8sYa'))

    fireEvent.click(within(shown).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByText('x7Kq2mPz9vLw4nRt8sYa')).toBeNull())
  })

  it('disables and enables after a confirmation and updates the row', async () => {
    vi.spyOn(foodly.admin, 'listUsers').mockResolvedValue({ items: [user(2)], cursor: null })
    const disable = vi
      .spyOn(foodly.admin, 'disableUser')
      .mockResolvedValue(user(2, { disabledAt: '2026-12-17T09:00:00+00:00' }))
    const enable = vi.spyOn(foodly.admin, 'enableUser').mockResolvedValue(user(2))
    renderAt()
    await rows('Personen')
    openMenu('Mara')
    choose('Sperren')
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sperren' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(disable).toHaveBeenCalledWith(2)
    expect((await rows('Personen'))[0].textContent).toContain('gesperrt')

    openMenu('Mara')
    expect(menuItems()).toContain('Entsperren')
    choose('Entsperren')
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Entsperren' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(enable).toHaveBeenCalledWith(2)
    expect((await rows('Personen'))[0].textContent).not.toContain('gesperrt')
  })
})

describe('Admin groups', () => {
  beforeEach(() => {
    vi.spyOn(foodly.admin, 'listGroups').mockResolvedValue({ items: [group(4)], cursor: null })
  })

  it('shows name, owner, member and recipe count', async () => {
    renderAt('/admin?tab=groups')
    expect((await rows('Gruppen'))[0].textContent).toBe('Gruppe 4von Mara · 2 Mitglieder · 4 Rezepte')
  })

  it('renames', async () => {
    const rename = vi.spyOn(foodly.admin, 'renameGroup').mockResolvedValue(group(4, { name: 'WG' }))
    renderAt('/admin?tab=groups')
    await rows('Gruppen')
    openMenu('Gruppe 4')
    choose('Umbenennen')
    const dialog = await screen.findByRole('dialog', { name: 'Gruppe umbenennen' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' WG ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rename).toHaveBeenCalledWith(4, 'WG')
    expect((await rows('Gruppen'))[0].textContent).toContain('WG')
  })

  it('replaces the members', async () => {
    const members = vi.spyOn(foodly.admin, 'setGroupMembers').mockResolvedValue(group(4, { memberIds: [] }))
    renderAt('/admin?tab=groups')
    await rows('Gruppen')
    openMenu('Gruppe 4')
    choose('Mitglieder bearbeiten')
    const dialog = await screen.findByRole('dialog', { name: 'Mitglieder bearbeiten' })
    // The owner is not „du“ here: the admin edits someone else's group.
    expect(within(dialog).queryByText('(du)')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /Jonas entfernen/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(members).toHaveBeenCalledWith(4, [])
    expect((await rows('Gruppen'))[0].textContent).toContain('1 Mitglied ·')
  })

  it('changes the owner; the 422 for a non-member is a field error', async () => {
    const owner = vi
      .spyOn(foodly.admin, 'setGroupOwner')
      .mockRejectedValueOnce(new ApiError('the new owner must be a member', 422, 'UNPROCESSABLE', true))
      .mockResolvedValue(group(4, { ownerId: 3, memberIds: [2] }))
    renderAt('/admin?tab=groups')
    await rows('Gruppen')
    openMenu('Gruppe 4')
    choose('Besitzer wechseln')
    const dialog = await screen.findByRole('dialog', { name: 'Besitzer wechseln' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Übertragen' }))
    expect(within(dialog).getByText('Wähle ein Mitglied aus.')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Neuer Besitzer' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Jonas' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Übertragen' }))
    expect(await within(dialog).findByText('Neuer Besitzer muss Mitglied sein.')).toBeTruthy()
    expect(owner).toHaveBeenCalledWith(4, 3)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Übertragen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await rows('Gruppen'))[0].textContent).toContain('von Jonas')
  })

  it('deletes after a confirmation that names the shared recipes', async () => {
    const remove = vi.spyOn(foodly.admin, 'deleteGroup').mockResolvedValue(undefined)
    renderAt('/admin?tab=groups')
    await rows('Gruppen')
    openMenu('Gruppe 4')
    choose('Löschen')
    const confirm = await screen.findByRole('alertdialog', { name: '„Gruppe 4“ löschen?' })
    expect(confirm.textContent).toContain(
      '4 Rezepte sind mit der Gruppe geteilt. Freigaben an diese Gruppe fallen weg.',
    )
    fireEvent.click(within(confirm).getByRole('button', { name: 'Löschen' }))
    expect(await screen.findByText('Noch keine Gruppen')).toBeTruthy()
    expect(remove).toHaveBeenCalledWith(4)
  })
})

describe('Admin invites', () => {
  it('lists open codes first; a used one says by whom and has no menu', async () => {
    vi.spyOn(foodly.admin, 'listInvites').mockResolvedValue([
      invite('USED1', { usedBy: 2, usedAt: '2026-10-03T09:00:00+00:00', note: 'Familie' }),
      invite('OPEN1'),
    ])
    renderAt('/admin?tab=invites')
    const [open, used] = await rows('Einladungen')
    expect(open.textContent).toContain('OPEN1')
    expect(used.textContent).toBe('USED1Familieerstellt am 02.10.2026 · benutzt von Mara am 03.10.2026')
    expect(within(used).queryByRole('button')).toBeNull()
    expect(within(open).getByRole('button', { name: 'Aktionen für „OPEN1“' })).toBeTruthy()
  })

  it('creates codes and shows them as copyable registration links', async () => {
    vi.spyOn(foodly.admin, 'listInvites').mockResolvedValue([])
    const create = vi
      .spyOn(foodly.admin, 'createInvites')
      .mockResolvedValue([invite('NEW1', { note: 'WG' }), invite('NEW2', { note: 'WG' })])
    renderAt('/admin?tab=invites')
    await screen.findByText('Noch keine Einladungen')
    fireEvent.click(screen.getByRole('button', { name: 'Einladung erstellen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Einladung erstellen' })
    fireEvent.change(within(dialog).getByLabelText('Anzahl (1–20)'), { target: { value: '21' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }))
    expect(within(dialog).getByText('Zwischen 1 und 20.')).toBeTruthy()
    expect(create).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText('Anzahl (1–20)'), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText('Notiz (optional)'), { target: { value: ' WG ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }))
    const done = await screen.findByRole('dialog', { name: '2 Einladungen erstellt' })
    expect(create).toHaveBeenCalledWith({ count: 2, note: 'WG' })
    const links = within(within(done).getByRole('list', { name: 'Einladungslinks' })).getAllByRole('listitem')
    expect(links.map((l) => within(l).getByText(/register/).textContent)).toEqual([
      `${window.location.origin}/register?code=NEW1`,
      `${window.location.origin}/register?code=NEW2`,
    ])
    expect(within(links[0]).getByRole('button', { name: 'Link NEW1 kopieren' })).toBeTruthy()
    fireEvent.click(within(done).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await rows('Einladungen')).toHaveLength(2)
  })

  it('deletes an unused code after a confirmation', async () => {
    vi.spyOn(foodly.admin, 'listInvites').mockResolvedValue([invite('OPEN1'), invite('OPEN2')])
    const remove = vi.spyOn(foodly.admin, 'deleteInvite').mockResolvedValue(undefined)
    renderAt('/admin?tab=invites')
    await rows('Einladungen')
    openMenu('OPEN1')
    choose('Löschen')
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(remove).toHaveBeenCalledWith('OPEN1')
    expect((await rows('Einladungen')).map((r) => r.textContent?.slice(0, 5))).toEqual(['OPEN2'])
  })
})
