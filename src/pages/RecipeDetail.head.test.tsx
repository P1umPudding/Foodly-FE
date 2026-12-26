import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { TooltipProvider, buttonVariants } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import { TimerProvider } from '../timers/TimerProvider'
import type { Recipe, User } from '../api/protocol'
import { ref } from '../test/images'
import { redTokens } from '../test/redTokens'

// The quantity is its own element (IngredientPopover), so a quantity like "300 g" spans two nodes: match the whole cell.
const quantityCell = (text: string) => (_: string, el: Element | null) =>
  el?.tagName === 'TD' && el.textContent?.trim() === text

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

const names: Record<number, string> = { 1: 'Ich', 2: 'Mara', 3: 'Jonas' }
const session = vi.hoisted(() => ({ me: 1 as number | null }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => session.me,
  useUsers: (ids: number[]): User[] =>
    ids.filter((id) => names[id]).map((id) => ({ id, name: names[id], profilePicture: null })),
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

function LocationProbe() {
  const location = useLocation()
  const type = useNavigationType()
  return <div data-testid="location">{`${location.pathname}${location.search} ${type}`}</div>
}

// `error`: what a missing recipe throws (set before the render, which loads at once).
function renderDetail(entry: string, recipes: Record<number, Recipe>, error?: Error) {
  vi.spyOn(foodly, 'getRecipe').mockImplementation(async (id) => {
    const found = recipes[id]
    if (!found) throw error ?? new Error(`recipe ${id} not found`)
    return found
  })
  return render(
    <TooltipProvider>
      <TimerProvider userId={1}>
        <MemoryRouter useTransitions={false} initialEntries={[entry]}>
          <Link to="/recipes/6">test-open-6</Link>
          <Routes>
            <Route path="/recipes/:id" element={<RecipeDetail />} />
          </Routes>
          <LocationProbe />
        </MemoryRouter>
      </TimerProvider>
    </TooltipProvider>,
  )
}

const location = () => screen.getByTestId('location').textContent
const heading = () => screen.findByRole('heading', { name: /Pancakes|Waffeln/ })
const classesOf = (el: Element) => el.className.split(/\s+/)
const header = () => document.querySelector<HTMLElement>('article > header')!

afterEach(() => {
  vi.restoreAllMocks()
  session.me = 1
})

describe('RecipeDetail head layout', () => {
  it('with a photo: stacked below 1100 px, two columns from there, hero opens the lightbox at image 1', async () => {
    Element.prototype.scrollTo ??= vi.fn()
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3), images: [ref(4)] }) })
    await heading()

    const classes = classesOf(header())
    // grid-cols-1 (minmax(0, 1fr)), not an implicit auto column: a long size text can't widen the page (#719).
    expect(classes).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', 'min-[1100px]:grid-cols-2']))

    fireEvent.click(screen.getByRole('button', { name: 'Foto groß ansehen' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/1\s*\/\s*2/)).toBeTruthy()
  })

  it('gallery tiles open the lightbox at their own image, the main image included', async () => {
    Element.prototype.scrollTo ??= vi.fn()
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3), images: [ref(4), ref(5)] }) })
    await heading()

    fireEvent.click(screen.getByRole('button', { name: 'Foto 3 groß ansehen' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/3\s*\/\s*3/)).toBeTruthy()
  })

  it('the gallery sits below the sections and above the source', async () => {
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3), images: [ref(4)], source: 'Oma' }) })
    await heading()

    const fotos = screen.getByRole('heading', { name: 'Fotos' })
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(screen.getByText('Zutaten'), fotos)).toBe(true)
    expect(follows(fotos, screen.getByText(/Quelle:/))).toBe(true)
  })

  it('a single image is only the hero: no gallery', async () => {
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3) }) })
    await heading()

    expect(screen.queryByRole('heading', { name: 'Fotos' })).toBeNull()
  })

  it('without a photo: no image, no placeholder, no gallery, a narrower head and a larger title', async () => {
    const { container } = renderDetail('/recipes/5', { 5: recipe() })
    const title = await heading()

    expect(container.querySelector('img')).toBeNull()
    expect(screen.queryByTestId('image-fallback')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Foto groß ansehen' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Fotos' })).toBeNull()
    expect(classesOf(header())).toContain('max-w-[720px]')
    expect(classesOf(title)).toContain('text-[32px]')
  })

  it('gives a long, two-line title without a photo its own line height (no overlap)', async () => {
    renderDetail('/recipes/5', { 5: recipe({ name: 'Hähnchen-Curry mit Reis und Koriander nach Omas Rezept' }) })
    const title = await screen.findByRole('heading', { level: 1, name: /Hähnchen-Curry/ })
    // text-[32px] brings no line height; without its own the lines overlapped (body's 20 px). jsdom can't lay out,
    // so the class stands in for the screenshot check.
    expect(classesOf(title)).toContain('text-[32px]')
    expect(classesOf(title)).toContain('leading-[1.15]')
  })

  it('with a photo the title uses the 26 px token', async () => {
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3) }) })
    expect(classesOf(await heading())).toContain('text-2xl')
  })

  it('shows notes as a bulleted list and leaves out empty parts', async () => {
    renderDetail('/recipes/5', { 5: recipe({ notes: ['Warm servieren', 'Mit Sirup'] }) })
    await heading()

    const list = within(header()).getByRole('list')
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Warm servieren', 'Mit Sirup'])
    expect(list.querySelector('svg')).toBeNull()
    expect(classesOf(list)).toContain('list-disc')
    // No time and no other people: neither part leaves an empty element behind.
    expect(screen.queryByText(/^(von|mit)/)).toBeNull()
  })

  it('shows all tags as chips in the head', async () => {
    renderDetail('/recipes/5', { 5: recipe({ tags: ['Vegan', 'Scharf', 'Schnell'] }) })
    await screen.findByRole('heading', { level: 1, name: 'Pancakes' })
    for (const tag of ['Vegan', 'Scharf', 'Schnell'])
      expect(screen.getByText(tag).parentElement!.className).toContain('bg-tag')
  })

  it('has no inline styles in the head', async () => {
    renderDetail('/recipes/5', { 5: recipe({ mainImage: ref(3), notes: ['x'], time: '20 Min.' }) })
    await heading()
    expect(header().querySelector('[style]')).toBeNull()
  })
})

