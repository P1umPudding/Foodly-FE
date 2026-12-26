// „In mein Foodly übernehmen“ on a public recipe (#876): an own copy for whoever is signed in; signed out, the way there
// and back, where it takes another tap.
import { useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Alert, AlertDescription, Button, Spinner } from '@postxl/ui-components'
import { BookmarkPlus } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import { expiredLoginState } from '../auth/loginState'
import { SESSION_EXPIRED } from '../auth/texts'
import type { PublicRecipeSource } from '../../api/protocol'
import { useAuthSession } from '../../hooks/useAuthSession'
import { useLeft } from '../../hooks/useLeft'
import { useDisconnected } from '../../hooks/useOffline'
import { toastOnArrival } from '../../lib/arrivalToast'

const LABEL = 'In mein Foodly übernehmen'
const FAILED = 'Übernehmen hat nicht geklappt. Bitte versuch es noch einmal.'

// `onLinkGone`: the link no longer shows the recipe (404/410). It may look up why first; if that fails, so did the copy.
type Props = { source: PublicRecipeSource; onLinkGone: (error: ApiError) => void | Promise<void> }

export function TakeOverRecipe({ source, onLinkGone }: Props) {
  const session = useAuthSession()
  const { pathname, search } = useLocation()
  if (session) return <Copy key={session.userId} source={source} onLinkGone={onLinkGone} />
  // The session may have ended just now, on the button below, and took it away.
  const expired = expiredLoginState()
  return (
    <div className="flex flex-col items-start gap-2">
      <Button asChild className="touch:h-10">
        <Link to={`/login?${new URLSearchParams({ next: pathname + search }).toString()}`} state={expired}>
          <BookmarkPlus aria-hidden className="size-4" />
          {LABEL}
        </Link>
      </Button>
      {expired && (
        <Alert role="alert">
          <AlertDescription>{SESSION_EXPIRED}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function Copy({ source, onLinkGone }: Props) {
  const navigate = useNavigate()
  const offline = useDisconnected()
  const offlineHintId = useId()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const left = useLeft()

  const copy = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setFailed(false)
    try {
      const { id } = await foodly.copyFromPublicLink(source)
      if (left.current) return
      toastOnArrival('In dein Foodly übernommen')
      void navigate(`/recipes/${id}`)
    } catch (e) {
      try {
        if (!(e instanceof ApiError && (e.status === 404 || e.status === 410))) throw e
        await onLinkGone(e)
      } catch {
        setFailed(true)
      }
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {/* aria-disabled instead of disabled keeps the focus on the button. */}
      <Button
        type="button"
        onClick={() => void copy()}
        aria-disabled={pending || offline || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:h-10"
      >
        {pending ? <Spinner className="size-4" /> : <BookmarkPlus aria-hidden className="size-4" />}
        {LABEL}
      </Button>
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Übernehmen geht nur mit Internetverbindung.
        </p>
      )}
      {failed && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{FAILED}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
