import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { ShareRecipeDialog } from './ShareRecipeDialog'
import { foodly, ApiError } from '../../api'
import { membersOf } from '../../api/views'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import type { Group, Recipe, RecipeCategoryAccess, RecipeMembers, ShareInvite, User } from '../../api/protocol'

const USERS: User[] = [
  { id: 1, name: 'Kolja', profilePicture: null },
  { id: 2, name: 'Mara', profilePicture: null },
  { id: 3, name: 'Jonas', profilePicture: null },
  { id: 4, name: 'Lena', profilePicture: null },
]
// The users the catalog has loaded; anyone else is still being looked up (no name, not settled).
const catalog = vi.hoisted(() => ({ knows: new Set<number>() }))
const userById = (id: number) => (catalog.knows.has(id) ? USERS.find((u) => u.id === id) : undefined)

const me = vi.hoisted(() => ({ id: 1 }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => me.id,
  useTags: () => ({ byId: {} }),
  useUserLookup: (id: number) => ({ user: userById(id), unknown: false }),
  useUsersSettled: (ids: number[]) => ({
    users: ids.flatMap((id) => userById(id) ?? []),
    settled: ids.every((id) => catalog.knows.has(id)),
  }),
}))

const shareLink = vi.hoisted(() => vi.fn<(options: { url: string; title?: string }) => Promise<void>>())
vi.mock('../../lib/shareLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/shareLink')>()),
  shareLink,
}))

const toast = vi.hoisted(() => ({ success: vi.fn() }))
vi.mock('@postxl/ui-components', async (original) => ({
  ...(await original<typeof import('@postxl/ui-components')>()),
  toast,
}))

const offline = vi.hoisted(() => ({ value: false }))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => offline.value }))

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Suppe',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...over,
  }
}

// The recipe's lists on the server: the dialog's PUTs change them, a test can change them behind its back.
let server: RecipeMembers

function renderDialog(r: Recipe = recipe()) {
  server = membersOf(r)
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const onTransferred = vi.fn()
  render(
    <TooltipProvider>
      <ShareRecipeDialog open onClose={onClose} recipe={r} onSaved={onSaved} onTransferred={onTransferred} />
    </TooltipProvider>,
  )
  return { onClose, onSaved, onTransferred }
}

const members = (over: Partial<RecipeMembers> = {}): RecipeMembers => ({
  editors: [],
  viewers: [],
  editorGroups: [],
  viewerGroups: [],
  ...over,
})

const searchField = () => screen.getByLabelText('Person hinzufügen') as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: 'Speichern' })
const accessList = () => screen.getByText('Zugriff').parentElement!

async function addPerson(term: string, name: string) {
  fireEvent.change(searchField(), { target: { value: term } })
  fireEvent.click(await screen.findByRole('button', { name: `${name} hinzufügen` }, { timeout: 2000 }))
}

