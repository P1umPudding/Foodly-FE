import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider, buttonVariants } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'
import { touchNoFocusFillSelector } from '../test/touchFocus'
import { setViewport } from '../test/viewport'
import { HEADER_HIT } from '../components/shell/headerHit'

// #301: on phones the action row's two toggles move into the header's ⋯ menu.

vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    rating: [],
    name: 'Pancakes',
    tags: [],
    source: null,
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: 4,
    sizeText: 'Portionen',
    notes: [],
    mainImage: null,
    images: [],
    sections: [
      {
        id: 1,
        name: null,
        steps: ['Rühren'],
        ingredients: [
          { id: 11, ingredient: null, text: 'Mehl', amount: '200', amountPrefix: null, displayName: null, unit: 'g' },
        ],
      },
    ],
    ...over,
  }
}

const OWNER = { owner: 1 }
const EDITOR = { owner: 2, editors: [1] }
const VIEWER = { owner: 2, viewers: [1] }

async function renderDetail(over: Partial<Recipe>, width = 390) {
  setViewport(width)
  vi.spyOn(foodly, 'getRecipe').mockImplementation(async (id) =>
    recipe({ ...over, id, name: id === 5 ? 'Pancakes' : 'Waffeln' }),
  )
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/5']}>
        <Link to="/recipes/6">test-open-6</Link>
        <Routes>
          <Route path="/recipes/:id" element={<RecipeDetail />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
  await screen.findByRole('heading', { name: 'Pancakes' })
}

const openMenu = async () => within(await openResponsiveMenu(screen.getByRole('button', { name: 'Weitere Aktionen' })))

const classesOf = (el: Element) => el.className.split(/\s+/)
// jsdom applies no CSS: the row toggles stay in the DOM, hidden on phones by their wrapper's class.
// hidden: the open menu sheet is modal and takes the page behind it out of the accessibility tree.
const rowToggle = (name: string) => screen.getByRole('button', { name, hidden: true })

function stubWakeLock() {
  const release = vi.fn().mockResolvedValue(undefined)
  const request = vi.fn().mockResolvedValue({ release })
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  return { request, release }
}

afterEach(() => {
  vi.restoreAllMocks()
  delete (navigator as { wakeLock?: unknown }).wakeLock
  setViewport(1024)
})

describe('RecipeDetail on phones (#301)', () => {
  it('keeps the action row on one line and hides its toggles there', async () => {
    await renderDetail(OWNER)
    const toggles = rowToggle('Zutaten abhaken').parentElement!
    expect(classesOf(toggles)).toContain('phone:hidden')
    expect(classesOf(toggles)).not.toContain('phone:basis-full')
    expect(classesOf(toggles.parentElement!)).toContain('phone:contents')
    expect(classesOf(toggles.parentElement!.parentElement!)).toContain('phone:flex-nowrap')
  })

  // #719: the row never widens the page; a long size text truncates beside „Kochen“ (the head grid's column is
  // minmax(0, 1fr), RecipeDetail.head.test.tsx).
  it('truncates a long size text and keeps „Kochen“ whole', async () => {
    await renderDetail({ ...OWNER, sizeNumber: null, sizeText: '26 cm Springform für einen sehr hohen Kuchen' })
    const text = screen.getByText(/26 cm Springform/).closest('.truncate')!
    expect(classesOf(text)).toEqual(expect.arrayContaining(['truncate', 'min-w-0', 'phone:max-w-none']))
    const stepper = screen.getByRole('button', { name: 'Weniger' }).parentElement!
    expect(classesOf(stepper)).toEqual(expect.arrayContaining(['min-w-0', 'phone:flex-1', 'phone:basis-0']))
    expect(classesOf(screen.getByRole('link', { name: /Kochen/ }))).toContain('shrink-0')
  })

  it.each([
    ['owner', OWNER],
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])('gives the %s „Zutaten abhaken“ behind ⋯, switchable, with its state', async (_role, over) => {
    stubWakeLock()
    await renderDetail(over)
    const menu = await openMenu()
    const item = menu.getByRole('menuitemcheckbox', { name: 'Zutaten abhaken' })
    expect(item.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('checkbox', { hidden: true })).toBeNull()

    fireEvent.click(item)
    // The menu stays open, so the new state shows right away.
    expect(menu.getByRole('menuitemcheckbox', { name: 'Zutaten abhaken' }).getAttribute('aria-checked')).toBe('true')
    expect(rowToggle('Zutaten abhaken').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('checkbox', { hidden: true }).length).toBeGreaterThan(0)
  })

  it('shows every toggle item with an icon left and its state as a switch right, on and off', async () => {
    stubWakeLock()
    await renderDetail(OWNER)
    const menu = await openMenu()
    const item = menu.getByRole('menuitemcheckbox', { name: 'Bildschirm anlassen' })
    const [icon, label] = Array.from(item.children)
    // Beside the entry, not in it: no button within a button.
    const indicator = item.nextElementSibling!
    expect(icon.tagName.toLowerCase()).toBe('svg')
    expect(label.textContent).toBe('Bildschirm anlassen')
    expect(indicator.getAttribute('role')).toBe('switch')
    expect(indicator.getAttribute('aria-hidden')).toBe('true')
    expect(indicator.getAttribute('data-state')).toBe('unchecked')
    for (const entry of [...menu.getAllByRole('menuitemcheckbox'), menu.getByRole('menuitem', { name: 'Löschen' })])
      expect(entry.firstElementChild?.tagName.toLowerCase()).toBe('svg')

    fireEvent.click(item)
    expect(item.getAttribute('aria-checked')).toBe('true')
    expect(indicator.getAttribute('data-state')).toBe('checked')
  })

  it.each([
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])(
    'gives the %s without Wake Lock „Zutaten abhaken“ and „Aus meiner Liste entfernen“ behind ⋯ (#520, #544)',
    async (_role, over) => {
      await renderDetail(over)
      const menu = await openMenu()
      const item = menu.getByRole('menuitemcheckbox', { name: 'Zutaten abhaken' })
      expect(menu.getByRole('menuitem', { name: 'Aus meiner Liste entfernen' })).toBeTruthy()
      fireEvent.click(item)
      expect(rowToggle('Zutaten abhaken').getAttribute('aria-pressed')).toBe('true')
      expect(screen.getAllByRole('checkbox', { hidden: true }).length).toBeGreaterThan(0)
    },
  )

  it('switches „Bildschirm anlassen“ behind ⋯ and requests the lock', async () => {
    const { request } = stubWakeLock()
    await renderDetail(VIEWER)
    const menu = await openMenu()
    const item = menu.getByRole('menuitemcheckbox', { name: 'Bildschirm anlassen' })
    expect(item.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(item)
    expect(item.getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
  })

  it('keeps the lock on when the menu closes', async () => {
    const { request, release } = stubWakeLock()
    await renderDetail(OWNER)
    fireEvent.click((await openMenu()).getByRole('menuitemcheckbox', { name: 'Bildschirm anlassen' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(rowToggle('Bildschirm anlassen').getAttribute('aria-pressed')).toBe('true')
    expect(release).not.toHaveBeenCalled()
  })

  it('releases the lock when another recipe opens', async () => {
    const { request, release } = stubWakeLock()
    await renderDetail(OWNER)
    fireEvent.click((await openMenu()).getByRole('menuitemcheckbox', { name: 'Bildschirm anlassen' }))
    await waitFor(() => expect(request).toHaveBeenCalled())
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    fireEvent.click(screen.getByText('test-open-6'))
    await screen.findByRole('heading', { name: 'Waffeln' })
    await waitFor(() => expect(release).toHaveBeenCalled())
    expect(rowToggle('Bildschirm anlassen').getAttribute('aria-pressed')).toBe('false')
  })

  it('leaves out „Bildschirm anlassen“ without the Wake Lock API', async () => {
    await renderDetail(OWNER)
    const menu = await openMenu()
    expect(menu.queryByRole('menuitemcheckbox', { name: 'Bildschirm anlassen' })).toBeNull()
    expect(menu.getByRole('menuitemcheckbox', { name: 'Zutaten abhaken' })).toBeTruthy()
  })

  it('offers „Löschen“ to the owner only', async () => {
    await renderDetail(OWNER)
    expect((await openMenu()).getByRole('menuitem', { name: 'Löschen' })).toBeTruthy()
  })

  it.each([
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])('has no „Löschen“ for the %s', async (_role, over) => {
    stubWakeLock()
    await renderDetail(over)
    expect((await openMenu()).queryByRole('menuitem', { name: 'Löschen' })).toBeNull()
  })

  it('gives every header action a 44 px tap target around its 40 px button (#629)', async () => {
    await renderDetail(OWNER)
    for (const [role, name] of [
      ['button', 'Teilen'],
      ['link', 'Bearbeiten'],
      ['button', 'Weitere Aktionen'],
    ] as const)
      expect(classesOf(screen.getByRole(role, { name }))).toEqual(
        expect.arrayContaining(['phone:size-10', ...HEADER_HIT.split(' ')]),
      )
    cleanup()
    await renderDetail({ ...VIEWER, editors: [] })
    expect(classesOf(screen.getByRole('button', { name: 'Teilen' }))).toEqual(
      expect.arrayContaining(HEADER_HIT.split(' ')),
    )
  })

  it('renders the pencil as ghost', async () => {
    // Outline shares ghost's hover tokens, so the absence of its own tokens is what tells them apart.
    await renderDetail(EDITOR)
    const pencil = classesOf(screen.getByRole('link', { name: 'Bearbeiten' }))
    expect(pencil).toEqual(
      expect.arrayContaining(
        buttonVariants({ variant: 'ghost', size: 'sm' })
          .split(' ')
          .filter((c) => !c.startsWith('gap-')),
      ),
    )
    for (const outlineOnly of ['border', 'bg-background', 'shadow-xs', 'dark:border-input'])
      expect(pencil).not.toContain(outlineOnly)
  })

  it('keeps ⋯ open when growing to desktop, without the entries that move into the header', async () => {
    await renderDetail(OWNER)
    await openMenu()
    setViewport(1024)
    await waitFor(() => expect(screen.queryByRole('menuitemcheckbox', { name: 'Zutaten abhaken' })).toBeNull())
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Als Datei exportieren', 'Löschen'])
  })
})

describe('RecipeDetail on desktop (#301: unchanged)', () => {
  it.each([
    ['owner', OWNER],
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])('shows both toggles in the action row for the %s', async (_role, over) => {
    stubWakeLock()
    await renderDetail(over, 1024)
    expect(rowToggle('Zutaten abhaken')).toBeTruthy()
    expect(rowToggle('Bildschirm anlassen')).toBeTruthy()
  })

  it.each([
    ['owner', OWNER, 'Löschen'],
    ['editor', EDITOR, 'Aus meiner Liste entfernen'],
    ['viewer', VIEWER, 'Aus meiner Liste entfernen'],
  ])('gives the %s the export and one more entry behind ⋯ (#646)', async (_role, over, last) => {
    await renderDetail(over, 1024)
    await openMenu()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Als Datei exportieren', last])
  })

  // #519: on a tablet a tapped entry must not stay grey (the rule in styles.css); with a mouse or the keyboard it keeps
  // postxl's fill.
  it('leaves no focus fill on a tapped ⋯ entry on touch', async () => {
    await renderDetail(OWNER, 1024)
    await openMenu()
    const rule = touchNoFocusFillSelector()
    for (const entry of screen.getAllByRole('menuitem')) {
      entry.focus()
      expect(entry.matches(rule), entry.textContent ?? '').toBe(true)
      expect(classesOf(entry)).toContain('focus:bg-accent')
    }
  })

  it('keeps the outline pencil', async () => {
    await renderDetail(OWNER, 1024)
    expect(classesOf(screen.getByRole('link', { name: 'Bearbeiten' }))).toContain('border')
  })
})
