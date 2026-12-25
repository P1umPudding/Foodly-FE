// „Über / Lizenzen“ (#775): Foodly's own licence (#895) and those of the tag icons, the emoji data and the
// QR code library. Like „Datenschutz“
// readable signed in and out, outside the shell and not lazy, so it reads offline; the texts are in the bundle
// (src/content/licenses.ts).
import { useState } from 'react'
import { Button, Collapse, CollapseContent, CollapseTrigger } from '@postxl/ui-components'
import { ChevronDown } from 'lucide-react'
import { PageTitle } from '../components/PageTitle'
import { BackLink } from '../components/shell/BackLink'
import { foodlyLicense, licenses, qrCodeLicense, type License } from '../content/licenses'
import { useAuthSession } from '../hooks/useAuthSession'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { isNative } from '../native/platform'
import { openExternal } from '../native/openExternal'

const TEXT_LINK = 'font-medium text-foreground underline underline-offset-4'

// The address without the scheme: „github.com“ alone would not say which project.
const linkText = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '')

function LicenseEntry({ entry }: { entry: License }) {
  const [open, setOpen] = useState(false)
  const headingId = `license-${entry.id}`
  return (
    <section aria-labelledby={headingId} className="mt-8">
      <h2 id={headingId} className="mb-1 text-lg font-semibold">
        {entry.name}
      </h2>
      <p className="text-sm text-muted-foreground">Lizenz: {entry.license}</p>
      <p className="mt-1 text-sm">
        {/* In the app: the in-app browser, like the source link on the recipe page. */}
        <a
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={
            isNative()
              ? (e) => {
                  e.preventDefault()
                  openExternal(e.currentTarget.href)
                }
              : undefined
          }
          className={TEXT_LINK}
        >
          {linkText(entry.url)}
          <span className="sr-only"> (neuer Tab)</span>
        </a>
      </p>
      <Collapse open={open} onOpenChange={setOpen} className="group/license mt-2">
        <Button
          asChild
          variant="ghost"
          className="h-auto min-h-8 justify-start gap-1.5 px-0 py-1 text-sm font-normal text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent has-[>svg]:px-0 touch:min-h-10"
        >
          <CollapseTrigger>
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 transition-transform group-data-[state=closed]/license:-rotate-90"
            />
            {open ? 'Lizenztext ausblenden' : 'Lizenztext anzeigen'}
            <span className="sr-only"> – {entry.name}</span>
          </CollapseTrigger>
        </Button>
        <CollapseContent>
          <pre className="mt-2 font-sans text-sm wrap-break-word whitespace-pre-wrap text-muted-foreground">
            {entry.text}
          </pre>
        </CollapseContent>
      </Collapse>
    </section>
  )
}

export function Licenses() {
  useDocumentTitle('Über / Lizenzen · Foodly')
  const back = useAuthSession() !== null ? '/profile' : '/login'
  return (
    <main className="min-h-screen bg-background pt-6 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] text-foreground phone:pt-4">
      <div className="mx-auto w-full max-w-[65ch] hyphens-auto">
        <div className="mb-2">
          <BackLink to={back} />
        </div>
        <PageTitle>Über / Lizenzen</PageTitle>
        <p className="mt-3 text-base leading-relaxed">
          Der Quellcode von Foodly ist öffentlich. Nicht-kommerziell darfst du ihn nutzen, ändern und weitergeben, für
          alles Kommerzielle brauchst du unsere Erlaubnis.
        </p>
        <LicenseEntry entry={foodlyLicense} />
        <p className="mt-10 text-base leading-relaxed">
          Foodly nutzt für die Symbole an Tags diese freien Symbolsätze und Daten. Danke an alle, die daran mitarbeiten.
        </p>
        {licenses.map((entry) => (
          <LicenseEntry key={entry.id} entry={entry} />
        ))}
        <p className="mt-10 text-base leading-relaxed">
          Die QR-Codes zu geteilten Links erzeugt diese freie Bibliothek.
        </p>
        <LicenseEntry entry={qrCodeLicense} />
      </div>
    </main>
  )
}
