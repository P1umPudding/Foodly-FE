// A labelled form field with its error line below, for the admin dialogs.
import type { ReactNode } from 'react'
import { Label } from '@postxl/ui-components'

export function AdminField({
  id,
  label,
  error,
  errorId,
  children,
}: {
  id: string
  label: string
  error: string | null
  errorId: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
