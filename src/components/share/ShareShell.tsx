// The frame of „Teilen“ for recipes and categories: a dialog on the desktop, a bottom sheet on the phone, around one form.
import type { FormEvent, ReactNode, RefObject } from 'react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SheetClose,
} from '@postxl/ui-components'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'

export type ShareClose = typeof DialogClose | typeof SheetClose

export function ShareShell({
  open,
  onOpenChange,
  isDesktop,
  title,
  description,
  formId,
  formRef,
  onSubmit,
  onOpenAutoFocus,
  onCloseAutoFocus,
  notices,
  footer,
  confirmation,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isDesktop: boolean
  title: string
  description: string
  // On the phone the footer stands outside the form, so its submit button names it.
  formId: string
  formRef: RefObject<HTMLFormElement>
  onSubmit: (e: FormEvent) => void
  onOpenAutoFocus: (e: Event) => void
  onCloseAutoFocus?: (e: Event) => void
  notices: ReactNode
  footer: (Close: ShareClose) => ReactNode
  // A dialog on top of this one.
  confirmation: ReactNode
  children: ReactNode
}) {
  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        >
          <form id={formId} ref={formRef} onSubmit={onSubmit} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="sr-only">{description}</DialogDescription>
            </DialogHeader>
            {children}
            {notices}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
          {confirmation}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <BottomSheetRoot open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        scroll
        title={title}
        description={description}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        // With the notices: at the end of the scroll region a failed save could go unseen.
        footer={
          <div className="flex flex-col gap-3 border-t px-4 py-3">
            {notices}
            <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
          </div>
        }
      >
        <form id={formId} ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
          {children}
        </form>
        {confirmation}
      </BottomSheet>
    </BottomSheetRoot>
  )
}
