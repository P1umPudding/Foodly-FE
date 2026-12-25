// The owner shares a category (#879), in the real app in mock mode. Mock data: user 1 (Kolja) owns „Für Gäste“ (7), shared
// with Mara (2, viewer) and Jonas (3, editor), and „Favoriten“ (1), shared with nobody. Groups: „WG Küche“ (1) is Kolja's,
// with Mara and Jonas in it; he is also in Mara's „Familie“ (2).
import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let api: typeof import('../api')
let mocks: typeof import('../mocks')
let online = true

beforeEach(async () => {
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  mocks = await import('../mocks')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const WAIT = { timeout: 5000 }
const SLOW = { timeout: 20_000 }
const FAVOURITES = 1
const GUESTS = 7

async function renderAt(path: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  await screen.findByRole('main', {}, WAIT)
  await lazyPageLoaded()
}

const main = () => within(screen.getByRole('main'))
const stored = (id: number) => mocks.mockData.categories.find((c) => c.id === id)!
const NOW = '2026-10-06T12:00:00+00:00'

const spies = () => ({
  person: vi.spyOn(api.foodly, 'setCategoryMember'),
  personOut: vi.spyOn(api.foodly, 'removeCategoryMember'),
  group: vi.spyOn(api.foodly, 'setCategoryGroup'),
  groupOut: vi.spyOn(api.foodly, 'removeCategoryGroup'),
})
const callsOf = (all: ReturnType<typeof spies>) =>
  Object.fromEntries(Object.entries(all).map(([name, spy]) => [name, spy.mock.calls]))

const theDialog = async () => within(await screen.findByRole('dialog', { name: 'Kategorie teilen' }, WAIT))
async function openShare(id: number) {
  await renderAt(`/categories/${id}`)
  fireEvent.click(await main().findByRole('button', { name: 'Teilen' }, WAIT))
  const dialog = await theDialog()
  await dialog.findByText('Zugriff', {}, WAIT)
  await dialog.findByText('Kolja', {}, WAIT)
  return dialog
}
type Dialog = Awaited<ReturnType<typeof openShare>>

async function chooseRole(dialog: Dialog, name: string, entry: RegExp) {
  fireEvent.keyDown(await dialog.findByRole('combobox', { name: `Rolle von ${name}` }, WAIT), { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('option', { name: entry }, WAIT), { key: 'Enter' })
}
const save = (dialog: Dialog) => fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)

describe('saving', () => {
  it('adds a person and a group, one request each, and the page follows', SLOW, async () => {
    const all = spies()
    const dialog = await openShare(FAVOURITES)
    dialog.getByText(/Alle Beteiligten sehen auch Rezepte, die später dazukommen\./)
    dialog.getByText('Noch mit niemandem geteilt.')
    fireEvent.change(dialog.getByLabelText('Person hinzufügen'), { target: { value: 'Mara' } })
    fireEvent.click(await dialog.findByRole('button', { name: 'Mara hinzufügen' }, WAIT))
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    fireEvent.click(await dialog.findByRole('button', { name: 'Familie' }, WAIT))
    save(dialog)
    await closed()
    expect(callsOf(all)).toEqual({
      person: [[FAVOURITES, 2, 'editor']],
      personOut: [],
      group: [[FAVOURITES, 2, 'viewer']],
      groupOut: [],
    })
    await main().findByText(/geteilt mit 1 Person und 1 Gruppe/, {}, WAIT)
    expect(document.activeElement).toBe(main().getByRole('button', { name: 'Teilen' }))
  })

  it('changes a role and takes someone out, saying what goes with an editor', SLOW, async () => {
    stored(GUESTS).recipes.push(16)
    stored(GUESTS).addedBy = { 16: 3 }
    const all = spies()
    const dialog = await openShare(GUESTS)
    fireEvent.click(await dialog.findByRole('button', { name: 'Jonas entfernen' }, WAIT))
    await dialog.findByText('Rezepte, die Jonas hinzugefügt hat, verschwinden aus der Kategorie.', {}, WAIT)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    save(dialog)
    await closed()
    expect(callsOf(all)).toEqual({ person: [[GUESTS, 2, 'editor']], personOut: [[GUESTS, 3]], group: [], groupOut: [] })
    await main().findByText(/^2 Rezepte · geteilt mit 1 Person$/, {}, WAIT)
  })

  it('changes and removes a group', SLOW, async () => {
    stored(GUESTS).groups = [
      { groupId: 1, role: 'editor', addedAt: NOW },
      { groupId: 2, role: 'viewer', addedAt: NOW },
    ]
    stored(GUESTS).members = []
    const all = spies()
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Familie', /^Bearbeiter/)
    fireEvent.click(dialog.getByRole('button', { name: 'WG Küche entfernen' }))
    await dialog.findByText(/^Rezepte, die Mitglieder von ‚WG Küche‘ hinzugefügt haben, verschwinden/, {}, WAIT)
    save(dialog)
    await closed()
    expect(callsOf(all)).toEqual({ person: [], personOut: [], group: [[GUESTS, 2, 'editor']], groupOut: [[GUESTS, 1]] })
  })

  it('promises no recipes gone while a group keeps the editor in', SLOW, async () => {
    stored(GUESTS).groups = [{ groupId: 1, role: 'viewer', addedAt: NOW }]
    const dialog = await openShare(GUESTS)
    await dialog.findAllByText(/^auch über Gruppe WG Küche/, {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Jonas entfernen' }))
    expect(dialog.queryByText(/verschwinden aus der Kategorie/)).toBeNull()
  })

  it('keeps whoever joined while it was open', SLOW, async () => {
    stored(GUESTS).members = [{ userId: 2, role: 'viewer', addedAt: NOW }]
    const all = spies()
    const dialog = await openShare(GUESTS)
    stored(GUESTS).members!.push({ userId: 3, role: 'editor', addedAt: NOW })
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    save(dialog)
    await closed()
    expect(callsOf(all)).toEqual({ person: [[GUESTS, 2, 'editor']], personOut: [], group: [], groupOut: [] })
    expect(
      stored(GUESTS)
        .members!.map((m) => m.userId)
        .sort(),
    ).toEqual([2, 3])
  })

  it('stays open after a half-done save, names who is missing and shows the server’s list', SLOW, async () => {
    const all = spies()
    all.person.mockRejectedValue(new api.ApiError('at most 100 people', 422, 'UNPROCESSABLE'))
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    fireEvent.click(dialog.getByRole('button', { name: 'Jonas entfernen' }))
    fireEvent.click(await dialog.findByRole('button', { name: 'WG Küche' }, WAIT))
    save(dialog)
    expect((await dialog.findByRole('alert', {}, WAIT)).textContent).toBe(
      'Nicht gespeichert: Mara. Die Liste zeigt den aktuellen Stand.',
    )
    // The rest went through.
    expect(dialog.queryByRole('button', { name: 'Jonas entfernen' })).toBeNull()
    expect(dialog.getByRole('combobox', { name: 'Rolle von Mara' }).textContent).toBe('Betrachter')
    dialog.getByRole('button', { name: 'WG Küche entfernen' })
    // Nothing left to save.
    all.person.mockClear()
    save(dialog)
    await closed()
    expect(all.person).not.toHaveBeenCalled()
  })

  it('keeps the choices when the network goes halfway, and sends only the rest again', SLOW, async () => {
    const all = spies()
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    fireEvent.click(dialog.getByRole('button', { name: 'Jonas entfernen' }))
    const members = vi.spyOn(api.foodly, 'getCategoryMembers')
    all.person.mockImplementationOnce(() => {
      members.mockRejectedValueOnce(new Error('down'))
      return Promise.reject(new Error('down'))
    })
    save(dialog)
    expect((await dialog.findByRole('alert', {}, WAIT)).textContent).toBe(
      'Nicht gespeichert: Mara. Bitte versuch es noch einmal.',
    )
    expect(dialog.getByRole('combobox', { name: 'Rolle von Mara' }).textContent).toBe('Bearbeiter')
    save(dialog)
    await closed()
    expect(all.personOut).toHaveBeenCalledTimes(1)
    expect(stored(GUESTS).members).toMatchObject([{ userId: 2, role: 'editor' }])
  })

  it('after such a half-done save, taking back what went through is a change again', SLOW, async () => {
    const all = spies()
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    fireEvent.click(await dialog.findByRole('button', { name: 'WG Küche' }, WAIT))
    const members = vi.spyOn(api.foodly, 'getCategoryMembers')
    all.group.mockImplementationOnce(() => {
      members.mockRejectedValueOnce(new Error('down'))
      return Promise.reject(new Error('down'))
    })
    save(dialog)
    await dialog.findByText('Nicht gespeichert: ‚WG Küche‘. Bitte versuch es noch einmal.', {}, WAIT)
    await chooseRole(dialog, 'Mara', /^Betrachter/)
    fireEvent.click(dialog.getByRole('button', { name: 'WG Küche entfernen' }))
    save(dialog)
    await closed()
    expect(all.person.mock.calls).toEqual([
      [GUESTS, 2, 'editor'],
      [GUESTS, 2, 'viewer'],
    ])
    expect(stored(GUESTS).groups ?? []).toEqual([])
  })

  it('is less sure about the recipes while a group with unknown people stays in', SLOW, async () => {
    stored(GUESTS).groups = [{ groupId: 3, role: 'viewer', addedAt: NOW }]
    const dialog = await openShare(GUESTS)
    await dialog.findByText('Laufgruppe', {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Jonas entfernen' }))
    await dialog.findByText('Rezepte, die Jonas hinzugefügt hat, können aus der Kategorie verschwinden.', {}, WAIT)
  })

  it('leaves only „Schließen“ when the category is no longer mine', SLOW, async () => {
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    vi.spyOn(api.foodly, 'setCategoryMember').mockRejectedValue(new api.ApiError('no', 403))
    save(dialog)
    expect((await dialog.findByRole('alert', {}, WAIT)).textContent).toBe(
      'Du kannst diese Kategorie nicht mehr teilen.',
    )
    expect(dialog.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Schließen' }))
  })
})

describe('handing it over', () => {
  it('asks first; afterwards the owner’s actions are gone and the recipes still there', SLOW, async () => {
    stored(GUESTS).recipes = [1, 10]
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Jonas', /^Zum Besitzer machen/)
    const confirm = within(await screen.findByRole('alertdialog', { name: 'Zum Besitzer machen?' }, WAIT))
    expect(confirm.getByText(/wird Besitzer von/).textContent).toBe(
      'Jonas wird Besitzer von ‚Für Gäste‘. Du bleibst Bearbeiter. Rückgängig machen kann das danach nur Jonas.',
    )
    fireEvent.click(confirm.getByRole('button', { name: 'Zum Besitzer machen' }))
    await closed()
    await main().findByText('2 Rezepte · von Jonas, du kannst bearbeiten', {}, WAIT)
    for (const name of ['Teilen', 'Bearbeiten']) expect(main().queryByRole('button', { name })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Kategorie verlassen' }))
    expect(stored(GUESTS)).toMatchObject({ user: 3, recipes: [1, 10] })
  })

  it('warns when recipes only the owner sees go with it, and the list follows', SLOW, async () => {
    const dialog = await openShare(GUESTS)
    await main().findByText('Omas Kartoffelsalat', {}, WAIT)
    await chooseRole(dialog, 'Jonas', /^Zum Besitzer machen/)
    const confirm = within(await screen.findByRole('alertdialog', {}, WAIT))
    confirm.getByText('Das Rezept, das hier nur für dich sichtbar ist, verschwindet aus der Kategorie.')
    fireEvent.click(confirm.getByRole('button', { name: 'Zum Besitzer machen' }))
    await closed()
    await main().findByText('1 Rezept · von Jonas, du kannst bearbeiten', {}, WAIT)
    await waitFor(() => expect(main().queryByText('Omas Kartoffelsalat')).toBeNull(), WAIT)
  })

  it('is offered only to people who are editors on the server', SLOW, async () => {
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    await screen.findByRole('option', { name: /^Betrachter/ }, WAIT)
    expect(screen.queryByRole('option', { name: /Besitzer/ })).toBeNull()
  })
})

describe('around it', () => {
  it('shows loading, then a failure to try again', SLOW, async () => {
    await renderAt(`/categories/${GUESTS}`)
    await main().findByText(/geteilt mit 2 Personen/, {}, WAIT)
    let fail!: () => void
    vi.spyOn(api.foodly, 'getCategoryMembers').mockReturnValueOnce(
      new Promise((_, reject) => (fail = () => reject(new Error('down')))),
    )
    fireEvent.click(main().getByRole('button', { name: 'Teilen' }))
    const dialog = await theDialog()
    dialog.getByText('Beteiligte werden geladen')
    expect(dialog.getByRole('button', { name: 'Speichern' }).ariaDisabled).toBe('true')
    fail()
    await dialog.findByText('Beteiligte konnten nicht geladen werden', {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Erneut versuchen' }))
    await dialog.findByRole('combobox', { name: 'Rolle von Jonas' }, WAIT)
    // With a keyboard one can type at once.
    expect(document.activeElement).toBe(dialog.getByLabelText('Person hinzufügen'))
  })

  it('locks saving when the network drops, and doesn’t open offline', SLOW, async () => {
    localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))
    const all = spies()
    const dialog = await openShare(GUESTS)
    await chooseRole(dialog, 'Mara', /^Bearbeiter/)
    online = false
    fireEvent(window, new Event('offline'))
    await dialog.findByText('Teilen geht nur online.', {}, WAIT)
    save(dialog)
    expect(all.person).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await closed()
    const button = main().getByRole('button', { name: 'Teilen' })
    expect(button.ariaDisabled).toBe('true')
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    await api.settleOfflineWrites()
  })

  it('opens from „Kategorien“ too, by keyboard, for own ones only', SLOW, async () => {
    await renderAt('/categories')
    const menu = async (name: string) => {
      fireEvent.keyDown(await screen.findByRole('button', { name: `Aktionen für „${name}“` }, WAIT), { key: 'Enter' })
      return (await screen.findAllByRole('menuitem', {}, WAIT)).map((item) => item.textContent)
    }
    expect(await menu('Läuferküche')).not.toContain('Teilen')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull(), WAIT)
    expect(await menu('Für Gäste')).toContain('Teilen')
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Teilen' }), { key: 'Enter' })
    const dialog = await theDialog()
    await dialog.findByRole('combobox', { name: 'Rolle von Jonas' }, WAIT)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await closed()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „Für Gäste“' }))
  })

  it('is an icon in the phone’s header', SLOW, async () => {
    setViewport(390)
    await renderAt(`/categories/${GUESTS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie teilen' }, WAIT))
    await (await theDialog()).findByRole('combobox', { name: 'Rolle von Jonas' }, WAIT)
  })

  it('says on deleting a shared category that the share ends', SLOW, async () => {
    await renderAt('/categories')
    for (const [name, shared] of [
      ['Favoriten', false],
      ['Für Gäste', true],
    ] as const) {
      fireEvent.keyDown(await screen.findByRole('button', { name: `Aktionen für „${name}“` }, WAIT), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }, WAIT))
      const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
      dialog.getByText(/^Die Rezepte bleiben erhalten/)
      expect(dialog.queryByText(/Die Freigabe endet für alle\./) !== null).toBe(shared)
      fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    }
  })
})

describe('links to a category (#882)', () => {
  const tab = (dialog: Awaited<ReturnType<typeof openShare>>, name: string) =>
    fireEvent.click(dialog.getByRole('radio', { name }))
  const inSevenDays = (iso: string | null) => Math.abs(Date.parse(iso!) - Date.now() - 7 * 86_400_000) < 60_000
  const confirm = async (title: string, button: string) => {
    const ask = within(await screen.findByRole('alertdialog', { name: title }))
    fireEvent.click(ask.getByRole('button', { name: button }))
  }
  const clipboard = () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }))
    return writeText
  }
  afterEach(() => vi.unstubAllGlobals())
  const EDITORS_TOO = 'Auch Rezepte, die Bearbeiter hinzufügen, sind darüber sichtbar.'
  const ONE_HIDDEN = '1 Rezept ist nicht dabei, weil es nicht öffentlich geteilt werden darf.'

  it('makes an invite link for 7 days, shares it and takes it back', SLOW, async () => {
    const writeText = clipboard()
    const dialog = await openShare(GUESTS)
    tab(dialog, 'Einladungslink')
    fireEvent.click(await dialog.findByRole('button', { name: 'Link erstellen' }))
    expect(await dialog.findByText(/^Betrachter · läuft ab am/, {}, WAIT)).toBeTruthy()
    const target = { kind: 'category' as const, id: GUESTS }
    const [link] = await api.foodly.invites.list(target)
    expect(inSevenDays(link.expiresAt)).toBe(true)
    fireEvent.click(dialog.getByRole('button', { name: 'Link teilen' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite/${link.token}`))
    expect(dialog.getByRole('button', { name: 'QR-Code' })).toBeTruthy()
    // Links are saved already.
    expect(dialog.getByRole('button', { name: 'Schließen' })).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Zurückziehen' }))
    await confirm('Link zurückziehen?', 'Zurückziehen')
    await waitFor(() => expect(dialog.queryByText(/läuft ab am/)).toBeNull(), WAIT)
    expect(await api.foodly.invites.list(target)).toEqual([])
  })

  it('makes a public link for 7 days, shares it, says what it shows and what not, and deletes it', SLOW, async () => {
    const writeText = clipboard()
    const dialog = await openShare(GUESTS)
    tab(dialog, 'Öffentlicher Link')
    expect(await dialog.findByText(EDITORS_TOO, {}, WAIT)).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Link erzeugen' }))
    expect(await dialog.findByText(/^läuft ab am/, {}, WAIT)).toBeTruthy()
    // Recipe 15 is Mara's; Kolja may only look at it.
    expect(await dialog.findByText(ONE_HIDDEN, {}, WAIT)).toBeTruthy()
    expect(dialog.queryByText(EDITORS_TOO)).toBeNull()
    const [link] = await api.foodly.listCategoryPublicLinks(GUESTS)
    expect(inSevenDays(link.expiresAt)).toBe(true)
    fireEvent.click(dialog.getByRole('button', { name: 'Link teilen' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/c/${link.token}`))
    const lists = vi.spyOn(api.foodly, 'listCategories')
    fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))
    await confirm('Link löschen?', 'Löschen')
    expect(await dialog.findByText(EDITORS_TOO, {}, WAIT)).toBeTruthy()
    // `hasPublicLink` follows without a reload.
    await waitFor(() => expect(lists).toHaveBeenCalled(), WAIT)
    expect(await api.foodly.listCategoryPublicLinks(GUESTS)).toEqual([])
  })

  it('counts what is hidden now, not what the page loaded', SLOW, async () => {
    await api.foodly.createCategoryPublicLink(GUESTS, null)
    const dialog = await openShare(GUESTS)
    // Meanwhile: 3 and 7 are Mara's, too, and Kolja only views them.
    stored(GUESTS).recipes = [10, 3, 7]
    tab(dialog, 'Öffentlicher Link')
    const plural = '2 Rezepte sind nicht dabei, weil sie nicht öffentlich geteilt werden dürfen.'
    expect(await dialog.findByText(plural, {}, WAIT)).toBeTruthy()
  })

  it('says nothing when no recipe is hidden', SLOW, async () => {
    await api.foodly.createCategoryPublicLink(FAVOURITES, null)
    const read = vi.spyOn(api.foodly, 'publicCategory')
    const dialog = await openShare(FAVOURITES)
    tab(dialog, 'Öffentlicher Link')
    await waitFor(() => expect(read).toHaveBeenCalled(), WAIT)
    await act(async () => void (await read.mock.results[0].value))
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
    expect(dialog.queryByText(/nicht dabei|Bearbeiter hinzufügen/)).toBeNull()
  })

  it('says nothing about hidden recipes when it cannot tell', SLOW, async () => {
    await api.foodly.createCategoryPublicLink(GUESTS, null)
    const read = vi.spyOn(api.foodly, 'publicCategory').mockRejectedValue(new Error('x'))
    const dialog = await openShare(GUESTS)
    tab(dialog, 'Öffentlicher Link')
    expect(await dialog.findByText('läuft nicht ab', {}, WAIT)).toBeTruthy()
    await waitFor(() => expect(read).toHaveBeenCalled())
    expect(dialog.queryByText(/nicht dabei|Bearbeiter hinzufügen/)).toBeNull()
    expect(dialog.queryByRole('alert')).toBeNull()
    expect(dialog.getByRole('button', { name: 'Link erzeugen' }).getAttribute('aria-disabled')).toBeNull()
  })

  it('warns about open invites when someone is taken out', SLOW, async () => {
    const input = { role: 'viewer' as const, expiresAt: null, maxUses: null }
    await api.foodly.invites.create({ kind: 'category', id: GUESTS }, input)
    const dialog = await openShare(GUESTS)
    expect(dialog.queryByText('Es gibt noch aktive Einladungslinks.')).toBeNull()
    fireEvent.click(await dialog.findByRole('button', { name: /Mara.*entfernen/ }))
    expect(await dialog.findByText('Es gibt noch aktive Einladungslinks.', {}, WAIT)).toBeTruthy()
  })

  it('after accepting an invite the category opens and stands in the sidebar and on the start page', SLOW, async () => {
    await renderAt('/invite/mock-einladung-kategorie')
    fireEvent.click(await screen.findByRole('button', { name: 'Annehmen' }, WAIT))
    const nav = within(await screen.findByRole('complementary', {}, WAIT))
    expect(await main().findByRole('heading', { level: 1, name: 'Sonntagsküche' }, WAIT)).toBeTruthy()
    expect(await nav.findByRole('link', { name: /Sonntagsküche/ }, WAIT)).toBeTruthy()
    fireEvent.click(nav.getByRole('link', { name: 'Start' }))
    expect(await main().findByRole('link', { name: /Sonntagsküche/ }, WAIT)).toBeTruthy()
  })
})
