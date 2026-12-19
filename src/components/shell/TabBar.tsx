import { Link } from 'react-router'
import { cn } from '@postxl/ui-components'
import type { ReactNode } from 'react'
import { PROFILE_PATH, SHELL_NAV_STATE, TAB_BAR_DESTINATIONS, currentFor, inProfileSection, inSection } from './nav'
import { ProfileAvatar } from './ProfileLink'
import { useNavState } from './useNavState'

// Phone navigation (below 761 px): the sidebar's destinations except the sidebar-only ones (Gruppen live in the
// profile here, #672), icon + label, plus "Profil" with the user's avatar as its icon (#537). The sidebar has the
// profile in its bottom row, so it is no NAV_DESTINATIONS entry.
export function TabBar() {
  const { pathname, hrefFor } = useNavState()
  return (
    <nav
      aria-label="Hauptnavigation"
      // `tab-bar`: hook for styles.css, which drops the blur during the theme view-transition (as for the header).
      // The bar grows by the safe-area insets (#220): the labels keep their 4 rem, the home indicator sits below them.
      className="tab-bar fixed inset-x-0 bottom-0 z-40 flex h-[calc(4rem+env(safe-area-inset-bottom))] border-t border-sidebar-border bg-sidebar/92 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-[14px]"
    >
      {/* No category entries here, so unlike the sidebar "Rezepte" stays current on a category view. A plain Link:
          NavLink drops aria-current whenever its own route doesn't match, and /recipes doesn't match a category page. */}
      {TAB_BAR_DESTINATIONS.map(({ label, path, icon: Icon }) => (
        <Tab
          key={path}
          to={hrefFor(path)}
          label={label}
          current={inSection(pathname, path) ? currentFor(pathname, path) : undefined}
        >
          <Icon className="size-5.5" />
        </Tab>
      ))}
      <Tab
        to={PROFILE_PATH}
        label="Profil"
        current={inProfileSection(pathname, true) ? currentFor(pathname, PROFILE_PATH) : undefined}
      >
        <ProfileAvatar />
      </Tab>
    </nav>
  )
}

function Tab({
  to,
  label,
  current,
  children,
}: {
  to: string
  label: string
  current: 'page' | 'location' | undefined
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      state={SHELL_NAV_STATE}
      aria-current={current}
      // text-[11px]: mockup `.tabbar a`, below the xs step.
      className={cn(
        'flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
        // Inactive stays muted, not the mockup's subtle: design.md keeps subtle off small text.
        current ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {/* Every tab has the 56×32 frame, so nothing moves when the pill changes tabs; only the current one fills it. */}
      <span className="relative grid h-8 w-14 place-items-center">
        {current && (
          <span aria-hidden className="absolute inset-0 rounded-full bg-sidebar-accent motion-safe:animate-tab-pill" />
        )}
        <span className="relative grid place-items-center">{children}</span>
      </span>
      {label}
    </Link>
  )
}
