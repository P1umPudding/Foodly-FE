// An invite to a recipe, `/invite/:token` (#873): what it is about, for anyone with the link; only „Annehmen“ joins.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Alert, AlertDescription, Button, Spinner } from '@postxl/ui-components'
import { Link2Off } from 'lucide-react'
import { ApiError, foodly } from '../api'
import type { InvitePreview } from '../api/protocol'
import { AuthFrame } from '../components/auth/AuthCard'
import type { LoginState } from '../components/auth/loginState'
import { SESSION_EXPIRED } from '../components/auth/texts'
import { PageTitle } from '../components/PageTitle'
import { RecipeImage } from '../components/recipe/RecipeImage'
import { Brand } from '../components/shell/BrandMark'
import { Skeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateCard'
import { useAuthSession } from '../hooks/useAuthSession'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useNoIndex } from '../hooks/useNoIndex'
import { useDisconnected } from '../hooks/useOffline'
import { useRequest } from '../hooks/useRequest'
import { toastOnArrival } from '../lib/arrivalToast'
import { userErrorText } from '../lib/errorMessage'
import { plainTagText } from '../lib/tagTokens'

const ROLE_TEXT: Record<InvitePreview['role'], string> = {
  editor: 'Du kannst das Rezept bearbeiten.',
  viewer: 'Du kannst das Rezept ansehen.',
}
const ACCEPT_FAILED = 'Annehmen hat nicht geklappt. Bitte versuch es noch einmal.'
const RECIPE_FULL = 'Dieses Rezept ist schon mit zu vielen Personen geteilt.'

// Why the invite leads nowhere, whoever asks again. null: something that may pass, e.g. no network.
function deadEnd(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  if (error.code === 'INVITE_USED_UP') return 'Diese Einladung wurde schon eingelöst.'
  if (error.code === 'INVITE_ALREADY_USED')
    return 'Du hast diese Einladung schon einmal genutzt. Bitte um einen neuen Link.'
  if (error.status === 404) return 'Diese Einladung gibt es nicht.'
  if (error.status === 410) return 'Diese Einladung ist abgelaufen oder wurde zurückgezogen.'
  return null
}

export function Invite() {
  const { token = '' } = useParams()
  const { status, data: invite, error, reload } = useRequest(() => foodly.invites.preview(token), [token])
  const [refused, setRefused] = useState<string | null>(null)
  useNoIndex()
  useDocumentTitle('Einladung · Foodly')

  const ended = refused ?? deadEnd(error)
  return (
    <AuthFrame>
      <Brand className="mb-4 flex" />
      {status === 'loading' && <InviteSkeleton />}
      {ended !== null ? (
        <Ended text={ended} focus={refused !== null} />
      ) : (
        <>
          {status === 'error' && (
            <>
              <h1 className="sr-only">Einladung</h1>
              <ErrorState
                title="Einladung konnte nicht geladen werden"
                description={error instanceof ApiError ? 'Bitte versuch es gleich noch einmal.' : userErrorText(error)}
                onRetry={reload}
              />
            </>
          )}
          {invite && <Preview token={token} invite={invite} onRefused={setRefused} />}
        </>
      )}
    </AuthFrame>
  )
}

// `focus`: the button that led here is gone, so the way out takes the focus.
function Ended({ text, focus }: { text: string; focus: boolean }) {
  const exitRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (focus) exitRef.current?.focus()
  }, [focus])
  return (
    <>
      <h1 className="sr-only">Einladung</h1>
      <EmptyState
        role="alert"
        icon={Link2Off}
        title={text}
        action={
          <Button asChild variant="outline" size="sm">
            <Link ref={exitRef} to="/">
              Zur Startseite
            </Link>
          </Button>
        }
      />
    </>
  )
}

function InviteSkeleton() {
  return (
    <>
      <h1 className="sr-only">Einladung</h1>
      <div data-testid="invite-skeleton" className="flex flex-col gap-3">
        <Skeleton className="aspect-[4/3] w-full rounded-lg" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="mt-3 h-9 w-full touch:h-10" />
      </div>
    </>
  )
}

function Preview({
  token,
  invite,
  onRefused,
}: {
  token: string
  invite: InvitePreview
  onRefused: (text: string) => void
}) {
  const session = useAuthSession()
  return (
    <>
      {invite.image && (
        <RecipeImage
          image={invite.image}
          alt=""
          className="mb-4 aspect-[4/3] w-full rounded-lg bg-foreground/5 object-cover dark:bg-muted"
          fallback={null}
        />
      )}
      <p className="text-sm wrap-anywhere text-muted-foreground">{invite.inviter.displayName} lädt dich ein</p>
      {/* No tag catalog without a session: a token reads as its name. */}
      <PageTitle className="wrap-anywhere">{plainTagText(invite.title, {})}</PageTitle>
      <p className="mt-2 mb-6">{ROLE_TEXT[invite.role]}</p>
      {session ? <Answer token={token} onRefused={onRefused} /> : <SignIn token={token} />}
    </>
  )
}

const Actions = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-2 touch:*:h-10">{children}</div>
)

function Answer({ token, onRefused }: { token: string; onRefused: (text: string) => void }) {
  const navigate = useNavigate()
  const offline = useDisconnected()
  const offlineHintId = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  // „Nicht jetzt“ or Back while the answer is on its way: it must not pull the user to the recipe.
  const left = useRef(false)
  useEffect(() => {
    left.current = false
    return () => {
      left.current = true
    }
  }, [])

  const accept = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const { id, changed } = await foodly.invites.accept(token)
      if (left.current) return
      if (!changed) toastOnArrival('Du hast schon Zugriff')
      // replace: Back from the recipe skips the accepted invite (after a sign-in an older entry of it remains, where
      // „Annehmen“ only opens the recipe again).
      void navigate(`/recipes/${id}`, { replace: true })
    } catch (e) {
      inFlight.current = false
      setPending(false)
      const text = deadEnd(e)
      if (text !== null) onRefused(text)
      else setError(e instanceof ApiError && e.status === 409 ? RECIPE_FULL : ACCEPT_FAILED)
    }
  }

  return (
    <>
      {error && (
        <Alert variant="destructive" role="alert" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Actions>
        {/* aria-disabled instead of disabled keeps the focus on the button. */}
        <Button
          type="button"
          onClick={() => void accept()}
          aria-disabled={pending || offline || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          className="w-full gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Spinner className="size-4" />}
          Annehmen
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link to="/">Nicht jetzt</Link>
        </Button>
      </Actions>
      {offline && (
        <p id={offlineHintId} className="mt-3 text-sm text-muted-foreground">
          Annehmen geht nur mit Internetverbindung.
        </p>
      )}
    </>
  )
}

function SignIn({ token }: { token: string }) {
  const search = new URLSearchParams({ next: `/invite/${encodeURIComponent(token)}` }).toString()
  // Like RequireAuth: the session may have ended just now, on „Annehmen“, and took that button away.
  const end = foodly.auth.sessionEnd()
  const state: LoginState | undefined = end?.reason === 'expired' ? { expired: true, email: end.email } : undefined
  return (
    <>
      {state && (
        <Alert role="alert" className="mb-4">
          <AlertDescription>{SESSION_EXPIRED}</AlertDescription>
        </Alert>
      )}
      <Actions>
        <Button asChild className="w-full">
          <Link to={`/login?${search}`} state={state}>
            Anmelden
          </Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link to={`/register?${search}`}>Konto anlegen</Link>
        </Button>
      </Actions>
      <p className="mt-3 text-sm text-muted-foreground">Für ein neues Konto brauchst du einen Einladungscode.</p>
    </>
  )
}
