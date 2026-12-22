import { Button, Input, Label, Spinner } from '@postxl/ui-components'
import type { ReactNode } from 'react'
import { ImageManager } from './ImageManager'
import { isNative } from '../../native/platform'
import { openExternal } from '../../native/openExternal'
import { NotesEditor } from './NotesEditor'
import type { Draft } from '../../editor/draft'
import type { ImageRef } from '../../api/protocol'

// Mockup `.col-h`: the small grey heading of each side-column block.
export const COL_HEAD = 'mb-1.5 text-xs font-semibold text-muted-foreground'

// The source's image of a URL import (#394), on its way or failed.
export type ImageImport = { status: 'loading' } | { status: 'failed'; url: string } | null

// The editor's side column (mockup `.ed-side`): Bilder, Notizen, Quelle and a hint. Its blocks are direct children of
// the column on purpose: on the phone the column dissolves (`contents`) and the blocks join the main column's flow,
// images first and the rest after the sections, ordered via `order-*`.
export function EditorSidebar({
  draft,
  onChange,
  onAddImage,
  onUploadingChange,
  uploadDisabled,
  imageImport = null,
  onSkipImageImport,
  photosPending = 0,
}: {
  draft: Draft
  onChange: (patch: Partial<Draft>) => void
  onAddImage: (image: ImageRef) => void
  onUploadingChange: (uploading: boolean) => void
  uploadDisabled: boolean
  imageImport?: ImageImport
  onSkipImageImport?: () => void
  // „Rezept aus Foto“ with „Foto als Rezeptbild verwenden“ (#400) or an imported file's images (#647): uploaded at
  // Anlegen, not before.
  photosPending?: number
}) {
  return (
    <>
      <Block className="phone:order-first">
        <h2 className={`${COL_HEAD} phone:sr-only`}>Bilder</h2>
        <ImageManager
          mainImage={draft.mainImage}
          images={draft.images}
          onChange={onChange}
          onAdd={onAddImage}
          onUploadingChange={onUploadingChange}
          disabled={uploadDisabled}
        />
        {/* Always mounted: a live region that appears together with its text is often not announced. On success it
            just empties; the new main image tile is the answer. */}
        {/* Outside the live region below: it is there from the start, and must not be read again with every update. */}
        {photosPending > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {photosPending === 1
              ? 'Das Foto wird beim Anlegen als Rezeptbild hochgeladen.'
              : `${photosPending} Bilder werden beim Anlegen hochgeladen.`}
          </p>
        )}
        <div role="status" className="text-sm text-muted-foreground empty:hidden">
          {imageImport?.status === 'loading' && (
            <p className="mt-2 flex items-center gap-1.5">
              <Spinner className="size-4" />
              Bild der Quelle wird übernommen …
            </p>
          )}
          {imageImport?.status === 'failed' && (
            <p className="mt-2">
              Bild konnte nicht übernommen werden. {/* Always http(s): the parser takes no other image address. */}
              <a
                href={imageImport.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                onClick={
                  isNative()
                    ? (e) => {
                        e.preventDefault()
                        openExternal(e.currentTarget.href)
                      }
                    : undefined
                }
              >
                Bild öffnen{!isNative() && <span className="sr-only"> (neuer Tab)</span>}
              </a>
            </p>
          )}
        </div>
        {imageImport?.status === 'loading' && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto self-start px-0"
            onClick={() => {
              onSkipImageImport?.()
              // The button goes away with the loading state: hand focus to the photo picker instead of the page.
              document.getElementById('image-upload')?.focus()
            }}
          >
            Ohne Bild weiter
          </Button>
        )}
      </Block>
      <Block className="phone:order-last">
        <h2 className={COL_HEAD}>Notizen</h2>
        <NotesEditor notes={draft.notes} onChange={(notes) => onChange({ notes })} />
      </Block>
      <Block className="phone:order-last">
        <Label htmlFor="recipe-source" className={COL_HEAD}>
          Quelle
        </Label>
        <Input
          id="recipe-source"
          value={draft.source}
          placeholder="Omas Rezept oder https://…"
          onChange={(e) => onChange({ source: e.target.value })}
        />
      </Block>
    </>
  )
}

function Block({ className, children }: { className: string; children: ReactNode }) {
  return <section className={`flex flex-col ${className}`}>{children}</section>
}
