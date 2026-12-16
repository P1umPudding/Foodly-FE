// „Passwort ändern“ (#579): current password, then the new one twice, in the shell of ProfileEditDialog (dialog on the
// desktop, bottom sheet on the phone). Fields are checked like on Register: on leaving an edited field, and all at
// once on a submit that isn't ready yet. The caller keys it per opening.
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Loader2 } from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Sheet,
  SheetClose,
  toast,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import { NetworkError } from '../../api/http'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { BottomSheet } from '../BottomSheet'
import { AuthField } from '../auth/AuthField'
import { NewPasswordFields, newPasswordErrors } from '../auth/NewPasswordFields'
import { EMPTY_PASSWORD, TOO_MANY_ATTEMPTS } from '../auth/texts'

const TITLE = 'Passwort ändern'
const DESCRIPTION = 'Aktuelles Passwort und zweimal das neue'
export const CURRENT_WRONG = 'Das aktuelle Passwort stimmt nicht.'
export const SAME_AS_CURRENT = 'Das neue Passwort muss sich vom aktuellen unterscheiden.'
export const CHANGED = 'Passwort geändert. Andere Geräte wurden abgemeldet.'
const FAILED = 'Passwort ändern hat nicht geklappt. Bitte versuch es noch einmal.'
// The request may have reached the server: then the old password no longer works and this device is signed out at
// its next refresh.
export const UNSURE =
  'Keine Antwort vom Server. Vielleicht wurde das Passwort trotzdem geändert, dann gilt ab jetzt das neue.'

const FIELDS = ['current', 'password', 'passwordRepeat'] as const
type Field = (typeof FIELDS)[number]
type Values = Record<Field, string>
type Errors = Partial<Record<Field, string>>

function validate(values: Values): Errors {
  const errors: Errors = newPasswordErrors(values.password, values.passwordRepeat)
  if (!values.current) errors.current = EMPTY_PASSWORD
  if (!errors.password && values.current && values.password === values.current) errors.password = SAME_AS_CURRENT
  return errors
}

export function ChangePasswordDialog({
  open,
  onClose,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const idPrefix = useId()
  const offlineHintId = useId()
  const [values, setValues] = useState<Values>({ current: '', password: '', passwordRepeat: '' })
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [errors, setErrors] = useState<Errors>({})
  // The server's verdict stays until that field is edited; a blur only re-runs the client checks (as on Register).
  const [rejected, setRejected] = useState<{ field: 'current' | 'password'; text: string } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const refs = {
    current: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    passwordRepeat: useRef<HTMLInputElement>(null),
  }
  const ready = Object.keys(validate(values)).length === 0

  const change = (field: Field) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setTouched((t) => ({ ...t, [field]: true }))
    if (rejected?.field === field) setRejected(null)
  }
  // Like Register: checked on leaving only once edited. The new password depends on both other fields, so leaving
  // either of them checks it again once it was edited (and the repetition with the new password).
  const blur = (field: Field) => () => {
    const found = validate(values)
    const recheck: Errors = {}
    if (field !== 'password' && touched.password) recheck.password = found.password
    if (field === 'password' && touched.passwordRepeat) recheck.passwordRepeat = found.passwordRepeat
    if (touched[field]) setErrors((e) => ({ ...e, [field]: found[field], ...recheck }))
  }

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would hide whether the password changed.
    if (!next && !pending) onClose()
  }

  // The sheet's first focusable is its ✕, so focus the first field explicitly in both variants.
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    refs.current.current?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || offline) return
    const found = validate(values)
    const firstInvalid = FIELDS.find((f) => found[f])
    if (firstInvalid) {
      // Rendered before focusing, so a screen reader announces the field together with its error.
      flushSync(() => setErrors(found))
      refs[firstInvalid].current?.focus()
      return
    }
    inFlight.current = true
    setErrors({})
    setRejected(null)
    setFailure(null)
    setPending(true)
    try {
      await foodly.auth.changePassword(values.current, values.password)
      inFlight.current = false
      setPending(false)
      toast.success(CHANGED)
      onClose()
    } catch (error) {
      inFlight.current = false
      const status = error instanceof ApiError ? error.status : undefined
      const wrongCurrent = status === 403 && error instanceof ApiError && error.code === 'PASSWORD_INVALID'
      const rejectedNew = status === 422 && error instanceof ApiError && error.fromBody
      flushSync(() => {
        setPending(false)
        if (wrongCurrent) setRejected({ field: 'current', text: CURRENT_WRONG })
        else if (rejectedNew) setRejected({ field: 'password', text: error.message })
        else setFailure(status === 429 ? TOO_MANY_ATTEMPTS : error instanceof NetworkError ? UNSURE : FAILED)
      })
      if (wrongCurrent) refs.current.current?.focus()
      else if (rejectedNew) refs.password.current?.focus()
    }
  }

  const fields = (
    <div className="flex flex-col gap-4">
      <AuthField
        id={`${idPrefix}-current`}
        label="Aktuelles Passwort"
        type="password"
        autoComplete="current-password"
        revealable
        value={values.current}
        onChange={change('current')}
        onBlur={blur('current')}
        error={errors.current ?? (rejected?.field === 'current' ? rejected.text : undefined)}
        inputRef={refs.current}
      />
      <NewPasswordFields
        idPrefix={idPrefix}
        label="Neues Passwort"
        password={values.password}
        passwordRepeat={values.passwordRepeat}
        onPasswordChange={change('password')}
        onPasswordRepeatChange={change('passwordRepeat')}
        onPasswordBlur={blur('password')}
        onPasswordRepeatBlur={blur('passwordRepeat')}
        errors={{
          ...errors,
          password: errors.password ?? (rejected?.field === 'password' ? rejected.text : undefined),
        }}
        passwordRef={refs.password}
        passwordRepeatRef={refs.passwordRepeat}
      />
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Speichern ist offline nicht möglich.
        </p>
      )}
      {failure && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}
    </div>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <>
      <Button asChild variant="outline">
        <Close disabled={pending}>Abbrechen</Close>
      </Button>
      {/* aria-disabled instead of disabled keeps the focus on the button, and Enter still shows what is missing. */}
      <Button
        type="submit"
        aria-disabled={pending || offline || !ready || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        Speichern
      </Button>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="sm:max-w-md"
        >
          <form noValidate onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        scroll
        title={TITLE}
        description={DESCRIPTION}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
      </BottomSheet>
    </Sheet>
  )
}