describe('RecipeDetail time', () => {
  const timeText = async (over: Partial<Recipe>) => {
    renderDetail('/recipes/5', { 5: recipe(over) })
    await heading()
    return screen.queryByTestId('recipe-time')?.textContent ?? null
  }

  it('shows work and total time from the minutes', async () => {
    expect(await timeText({ workMinutes: 15, overallMinutes: 45 })).toBe('15 min Arbeit · 45 min gesamt')
  })

  it('shows only the total time when only it is set', async () => {
    expect(await timeText({ overallMinutes: 45 })).toBe('45 min gesamt')
  })

  it('shows only the work time when only it is set', async () => {
    expect(await timeText({ workMinutes: 15 })).toBe('15 min Arbeit')
  })

  it('falls back to the free-text time without minutes', async () => {
    expect(await timeText({ time: '20 Min.' })).toBe('20 Min.')
  })

  it('prefers the minutes over the free-text time', async () => {
    expect(await timeText({ time: '20 Min.', workMinutes: 15, overallMinutes: 45 })).toBe(
      '15 min Arbeit · 45 min gesamt',
    )
  })

  it('leaves the time out when nothing is set', async () => {
    expect(await timeText({})).toBeNull()
  })
})

describe('RecipeDetail origin', () => {
  it('names the owner of someone else’s recipe', async () => {
    renderDetail('/recipes/5', { 5: recipe({ owner: 2, viewers: [1] }) })
    await heading()
    expect(screen.getByText('von Mara')).toBeTruthy()
  })

  it('leaves the origin out while the current user is still unknown', async () => {
    session.me = null
    renderDetail('/recipes/5', { 5: recipe({ owner: 1, editors: [2] }) })
    await heading()
    expect(screen.queryByText(/^(von|mit) /)).toBeNull()
  })

  it('leaves the origin out while no name is known', async () => {
    renderDetail('/recipes/5', { 5: recipe({ owner: 7, viewers: [1] }) })
    await heading()
    expect(screen.queryByText(/^von/)).toBeNull()
  })

  it('names the editors of my own recipe', async () => {
    renderDetail('/recipes/5', { 5: recipe({ editors: [2, 3] }) })
    await heading()
    expect(screen.getByText('mit Mara, Jonas')).toBeTruthy()
  })
})

