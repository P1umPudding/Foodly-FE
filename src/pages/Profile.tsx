// „Profil & Einstellungen“ (mockup `#/profile`): who is signed in (name and picture editable, #576), the theme, the
// offline settings, the way to the categories and the glossary; Abmelden sits in the head (#685). The head counts the own recipes (B19, F4:
// owned ones only, from the search's `total`) and the groups (B5, #481). Mockup entries with nothing behind them in the
// app are left out: Timer-Ton, wake-lock (#245). „App installieren“ (browser only) and the version at the foot: #561.
import { Link } from 'react-router'
import { useId, useRef, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Card,
  cn,
} from '@postxl/ui-components'
import { ChevronRight, LogOut, Pencil } from 'lucide-react'
import { foodly } from '../api'
import { userImageSrc } from '../api/assets'
import { useMe } from '../catalog/CatalogProvider'
import { ThemeSegment } from '../components/ThemeMenu'
import { FOCUS_RING } from '../components/focusRing'
import { ROW_DIVIDER } from '../components/rowDivider'
import { Page } from '../components/shell/Page'
import { profileName } from '../components/shell/profileName'
import { AppVersion } from '../components/profile/AppVersion'
import { AppUpdate } from '../components/profile/AppUpdate'
import { InstallApp } from '../components/profile/InstallApp'
import { OfflineSettings } from '../components/profile/OfflineSettings'
import { RecipeData } from '../components/profile/RecipeData'
import { ProfileEditDialog } from '../components/profile/ProfileEditDialog'
import { ChangePasswordDialog } from '../components/profile/ChangePasswordDialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { TriggerButton } from '../components/TriggerButton'
import { useOffline, useOfflineQueue } from '../hooks/useOffline'
import { useRequest } from '../hooks/useRequest'
import type { User } from '../api/protocol'

// Mockup `.card.set-card` and `.row.set`.
const CARD = 'mb-5 gap-0 px-1 py-0.5'
const ROW = cn('flex items-center gap-3.5 rounded-md p-3', ROW_DIVIDER)
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'

export function Profile() {
  const me = useMe()
  const { name, initial } = profileName(me)
  // A failed count (offline, server error) just leaves its part out: it's a detail, not worth an error box.
  const count = useRequest(() => foodly.countMyRecipes(), [me?.id])
  const groups = useRequest(() => foodly.listGroups(), [me?.id])
  const headCounts = [
    count.status === 'ready' && count.data !== null ? recipeCountText(count.data) : null,
    groups.data ? (groups.data.length === 1 ? '1 Gruppe' : `${groups.data.length} Gruppen`) : null,
  ].filter((part) => part !== null)

  return (
    <Page className="pb-10">
      <h1 className="sr-only">Profil & Einstellungen</h1>
      <div className="max-w-[640px]">
        {/* A card like the sections below (#731). 22 px: mockup `.avatar.lg` and the profile's `.page-title` size, off
            the text scale. */}
        <Card className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
          <Avatar aria-hidden className="size-14">
            {/* Always mounted: Radix keeps „loaded“ when the image unmounts, which would hide the initial after
                „Bild entfernen“; without a src it reports an error and the fallback shows. */}
            <AvatarImage src={me?.profilePicture ? userImageSrc(me.profilePicture) : undefined} alt="" />
            <AvatarFallback className="text-[22px] font-semibold">{initial}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[22px] leading-[1.15] font-[650] tracking-[-0.025em]">{name}</h2>
            {headCounts.length > 0 && (
              <p className="mt-1 text-sm text-muted-foreground tabular-nums">{headCounts.join(' · ')}</p>
            )}
          </div>
          {me && <EditProfile me={me} />}
        </Card>

        <section aria-labelledby="profile-appearance">
          <h2 id="profile-appearance" className={SECTION_HEADING}>
            Darstellung
          </h2>
          <Card className={CARD}>
            {/* Wraps on very narrow phones (320 px) instead of pushing the segment out of the card. */}
            <div className={cn(ROW, 'flex-wrap gap-y-2')}>
              <span id="profile-design" className="min-w-0 flex-1 font-medium">
                Design
              </span>
              <ThemeSegment labelledBy="profile-design" />
            </div>
          </Card>
        </section>

        <OfflineSettings />

        <RecipeData />

        <InstallApp />

        <AppUpdate />

        {/* The mockup shows this card without a heading; the sr-only one keeps it out of „Darstellung“ for
            heading navigation. */}
        <section aria-labelledby="profile-account">
          <h2 id="profile-account" className="sr-only">
            Konto
          </h2>
          <Card className={CARD}>
            {/* On the phone the groups have no tab of their own, they live here (#672); the desktop shows the row too. */}
            <Link to="/groups" className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}>
              <span className="flex-1">Gruppen</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            <Link
              to="/categories"
              className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}
            >
              <span className="flex-1">Kategorien</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            <Link to="/glossary" className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}>
              <span className="flex-1">Abkürzungen & Mengen</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            <Link
              to="/datenschutz"
              className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}
            >
              <span className="flex-1">Datenschutz</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            <Link to="/lizenzen" className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}>
              <span className="flex-1">Über / Lizenzen</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
            {me?.isAdmin && (
              <Link to="/admin" className={cn(ROW, 'font-medium hover:bg-hover focus-visible:ring-ring', FOCUS_RING)}>
                <span className="flex-1">Verwaltung</span>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </Link>
            )}
          </Card>
        </section>

        <AppVersion />
      </div>
    </Page>
  )
}

