// Subpages (recipe, category, editor, settings such as /categories and /glossary) and where their header's back arrow and
// breadcrumb lead. The breadcrumb's first part is the page the user came from (mockup: "Start / Spaghetti …"); this
// file holds the pure rules, the tracking per history entry lives in useOrigin.
import { PROFILE_PATH, PROFILE_SUBPAGES, inShoppingSection, isCategoryPage } from './nav'

export type Origin = { label: string; href: string }

const RECIPE_DETAIL = /^\/recipes\/(?!new$)[^/]+$/
const RECIPE_EDIT = /^\/recipes\/([^/]+)\/edit$/
const RECIPE_FROM_PHOTO = '/recipes/new/photo'
const COOK_MODE = /^\/recipes\/[^/]+\/cook$/

// Cook mode runs without the shell, so it is no subpage; the Toaster still needs to know it.
export function isCookMode(pathname: string): boolean {
  return COOK_MODE.test(pathname)
}

export type Subpage = 'detail' | 'category' | 'editor' | 'settings' | 'group'

const GROUPS_PATH = '/groups'
const GROUP_PAGE = /^\/groups\/[^/]+$/

// `phone`: the groups are part of the profile there (#672), so /groups is a settings page with a back arrow to the
// profile, and a group's page leads back to /groups. On the desktop both stay top-level pages without an arrow.
export function subpageOf(pathname: string, phone = false): Subpage | null {
  if (RECIPE_DETAIL.test(pathname)) return 'detail'
  if (isCategoryPage(pathname)) return 'category'
  if (pathname === '/recipes/new' || pathname === RECIPE_FROM_PHOTO || RECIPE_EDIT.test(pathname)) return 'editor'
  if (PROFILE_SUBPAGES.includes(pathname)) return 'settings'
  if (phone && pathname === GROUPS_PATH) return 'settings'
  if (phone && GROUP_PAGE.test(pathname)) return 'group'
  return null
}

// Where the back arrow leads without in-app history (direct link, reload): the logical parent.
export function parentHref(pathname: string, phone = false): string {
  const edit = RECIPE_EDIT.exec(pathname)
  if (edit) return `/recipes/${edit[1]}`
  if (pathname === RECIPE_FROM_PHOTO) return '/recipes/new'
  // Settings: the mockup leads back to the profile page.
  if (PROFILE_SUBPAGES.includes(pathname)) return PROFILE_PATH
  if (phone && pathname === GROUPS_PATH) return PROFILE_PATH
  if (phone && GROUP_PAGE.test(pathname)) return GROUPS_PATH
  return '/recipes'
}

// The label a page gets as an origin when it shows no crumb name of its own.
export function staticOriginLabel(pathname: string): string | null {
  if (pathname === '/') return 'Start'
  if (pathname === '/recipes') return 'Rezepte'
  if (pathname === '/categories') return 'Kategorien'
  if (pathname === '/groups') return 'Gruppen'
  if (pathname === '/planner') return 'Planer'
  if (inShoppingSection(pathname)) return 'Einkauf'
  if (pathname === '/profile') return 'Profil'
  return null
}
