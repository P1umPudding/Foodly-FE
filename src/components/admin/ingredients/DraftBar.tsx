// The bar „Änderungsliste“ above the free-text groups (#710, spec Flow B): what the draft holds, and Ansehen,
// Kopieren, Herunterladen, Verwerfen. Hidden while the draft is empty. The draft never leaves this device on its own.
import { useState } from 'react'
import { Copy, Download, Eye, Trash2 } from 'lucide-react'
import { Button, cn, toast } from '@postxl/ui-components'
import { emptyDraft, summary, toJson, type CatalogDraftV1 } from '../../../admin/catalogDraft'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { isNative } from '../../../native/platform'
import { localISODate } from '../../../planner/dates'
import { AdminConfirmDialog } from '../AdminConfirmDialog'
import { DraftDialog } from './DraftDialog'

type Text = { key: string; text: string; lines: number; recipes: number }

export const isEmptyDraft = (d: CatalogDraftV1) =>
  d.newEntries.length + d.newAliases.length + d.links.length + d.ignored.length === 0

const count = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`

export function summaryText(draft: CatalogDraftV1, texts: readonly Text[]): string {
  const s = summary(draft, texts)
  return [
    count(s.newEntries, 'neuer Eintrag', 'neue Einträge'),
    count(s.newAliases, 'Synonym', 'Synonyme'),
    `${count(s.lines, 'Zeile', 'Zeilen')} in bis zu ${count(s.recipesUpTo, 'Rezept', 'Rezepten')}`,
  ].join(', ')
}

export const downloadName = (today: Date) => `foodly-katalog-aenderungen-${localISODate(today)}.json`

export function DraftBar({
  draft,
  texts,
  onChange,
  onDiscarded,
}: {
  draft: CatalogDraftV1
  texts: readonly Text[]
  onChange: (next: CatalogDraftV1) => void
  // The bar is gone after „Verwerfen“: the caller gives the focus a place.
  onDiscarded: () => void
}) {
  const [dialog, setDialog] = useState<'view' | 'discard' | null>(null)
  const isDesktop = useIsDesktop()
  if (isEmptyDraft(draft) && dialog === null) return null
  // The app shell's web view runs no `<a download>` (no download handler); there the list goes by „Kopieren“.
  const canDownload = !isNative()
  // Emptied from the dialog, the bar and its „Ansehen“ are gone: the caller gives the focus a place.
  const afterView = (e: Event) => {
    if (!isEmptyDraft(draft)) return
    e.preventDefault()
    onDiscarded()
  }

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(toJson(draft))
      toast.success('Änderungsliste kopiert')
    } catch {
      toast.error('Kopieren hat nicht geklappt', canDownload ? { description: '„Herunterladen“ geht immer.' } : {})
    }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([toJson(draft)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = downloadName(new Date())
    a.click()
    // Well after the click has handed the file over: revoking at once can cancel the download (Safari).
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <>
      {!isEmptyDraft(draft) && (
        <section
          aria-label="Änderungsliste"
          // Sticky on the desktop only: on the phone its wrapped buttons would cover too much of the list.
          className={cn(
            'flex flex-col gap-2 rounded-lg border bg-background p-3',
            isDesktop && 'sticky top-(--site-nav-h) z-10',
          )}
        >
          <p className="text-sm">
            <span className="font-medium">Änderungsliste:</span> {summaryText(draft, texts)}
            <span className="block text-xs text-muted-foreground">nur auf diesem Gerät</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="gap-1.5 touch:h-10" onClick={() => setDialog('view')}>
              <Eye aria-hidden className="size-4" />
              Ansehen
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 touch:h-10" onClick={() => void copy()}>
              <Copy aria-hidden className="size-4" />
              Kopieren
            </Button>
            {canDownload && (
              <Button variant="outline" size="sm" className="gap-1.5 touch:h-10" onClick={download}>
                <Download aria-hidden className="size-4" />
                Herunterladen
              </Button>
            )}
            <Button variant="outline" size="sm" className="gap-1.5 touch:h-10" onClick={() => setDialog('discard')}>
              <Trash2 aria-hidden className="size-4" />
              Verwerfen
            </Button>
          </div>
        </section>
      )}
      {dialog === 'view' && (
        <DraftDialog
          open
          onClose={() => setDialog(null)}
          onCloseAutoFocus={afterView}
          draft={draft}
          texts={texts}
          onChange={onChange}
        />
      )}
      <AdminConfirmDialog
        open={dialog === 'discard'}
        onClose={() => setDialog(null)}
        title="Änderungsliste verwerfen?"
        description="Alle neuen Einträge, Synonyme, Verknüpfungen und ignorierten Texte auf diesem Gerät werden gelöscht."
        confirmLabel="Verwerfen"
        destructive
        failedText="Verwerfen hat nicht geklappt."
        local
        onConfirm={() => {
          onChange(emptyDraft())
          setDialog(null)
          toast('Änderungsliste verworfen.')
          setTimeout(onDiscarded)
          return Promise.resolve()
        }}
      />
    </>
  )
}
