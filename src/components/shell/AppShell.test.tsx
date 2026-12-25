import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'
import { HEADER_HIT } from './headerHit'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { TimerProvider } from '../../timers/TimerProvider'
import { setCoarsePointer, setViewport } from '../../test/viewport'

const CATEGORIES = [
  {
    id: 2,
    user: 1,
    name: 'Favoriten',
    recipes: [1, 2, 3],
    order: 1,
    color: '#e11d48',
    colorLight: null,
    colorDark: null,
  },
  { id: 5, user: 1, name: 'Schnell', recipes: [4], order: 2, color: '#0ea5e9', colorLight: null, colorDark: null },
]
// Swapped per test for the loading / error / empty states.
const catalog = vi.hoisted(() => ({ categories: { status: 'ready', list: [] as unknown[] } }))

vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useMe: () => ({ id: 1, name: 'Kolja', profilePicture: null }),
  useCategories: () => catalog.categories,
}))

// A page with its own state: if the shell remounted the routed page, the count would reset.
function Counter() {
  const [n, setN] = useState(0)
  return (
    <button type="button" onClick={() => setN(n + 1)}>
      count {n}
    </button>
  )
}

// Shows the query too: „Aus Link“ opens the import in the editor via ?import=url (#644).
function EditorPage() {
  const { search } = useLocation()
  return <p>editor page{search}</p>
}

function renderAt(entry: string) {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <TimerProvider userId={1}>
          <MemoryRouter useTransitions={false} initialEntries={[entry]}>
            <AppShell>
              <Routes>
                <Route path="/" element={<p>start page</p>} />
                <Route path="/recipes" element={<Counter />} />
                <Route path="/recipes/new" element={<EditorPage />} />
                <Route path="/recipes/new/photo" element={<p>photo page</p>} />
                <Route path="/recipes/:id/edit" element={<p>editor page</p>} />
                <Route path="/recipes/:id" element={<p>detail page</p>} />
                <Route path="/categories" element={<p>categories page</p>} />
                <Route path="/glossary" element={<p>glossary page</p>} />
                <Route path="/categories/:id" element={<p>category page</p>} />
                <Route path="/profile" element={<p>profile page</p>} />
                <Route path="/groups" element={<p>groups page</p>} />
                <Route path="/groups/:id" element={<p>group page</p>} />
                <Route path="/planner" element={<p>planner page</p>} />
                <Route path="/shopping/:id" element={<p>shopping page</p>} />
              </Routes>
            </AppShell>
          </MemoryRouter>
        </TimerProvider>
      </TooltipProvider>
    </ThemeProvider>,
  )
}

const sidebar = () => screen.getByRole('complementary', { name: 'Seitenleiste' })
const mainNav = () => screen.getByRole('navigation', { name: 'Hauptnavigation' })

beforeEach(() => {
  localStorage.clear()
  catalog.categories = { status: 'ready', list: CATEGORIES }
})
afterEach(() => setViewport(1024))

