// Confirm one admin action (pattern: DeleteGroupDialog): the dialog stays open while it runs and shows its error.
import { useId, useRef, useState, type ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Spinner,
} from '@postxl/ui-components'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { useReportAdminOnly } from './adminOnly'

export function AdminConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  destructive = false,
  failedText,
  onConfirm,
  onCloseAutoFocus,
  local = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: ReactNode
  confirmLabel: string
  destructive?: boolean
  failedText: string
  // Resolves once done; the caller closes or hands over to the next dialog.
  onConfirm: () => Promise<void>
  onCloseAutoFocus?: (e: Event) => void
  // Changes only this device's data (the catalog draft, #710): works offline too.
  local?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const offline = useOffline() && !local
  const reportAdminOnly = useReportAdminOnly()
  const offlineHintId = useId()

  const confirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await onConfirm()
    } catch (e) {
      reportAdminOnly(e)
      setError(errorMessage(e, failedText))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            Das ist offline nicht möglich.
          </p>
        )}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failure has to keep the dialog open for the error. */}
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={() => void confirm()}
            aria-disabled={pending || offline}
            aria-describedby={offline ? offlineHintId : undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
