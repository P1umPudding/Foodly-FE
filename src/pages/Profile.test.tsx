import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { foodly } from '../api'
import { ThemeProvider } from '../theme/ThemeProvider'
import { Profile } from './Profile'

const catalog = vi.hoisted(() => ({ isAdmin: false }))
vi.mock('../catalog/CatalogProvider', () => ({
  useMe: () => ({ id: 1, name: 'Kolja', profilePicture: null, isAdmin: catalog.isAdmin }),
}))

type RequestMethod = Exclude<keyof typeof foodly, 'auth' | 'offline' | 'invites' | 'mealPlan' | 'shopping' | 'admin'>

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)))

function renderProfile() {
  render(
    <ThemeProvider>
      <TooltipProvider>
        <MemoryRouter useTransitions={false}>
          <Profile />
        </MemoryRouter>
      </TooltipProvider>
    </ThemeProvider>,
  )
}

afterEach(() => {
  catalog.isAdmin = false
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.classList.remove('dark')
})

describe('Profile', () => {
  it('shows the signed-in user with their initial', () => {
    renderProfile()
    screen.getByRole('heading', { level: 1, name: 'Profil & Einstellungen' })
    screen.getByRole('heading', { name: 'Kolja' })
    screen.getByText('K')
  })

  // B19 (F4 = own recipes) and B5: the head counts the own recipes and the groups, and the page asks nothing else but
  // the server's version for the foot (#736).
  it('shows the recipe and group counts and sends no other request', async () => {
    const methods = (Object.keys(foodly) as (keyof typeof foodly)[]).filter(
      (k): k is RequestMethod =>
        k !== 'auth' &&
        k !== 'offline' &&
        k !== 'invites' &&
        k !== 'mealPlan' &&
        k !== 'shopping' &&
        k !== 'admin' &&
        k !== 'countMyRecipes' &&
        k !== 'listGroups' &&
        k !== 'serverVersion',
    )
    const group = (id: number) => ({ id, name: `G${id}`, owner: 1, members: [] })
    const groups = vi.spyOn(foodly, 'listGroups').mockResolvedValue([group(1), group(2)])
    const spies = [
      // Typed loosely: spying on the full union of foodly's methods is too complex for tsc (TS2590).
      ...methods.map((k) => vi.spyOn(foodly as unknown as Record<RequestMethod, () => unknown>, k)),
      vi.spyOn(foodly.auth, 'signIn'),
      vi.spyOn(foodly.auth, 'signUp'),
      vi.spyOn(foodly.auth, 'signOut'),
      ...(['list', 'create', 'update', 'remove', 'copy'] as const).map((k) => vi.spyOn(foodly.mealPlan, k)),
      ...(Object.keys(foodly.shopping) as (keyof typeof foodly.shopping)[]).map((k) => vi.spyOn(foodly.shopping, k)),
      ...(Object.keys(foodly.admin) as (keyof typeof foodly.admin)[]).map((k) => vi.spyOn(foodly.admin, k)),
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no request expected')),
    ]
    const count = vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(12)
    const server = vi.spyOn(foodly, 'serverVersion').mockResolvedValue('0.4.0')
    renderProfile()
    expect((await screen.findByText('12 Rezepte · 2 Gruppen')).className).toContain('tabular-nums')
    expect(count).toHaveBeenCalledTimes(1)
    expect(groups).toHaveBeenCalledTimes(1)
    expect(server).toHaveBeenCalledTimes(1)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('shows the release version and the build at the foot (#561, #736)', () => {
    renderProfile()
    screen.getByText(`Version ${__FOODLY_RELEASE__}`)
    screen.getByText(`Build ${__FOODLY_VERSION__.replace('-', ' · ')}`)
  })

  it.each([
    [1, '1 Rezept'],
    [0, 'Noch keine Rezepte'],
    [1234, '1.234 Rezepte'],
  ])('words a count of %i as „%s“', async (n, text) => {
    vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(n)
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('down'))
    renderProfile()
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('leaves the line out when both counts fail, without an error box', async () => {
    vi.spyOn(foodly, 'countMyRecipes').mockRejectedValue(new Error('offline'))
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('offline'))
    renderProfile()
    await flush()
    // Counts only: the offline hint below says „Rezepte“ too.
    expect(document.body.textContent).not.toMatch(/\d+ (Rezept|Gruppe)/)
    expect(screen.queryByText('Noch keine Rezepte')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    [1, '1 Gruppe'],
    [2, '2 Gruppen'],
  ])('shows the group count in the head (%i)', async (n, text) => {
    const group = (id: number) => ({ id, name: `G${id}`, owner: 1, members: [] })
    vi.spyOn(foodly, 'countMyRecipes').mockRejectedValue(new Error('down'))
    vi.spyOn(foodly, 'listGroups').mockResolvedValue(Array.from({ length: n }, (_, i) => group(i + 1)))
    renderProfile()
    expect((await screen.findByText(text)).className).toContain('tabular-nums')
  })

  it('shows only the recipe count while the groups fail', async () => {
    vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(3)
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('down'))
    renderProfile()
    expect(await screen.findByText('3 Rezepte')).toBeTruthy()
    expect(screen.queryByText(/\d+ Gruppe/)).toBeNull()
  })

  it('switches the theme from the Design segment', async () => {
    renderProfile()
    screen.getByRole('heading', { name: 'Darstellung' })
    fireEvent.click(within(screen.getByRole('group', { name: 'Design' })).getByRole('radio', { name: 'Dunkel' }))
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(localStorage.getItem('foodly-theme')).toBe('dark')
  })

  it('links to the groups first, above the categories (#672)', () => {
    renderProfile()
    const groups = screen.getByRole('link', { name: 'Gruppen' })
    expect(groups.getAttribute('href')).toBe('/groups')
    expect(groups.compareDocumentPosition(screen.getByRole('link', { name: 'Kategorien' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('links to the categories and the glossary', () => {
    renderProfile()
    expect(screen.getByRole('link', { name: 'Kategorien' }).getAttribute('href')).toBe('/categories')
    expect(screen.getByRole('link', { name: 'Abkürzungen & Mengen' }).getAttribute('href')).toBe('/glossary')
    // #623, right after the glossary.
    const privacy = screen.getByRole('link', { name: 'Datenschutz' })
    expect(privacy.getAttribute('href')).toBe('/datenschutz')
    expect(screen.getByRole('link', { name: 'Abkürzungen & Mengen' }).nextElementSibling).toBe(privacy)
    // #775, right under „Datenschutz“.
    const licenses = screen.getByRole('link', { name: 'Über / Lizenzen' })
    expect(licenses.getAttribute('href')).toBe('/lizenzen')
    expect(privacy.nextElementSibling).toBe(licenses)
    expect(screen.queryByRole('link', { name: 'Verwaltung' })).toBeNull()
  })

  it('links to „Verwaltung“ only for an admin (#603)', () => {
    catalog.isAdmin = true
    renderProfile()
    expect(screen.getByRole('link', { name: 'Verwaltung' }).getAttribute('href')).toBe('/admin')
  })

  it('shows the head as a card with a pen button above Abmelden, not in the account card (#685, #731)', async () => {
    renderProfile()
    const signOut = screen.getByRole('button', { name: 'Abmelden' })
    const edit = screen.getByRole('button', { name: 'Bearbeiten' })
    const column = edit.parentElement!
    expect(signOut.parentElement).toBe(column)
    expect(column.firstElementChild).toBe(edit)
    expect(column.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-col', 'items-end', 'gap-2']))
    // A pen only: the name comes from aria-label and the tooltip, not from visible text.
    expect(edit.textContent).toBe('')
    expect(edit.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-8', 'touch:size-10']))
    expect(signOut.className.split(/\s+/)).toEqual(expect.arrayContaining(['text-destructive', 'h-8', 'touch:h-10']))
    const head = column.parentElement!
    expect(head.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-xl', 'border', 'p-4', 'mb-5']))
    expect(within(head).getByRole('heading', { level: 2 })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Konto' })).queryByRole('button')).toBeNull()

    fireEvent.focus(edit)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Bearbeiten')
  })

  it('puts the offline reason on its own line below the buttons and keeps the pen focusable (#731)', () => {
    vi.spyOn(foodly.offline, 'isOffline').mockReturnValue(true)
    renderProfile()
    const edit = screen.getByRole('button', { name: 'Bearbeiten' })
    expect(edit.getAttribute('aria-disabled')).toBe('true')
    const hint = document.getElementById(edit.getAttribute('aria-describedby')!)!
    expect(hint.textContent).toBe('Bearbeiten ist offline nicht möglich.')
    expect(hint.className.split(/\s+/)).toEqual(expect.arrayContaining(['basis-full', 'text-right']))
    expect(hint.parentElement).toBe(edit.parentElement!.parentElement)
    fireEvent.click(edit)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('signs out with Abmelden', () => {
    const signOut = vi.spyOn(foodly.auth, 'signOut').mockResolvedValue()
    renderProfile()
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
  it('asks first when offline changes would be lost', async () => {
    const signOut = vi.spyOn(foodly.auth, 'signOut').mockResolvedValue()
    vi.spyOn(foodly.offline, 'queueState').mockReturnValue({ pending: 2, failed: null })
    renderProfile()
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
    expect(signOut).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('2 Änderungen wurden noch nicht hochgeladen')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem abmelden' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})
