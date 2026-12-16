import { Avatar, AvatarFallback, AvatarImage, cn } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { Link, useLocation } from 'react-router'
import { userImageSrc } from '../../api/assets'
import { useMe } from '../../catalog/CatalogProvider'
import { PROFILE_PATH, currentFor, inProfileSection } from './nav'
import { navItemClass } from './navItem'
import { profileName } from './profileName'

const LABEL = 'Profil & Einstellungen'

// The user's avatar at icon size (mockup `.avatar.xs`, 22 px, 11 px initial, off the text scale): the profile picture,
// the initial as fallback. In the sidebar's bottom row and as the tab bar's "Profil" icon.
export function ProfileAvatar() {
  const me = useMe()
  const { initial } = profileName(me)
  return (
    <Avatar aria-hidden className="size-5.5">
      <AvatarImage src={me?.profilePicture ? userImageSrc(me.profilePicture) : undefined} alt="" />
      <AvatarFallback className="text-[11px] font-semibold">{initial}</AvatarFallback>
    </Avatar>
  )
}

// The way to /profile in the sidebar's bottom row (on the phone it is the tab bar's "Profil" tab, #537).
//  • row  — expanded sidebar: avatar + name
//  • icon — collapsed sidebar: avatar only, tooltip
export function ProfileLink({ variant }: { variant: 'row' | 'icon' }) {
  const me = useMe()
  const { pathname } = useLocation()
  const { name, known } = profileName(me)
  // The categories and the glossary are settings reached from the profile (mockup), so the profile entry stays lit
  // there; a single category's page belongs to "Rezepte".
  const current = inProfileSection(pathname) ? currentFor(pathname, PROFILE_PATH) : undefined

  if (variant === 'row') {
    return (
      <Link
        to={PROFILE_PATH}
        aria-label={known ? `${name} – ${LABEL}` : LABEL}
        aria-current={current}
        className={navItemClass(current !== undefined, false)}
      >
        <ProfileAvatar />
        <span className="truncate">{name}</span>
      </Link>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={PROFILE_PATH}
          aria-label={LABEL}
          aria-current={current}
          // flex, not inline-flex: in the collapsed rail's block footer an inline box would gain the line's descender gap.
          className={cn(navItemClass(current !== undefined, true), 'flex')}
        >
          <ProfileAvatar />
        </Link>
      </TooltipTrigger>
      <TooltipContent side="right">{LABEL}</TooltipContent>
    </Tooltip>
  )
}
