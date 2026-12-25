// The frame of the pages behind a public link (`/r/:token`, `/c/:token`): brand, who shared it, the way into the app.
import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { buttonVariants, cn } from '@postxl/ui-components'
import { Link2Off } from 'lucide-react'
import { ApiError } from '../../api'
import { useAuthSession } from '../../hooks/useAuthSession'
import { userErrorText } from '../../lib/errorMessage'
import { Brand } from '../shell/BrandMark'
import { Page } from '../shell/Page'
import { EmptyState, ErrorState } from '../StateCard'

const LINK_UNKNOWN = 'Diesen Link gibt es nicht.'
const LINK_GONE = 'Dieser Link ist abgelaufen oder wurde zurückgezogen.'

// `focusExit`: the button that led here is gone, so the way out takes the focus.
export function PublicFrame({
  author,
  focusExit,
  children,
}: {
  author?: string
  focusExit: boolean
  children: ReactNode
}) {
  const signedIn = useAuthSession() !== null
  const exitRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (focusExit) exitRef.current?.focus()
  }, [focusExit])
  return (
    <main className="min-h-dvh bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] text-foreground">
      <Page>
        <div className="mb-6 flex items-center gap-3 border-b pb-3">
          <Brand small />
          {author && (
            <p className="min-w-0 flex-1 text-sm wrap-anywhere text-muted-foreground">
              Mit Foodly geteilt von {author}
            </p>
          )}
          <Link
            ref={exitRef}
            to={signedIn ? '/' : '/login'}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'ml-auto shrink-0 touch:h-10')}
          >
            {signedIn ? 'Zur Startseite' : 'Anmelden'}
          </Link>
        </div>
        {children}
      </Page>
    </main>
  )
}

// `noun`: what the page shows, for its h1 and the error title.
export function PublicLoadError({
  noun,
  error,
  onRetry,
}: {
  noun: 'Rezept' | 'Kategorie'
  error: Error | null
  onRetry: () => void
}) {
  const status = error instanceof ApiError ? error.status : null
  return (
    <>
      <h1 className="sr-only">{noun}</h1>
      {status === 404 || status === 410 ? (
        <EmptyState role="alert" icon={Link2Off} title={status === 404 ? LINK_UNKNOWN : LINK_GONE} />
      ) : (
        <ErrorState
          title={`${noun} konnte nicht geladen werden`}
          description={status === null ? userErrorText(error) : 'Bitte versuch es gleich noch einmal.'}
          onRetry={onRetry}
        />
      )}
    </>
  )
}
