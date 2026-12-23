import { useLocation, useSearchParams } from 'react-router'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { loadPersisted } from '../../list/persistence'
import { activeCategoryId, inShoppingSection, listHref, navPrefs } from './nav'

// What sidebar and tab bar need to address the list: its hrefs (with the user's view prefs) and which
// category, if any, is on screen.
export function useNavState() {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const currentUserId = useCurrentUserId()
  const prefs = navPrefs(pathname, params, pathname === '/recipes' ? null : loadPersisted(currentUserId))
  return {
    pathname,
    activeCategory: activeCategoryId(pathname, params),
    hrefFor: (path: string) => {
      if (path === '/recipes') return listHref([], prefs)
      // /shopping would forward back to the open list and leave a second history entry for it.
      return path === '/shopping' && inShoppingSection(pathname) ? pathname : path
    },
  }
}
