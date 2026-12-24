// „Foto zuschneiden“ (#867), between choosing a photo and its upload or recognition. Full screen on the phone, a dialog
// on the desktop. Opened by usePhotoCrop.
import { useState } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Spinner,
} from '@postxl/ui-components'
import { renderCrop } from '../../api/cropPhoto'
import { fullFrame, isFullFrame, pixelCrop } from './cropFrame'
import { PhotoCropper } from './PhotoCropper'

export type OpenPhoto = { file: Blob; src: string; bitmap: ImageBitmap }

export function PhotoCropDialog({
  photo: { file, src, bitmap },
  onDone,
  returnFocus,
}: {
  photo: OpenPhoto
  // The photo to go on with; null: cancelled.
  onDone: (photo: Blob | null) => void
  returnFocus: () => void
}) {
  const size = { width: bitmap.width, height: bitmap.height }
  const [frame, setFrame] = useState(() => fullFrame(size))
  const [cutting, setCutting] = useState(false)
  const [failed, setFailed] = useState(false)

  const accept = async () => {
    if (cutting) return
    if (isFullFrame(frame, size)) {
      onDone(file)
      return
    }
    setCutting(true)
    setFailed(false)
    try {
      onDone(await renderCrop(bitmap, pixelCrop(frame, size)))
    } catch {
      setFailed(true)
      setCutting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onDone(null)}>
      <DialogContent
        // No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog.
        showCloseButton={false}
        // A press beside the dialog must not drop the photo just taken.
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          // By attribute: postxl's Button takes no ref.
          if (e.currentTarget instanceof HTMLElement)
            e.currentTarget.querySelector<HTMLElement>('[data-accept]')?.focus()
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          returnFocus()
        }}
        className="flex h-[min(44rem,calc(100dvh-4rem))] flex-col gap-3 sm:max-w-2xl phone:top-0 phone:left-0 phone:h-dvh phone:max-w-none phone:translate-x-0 phone:translate-y-0 phone:rounded-none phone:border-0 phone:pt-[calc(1rem+env(safe-area-inset-top))] phone:pr-[calc(1rem+env(safe-area-inset-right))] phone:pb-[calc(1rem+env(safe-area-inset-bottom))] phone:pl-[calc(1rem+env(safe-area-inset-left))]"
      >
        <DialogTitle>Foto zuschneiden</DialogTitle>
        <DialogDescription className="sr-only">
          Ziehe den Rahmen an Ecken und Kanten oder verschiebe ihn. Mit der Tastatur bewegen die Pfeiltasten Rahmen und
          Ecken.
        </DialogDescription>
        <PhotoCropper src={src} size={size} frame={frame} disabled={cutting} onChange={setFrame} />
        {failed && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>
              Zuschneiden hat nicht geklappt. Versuch es noch einmal oder verwende das Original.
            </AlertDescription>
          </Alert>
        )}
        {/* The three don't fit side by side on a phone. */}
        <div className="flex justify-end gap-2 phone:grid phone:grid-cols-2">
          <Button type="button" variant="ghost" className="mr-auto touch:h-10 phone:mr-0" onClick={() => onDone(null)}>
            Abbrechen
          </Button>
          <Button type="button" variant="outline" className="touch:h-10" onClick={() => onDone(file)}>
            Original verwenden
          </Button>
          {/* aria-disabled, not disabled: it keeps the focus while the cut is made. */}
          <Button
            data-accept
            type="button"
            className="touch:h-10 aria-disabled:opacity-50 phone:col-span-2"
            aria-disabled={cutting || undefined}
            onClick={() => void accept()}
          >
            {cutting && <Spinner className="size-4" />}
            Übernehmen
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