// Name and picture (#576), and from its dialog on to „Passwort ändern“ (#579, #685); a pen only (#731), Abmelden
// below it. Needs the server: offline the pen stays (aria-disabled, so focus can return to it when the dialog closes)
// with the reason on its own line below the buttons.
function EditProfile({ me }: { me: User }) {
  const offline = useOffline()
  const offlineHintId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<{ open: boolean; key: number } | null>(null)
  const [password, setPassword] = useState<{ open: boolean; key: number } | null>(null)
  // Set while the edit dialog hands over to the password one: its close must not pull the focus to „Bearbeiten“.
  const toPassword = useRef(false)
  return (
    <>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* size-8: as tall as „Abmelden“ (size sm) below it. */}
            <TriggerButton
              ref={button}
              variant="outline"
              size="icon"
              className="size-8 touch:size-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              aria-label="Bearbeiten"
              aria-disabled={offline || undefined}
              aria-describedby={offline ? offlineHintId : undefined}
              onClick={() => {
                if (!offline) setDialog((d) => ({ open: true, key: (d?.key ?? 0) + 1 }))
              }}
            >
              <Pencil aria-hidden className="size-4" />
            </TriggerButton>
          </TooltipTrigger>
          <TooltipContent>Bearbeiten</TooltipContent>
        </Tooltip>
        {foodly.auth.canSignOut && <SignOut />}
        {dialog && (
          <ProfileEditDialog
            key={dialog.key}
            open={dialog.open}
            me={me}
            onClose={() => setDialog((d) => (d ? { ...d, open: false } : d))}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              if (toPassword.current) toPassword.current = false
              else button.current?.focus()
            }}
            onChangePassword={() => {
              toPassword.current = true
              setDialog((d) => (d ? { ...d, open: false } : d))
              setPassword((d) => ({ open: true, key: (d?.key ?? 0) + 1 }))
            }}
          />
        )}
        {password && (
          <ChangePasswordDialog
            key={password.key}
            open={password.open}
            onClose={() => setPassword((d) => (d ? { ...d, open: false } : d))}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              button.current?.focus()
            }}
          />
        )}
      </div>
      {/* Its own line below the buttons: beside them it would squeeze the name to a letter on a 320 px phone. */}
      {offline && (
        <p id={offlineHintId} className="basis-full text-right text-xs text-muted-foreground">
          <span className="inline-block max-w-40">Bearbeiten ist offline nicht möglich.</span>
        </p>
      )}
    </>
  )
}

function recipeCountText(count: number): string {
  if (count === 0) return 'Noch keine Rezepte'
  return count === 1 ? '1 Rezept' : `${count.toLocaleString('de-DE')} Rezepte`
}

// No confirm, no toast: the guard takes over to /login at once (design spec „Abmelden“). The one exception: offline
// changes still waiting for upload, which signing out deletes from this device. Sits under „Bearbeiten“ in the head
// (#685), as tall as the pen (#731).
function SignOut() {
  const { pending } = useOfflineQueue()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const signOut = () => void foodly.auth.signOut()
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5 touch:h-10 text-destructive hover:text-destructive"
        onClick={() => (pending > 0 ? setConfirmOpen(true) : signOut())}
      >
        <LogOut aria-hidden className="size-4" />
        Abmelden
      </Button>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Abmelden?</AlertDialogTitle>
            <AlertDialogDescription>
              {pending === 1
                ? '1 Änderung wurde noch nicht hochgeladen und geht beim Abmelden verloren.'
                : `${pending} Änderungen wurden noch nicht hochgeladen und gehen beim Abmelden verloren.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={signOut}>Trotzdem abmelden</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