// Radix Select opens on pointerdown, which jsdom can't drive; the keyboard opens it the same way.
async function chooseRole(name: string, role: 'Bearbeiter' | 'Betrachter') {
  const trigger = screen.getByRole('combobox', { name: `Rolle von ${name}` })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${role}`) }))
}

const chooseKind = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))

let setEditors: ReturnType<typeof vi.spyOn>
let setViewers: ReturnType<typeof vi.spyOn>
let setGroupShares: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  toast.success.mockClear()
  shareLink.mockReset().mockResolvedValue(undefined)
  setViewport(1200)
  offline.value = false
  me.id = 1
  catalog.knows = new Set(USERS.map((u) => u.id))
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  vi.spyOn(foodly, 'listPublicLinks').mockResolvedValue([])
  vi.spyOn(foodly, 'recipeAccess').mockResolvedValue([])
  vi.spyOn(foodly.invites, 'list').mockResolvedValue([])
  vi.spyOn(foodly, 'searchUsers').mockImplementation((q: string) =>
    Promise.resolve(USERS.filter((u) => u.id !== 1 && u.name.toLowerCase().includes(q.toLowerCase()))),
  )
  vi.spyOn(foodly, 'getRecipeShares').mockImplementation(() => Promise.resolve(server))
  const without = (ids: number[], gone: number[]) => ids.filter((id) => !gone.includes(id))
  setEditors = vi.spyOn(foodly, 'setEditors').mockImplementation((_id, ids) => {
    server = { ...server, editors: ids, viewers: without(server.viewers, ids) }
    return Promise.resolve(server)
  })
  setViewers = vi.spyOn(foodly, 'setViewers').mockImplementation((_id, ids) => {
    server = { ...server, viewers: ids, editors: without(server.editors, ids) }
    return Promise.resolve(server)
  })
  setGroupShares = vi.spyOn(foodly, 'setGroupShares').mockImplementation((_id, input) => {
    server = { ...server, editorGroups: input.editors, viewerGroups: input.viewers }
    return Promise.resolve(server)
  })
})
afterEach(() => vi.restoreAllMocks())

describe('ShareRecipeDialog', () => {
  it('shows the owner first and the empty hint', () => {
    renderDialog()
    expect(screen.getByRole('heading', { name: 'Rezept teilen' })).toBeTruthy()
    const rows = within(accessList()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('Kolja (du)')
    expect(rows[0].textContent).toContain('Besitzer')
    screen.getByText('Noch mit niemandem geteilt.')
  })

  it('focuses the search on the desktop', async () => {
    renderDialog()
    await waitFor(() => expect(document.activeElement).toBe(searchField()))
  })

  // AC 2
  it('adds a found person, makes them Bearbeiter and saves one PUT per list', async () => {
    const { onClose, onSaved } = renderDialog(recipe({ viewers: [3] }))
    await addPerson('ma', 'Mara')
    expect(searchField().value).toBe('')
    expect(document.activeElement).toBe(searchField())
    await screen.findByText('Mara hinzugefügt')
    // Picking a hit must not submit the form around it.
    expect(onClose).not.toHaveBeenCalled()
    await chooseRole('Mara', 'Bearbeiter')
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setEditors).toHaveBeenCalledTimes(1)
    expect(setEditors).toHaveBeenCalledWith(5, [2])
    expect(setViewers).toHaveBeenCalledTimes(1)
    expect(setViewers).toHaveBeenCalledWith(5, [3])
    expect(setEditors.mock.invocationCallOrder[0]).toBeLessThan(setViewers.mock.invocationCallOrder[0])
    expect(onSaved).toHaveBeenLastCalledWith(members({ editors: [2], viewers: [3] }))
  })

  it('shows a person picked from the search by name at once, without blanking the list', async () => {
    catalog.knows.delete(4)
    renderDialog(recipe({ viewers: [2] }))
    await addPerson('le', 'Lena')
    screen.getByRole('combobox', { name: 'Rolle von Lena' })
    screen.getByRole('combobox', { name: 'Rolle von Mara' })
    expect(screen.queryByText('Personen werden geladen')).toBeNull()
  })

  it('shows skeletons until the names of the people already in have loaded', () => {
    catalog.knows.delete(2)
    renderDialog(recipe({ viewers: [2] }))
    screen.getByText('Personen werden geladen')
    expect(screen.queryByRole('combobox', { name: /^Rolle von/ })).toBeNull()
  })

  it('explains each role in the open select', async () => {
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    expect((await screen.findByRole('option', { name: /^Bearbeiter/ })).textContent).toBe(
      'BearbeiterKann das Rezept ändern',
    )
    expect(screen.getByRole('option', { name: /^Betrachter/ }).textContent).toBe(
      'BetrachterKann das Rezept nur ansehen',
    )
  })

  it('waits for 2 characters and hides people who are already in', async () => {
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.change(searchField(), { target: { value: 'a' } })
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(foodly.searchUsers).not.toHaveBeenCalled()
    fireEvent.change(searchField(), { target: { value: 'na' } })
    await screen.findByRole('button', { name: 'Jonas hinzufügen' }, { timeout: 2000 })
    expect(screen.queryByRole('button', { name: 'Mara hinzufügen' })).toBeNull()
  })

  it('says when nobody is found and offers a retry when the search fails', async () => {
    renderDialog()
    fireEvent.change(searchField(), { target: { value: 'zz' } })
    await screen.findByText('Niemand gefunden', undefined, { timeout: 2000 })
    vi.mocked(foodly.searchUsers).mockRejectedValueOnce(new Error('down'))
    fireEvent.change(searchField(), { target: { value: 'le' } })
    await screen.findByText('Suche fehlgeschlagen.', undefined, { timeout: 2000 })
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await screen.findByRole('button', { name: 'Lena hinzufügen' }, { timeout: 2000 })
  })

  it('Enter in the search takes the first hit and never saves', async () => {
    const { onClose } = renderDialog()
    fireEvent.keyDown(searchField(), { key: 'Enter' })
    fireEvent.change(searchField(), { target: { value: 'na' } })
    await screen.findByRole('button', { name: 'Jonas hinzufügen' }, { timeout: 2000 })
    fireEvent.keyDown(searchField(), { key: 'Enter' })
    await screen.findByText('Jonas hinzugefügt')
    expect(onClose).not.toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
  })

  it('moves through the hits with the arrow keys', async () => {
    renderDialog()
    fireEvent.change(searchField(), { target: { value: 'na' } })
    const first = await screen.findByRole('button', { name: 'Jonas hinzufügen' }, { timeout: 2000 })
    fireEvent.keyDown(searchField(), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Lena hinzufügen' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(searchField())
  })

  it('has no group section while the groups fail to load', async () => {
    vi.mocked(foodly.listGroups).mockRejectedValue(new Error('down'))
    renderDialog()
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(screen.queryByText('Gruppe hinzufügen')).toBeNull()
  })

  // AC 4
  it('removes a person and saves lists without them', async () => {
    const { onClose } = renderDialog(recipe({ editors: [2], viewers: [3, 4] }))
    fireEvent.click(screen.getByRole('button', { name: 'Jonas entfernen' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Lena entfernen' })))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setEditors).toHaveBeenCalledWith(5, [2])
    expect(setViewers).toHaveBeenCalledWith(5, [4])
  })

  it('sorts Bearbeiter before Betrachter, by name, and keeps new people at the bottom', async () => {
    renderDialog(recipe({ editors: [3], viewers: [2] }))
    await addPerson('le', 'Lena')
    const names = within(accessList())
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '')
    expect(names.map((n) => /Kolja|Jonas|Mara|Lena/.exec(n)?.[0])).toEqual(['Kolja', 'Jonas', 'Mara', 'Lena'])
  })

  // #513
  it('shares the recipe link without saving or closing', () => {
    const { onClose } = renderDialog()
    const button = screen.getByRole('button', { name: 'Link zum Rezept' })
    expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Nur für Personen mit Zugriff',
    )
    fireEvent.click(button)
    expect(shareLink).toHaveBeenCalledWith({ url: `${window.location.origin}/recipes/5`, title: 'Suppe' })
    expect(setEditors).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shares with the tag name in the title, never a variant id (#766)', () => {
    renderDialog(recipe({ name: 'Suppe {Vegan~fluent:1f331}' }))
    fireEvent.click(screen.getByRole('button', { name: 'Link zum Rezept' }))
    expect(shareLink).toHaveBeenCalledWith({ url: `${window.location.origin}/recipes/5`, title: 'Suppe Vegan' })
  })

  it('cancel sends nothing', () => {
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(onClose).toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
    expect(setViewers).not.toHaveBeenCalled()
  })

  it('Escape closes the dialog', () => {
    const { onClose } = renderDialog()
    fireEvent.keyDown(searchField(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('Speichern without a change just closes', () => {
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(saveButton())
    expect(onClose).toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
  })

  it('keeps a demoted editor in the editors PUT so the viewers PUT moves them over', async () => {
    const { onClose } = renderDialog(recipe({ editors: [2] }))
    await chooseRole('Mara', 'Betrachter')
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setEditors).toHaveBeenCalledWith(5, [2])
    expect(setViewers).toHaveBeenCalledWith(5, [2])
  })

  // AC 5
  it('shows an error and keeps the dialog and the input when saving fails', async () => {
    setViewers.mockRejectedValueOnce(new Error('boom'))
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Speichern hat nicht geklappt. Bitte versuch es noch einmal.',
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByText('Mara')).toBeNull()
    screen.getByText('Noch mit niemandem geteilt.')
  })

  it('after a half-done save, the next save compares against what the server holds', async () => {
    const { onClose, onSaved } = renderDialog(recipe({ viewers: [2] }))
    await chooseRole('Mara', 'Bearbeiter')
    setViewers.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(saveButton())
    await screen.findByRole('alert')
    // The head already shows Mara as editor: that part is on the server.
    expect(onSaved).toHaveBeenCalledWith(members({ editors: [2] }))
    // Back to Betrachter: a real change against the server, so both PUTs go out again (Mara keeps her date).
    await chooseRole('Mara', 'Betrachter')
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setEditors).toHaveBeenLastCalledWith(5, [2])
    expect(setViewers).toHaveBeenLastCalledWith(5, [2])
  })

  it('offers only Schließen when the recipe is no longer mine', async () => {
    setEditors.mockRejectedValueOnce(new ApiError('Access denied', 403, 'FORBIDDEN', true))
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    expect((await screen.findByRole('alert')).textContent).toBe('Du kannst dieses Rezept nicht mehr teilen.')
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Schließen' })))
  })

  it('locks Speichern offline and says why', () => {
    offline.value = true
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    screen.getByText('Teilen geht nur online.')
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(saveButton())
    expect(setEditors).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stays open when the network drops and locks Speichern', () => {
    const r = recipe({ viewers: [2] })
    const { rerender } = render(
      <TooltipProvider>
        <ShareRecipeDialog open onClose={vi.fn()} recipe={r} onSaved={vi.fn()} onTransferred={vi.fn()} />
      </TooltipProvider>,
    )
    expect(saveButton().getAttribute('aria-disabled')).toBeNull()
    offline.value = true
    rerender(
      <TooltipProvider>
        <ShareRecipeDialog open onClose={vi.fn()} recipe={r} onSaved={vi.fn()} onTransferred={vi.fn()} />
      </TooltipProvider>,
    )
    screen.getByRole('heading', { name: 'Rezept teilen' })
    screen.getByText('Teilen geht nur online.')
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('locks everything while saving', async () => {
    let finish!: () => void
    setEditors.mockImplementationOnce(() => new Promise((r) => (finish = () => r(members()))))
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveButton().getAttribute('aria-disabled')).toBe('true'))
    expect(searchField().disabled).toBe(true)
    fireEvent.keyDown(saveButton(), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    finish()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  // AC 6 (phone)
  it('opens as a bottom sheet on the phone, on touch without focusing the search', async () => {
    setViewport(390)
    setCoarsePointer(true)
    onTestFinished(() => setCoarsePointer(false))
    renderDialog()
    const sheet = await screen.findByRole('dialog', { name: 'Rezept teilen' })
    expect(sheet.querySelector('[data-vaul-handle]')).toBeTruthy()
    expect(document.activeElement).not.toBe(searchField())
    screen.getByRole('button', { name: 'Abbrechen' })
  })

  it('on the phone a failed save shows beside the buttons, outside the scroll region (#655)', async () => {
    setViewport(390)
    setViewers.mockRejectedValueOnce(new Error('boom'))
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    const alert = await screen.findByRole('alert')
    expect(alert.closest('form')).toBeNull()
    expect(alert.parentElement?.contains(saveButton())).toBe(true)
  })
})

describe('ShareRecipeDialog: Zum Besitzer machen (#553)', () => {
  const openRoleMenu = async (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: `Rolle von ${name}` }), { key: 'Enter' })
    await screen.findByRole('option', { name: /^Bearbeiter/ })
  }
  const makeOwnerOption = () => screen.queryByRole('option', { name: 'Zum Besitzer machen' })
  const handedOver = (): Recipe => recipe({ owner: 2, editors: [1] })

  it('offers it only for editors the server knows, not for viewers or people just made editors', async () => {
    renderDialog(recipe({ editors: [2], viewers: [3] }))
    await openRoleMenu('Mara')
    expect(makeOwnerOption()).toBeTruthy()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())

    await openRoleMenu('Jonas')
    expect(makeOwnerOption()).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /^Bearbeiter/ }))
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    await openRoleMenu('Jonas')
    expect(makeOwnerOption()).toBeNull()
  })

  it('is disabled offline', async () => {
    offline.value = true
    renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    expect(makeOwnerOption()!.getAttribute('aria-disabled')).toBe('true')
  })

  it('asks first; Abbrechen changes nothing', async () => {
    const transfer = vi.spyOn(foodly, 'transferOwnership')
    const { onClose, onTransferred } = renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText(/wird Besitzer von/).textContent).toBe(
      'Mara wird Besitzer von ‚Suppe‘. Du bleibst Bearbeiter. Rückgängig machen kann das danach nur Mara.',
    )
    fireEvent.click(within(confirm).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(transfer).not.toHaveBeenCalled()
    expect(onTransferred).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('combobox', { name: 'Rolle von Mara' }).textContent).toBe('Bearbeiter')
  })

  it('hands the recipe over, says so and passes the new recipe on', async () => {
    const transfer = vi.spyOn(foodly, 'transferOwnership').mockResolvedValue(handedOver())
    const { onClose, onTransferred } = renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Zum Besitzer machen' }))
    await waitFor(() => expect(onTransferred).toHaveBeenCalledWith(handedOver()))
    expect(transfer).toHaveBeenCalledWith(5, 2)
    expect(toast.success).toHaveBeenCalledWith('Mara ist jetzt Besitzer')
    expect(onClose).toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
  })

  it('warns that unsaved changes go', async () => {
    renderDialog(recipe({ editors: [2], viewers: [3] }))
    fireEvent.click(screen.getByRole('button', { name: 'Jonas entfernen' }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    within(await screen.findByRole('alertdialog')).getByText(/Nicht gespeicherte Änderungen gehen verloren\./)
  })

  it('shows an error in the confirmation and stays open', async () => {
    vi.spyOn(foodly, 'transferOwnership').mockRejectedValueOnce(new ApiError('nope', 422, 'UNPROCESSABLE', true))
    const { onClose, onTransferred } = renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    const confirm = await screen.findByRole('alertdialog')
    const go = within(confirm).getByRole('button', { name: 'Zum Besitzer machen' })
    fireEvent.click(go)
    expect((await within(confirm).findByRole('alert')).textContent).toBe(
      'Das hat nicht geklappt. Bitte versuch es noch einmal.',
    )
    await waitFor(() => expect(go.getAttribute('aria-disabled')).toBeNull())
    expect(onTransferred).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([403, 404])('after %i closes the confirmation and leaves only Schließen', async (status) => {
    vi.spyOn(foodly, 'transferOwnership').mockRejectedValueOnce(new ApiError('gone', status, 'FORBIDDEN', true))
    const { onTransferred } = renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Zum Besitzer machen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('alert').textContent).toBe('Du kannst dieses Rezept nicht mehr teilen.')
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    screen.getByRole('button', { name: 'Schließen' })
    expect(onTransferred).not.toHaveBeenCalled()
  })

  it('locks the confirmation when the network drops while it is open', async () => {
    const transfer = vi.spyOn(foodly, 'transferOwnership')
    const r = recipe({ editors: [2] })
    const props = { open: true, onClose: vi.fn(), recipe: r, onSaved: vi.fn(), onTransferred: vi.fn() }
    const { rerender } = render(
      <TooltipProvider>
        <ShareRecipeDialog {...props} />
      </TooltipProvider>,
    )
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    const confirm = await screen.findByRole('alertdialog')
    offline.value = true
    rerender(
      <TooltipProvider>
        <ShareRecipeDialog {...props} />
      </TooltipProvider>,
    )
    within(confirm).getByText('Teilen geht nur online.')
    const go = within(confirm).getByRole('button', { name: 'Zum Besitzer machen' })
    expect(go.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(go)
    expect(transfer).not.toHaveBeenCalled()
  })

  it('puts the focus back on the role menu after Abbrechen', async () => {
    renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Rolle von Mara' })))
  })

  it('is locked while the lists are being saved', async () => {
    setEditors.mockImplementationOnce(() => new Promise(() => {}))
    renderDialog(recipe({ editors: [2], viewers: [3] }))
    fireEvent.click(screen.getByRole('button', { name: 'Jonas entfernen' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveButton().getAttribute('aria-disabled')).toBe('true'))
    expect(screen.getByRole('combobox', { name: 'Rolle von Mara' }).hasAttribute('disabled')).toBe(true)
  })

  it('works the same in the bottom sheet on the phone', async () => {
    setViewport(390)
    vi.spyOn(foodly, 'transferOwnership').mockResolvedValue(handedOver())
    const { onTransferred } = renderDialog(recipe({ editors: [2] }))
    await openRoleMenu('Mara')
    fireEvent.click(makeOwnerOption()!)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Zum Besitzer machen' }))
    await waitFor(() => expect(onTransferred).toHaveBeenCalledWith(handedOver()))
  })
})

// #600
describe('ShareRecipeDialog: groups', () => {
  const wg: Group = { id: 7, name: 'WG', owner: 4, members: [1, 2, 3] }
  const duo: Group = { id: 8, name: 'Duo', owner: 1, members: [3] }
  const rowOf = (name: string) => within(accessList()).getByText(name).closest('li')!

  beforeEach(() => {
    vi.mocked(foodly.listGroups).mockResolvedValue([duo, wg])
  })

  it('adds a group as one entry with its member count and saves only the group lists', async () => {
    const { onClose, onSaved } = renderDialog(recipe({ viewers: [3], editorGroups: [8] }))
    fireEvent.click(await screen.findByRole('button', { name: 'WG' }))
    await screen.findByText('Gruppe WG hinzugefügt')
    expect(rowOf('WG').textContent).toContain('4 Mitglieder')
    // Not resolved into its people, and no longer offered.
    expect(within(accessList()).queryByText('Mara')).toBeNull()
    expect(screen.queryByRole('button', { name: 'WG' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'WG entfernen' })))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setGroupShares).toHaveBeenCalledTimes(1)
    expect(setGroupShares).toHaveBeenCalledWith(5, { editors: [8], viewers: [7] })
    expect(setEditors).not.toHaveBeenCalled()
    expect(setViewers).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenLastCalledWith(members({ viewers: [3], editorGroups: [8], viewerGroups: [7] }))
  })

  it('changes a group’s role and takes one out', async () => {
    const { onClose } = renderDialog(recipe({ viewerGroups: [7, 8] }))
    await screen.findByText('WG')
    await chooseRole('WG', 'Bearbeiter')
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Duo entfernen' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setGroupShares).toHaveBeenCalledWith(5, { editors: [7], viewers: [] })
  })

  it('saves the groups last, after the people', async () => {
    const { onClose } = renderDialog(recipe({ viewers: [2], viewerGroups: [7] }))
    await screen.findByText('WG')
    fireEvent.click(screen.getByRole('button', { name: 'WG entfernen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setViewers.mock.invocationCallOrder[0]).toBeLessThan(setGroupShares.mock.invocationCallOrder[0])
  })

  it('keeps shares that came in after the recipe was read, also on a second try', async () => {
    // An offline copy from before group shares: no group fields at all.
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    server = members({ editors: [4], viewers: [2, 3], editorGroups: [98], viewerGroups: [99] })
    await addPerson('jo', 'Jonas')
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'WG' }))
    setGroupShares.mockRejectedValueOnce(new Error('down'))
    fireEvent.click(saveButton())
    await screen.findByRole('alert')
    expect(setEditors).toHaveBeenCalledWith(5, [4])
    expect(setViewers).toHaveBeenCalledWith(5, [3])
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setGroupShares).toHaveBeenLastCalledWith(5, { editors: [98], viewers: [99, 7] })
    expect(server).toEqual(members({ editors: [4], viewers: [3], editorGroups: [98], viewerGroups: [99, 7] }))
  })

  it('says when a person has access through a group, too', async () => {
    renderDialog(recipe({ editors: [2], viewers: [3], viewerGroups: [7, 8] }))
    await screen.findByText('WG')
    expect(rowOf('Mara').textContent).toContain('auch über Gruppe WG')
    expect(rowOf('Jonas').textContent).toContain('auch über die Gruppen Duo, WG')
  })

  it('shows a group I am not in without its name; it can go, but not change its role', async () => {
    renderDialog(recipe({ viewerGroups: [99] }))
    await screen.findByText('Andere Gruppe')
    expect(screen.queryByRole('combobox', { name: 'Rolle von Andere Gruppe' })).toBeNull()
    screen.getByRole('button', { name: 'Andere Gruppe entfernen' })
  })
})

describe('ShareRecipeDialog: by role', () => {
  const wg: Group = { id: 7, name: 'WG', owner: 4, members: [1, 2, 3] }
  const HINT = 'Du kannst weitere Personen zum Ansehen einladen. Entfernen können Besitzer und Bearbeiter.'
  const openRoleMenu = async (name: string) => {
    fireEvent.keyDown(await screen.findByRole('combobox', { name: `Rolle von ${name}` }), { key: 'Enter' })
    await screen.findByRole('option', { name: /^Bearbeiter/ })
  }

  beforeEach(() => {
    vi.mocked(foodly.listGroups).mockResolvedValue([wg])
  })

  it('owner: changes everything and hands the recipe on', async () => {
    renderDialog(recipe({ editors: [2], viewers: [3], myRole: 'owner' }))
    expect(screen.queryByText(HINT)).toBeNull()
    screen.getByRole('button', { name: 'Jonas entfernen' })
    await openRoleMenu('Mara')
    screen.getByRole('option', { name: 'Zum Besitzer machen' })
  })

  it('editor: changes everything but the owner and their own row, no „Zum Besitzer machen“', async () => {
    me.id = 3
    renderDialog(recipe({ editors: [2, 3], viewers: [4], myRole: 'editor' }))
    expect(screen.queryByText(HINT)).toBeNull()
    expect(within(accessList()).getAllByRole('listitem')[0].textContent).toBe('KKoljaBesitzer')
    expect(screen.getByText('(du)').closest('li')!.textContent).toContain('Jonas')
    expect(screen.queryByRole('button', { name: 'Jonas entfernen' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Rolle von Jonas' })).toBeNull()
    screen.getByRole('button', { name: 'Lena entfernen' })
    screen.getByRole('button', { name: 'Mara entfernen' })
    await openRoleMenu('Mara')
    expect(screen.queryByRole('option', { name: 'Zum Besitzer machen' })).toBeNull()
  })

  it('editor only through a group: may change everything, too', async () => {
    me.id = 3
    renderDialog(recipe({ viewers: [4], editorGroups: [7], myRole: 'editor' }))
    await screen.findByRole('button', { name: 'Lena entfernen' })
  })

  describe('viewer', () => {
    const shared = (over: Partial<Recipe> = {}) =>
      recipe({ editors: [2], viewers: [3], editorGroups: [98], viewerGroups: [99], myRole: 'viewer', ...over })
    beforeEach(() => {
      me.id = 3
    })

    it('sees the list read-only, with the hint', async () => {
      renderDialog(shared())
      screen.getByText(HINT)
      await screen.findAllByText('Andere Gruppe')
      expect(within(accessList()).getAllByRole('listitem')).toHaveLength(5)
      expect(screen.queryByRole('button', { name: /entfernen$/ })).toBeNull()
      expect(screen.queryByRole('combobox')).toBeNull()
    })

    it('adds a person: the request keeps everyone who is in by now', async () => {
      const { onClose } = renderDialog(shared())
      // Someone (5) joined since the recipe was opened.
      server = { ...server, viewers: [3, 5] }
      await addPerson('le', 'Lena')
      expect(screen.queryByRole('combobox')).toBeNull()
      fireEvent.click(saveButton())
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(setViewers).toHaveBeenCalledWith(5, [3, 5, 4])
      expect(setEditors).not.toHaveBeenCalled()
      expect(setGroupShares).not.toHaveBeenCalled()
    })

    it('adds a group as Betrachter: the other groups stay as they are', async () => {
      const { onClose } = renderDialog(shared())
      fireEvent.click(await screen.findByRole('button', { name: 'WG' }))
      fireEvent.click(saveButton())
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(setGroupShares).toHaveBeenCalledWith(5, { editors: [98], viewers: [99, 7] })
      expect(setViewers).not.toHaveBeenCalled()
    })

    it('can take a new entry out again before saving', async () => {
      renderDialog(shared())
      await addPerson('le', 'Lena')
      fireEvent.click(screen.getByRole('button', { name: 'Lena entfernen' }))
      expect(within(accessList()).queryByText('Lena')).toBeNull()
    })

    it('leaves someone alone who became an editor meanwhile', async () => {
      const { onClose } = renderDialog(shared())
      server = { ...server, editors: [2, 4] }
      await addPerson('le', 'Lena')
      fireEvent.click(saveButton())
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(setViewers).not.toHaveBeenCalled()
    })
  })
})

describe('public links (#516)', () => {
  it.each(['owner', 'editor'] as const)('are managed by an %s, without saving the dialog', async (myRole) => {
    const create = vi
      .spyOn(foodly, 'createPublicLink')
      .mockResolvedValue({ id: 1, token: 'neu', createdAt: '', createdBy: 1, expiresAt: null })
    const { onClose } = renderDialog(recipe({ owner: myRole === 'owner' ? 1 : 2, myRole }))
    chooseKind('Öffentlicher Link')
    fireEvent.click(await screen.findByRole('button', { name: 'Link erzeugen' }))
    expect(await screen.findByText('läuft nicht ab')).toBeTruthy()
    expect(create).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
  })

  it('stay hidden from a viewer', async () => {
    renderDialog(recipe({ owner: 2, viewers: [1], myRole: 'viewer' }))
    await screen.findByText('Zugriff')
    expect(screen.queryByText('Öffentlicher Link')).toBeNull()
    expect(foodly.listPublicLinks).not.toHaveBeenCalled()
  })
})

describe('kinds of sharing (#874)', () => {
  const invite = (over: Partial<ShareInvite> = {}): ShareInvite => ({
    id: 1,
    token: 'abc',
    role: 'viewer',
    createdAt: '',
    createdBy: 1,
    expiresAt: null,
    maxUses: null,
    uses: 0,
    ...over,
  })
  const HINT = 'Es gibt noch aktive Einladungslinks.'

  it.each(['owner', 'editor'] as const)('%s: all three', (myRole) => {
    renderDialog(recipe({ owner: myRole === 'owner' ? 1 : 2, myRole }))
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Personen und Gruppen',
      'Einladungslink',
      'Öffentlicher Link',
    ])
    expect(screen.getByRole('radio', { name: 'Personen und Gruppen' }).getAttribute('aria-checked')).toBe('true')
  })

  it('viewer: people and groups only, without a choice', async () => {
    renderDialog(recipe({ owner: 2, viewers: [1], myRole: 'viewer' }))
    await screen.findByText('Zugriff')
    expect(screen.queryByRole('radio')).toBeNull()
    expect(foodly.invites.list).not.toHaveBeenCalled()
  })

  it('keeps changed people and link choices while switching, and saves them', async () => {
    const { onClose } = renderDialog()
    await addPerson('Mara', 'Mara')
    chooseKind('Einladungslink')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Rolle' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Bearbeiter' }))
    chooseKind('Personen und Gruppen')
    expect(within(accessList()).getByText('Mara')).toBeTruthy()
    chooseKind('Einladungslink')
    expect(screen.getByRole('combobox', { name: 'Rolle' }).textContent).toBe('Bearbeiter')
    fireEvent.click(saveButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(setViewers).toHaveBeenCalledWith(5, [2])
  })

  it('has only „Schließen“ with a link kind and nothing to save', () => {
    renderDialog()
    chooseKind('Einladungslink')
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Schließen' })).toBeTruthy()
  })

  it('reads the recipe again on opening: whoever accepted an invite meanwhile is in the list and stays', async () => {
    vi.mocked(foodly.getRecipeShares).mockResolvedValue(members({ viewers: [2], editors: [3] }))
    const { onClose } = renderDialog(recipe({ viewers: [2] }))
    expect(foodly.getRecipeShares).toHaveBeenCalledExactlyOnceWith(5)
    expect(await within(accessList()).findByText('Jonas')).toBeTruthy()
    fireEvent.click(saveButton())
    expect(onClose).toHaveBeenCalled()
    expect(setEditors).not.toHaveBeenCalled()
  })

  it('puts the lists read again under a change already made', async () => {
    let answer = (_: RecipeMembers) => {}
    vi.mocked(foodly.getRecipeShares).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    await addPerson('Lena', 'Lena')
    server = members({ viewers: [2, 3] })
    await act(async () => answer(server))
    expect(within(accessList()).queryByText('Mara')).toBeNull()
    expect(within(accessList()).getByText('Jonas')).toBeTruthy()
    fireEvent.click(saveButton())
    await waitFor(() => expect(setViewers).toHaveBeenLastCalledWith(5, expect.arrayContaining([3, 4])))
    expect(server.viewers.sort()).toEqual([3, 4])
  })

  it('leaves only „Schließen“ when the recipe turns out to be gone', async () => {
    vi.mocked(foodly.getRecipeShares).mockRejectedValue(new ApiError('x', 404))
    renderDialog()
    expect((await screen.findByRole('alert')).textContent).toContain('nicht mehr teilen')
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('says that invites are still active once someone is taken out', async () => {
    vi.mocked(foodly.invites.list).mockResolvedValue([invite()])
    renderDialog(recipe({ viewers: [2, 3] }))
    await waitFor(() => expect(foodly.invites.list).toHaveBeenCalled())
    await act(async () => {})
    await chooseRole('Jonas', 'Bearbeiter')
    expect(screen.queryByText(HINT)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    expect(await screen.findByText(HINT)).toBeTruthy()
  })

  it('has no such hint without an invite someone could still accept', async () => {
    vi.mocked(foodly.invites.list).mockResolvedValue([invite({ maxUses: 1, uses: 1 })])
    renderDialog(recipe({ viewers: [2] }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('says so when the invites could not be checked', async () => {
    vi.mocked(foodly.invites.list).mockRejectedValue(new Error('x'))
    renderDialog(recipe({ viewers: [2] }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    expect(await screen.findByText(/ließ sich nicht prüfen/)).toBeTruthy()
  })

  it('can be closed when the recipe turns out to be gone while a link is being created', async () => {
    let refuse = (_: unknown) => {}
    vi.mocked(foodly.getRecipeShares).mockReturnValue(new Promise((_, reject) => (refuse = reject)))
    vi.spyOn(foodly.invites, 'create').mockReturnValue(new Promise(() => {}))
    const { onClose } = renderDialog()
    chooseKind('Einladungslink')
    fireEvent.click(screen.getByRole('button', { name: 'Link erstellen' }))
    await act(async () => refuse(new ApiError('x', 403)))
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('creates no link while it saves, and keeps „Speichern“ until that is done', async () => {
    const create = vi.spyOn(foodly.invites, 'create')
    let answer = (_: RecipeMembers) => {}
    renderDialog(recipe({ editors: [2] }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    setViewers.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    chooseKind('Einladungslink')
    fireEvent.click(saveButton())
    await waitFor(() => expect(setViewers).toHaveBeenCalled())
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Link erstellen' }))
    expect(create).not.toHaveBeenCalled()
    await act(async () => answer(members()))
  })

  it('ignores the read of the opening once a save has begun', async () => {
    let answer = (_: RecipeMembers) => {}
    vi.mocked(foodly.getRecipeShares).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    setViewers.mockRejectedValueOnce(new Error('x'))
    renderDialog(recipe({ viewers: [2] }))
    fireEvent.click(screen.getByRole('button', { name: 'Mara entfernen' }))
    fireEvent.click(saveButton())
    await screen.findByText(/Speichern hat nicht geklappt/)
    await act(async () => answer(members({ viewers: [2, 3] })))
    expect(within(accessList()).queryByText('Jonas')).toBeNull()
    expect(within(accessList()).queryByText('Mara')).toBeNull()
  })

  it('viewer: the lists read again go under their additions, and whoever is in them is locked', async () => {
    let answer = (_: RecipeMembers) => {}
    vi.mocked(foodly.getRecipeShares).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    renderDialog(recipe({ owner: 2, viewers: [1], myRole: 'viewer' }))
    await addPerson('Jonas', 'Jonas')
    await act(async () => answer(members({ viewers: [1, 4] })))
    expect(within(accessList()).getByText('Lena')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Lena entfernen' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Jonas entfernen' })).toBeTruthy()
  })

  it('keeps the list up while the name of someone new in it loads', async () => {
    catalog.knows.delete(3)
    vi.mocked(foodly.getRecipeShares).mockResolvedValue(members({ viewers: [2, 3] }))
    renderDialog(recipe({ viewers: [2] }))
    await act(async () => {})
    expect(within(accessList()).getByText('Mara')).toBeTruthy()
    expect(screen.queryByText('Personen werden geladen')).toBeNull()
  })

  it('keeps an open QR code and the choices when the phone is turned (#875)', async () => {
    setViewport(390)
    vi.spyOn(foodly.invites, 'list').mockResolvedValue([
      { id: 1, token: 'abc', role: 'viewer', createdAt: '', createdBy: 2, expiresAt: null, maxUses: null, uses: 0 },
    ])
    renderDialog()
    chooseKind('Einladungslink')
    fireEvent.click(await screen.findByRole('button', { name: 'QR-Code' }))
    await screen.findByRole('img', { name: /^QR-Code zu/ })
    setViewport(844)
    expect(await screen.findByRole('img', { name: /^QR-Code zu/ })).toBeTruthy()
  })
})

describe('„Über Kategorien“ (#880)', () => {
  const access = (over: Partial<RecipeCategoryAccess> = {}): RecipeCategoryAccess => ({
    ownerId: 2,
    addedBy: 3,
    role: 'viewer',
    personCount: 3,
    ...over,
  })
  const name = (id: number) => USERS.find((u) => u.id === id)!.name
  const rows = async () => {
    const section = (await screen.findByText('Über Kategorien')).parentElement!
    return within(section)
      .getAllByRole('listitem')
      .map((li) =>
        [...li.querySelectorAll('span:not([aria-hidden]) > span, :scope > span:last-child')].map((s) => s.textContent),
      )
  }

  it('says whose category it is, who added the recipe, and how to end it', async () => {
    vi.mocked(foodly.recipeAccess).mockResolvedValue([
      access(),
      access({ addedBy: 2, role: 'editor', personCount: 1 }),
      access({ addedBy: 1 }),
      access({ ownerId: 1, addedBy: 2 }),
      access({ ownerId: 1, addedBy: 1 }),
    ])
    renderDialog(recipe({ categoryShare: 'editor' }))
    screen.getByText('Noch mit niemandem direkt geteilt.')
    const takeOut = 'Beenden kannst du das, indem du das Rezept aus der Kategorie nimmst.'
    expect(await rows()).toEqual([
      [
        `Kategorie von ${name(2)}`,
        `hinzugefügt von ${name(3)}, 3 Personen`,
        `Beenden kannst du das, indem du ${name(3)} den Zugriff nimmst.`,
        'Betrachter',
      ],
      [
        `Kategorie von ${name(2)}`,
        '1 Person',
        `Beenden kannst du das, indem du ${name(2)} den Zugriff nimmst.`,
        'Bearbeiter',
      ],
      [`Kategorie von ${name(2)}`, 'hinzugefügt von dir, 3 Personen', takeOut, 'Betrachter'],
      ['Deine Kategorie', `hinzugefügt von ${name(2)}, 3 Personen`, takeOut, 'Betrachter'],
      ['Deine Kategorie', '3 Personen', takeOut, 'Betrachter'],
    ])
  })

  it('tells an editor who can end what the recipe’s owner added', async () => {
    vi.mocked(foodly.recipeAccess).mockResolvedValue([access({ addedBy: 2 }), access({ ownerId: 3, addedBy: 2 })])
    renderDialog(recipe({ owner: 2, editors: [1], myRole: 'editor' }))
    await screen.findByText(`Beenden kann das nur ${name(2)}.`)
    screen.getByText(`Beenden können das nur ${name(2)} und ${name(3)}.`)
  })

  it('is missing without such shares, and never asked for by a viewer', async () => {
    renderDialog()
    await waitFor(() => expect(foodly.recipeAccess).toHaveBeenCalled())
    expect(screen.queryByText('Über Kategorien')).toBeNull()
    cleanup()
    vi.mocked(foodly.recipeAccess).mockClear()
    renderDialog(recipe({ owner: 2, viewers: [1], myRole: 'viewer' }))
    await screen.findByText(/^Du kannst weitere Personen/)
    expect(foodly.recipeAccess).not.toHaveBeenCalled()
  })

  it('leaves the rest usable when it can’t be loaded, and can be tried again', async () => {
    vi.mocked(foodly.recipeAccess).mockRejectedValueOnce(new Error('down')).mockResolvedValue([access()])
    renderDialog()
    await screen.findByText('Ob es über Kategorien geteilt ist, ließ sich nicht laden.')
    await addPerson('Ma', name(2))
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await screen.findByText('Über Kategorien')
    fireEvent.click(saveButton())
    await waitFor(() => expect(setViewers).toHaveBeenCalled())
  })
})