describe('AppShell on the desktop', () => {
  it('keeps the sidebar in the editor (#218)', () => {
    renderAt('/recipes/5/edit')
    sidebar()
    mainNav()
  })

  it('keeps the 60 px default header height (no phone override on the shell root)', () => {
    renderAt('/recipes')
    const header = screen.getByRole('banner')
    expect(header.className).toContain('h-(--site-nav-h)')
    expect(document.documentElement.hasAttribute('data-shell-phone')).toBe(false)
  })

  it('shows the sidebar with the destinations, "Neues Rezept" and the categories', () => {
    renderAt('/recipes')
    const side = within(sidebar())
    expect(side.getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('page')
    expect(side.getByRole('button', { name: 'Neues Rezept' }).getAttribute('aria-haspopup')).toBe('menu')
    const destinations = within(mainNav())
      .getAllByRole('link')
      .map((l) => l.textContent)
    expect(destinations.indexOf('Start')).toBeLessThan(destinations.indexOf('Rezepte'))
    expect(side.getByRole('link', { name: 'Start' }).getAttribute('aria-current')).toBeNull()
    expect(side.getByRole('link', { name: /Favoriten/ }).getAttribute('href')).toBe('/categories/2')
    side.getByText('3')
    // phone-only pieces are absent
    expect(screen.getAllByRole('navigation', { name: 'Hauptnavigation' })).toHaveLength(1)
    expect(screen.queryByRole('link', { name: 'Profil & Einstellungen' })).toBeNull()
  })

  it('lists Gruppen after Rezepte, leading to /groups and current there and on a group page (#495)', () => {
    renderAt('/groups/3')
    const links = within(mainNav()).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Start', 'Rezepte', 'Planer', 'Einkauf', 'Gruppen'])
    // #672: on the desktop the groups stay out of the profile and have no back arrow.
    expect(
      within(sidebar())
        .getByRole('link', { name: /Profil & Einstellungen/ })
        .getAttribute('aria-current'),
    ).toBeNull()
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Zurück' })).toBeNull()
    const groups = within(mainNav()).getByRole('link', { name: 'Gruppen' })
    expect(groups.getAttribute('aria-current')).toBe('location')
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(groups)
    screen.getByText('groups page')
    expect(within(mainNav()).getByRole('link', { name: 'Gruppen' }).getAttribute('aria-current')).toBe('page')
    expect(within(screen.getByRole('banner')).getByText('Gruppen'))
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Zurück' })).toBeNull()
    expect(
      within(sidebar())
        .getByRole('link', { name: /Profil & Einstellungen/ })
        .getAttribute('aria-current'),
    ).toBeNull()
  })

  it('lists Planer and makes it current on /planner (#672)', () => {
    renderAt('/planner')
    const planner = within(mainNav()).getByRole('link', { name: 'Planer' })
    expect(planner.getAttribute('href')).toBe('/planner')
    expect(planner.getAttribute('aria-current')).toBe('page')
  })

  it('makes Einkauf current on a list’s page (#823)', () => {
    renderAt('/shopping/3')
    const shopping = within(mainNav()).getByRole('link', { name: 'Einkauf' })
    // Not /shopping: that forwards back here and would cost a second Back.
    expect(shopping.getAttribute('href')).toBe('/shopping/3')
    expect(shopping.getAttribute('aria-current')).toBe('location')
  })

  it('marks Start current on / only', () => {
    renderAt('/')
    const nav = within(mainNav())
    expect(nav.getByRole('link', { name: 'Start' }).getAttribute('href')).toBe('/')
    expect(nav.getByRole('link', { name: 'Start' }).getAttribute('aria-current')).toBe('page')
    expect(nav.getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBeNull()
    within(screen.getByRole('banner')).getByText('Start')
  })

  it('is 248 px wide expanded and 64 px collapsed (#246)', () => {
    renderAt('/recipes')
    // The shell's --shell-left (overlay inset) has to move with the sidebar width.
    const shell = () => sidebar().closest('.min-h-screen')!.className.split(/\s+/)
    expect(sidebar().className.split(/\s+/)).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
    expect(shell()).toContain('[--shell-left:calc(15.5rem+env(safe-area-inset-left))]')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    expect(sidebar().className.split(/\s+/)).toContain('w-[calc(4rem+env(safe-area-inset-left))]')
    expect(shell()).toContain('[--shell-left:calc(4rem+env(safe-area-inset-left))]')
  })

  // #307: collapsed, the entries are 39 px wide; on touch 1 px less right padding makes them 40.
  it('narrows the collapsed rail padding on touch only', () => {
    renderAt('/recipes')
    expect(sidebar().className.split(/\s+/)).not.toContain('touch:pr-[11px]')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    expect(sidebar().className.split(/\s+/)).toEqual(expect.arrayContaining(['pr-3', 'touch:pr-[11px]']))
  })

  it('collapses to icons, remembers it, and expands again', () => {
    const { unmount } = renderAt('/recipes')
    within(sidebar()).getByRole('link', { name: 'Foodly' })
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    expect(within(sidebar()).queryByRole('link', { name: 'Foodly' })).toBeNull()
    expect(within(sidebar()).queryByText('Favoriten')).toBeNull()
    expect(within(sidebar()).getByRole('link', { name: 'Favoriten (3)' })).toBeTruthy()
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' })).toBeTruthy()
    expect(localStorage.getItem('foodly:sidebar-collapsed')).toBe('1')

    unmount()
    renderAt('/recipes')
    expect(within(sidebar()).queryByText('Favoriten')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste ausklappen' }))
    within(sidebar()).getByText('Favoriten')
    expect(localStorage.getItem('foodly:sidebar-collapsed')).toBe('0')
  })

  it('starts collapsed below 1024 px and open from 1024 px while nothing is saved (#222)', () => {
    for (const [width, expected] of [
      [761, 'w-[calc(4rem+env(safe-area-inset-left))]'],
      [800, 'w-[calc(4rem+env(safe-area-inset-left))]'],
      [1023, 'w-[calc(4rem+env(safe-area-inset-left))]'],
      [1024, 'w-[calc(15.5rem+env(safe-area-inset-left))]'],
      [1280, 'w-[calc(15.5rem+env(safe-area-inset-left))]'],
    ] as const) {
      setViewport(width)
      const { unmount } = renderAt('/recipes')
      expect(sidebar().className.split(/\s+/)).toContain(expected)
      unmount()
    }
  })

  it('follows the breakpoint on resize without saving anything (#222)', () => {
    setViewport(1280)
    renderAt('/recipes')
    const width = () => sidebar().className.split(/\s+/)
    expect(width()).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
    setViewport(800)
    expect(width()).toContain('w-[calc(4rem+env(safe-area-inset-left))]')
    screen.getByRole('button', { name: 'Seitenleiste ausklappen' })
    expect(sidebar().closest('.min-h-screen')!.className.split(/\s+/)).toContain(
      '[--shell-left:calc(4rem+env(safe-area-inset-left))]',
    )
    setViewport(1280)
    expect(width()).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
    screen.getByRole('button', { name: 'Seitenleiste einklappen' })
    expect(localStorage.getItem('foodly:sidebar-collapsed')).toBeNull()
  })

  it('keeps a choice made at 800 px after a reload and on every width (#222)', () => {
    setViewport(800)
    const { unmount } = renderAt('/recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste ausklappen' }))
    expect(localStorage.getItem('foodly:sidebar-collapsed')).toBe('0')

    unmount()
    renderAt('/recipes')
    const width = () => sidebar().className.split(/\s+/)
    expect(width()).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
    screen.getByRole('button', { name: 'Seitenleiste einklappen' })
    setViewport(1280)
    expect(width()).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
    setViewport(800)
    expect(width()).toContain('w-[calc(15.5rem+env(safe-area-inset-left))]')
  })

  it('keeps a saved "collapsed" on wide screens too (#222)', () => {
    localStorage.setItem('foodly:sidebar-collapsed', '1')
    setViewport(1280)
    renderAt('/recipes')
    const width = () => sidebar().className.split(/\s+/)
    expect(width()).toContain('w-[calc(4rem+env(safe-area-inset-left))]')
    setViewport(800)
    expect(width()).toContain('w-[calc(4rem+env(safe-area-inset-left))]')
    setViewport(1280)
    expect(width()).toContain('w-[calc(4rem+env(safe-area-inset-left))]')
  })

  it('leads to the start page from the wordmark', () => {
    renderAt('/recipes/1')
    const wordmark = within(sidebar()).getByRole('link', { name: 'Foodly' })
    expect(wordmark.getAttribute('href')).toBe('/')
    fireEvent.click(wordmark)
    screen.getByText('start page')
  })

  it('gives the wordmark the 3 px focus ring in the sidebar ring colour (#90/#95)', () => {
    renderAt('/recipes')
    const classes = within(sidebar()).getByRole('link', { name: 'Foodly' }).className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['focus-visible:ring-[3px]', 'focus-visible:ring-sidebar-ring']))
    expect(classes).not.toContain('focus-visible:ring-2')
  })

  it('sets the wordmark at the mockup 17/700, not .font-display (#246)', () => {
    renderAt('/recipes')
    const classes = within(sidebar()).getByText('Foodly').className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['text-[17px]', 'font-bold']))
    expect(classes).not.toContain('font-display')
  })

  it('highlights the single shown category instead of "Rezepte"', () => {
    renderAt('/recipes?cat=2')
    const side = within(sidebar())
    // Highlighted, but its link leads to the category page, which this is not.
    expect(side.getByRole('link', { name: /Favoriten/ }).getAttribute('aria-current')).toBe('location')
    expect(side.getByRole('link', { name: /Schnell/ }).getAttribute('aria-current')).toBeNull()
    expect(side.getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).not.toBe('page')
  })

  it('keeps the view prefs in the "Rezepte" link but drops the filters; category links are plain', () => {
    renderAt('/recipes?sort=rating&view=compact&cat=2&tag=x')
    const side = within(sidebar())
    expect(side.getByRole('link', { name: 'Rezepte' }).getAttribute('href')).toBe(
      '/recipes?sort=rating&view=compact&group=1',
    )
    expect(side.getByRole('link', { name: /Schnell/ }).getAttribute('href')).toBe('/categories/5')
  })

  it('highlights the category on its page and shows "Rezepte / <Name>" in the header', () => {
    renderAt('/categories/2')
    screen.getByText('category page')
    const side = within(sidebar())
    expect(side.getByRole('link', { name: /Favoriten/ }).getAttribute('aria-current')).toBe('page')
    expect(side.getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).not.toBe('page')
    const crumb = within(screen.getByRole('navigation', { name: 'Pfad' }))
    expect(crumb.getByRole('link', { name: 'Rezepte' }).getAttribute('href')).toBe('/recipes?group=1')
    expect(crumb.getByText('Favoriten').getAttribute('aria-current')).toBe('page')
  })

  it('shows only "Rezepte" in the header while the category is unknown', () => {
    renderAt('/categories/999')
    const crumb = screen.getByRole('navigation', { name: 'Pfad' })
    expect(crumb.textContent).toBe('Rezepte')
  })

  it('keeps "Rezepte" current for a category that is not listed', () => {
    renderAt('/recipes?cat=999')
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('page')
  })

  it('shows skeleton rows while the categories load', () => {
    catalog.categories = { status: 'loading', list: [] }
    renderAt('/recipes?cat=2')
    const section = screen.getByRole('navigation', { name: 'Kategorien' })
    // Only the gear: no category entries yet.
    expect(
      within(section)
        .getAllByRole('link')
        .map((a) => a.getAttribute('aria-label')),
    ).toEqual(['Kategorien verwalten'])
    expect(within(section).getAllByTestId('category-skeleton')).toHaveLength(3)
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('page')
  })

  it('hides the categories section when they failed or are empty', () => {
    catalog.categories = { status: 'error', list: [] }
    const { unmount } = renderAt('/recipes')
    expect(screen.queryByRole('navigation', { name: 'Kategorien' })).toBeNull()
    unmount()
    catalog.categories = { status: 'ready', list: [] }
    renderAt('/recipes')
    expect(screen.queryByRole('navigation', { name: 'Kategorien' })).toBeNull()
  })

  // #644: a dropdown with every way to start a recipe.
  it.each([
    ['Leer anlegen', 'editor page'],
    ['Aus Link', 'editor page?import=url'],
    ['Aus Datei', 'editor page?import=file'],
    ['Aus Foto', 'photo page'],
  ])('opens the „Neues Rezept“ menu from the sidebar; „%s“ leads on', async (entry, page) => {
    renderAt('/recipes')
    fireEvent.keyDown(within(sidebar()).getByRole('button', { name: 'Neues Rezept' }), { key: 'Enter' })
    const menu = await screen.findByRole('menu')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Leer anlegen', 'Aus Link', 'Aus Foto', 'Aus Datei'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: entry }))
    await screen.findByText(page)
  })

  it('leads to the profile page from the name at the bottom', () => {
    renderAt('/recipes')
    const row = within(sidebar()).getByRole('link', { name: 'Kolja – Profil & Einstellungen' })
    expect(row.getAttribute('href')).toBe('/profile')
    expect(row.getAttribute('aria-current')).toBeNull()
    within(row).getByText('Kolja')
    fireEvent.click(row)
    screen.getByText('profile page')
  })

  it('leads to the profile page from the avatar in the collapsed sidebar', () => {
    renderAt('/recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Profil & Einstellungen' }))
    screen.getByText('profile page')
  })

  it('marks the profile entry current on /profile, /categories and /glossary, not on a category page', () => {
    const profileRow = () => within(sidebar()).getByRole('link', { name: 'Kolja – Profil & Einstellungen' })
    const { unmount } = renderAt('/profile')
    expect(profileRow().getAttribute('aria-current')).toBe('page')
    expect(within(mainNav()).getByRole('link', { name: 'Start' }).getAttribute('aria-current')).toBeNull()
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBeNull()
    unmount()
    const second = renderAt('/categories')
    expect(profileRow().getAttribute('aria-current')).toBe('location')
    second.unmount()
    const third = renderAt('/glossary')
    expect(profileRow().getAttribute('aria-current')).toBe('location')
    third.unmount()
    renderAt('/categories/2')
    expect(profileRow().getAttribute('aria-current')).toBeNull()
  })

  it('marks the profile avatar current in the collapsed sidebar', () => {
    renderAt('/profile')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    const avatar = within(sidebar()).getByRole('link', { name: 'Profil & Einstellungen' })
    expect(avatar.getAttribute('aria-current')).toBe('page')
    expect(avatar.className).toContain('bg-sidebar-accent')
  })

  it('leads to the categories page from the gear next to "Kategorien"', () => {
    renderAt('/recipes')
    const gear = within(sidebar()).getByRole('link', { name: 'Kategorien verwalten' })
    expect(gear.getAttribute('href')).toBe('/categories')
    fireEvent.click(gear)
    screen.getByText('categories page')
    expect(screen.getByRole('banner').textContent).toContain('Kategorien')
  })

  it('shows only the category name in the collapsed tooltip, keeping the count in the aria-label (#246)', async () => {
    renderAt('/recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    const link = within(sidebar()).getByRole('link', { name: 'Favoriten (3)' })
    act(() => link.focus())
    // Not via getByText: Radix renders the tooltip label twice.
    expect((await screen.findByRole('tooltip')).textContent).toBe('Favoriten')
  })

  it('replaces the "Kategorien" heading with a divider only when collapsed, also while loading (#246)', () => {
    const { unmount } = renderAt('/recipes')
    expect(within(sidebar()).queryByTestId('category-divider')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    within(sidebar()).getByTestId('category-divider')
    expect(within(sidebar()).queryByRole('heading', { name: 'Kategorien' })).toBeNull()
    unmount()
    catalog.categories = { status: 'loading', list: [] }
    renderAt('/recipes')
    within(sidebar()).getByTestId('category-divider')
  })

  it('sets the "Kategorien" heading in subtle (#246)', () => {
    renderAt('/recipes')
    expect(within(sidebar()).getByRole('heading', { name: 'Kategorien' }).className.split(/\s+/)).toContain(
      'text-subtle-foreground',
    )
  })

  it('has no gear in the collapsed sidebar', () => {
    renderAt('/recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste einklappen' }))
    expect(within(sidebar()).queryByRole('link', { name: 'Kategorien verwalten' })).toBeNull()
  })
})