describe('RecipeDetail „Kochen“', () => {
  it('is left out for a recipe without steps', async () => {
    renderDetail('/recipes/5', {
      5: recipe({ sections: [{ id: 1, name: null, steps: [], ingredients: [] }] }),
    })
    await heading()
    expect(screen.queryByRole('link', { name: /Kochen/ })).toBeNull()
  })

  it('links to the cook mode with the servings', async () => {
    renderDetail('/recipes/5', { 5: recipe() })
    await heading()
    expect(screen.getByRole('link', { name: /Kochen/ }).getAttribute('href')).toBe('/recipes/5/cook?servings=4')

    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    expect(screen.getByRole('link', { name: /Kochen/ }).getAttribute('href')).toBe('/recipes/5/cook?servings=5')
  })

  it('shows the long form of an ingredient unit in the quantity popover on tap', async () => {
    renderDetail('/recipes/5', { 5: recipe() })
    await heading()
    fireEvent.click(screen.getByRole('button', { name: / g \(Gramm\)$/ }))
    expect((await screen.findByRole('dialog')).textContent).toContain('Gramm')
  })

  it('carries the factor of a fixed-size recipe', async () => {
    renderDetail('/recipes/5?factor=1.5', { 5: recipe({ sizeNumber: null, sizeText: '26 cm Springform' }) })
    await heading()
    expect(screen.getByRole('link', { name: /Kochen/ }).getAttribute('href')).toBe('/recipes/5/cook?factor=1.5')
    expect(screen.getByText(quantityCell('300 g'))).toBeTruthy()
  })
})

describe('RecipeDetail size in the URL', () => {
  it('the stepper writes ?servings with replace', async () => {
    renderDetail('/recipes/5?q=x', { 5: recipe() })
    await heading()

    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))

    expect(location()).toBe('/recipes/5?q=x&servings=5 REPLACE')
    expect(screen.getByText(quantityCell('250 g'))).toBeTruthy()
  })

  it('shows the note behind the unit and leaves it as it is when scaling (#635)', async () => {
    renderDetail('/recipes/5?servings=2.5', { 5: recipe({ sizeNote: '1 Auflaufform (30×20 cm)' }) })
    await heading()
    expect((screen.getByLabelText('Portionen') as HTMLInputElement).value).toBe('2,5')
    const note = screen.getByText('1 Auflaufform (30×20 cm)')
    expect(note.textContent).toBe('· 1 Auflaufform (30×20 cm)')
    expect(note.className.split(' ')).toEqual(expect.arrayContaining(['truncate', 'text-muted-foreground']))
  })

  it('a typed decimal lands in the URL and in the cook-mode link', async () => {
    renderDetail('/recipes/5', { 5: recipe() })
    await heading()

    fireEvent.change(screen.getByLabelText('Portionen'), { target: { value: '2,5' } })
    fireEvent.blur(screen.getByLabelText('Portionen'))

    expect(location()).toBe('/recipes/5?servings=2.5 REPLACE')
    expect(screen.getByText(quantityCell('125 g'))).toBeTruthy()
    expect(screen.getByRole('link', { name: /Kochen/ }).getAttribute('href')).toBe('/recipes/5/cook?servings=2.5')
  })

  it('the stepper writes ?factor for a fixed-size recipe and drops it again at ×1', async () => {
    renderDetail('/recipes/5', { 5: recipe({ sizeNumber: null, sizeText: null }) })
    await heading()

    fireEvent.click(screen.getByRole('button', { name: 'Weniger' }))
    expect(location()).toBe('/recipes/5?factor=0.75 REPLACE')
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    expect(location()).toBe('/recipes/5 REPLACE')
    // A size change is a URL change, not a reload of the recipe.
    expect(foodly.getRecipe).toHaveBeenCalledTimes(1)
  })

  it('opening with ?servings shows the scaled amounts', async () => {
    renderDetail('/recipes/5?servings=8', { 5: recipe() })
    await heading()
    expect((screen.getByLabelText('Portionen') as HTMLInputElement).value).toBe('8')
    expect(screen.getByText(quantityCell('400 g'))).toBeTruthy()
  })

  it.each(['servings=abc', 'servings=0', 'servings=-2', 'servings=2,5', 'servings=1000', 'factor=2'])(
    'opening with an invalid %s shows the base amounts',
    async (query) => {
      renderDetail(`/recipes/5?${query}`, { 5: recipe() })
      await heading()
      expect((screen.getByLabelText('Portionen') as HTMLInputElement).value).toBe('4')
      expect(screen.getByText(quantityCell('200 g'))).toBeTruthy()
    },
  )
})

