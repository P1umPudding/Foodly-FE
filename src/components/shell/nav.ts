// The shell's navigation model: which destinations exist and how nav links address the recipe list.
import { BookOpen, CalendarDays, House, ShoppingCart, Users, type LucideIcon } from 'lucide-react'
import { DEFAULT_STATE, type ListState, type RoleFilter } from '../../list/state'
import { fromSearchParams, toSearchParams } from '../../list/url'

// `tabBar: false`: sidebar only; on the phone the destination is reached from the profile (#672).
export type NavDestination = { label: string; path: string; icon: LucideIcon; tabBar?: false }

// Single source for sidebar and tab bar.
export const NAV_DESTINATIONS: NavDestination[] = [
  { label: 'Start', path: '/', icon: House },
  { label: 'Rezepte', path: '/recipes', icon: BookOpen },
  { label: 'Planer', path: '/planner', icon: CalendarDays },
  { label: 'Einkauf', path: '/shopping', icon: ShoppingCart },
  { label: 'Gruppen', path: '/groups', icon: Users, tabBar: false },
]

export const TAB_BAR_DESTINATIONS: NavDestination[] = NAV_DESTINATIONS.filter((d) => d.tabBar !== false)

export type ViewPrefs = Pick<ListState, 'sortKey' | 'sortDir' | 'detail' | 'grouped'>

// The user's view prefs, which nav links carry over: from the URL while the (already hydrated) list is
// open, otherwise from the persisted list state.
export function navPrefs(pathname: string, params: URLSearchParams, persisted: Partial<ListState> | null): ViewPrefs {
  const source = pathname === '/recipes' ? fromSearchParams(params) : { ...DEFAULT_STATE, ...persisted }
  const { sortKey, sortDir, detail, grouped } = source
  return { sortKey, sortDir, detail, grouped }
}

// A nav link means "these categories" (or "all recipes", or "my recipes" with role), so it drops the other
// filters but keeps the view prefs. `group` is always written: a bare /recipes would make the list restore the
// last stored filters instead of showing all recipes.
export function listHref(categories: number[], prefs: ViewPrefs, role: RoleFilter = DEFAULT_STATE.role): string {
  const params = toSearchParams({ ...DEFAULT_STATE, ...prefs, categories, role })
  params.set('group', prefs.grouped ? '1' : '0')
  return `/recipes?${params.toString()}`
}

// The category on screen, if any — its page, or the list filtered to it alone. That link is the active nav entry
// then, not "Rezepte".
export function activeCategoryId(pathname: string, params: URLSearchParams): number | null {
  const page = CATEGORY_PAGE.exec(pathname)
  if (page) return parseCategoryId(page[1])
  if (pathname !== '/recipes') return null
  const { categories } = fromSearchParams(params)
  return categories.length === 1 ? categories[0] : null
}

const CATEGORY_PAGE = /^\/categories\/([^/]+)\/?$/

export function isCategoryPage(pathname: string): boolean {
  return CATEGORY_PAGE.test(pathname)
}

// A category page belongs to "Rezepte" like a recipe does.
export function inRecipesSection(pathname: string): boolean {
  return pathname === '/recipes' || pathname.startsWith('/recipes/') || isCategoryPage(pathname)
}

// The profile's own page and the settings opened from it (/categories, /glossary, /admin) — like their back arrow
// (parentHref), the profile entry in sidebar and tab bar counts them as its section. On the phone the groups belong to
// it too (#672): they have no tab there; the desktop keeps them under their own sidebar entry.
export const PROFILE_PATH = '/profile'
export const PROFILE_SUBPAGES: readonly string[] = ['/categories', '/glossary', '/admin']

export function inProfileSection(pathname: string, phone = false): boolean {
  return pathname === PROFILE_PATH || PROFILE_SUBPAGES.includes(pathname) || (phone && inGroupsSection(pathname))
}

// A group's page belongs to "Gruppen" (#495).
export function inGroupsSection(pathname: string): boolean {
  return pathname === '/groups' || pathname.startsWith('/groups/')
}

// One shopping list's page belongs to „Einkauf“ (#823).
export function inShoppingSection(pathname: string): boolean {
  return pathname === '/shopping' || pathname.startsWith('/shopping/')
}

// Whether a destination is highlighted: its own page, or a page inside its section.
export function inSection(pathname: string, path: string): boolean {
  if (path === '/recipes') return inRecipesSection(pathname)
  if (path === '/groups') return inGroupsSection(pathname)
  if (path === '/shopping') return inShoppingSection(pathname)
  return pathname === path
}

// A route id as a category id; anything but a plain positive integer is no category.
export function parseNumericId(param: string | undefined): number | null {
  return param !== undefined && /^\d+$/.test(param) ? Number(param) : null
}

export const parseCategoryId = parseNumericId

export function categoryPageHref(id: number): string {
  return `/categories/${id}`
}

export function routeTitle(pathname: string): string {
  if (pathname === '/') return 'Start'
  if (pathname === '/recipes') return 'Rezepte'
  if (pathname === '/recipes/new') return 'Neues Rezept'
  if (pathname === '/recipes/new/photo') return 'Rezept aus Foto'
  if (/^\/recipes\/[^/]+\/edit$/.test(pathname)) return 'Rezept bearbeiten'
  if (pathname === '/categories') return 'Kategorien'
  if (pathname === '/groups') return 'Gruppen'
  if (pathname === '/planner') return 'Planer'
  if (inShoppingSection(pathname)) return 'Einkauf'
  if (pathname === '/profile') return 'Profil & Einstellungen'
  if (pathname === '/glossary') return 'Abkürzungen & Mengen'
  if (pathname === '/admin') return 'Verwaltung'
  if (pathname === '/share') return 'Teilen'
  return ''
}

// Router state on sidebar/tab-bar links, so the list can tell a fresh "open this list" from its own
// filter changes (which keep the scroll position).
export const SHELL_NAV_STATE = { shellNav: true } as const

export function isShellNavState(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { shellNav?: unknown }).shellNav === true
}

// aria-current for an active destination: the page itself, or a page inside its section (a recipe
// under "Rezepte").
export function currentFor(pathname: string, path: string): 'page' | 'location' {
  return pathname === path ? 'page' : 'location'
}