describe('AppShell on the phone', () => {
  beforeEach(() => setViewport(375))

  it('has a 48 px header below the top inset (the offset the category headers stick at)', () => {
    renderAt('/recipes')
    const header = screen.getByRole('banner')
    expect(header.className).toContain('h-(--site-nav-h)')
    expect(header.className.split(/\s+/)).toContain('pt-[env(safe-area-inset-top)]')
    expect(document.documentElement.hasAttribute('data-shell-phone')).toBe(true)
  })

  it('keeps 44 px tap targets for the 40 px header buttons (#629)', () => {
    renderAt('/recipes/1')
    const header = within(screen.getByRole('banner'))
    for (const name of ['Zurück', 'Timer']) {
      const classes = header.getByRole(name === 'Zurück' ? 'link' : 'button', { name }).className.split(/\s+/)
      expect(classes).toEqual(expect.arrayContaining(['phone:size-10', ...HEADER_HIT.split(' ')]))
    }
  })

  it('puts a pill behind the current tab only, animated only without reduced motion (#629)', () => {
    renderAt('/recipes')
    const pill = (name: string) =>
      within(mainNav()).getByRole('link', { name }).querySelector('.bg-sidebar-accent.rounded-full')
    const recipes = within(mainNav()).getByRole('link', { name: 'Rezepte' })
    expect(recipes.getAttribute('aria-current')).toBe('page')
    const classes = pill('Rezepte')?.className.split(/\s+/) ?? []
    expect(classes).toContain('motion-safe:animate-tab-pill')
    expect(classes.filter((c) => /animate|transition/.test(c) && !c.startsWith('motion-safe:'))).toEqual([])
    for (const name of ['Start', 'Planer', 'Profil']) {
      expect(within(mainNav()).getByRole('link', { name }).getAttribute('aria-current')).toBeNull()
      expect(pill(name)).toBeNull()
    }
    fireEvent.click(within(mainNav()).getByRole('link', { name: 'Start' }))
    expect(pill('Start')).not.toBeNull()
    expect(pill('Rezepte')).toBeNull()
  })

  it('opens a page from the tab bar at the top, at once (#526)', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    try {
      renderAt('/')
      expect(scrollTo).not.toHaveBeenCalled()
      fireEvent.click(within(mainNav()).getByRole('link', { name: 'Planer' }))
      screen.getByText('planner page')
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, left: 0, behavior: 'instant' })
      fireEvent.click(within(mainNav()).getByRole('link', { name: 'Start' }))
      screen.getByText('start page')
      expect(scrollTo).toHaveBeenCalledTimes(2)
      // Same page again: no new path, no reset.
      fireEvent.click(within(mainNav()).getByRole('link', { name: 'Start' }))
      expect(scrollTo).toHaveBeenCalledTimes(2)
    } finally {
      scrollTo.mockRestore()
    }
  })

  it('has a 52 px "+" with the mockup shadow', () => {
    renderAt('/recipes')
    const fab = screen.getByRole('button', { name: 'Neues Rezept' })
    expect(fab.className).toContain('size-13')
    expect(fab.className).toContain('shadow-[0_6px_20px_rgb(0_0_0/0.22)]')
    expect(fab.className).not.toContain('size-14')
    expect(fab.className).not.toContain('shadow-lg')
  })

  it('has no avatar in the header (#537)', () => {
    renderAt('/recipes')
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: /Profil/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Profil & Einstellungen' })).toBeNull()
  })

  it('has a "Profil" tab with the 22 px avatar, the initial as fallback (#537)', () => {
    renderAt('/recipes')
    const tab = within(mainNav()).getByRole('link', { name: 'Profil' })
    expect(tab.getAttribute('href')).toBe('/profile')
    expect(tab.className.split(/\s+/)).toEqual(expect.arrayContaining(['text-[11px]', 'gap-0.5']))
    // Inside the 56×32 pill frame (#629).
    const avatar = tab.querySelector('.h-8.w-14 > .relative')!.firstElementChild!
    expect(avatar.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-5.5', 'rounded-full']))
    expect(avatar.textContent).toBe('K')
    expect(tab.getAttribute('aria-current')).toBeNull()
  })

  it('has a translucent, blurred tab bar with 22 px icons and 11 px labels (#246)', () => {
    renderAt('/recipes')
    const nav = mainNav()
    expect(nav.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['tab-bar', 'bg-sidebar/92', 'backdrop-blur-[14px]']),
    )
    const tab = within(nav).getByRole('link', { name: 'Rezepte' })
    expect(tab.className.split(/\s+/)).toEqual(expect.arrayContaining(['text-[11px]', 'gap-0.5']))
    expect(tab.querySelector('svg')!.getAttribute('class')!.split(/\s+/)).toContain('size-5.5')
  })

  it('leads to the profile page from the "Profil" tab, also from a subpage', () => {
    renderAt('/recipes/7')
    fireEvent.click(within(mainNav()).getByRole('link', { name: 'Profil' }))
    screen.getByText('profile page')
  })

  it('marks only "Profil" current on /profile, /categories and /glossary (#537)', () => {
    const current = () =>
      ['Start', 'Rezepte', 'Planer', 'Einkauf', 'Profil'].map((name) =>
        within(mainNav()).getByRole('link', { name }).getAttribute('aria-current'),
      )
    renderAt('/profile')
    expect(current()).toEqual([null, null, null, null, 'page'])
    expect(within(mainNav()).getByRole('link', { name: 'Profil' }).className).toContain('text-foreground')
    cleanup()
    renderAt('/categories')
    expect(current()).toEqual([null, null, null, null, 'location'])
    cleanup()
    renderAt('/glossary')
    expect(current()).toEqual([null, null, null, null, 'location'])
    cleanup()
    renderAt('/categories/2')
    expect(within(mainNav()).getByRole('link', { name: 'Profil' }).getAttribute('aria-current')).toBeNull()
  })

  it('shows tab bar and "+" button on the list; "+" opens the editor', async () => {
    renderAt('/recipes')
    expect(screen.queryByRole('complementary', { name: 'Seitenleiste' })).toBeNull()
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('page')
    fireEvent.click(screen.getByRole('button', { name: 'Neues Rezept' }))
    const sheet = await screen.findByRole('dialog', { name: 'Neues Rezept' })
    fireEvent.click(within(sheet).getByRole('menuitem', { name: 'Leer anlegen' }))
    await screen.findByText('editor page')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  // #644: the "+" opens a sheet with every way to start a recipe.
  it.each([
    ['Aus Link', 'editor page?import=url'],
    ['Aus Datei', 'editor page?import=file'],
    ['Aus Foto', 'photo page'],
  ])('opens the „Neues Rezept“ sheet from the "+"; „%s“ leads on', async (entry, page) => {
    renderAt('/')
    fireEvent.click(screen.getByRole('button', { name: 'Neues Rezept' }))
    const sheet = await screen.findByRole('dialog', { name: 'Neues Rezept' })
    expect(
      within(sheet)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Leer anlegen', 'Aus Link', 'Aus Foto', 'Aus Datei'])
    fireEvent.click(within(sheet).getByRole('menuitem', { name: entry }))
    await screen.findByText(page)
  })

  it('shows Start active, the wordmark and the "+" button on /', () => {
    renderAt('/')
    expect(within(mainNav()).getByRole('link', { name: 'Start' }).getAttribute('aria-current')).toBe('page')
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBeNull()
    const banner = within(screen.getByRole('banner'))
    banner.getByText('Foodly')
    expect(banner.queryByText('Start')).toBeNull()
    expect(screen.getByRole('button', { name: 'Neues Rezept' }).getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('has five tabs, Start, Rezepte, Planer, Einkauf, Profil (#672, #823)', () => {
    renderAt('/planner')
    const tabs = within(mainNav()).getAllByRole('link')
    expect(tabs).toEqual(
      ['Start', 'Rezepte', 'Planer', 'Einkauf', 'Profil'].map((name) => within(mainNav()).getByRole('link', { name })),
    )
    expect(tabs[2].getAttribute('href')).toBe('/planner')
    expect(tabs[2].getAttribute('aria-current')).toBe('page')
    expect(within(mainNav()).queryByRole('link', { name: 'Gruppen' })).toBeNull()
  })

  it('puts the groups under Profil, with back arrows to the profile and to /groups (#672)', () => {
    const banner = () => within(screen.getByRole('banner'))
    const profileTab = () => within(mainNav()).getByRole('link', { name: 'Profil' })
    renderAt('/groups')
    expect(profileTab().getAttribute('aria-current')).toBe('location')
    expect(banner().getByRole('link', { name: 'Zurück' }).getAttribute('href')).toBe('/profile')
    banner().getByText('Gruppen')
    cleanup()
    renderAt('/groups/3')
    expect(profileTab().getAttribute('aria-current')).toBe('location')
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBeNull()
    // No in-app history behind a direct link: the plain link to /groups applies.
    fireEvent.click(banner().getByRole('link', { name: 'Zurück' }))
    screen.getByText('groups page')
  })

  it('does not mark Start current on the list', () => {
    renderAt('/recipes')
    expect(within(mainNav()).getByRole('link', { name: 'Start' }).getAttribute('aria-current')).toBeNull()
  })

  it('keeps "Rezepte" current on a category view (no category tabs)', () => {
    renderAt('/recipes?cat=2')
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('page')
  })

  it('keeps "Rezepte" active on a category page, with the "+" button', () => {
    renderAt('/categories/2')
    const tab = within(mainNav()).getByRole('link', { name: 'Rezepte' })
    expect(tab.getAttribute('aria-current')).toBe('location')
    expect(tab.className).toContain('text-foreground')
    expect(screen.getByRole('button', { name: 'Neues Rezept' }).getAttribute('aria-haspopup')).toBe('dialog')
  })

  it.each(['/recipes/new', '/recipes/5/edit'])(
    'shows no tab bar and no "+" button in the editor (%s, #218)',
    (path) => {
      renderAt(path)
      screen.getByText('editor page')
      expect(screen.queryByRole('navigation', { name: 'Hauptnavigation' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Neues Rezept' })).toBeNull()
      // The page reaches the bottom edge: no tab-bar padding, no tab-bar inset for fixed bars.
      expect(screen.getByRole('main').parentElement!.className.split(/\s+/)).not.toContain('pb-(--shell-bottom)')
      expect(document.documentElement.hasAttribute('data-shell-phone')).toBe(true)
      expect(document.documentElement.hasAttribute('data-shell-tabbar')).toBe(false)
    },
  )

  // #220: with viewport-fit=cover the home indicator would sit on the labels and the "+".
  it('lifts the tab bar labels and the "+" above the bottom inset', () => {
    renderAt('/recipes')
    const bar = mainNav().className.split(/\s+/)
    expect(bar).toContain('h-[calc(4rem+env(safe-area-inset-bottom))]')
    expect(bar).toContain('pb-[env(safe-area-inset-bottom)]')
    const fab = screen.getByRole('button', { name: 'Neues Rezept' }).parentElement!.className.split(/\s+/)
    expect(fab).toContain('bottom-[calc(5rem+env(safe-area-inset-bottom))]')
  })

  it('keeps the tab bar, its padding and inset on the list (#218)', () => {
    renderAt('/recipes')
    mainNav()
    screen.getByRole('button', { name: 'Neues Rezept' })
    expect(screen.getByRole('main').parentElement!.className.split(/\s+/)).toContain('pb-(--shell-bottom)')
    expect(document.documentElement.hasAttribute('data-shell-tabbar')).toBe(true)
  })

  it('has no "+" button and no avatar on sub-pages', () => {
    renderAt('/recipes/5')
    screen.getByText('detail page')
    // still inside the "Rezepte" section, but not that page
    expect(within(mainNav()).getByRole('link', { name: 'Rezepte' }).getAttribute('aria-current')).toBe('location')
    mainNav()
    expect(screen.queryByRole('button', { name: 'Neues Rezept' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Profil & Einstellungen' })).toBeNull()
  })
})

it('keeps the page mounted when crossing the breakpoint', () => {
  renderAt('/recipes')
  fireEvent.click(screen.getByRole('button', { name: 'count 0' }))
  setViewport(375)
  screen.getByRole('button', { name: 'count 1' })
  expect(screen.queryByRole('complementary', { name: 'Seitenleiste' })).toBeNull()
  mainNav()
  setViewport(1024)
  screen.getByRole('button', { name: 'count 1' })
  sidebar()
})

it('drops the tab bar in the editor when crossing to the phone and keeps the page (#218)', () => {
  renderAt('/recipes/5/edit')
  sidebar()
  setViewport(375)
  screen.getByText('editor page')
  expect(screen.queryByRole('navigation', { name: 'Hauptnavigation' })).toBeNull()
  setViewport(1024)
  sidebar()
  mainNav()
})

describe('Timer button in the header', () => {
  const openTimers = () => fireEvent.click(screen.getByRole('button', { name: 'Timer' }))

  it('opens a popover on the desktop', async () => {
    renderAt('/recipes')
    openTimers()
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    expect(panel.getAttribute('data-slot')).toBe('popover-content')
    within(panel).getByText('Kein Timer läuft.')
    expect(screen.getByRole('button', { name: 'Timer' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('opens a sheet on the phone', async () => {
    setViewport(375)
    renderAt('/recipes/1')
    openTimers()
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    expect(panel.getAttribute('data-test-id')).toBe('timer-sheet')
    expect(screen.getByRole('button', { name: 'Timer' }).getAttribute('aria-expanded')).toBe('true')

    // The header button toggles the sheet closed again.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Timer' }))
    openTimers()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
  })

  // Radix registers the outside-pointer listener of a freshly opened layer only after a tick.
  const openSheet = async () => {
    setViewport(375)
    renderAt('/recipes')
    openTimers()
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    await act(() => new Promise((r) => setTimeout(r, 0)))
    return panel
  }

  it('closes the phone sheet from the header button without reopening it', async () => {
    await openSheet()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Timer' }))
    openTimers()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Timer' }).getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Timer' })))
  })

  it('keeps the phone sheet non-modal', async () => {
    await openSheet()
    // A modal sheet would hide the page from the accessibility tree and switch off its pointer events.
    screen.getByRole('button', { name: 'count 0' })
    expect(document.body.style.pointerEvents).not.toBe('none')
  })

  it('keeps the phone sheet open for a press on a toast and beside it, with a visible ✕ to close it (#655)', async () => {
    const panel = await openSheet()
    const toaster = document.createElement('div')
    toaster.setAttribute('data-sonner-toaster', '')
    toaster.innerHTML = '<button type="button">Stopp</button>'
    document.body.append(toaster)
    try {
      fireEvent.pointerDown(within(toaster).getByRole('button', { name: 'Stopp' }))
      fireEvent.pointerDown(document.body)
      await act(() => new Promise((r) => setTimeout(r, 0)))
      expect(screen.getByRole('dialog', { name: 'Timer' })).toBeTruthy()
      expect(within(panel).getByRole('button', { name: 'Schließen' }).className).not.toContain('sr-only')
    } finally {
      toaster.remove()
    }
  })

  it('closes the phone sheet from "Schließen" and returns focus to the header button', async () => {
    const panel = await openSheet()
    fireEvent.click(within(panel).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Timer' })))
  })

  // Desktop focus return goes straight to the header button (it used to be looked up inside a span wrapper).
  const openPopover = async () => {
    renderAt('/recipes')
    openTimers()
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    await act(() => new Promise((r) => setTimeout(r, 0)))
    return panel
  }

  it('returns focus to the header button when the desktop popover closes with Escape', async () => {
    await openPopover()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Timer' })))
  })

  it('closes the desktop popover from the header button without reopening it', async () => {
    await openPopover()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Timer' }))
    openTimers()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Timer' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('closes the desktop popover from its ✕ and returns focus to the header button', async () => {
    const panel = await openPopover()
    expect(within(panel).getByRole('heading', { name: 'Timer' })).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Timer' })))
  })

  it('lists a started timer above the form and removes it with ✕', async () => {
    const panel = await openPopover()
    fireEvent.click(within(panel).getByRole('button', { name: 'Starten' }))
    const bar = within(panel).getByRole('progressbar', { name: 'Fortschritt Timer' })
    const form = within(panel).getByRole('form', { name: 'Neuer Timer' })
    expect(bar.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(within(panel).getByRole('button', { name: 'Entfernen' }))
    within(panel).getByText('Kein Timer läuft.')
    expect(within(panel).queryByRole('progressbar')).toBeNull()
  })

  it('shows the countdown of a started timer', async () => {
    renderAt('/recipes')
    openTimers()
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    fireEvent.click(within(panel).getByRole('button', { name: '10 min' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Starten' }))
    expect(screen.getByRole('button', { name: 'Timer' }).textContent).toBe('10:00')
  })
})

// #628: at the page's ends only the content springs; header and tab bar never move.
describe('Rubber band on touch', () => {
  const pullDown = (target: Element) => {
    fireEvent.touchStart(target, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchMove(target, { touches: [{ clientX: 100, clientY: 110 }] })
    fireEvent.touchMove(target, { touches: [{ clientX: 100, clientY: 210 }] })
  }
  beforeEach(() => {
    setViewport(375)
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
  })
  afterEach(() => setCoarsePointer(false))

  it('moves only the content when pulled at the top, and back to rest on release', () => {
    setCoarsePointer(true)
    renderAt('/recipes')
    const main = screen.getByRole('main')
    pullDown(screen.getByRole('button', { name: 'count 0' }))
    expect(main.style.transform).toBe('translateY(35px)')
    expect(screen.getByRole('banner').style.transform).toBe('')
    expect(mainNav().closest('nav')!.style.transform).toBe('')
    expect(main.contains(screen.getByRole('banner'))).toBe(false)
    expect(main.contains(mainNav())).toBe(false)
    fireEvent.touchEnd(main, { touches: [] })
    fireEvent.transitionEnd(main)
    expect(main.style.transform).toBe('')
  })

  it('is off without a coarse pointer (desktop, mouse, trackpad)', () => {
    setViewport(1280)
    renderAt('/recipes')
    pullDown(screen.getByRole('button', { name: 'count 0' }))
    expect(screen.getByRole('main').style.transform).toBe('')
  })
})