describe('RecipeDetail ticks', () => {
  const tick = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Zutaten abhaken' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mehl' }))
  }
  const ticked = () => (screen.queryByRole('checkbox', { name: 'Mehl' }) as HTMLInputElement | null)?.checked ?? false

  it('survive other re-renders and are gone in another recipe, without Web Storage', async () => {
    renderDetail('/recipes/5', {
      5: recipe(),
      6: recipe({ id: 6, name: 'Waffeln' }),
    })
    await heading()
    // Loading the recipe legitimately writes "recently viewed" to localStorage; only the ticks are checked.
    await waitFor(() => expect(localStorage.length).toBeGreaterThan(0))
    const storage = [
      vi.spyOn(Storage.prototype, 'getItem'),
      vi.spyOn(Storage.prototype, 'setItem'),
      vi.spyOn(Storage.prototype, 'removeItem'),
    ]

    tick()
    expect(ticked()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Weniger' }))
    expect(ticked()).toBe(true)
    // Reading the offline settings (offline mode on?) is fine; the ticks themselves are never stored.
    const ownCalls = (spy: (typeof storage)[number]) =>
      spy.mock.calls.filter(([key]) => key !== 'foodly.offline.settings')
    for (const spy of storage) expect(ownCalls(spy)).toEqual([])

    fireEvent.click(screen.getByText('test-open-6'))
    await screen.findByRole('heading', { name: 'Waffeln' })
    expect(screen.getByRole('button', { name: 'Zutaten abhaken' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Zutaten abhaken' }))
    expect(ticked()).toBe(false)
  })
})

describe('RecipeDetail actions', () => {
  // jsdom applies no media queries, so the phone layout is asserted through the `phone:` classes.
  // On phones „Einplanen“ and „Kopie erstellen“ are in the ⋯ menu for every role (#542, #669; RecipeDetail.clone,
  // RecipeDetail.plan).
  it('a viewer gets „Einplanen“ and „Kopie erstellen“ on desktop only and no pencil', async () => {
    renderDetail('/recipes/5', { 5: recipe({ owner: 2, viewers: [1] }) })
    await heading()

    expect(classesOf(screen.getByRole('button', { name: 'Einplanen' }))).toContain('phone:hidden')
    expect(classesOf(screen.getByRole('button', { name: 'Kopie erstellen' }))).toContain('phone:hidden')
    expect(screen.queryByRole('link', { name: 'Bearbeiten' })).toBeNull()
  })

  it('an editor gets the pencil on phones, „Einplanen“ and „Kopie erstellen“ only on desktop', async () => {
    renderDetail('/recipes/5', { 5: recipe({ owner: 2, editors: [1] }) })
    await heading()

    expect(classesOf(screen.getByRole('button', { name: 'Einplanen' }))).toContain('phone:hidden')
    expect(classesOf(screen.getByRole('button', { name: 'Kopie erstellen' }))).toContain('phone:hidden')
    const pencil = screen.getByRole('link', { name: 'Bearbeiten' })
    expect(classesOf(pencil)).toContain('phone:size-10')
  })

  // #228: one primary action per screen. Owner + steps = every action present.
  it('has exactly one primary button („Kochen“); „Bearbeiten“ is outline', async () => {
    renderDetail('/recipes/5', { 5: recipe({ owner: 1 }) })
    await heading()

    const primary = [...document.querySelectorAll('a, button')].filter((el) => classesOf(el).includes('bg-primary'))
    expect(primary.map((el) => el.textContent?.trim())).toEqual(['Kochen'])
    const edit = screen.getByRole('link', { name: 'Bearbeiten' })
    // The outline variant's own tokens (gap-2 is merged away by the link's gap-1.5).
    const outline = buttonVariants({ variant: 'outline' })
      .split(' ')
      .filter((c) => !c.startsWith('gap-') && !/^(h|px|py)-/.test(c) && !c.startsWith('has-'))
    expect(classesOf(edit)).toEqual(expect.arrayContaining(outline))
    expect(screen.getByRole('button', { name: 'Weitere Aktionen' })).toBeTruthy()
  })

  it('never says „Duplizieren“', async () => {
    renderDetail('/recipes/5', { 5: recipe() })
    await heading()
    expect(document.body.textContent).not.toMatch(/duplizier/i)
    expect(document.querySelector('[aria-label*="uplizier"]')).toBeNull()
  })
})

describe('RecipeDetail states', () => {
  it('loads with a skeleton in the shape of the head', async () => {
    renderDetail('/recipes/5', { 5: recipe() })
    const skeleton = screen.getByTestId('detail-skeleton')
    expect(classesOf(skeleton)).toContain('min-[1100px]:grid-cols-2')
    await heading()
    expect(screen.queryByTestId('detail-skeleton')).toBeNull()
  })

  it('shows a neutral error card with retry and "Zur Liste", without the raw message', async () => {
    renderDetail('/recipes/9', {})
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Rezept konnte nicht geladen werden')
    expect(alert.textContent).not.toContain('not found')
    expect(redTokens(alert)).toEqual([])
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Rezept'])
    expect(within(alert).getByRole('link', { name: 'Zur Liste' }).getAttribute('href')).toBe('/recipes')
    const calls = vi.mocked(foodly.getRecipe).mock.calls.length
    fireEvent.click(within(alert).getByRole('button', { name: 'Erneut versuchen' }))
    await waitFor(() => expect(vi.mocked(foodly.getRecipe).mock.calls.length).toBe(calls + 1))
  })

  it('shows "Kein Zugriff" on a 403, with the list and no retry', async () => {
    renderDetail('/recipes/9', {}, new ApiError('Forbidden', 403))
    expect(await screen.findByText('Kein Zugriff')).toBeTruthy()
    expect(screen.getByText('Dieses Rezept wurde nicht mit dir geteilt.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Zur Liste' }).getAttribute('href')).toBe('/recipes')
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
    expect(screen.queryByText('Rezept konnte nicht geladen werden')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Rezept'])
    expect(foodly.getRecipe).toHaveBeenCalledOnce()
  })

  it('switches to "Kein Zugriff" when a retry answers 403', async () => {
    vi.spyOn(foodly, 'getRecipe')
      .mockRejectedValueOnce(new Error('weg'))
      .mockRejectedValue(new ApiError('Forbidden', 403))
    render(
      <TooltipProvider>
        <TimerProvider userId={1}>
          <MemoryRouter useTransitions={false} initialEntries={['/recipes/9']}>
            <Routes>
              <Route path="/recipes/:id" element={<RecipeDetail />} />
            </Routes>
          </MemoryRouter>
        </TimerProvider>
      </TooltipProvider>,
    )
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByText('Kein Zugriff')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
  })

  it.each([new ApiError('Not Found', 404), new NetworkError(new TypeError('Failed to fetch'))])(
    'keeps the neutral card with retry for %s',
    async (error) => {
      renderDetail('/recipes/9', {}, error)
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('Rezept konnte nicht geladen werden')
      expect(within(alert).getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
      expect(screen.queryByText('Kein Zugriff')).toBeNull()
    },
  )
})

describe('RecipeDetail sections', () => {
  const teig = { id: 1, name: 'Teig', steps: ['Rühren', 'Ruhen lassen'], ingredients: [] }
  const sosse = { id: 2, name: 'Soße', steps: ['Aufkochen'], ingredients: [] }

  it('shows no section title for a single named section', async () => {
    renderDetail('/recipes/5', { 5: recipe({ sections: [teig] }) })
    await screen.findByRole('heading', { level: 1, name: 'Pancakes' })
    expect(screen.queryByRole('heading', { name: 'Teig' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Zubereitung' })).toBeTruthy()
  })

  it('shows every section title once there are two, and numbers steps across them', async () => {
    renderDetail('/recipes/5', { 5: recipe({ sections: [teig, sosse] }) })
    await screen.findByRole('heading', { level: 1, name: 'Pancakes' })
    expect(screen.getByRole('heading', { level: 2, name: 'Teig' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Soße' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { name: 'Zubereitung' })).toHaveLength(2)

    const sosseSection = screen.getByRole('heading', { name: 'Soße' }).closest('section')!
    expect(within(within(sosseSection).getByRole('listitem')).getByText('3')).toBeTruthy()
  })

  it('gives an unnamed section no title next to a named one', async () => {
    renderDetail('/recipes/5', { 5: recipe({ sections: [{ ...teig, name: null }, sosse] }) })
    await screen.findByRole('heading', { level: 1, name: 'Pancakes' })
    // "Meine Notiz" and "Kommentare (n)" are level-2 headings of their own, tested there.
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(titles.filter((t) => t !== 'Meine Notiz' && !t?.startsWith('Kommentare'))).toEqual(['Zubereitung', 'Soße'])
  })
})

describe('RecipeDetail personal note (#348)', () => {
  it('shows "Meine Notiz" on a recipe I only view, and nothing while signed out', async () => {
    vi.spyOn(foodly, 'getMyNote').mockResolvedValue('Mit Ahornsirup')
    session.me = 3
    const { unmount } = renderDetail('/recipes/5', { 5: recipe({ owner: 2, viewers: [3] }) })
    expect(await screen.findByRole('heading', { level: 2, name: 'Meine Notiz' })).toBeTruthy()
    // The heading already shows while the note loads (#361): wait for the text itself.
    expect(await screen.findByText('Mit Ahornsirup')).toBeTruthy()
    unmount()

    session.me = null
    renderDetail('/recipes/5', { 5: recipe() })
    await heading()
    expect(screen.queryByRole('heading', { name: 'Meine Notiz' })).toBeNull()
  })
})

describe('RecipeDetail names a tag variant by its name (#766)', () => {
  it('shows the name and no symbol ref on the page', async () => {
    renderDetail('/recipes/5', { 5: recipe({ name: 'Pancakes {Vegan~fluent:1f331}', tags: ['Vegan~fluent:1f331'] }) })
    await heading()
    // The title shows the symbol (#768), named by the name; the chip names it too.
    expect(screen.getByRole('heading', { level: 1 }).querySelector('img')?.getAttribute('alt')).toBe('Vegan')
    expect(document.body.textContent).toContain('Vegan')
    expect(document.body.textContent).not.toMatch(/~|fluent|1f331/)
  })
})
