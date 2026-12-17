// „Datenschutz“ (#623): information only (legitimate interest), no consent. Readable signed in and out, outside the
// shell like the sign-in pages but without their card (long text). Not lazy: the text is in the main bundle, so the
// page also reads offline once the app has loaded. Look: the design notes in #623.
import { Fragment, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@postxl/ui-components'
import { Info } from 'lucide-react'
import { PageTitle } from '../components/PageTitle'
import { BackLink } from '../components/shell/BackLink'
import { useAuthSession } from '../hooks/useAuthSession'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { privacy, type Block, type Inline } from '../content/privacy'

const TEXT_LINK = 'font-medium text-foreground underline underline-offset-4'

function inline(part: Inline, i: number): ReactNode {
  if (typeof part === 'string') return <Fragment key={i}>{part}</Fragment>
  if ('strong' in part) return <strong key={i}>{part.strong}</strong>
  return (
    <a key={i} href={`mailto:${part.email}`} className={TEXT_LINK}>
      {part.email}
    </a>
  )
}

function block(b: Block, i: number): ReactNode {
  if ('paragraph' in b)
    return (
      <p key={i} className="mb-3">
        {b.paragraph.map(inline)}
      </p>
    )
  return (
    <ul key={i} className="mb-3 list-disc space-y-1 pl-5">
      {b.list.map((item, j) => (
        <li key={j}>{item.map(inline)}</li>
      ))}
    </ul>
  )
}

export function Privacy() {
  useDocumentTitle('Datenschutz · Foodly')
  // Where „Zurück“ leads without an in-app entry behind (direct link, reload): the profile when signed in, otherwise
  // the sign-in page the link came from (`state.from`), else the login.
  const signedIn = useAuthSession() !== null
  const from = (useLocation().state as { from?: string } | null)?.from
  const back = signedIn ? '/profile' : from === '/register' ? '/register' : '/login'

  return (
    <main className="min-h-screen bg-background pt-6 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] text-foreground phone:pt-4">
      <div className="mx-auto w-full max-w-[65ch] hyphens-auto">
        <div className="mb-2">
          <BackLink to={back} />
        </div>
        <PageTitle>{privacy.title}</PageTitle>
        <p className="mt-1 text-sm text-muted-foreground">Stand: {privacy.updated}</p>
        {privacy.draft && (
          <Alert className="mt-4">
            <Info />
            <AlertTitle>Entwurf – Text folgt</AlertTitle>
            <AlertDescription>
              Dieser Text ist ein Platzhalter. Die gültigen Datenschutzhinweise folgen.
            </AlertDescription>
          </Alert>
        )}
        <div className="mt-6 text-base leading-relaxed">
          {privacy.intro.map(block)}
          {privacy.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="mt-8 mb-2 text-lg font-semibold">{section.heading}</h2>
              {section.blocks.map(block)}
            </section>
          ))}
        </div>
      </div>
    </main>
  )
}
