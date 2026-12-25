// A link as a QR code, to scan with another phone (#875). Knows only the address and what to say about it. Dialog on the
// desktop, bottom sheet on the phone, where the code is as wide as the sheet.
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@postxl/ui-components'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useRequest } from '../../hooks/useRequest'
import { qrCode } from '../../lib/qrCode'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'

const TITLE = 'QR-Code'
const DESCRIPTION = 'Scanne den Code mit der Kamera eines anderen Handys.'

type Shown = { url: string; title: string; text: string }

export function QrCodeDialog({
  open,
  onClose,
  onCloseAutoFocus,
  ...shown
}: Shown & { open: boolean; onClose: () => void; onCloseAutoFocus: (e: Event) => void }) {
  const isDesktop = useIsDesktop()
  const onOpenChange = (next: boolean) => !next && onClose()

  if (!isDesktop) {
    return (
      <BottomSheetRoot open={open} onOpenChange={onOpenChange}>
        <BottomSheet
          title={TITLE}
          description={DESCRIPTION}
          onCloseAutoFocus={onCloseAutoFocus}
          className="max-h-[calc(100dvh-2rem)]"
        >
          <Code {...shown} />
        </BottomSheet>
      </BottomSheetRoot>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <Code {...shown} />
        <DialogFooter>
          <Button asChild variant="outline">
            <DialogClose>Schließen</DialogClose>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Code({ url, title, text }: Shown) {
  const { status, data: code, reload } = useRequest(() => qrCode(url), [url])
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      {/* A phone on its side: the whole code has to fit the height. */}
      <div className="w-full max-w-[max(12rem,calc(100dvh-14rem))]">
        {status === 'loading' && <Skeleton data-testid="qr-skeleton" className="aspect-square w-full rounded-lg" />}
        {status === 'error' && (
          // After a deploy the library's old file can be gone; only a reload helps then.
          <ErrorState
            compact
            title="QR-Code konnte nicht erstellt werden"
            description="Klappt es weiter nicht, lade die Seite neu."
            onRetry={reload}
          />
        )}
        {code && (
          // Dark on light in the dark theme too: many cameras don't read the inverse.
          <svg
            role="img"
            aria-label={`QR-Code zu „${title}“`}
            viewBox={`0 0 ${code.size} ${code.size}`}
            shapeRendering="crispEdges"
            className="block w-full rounded-lg bg-white"
          >
            <path d={code.path} className="fill-black" />
          </svg>
        )}
      </div>
      <div>
        <p className="font-medium wrap-anywhere">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  )
}
