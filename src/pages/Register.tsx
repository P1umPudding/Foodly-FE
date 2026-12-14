import { useEffect, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { useSearchParams } from 'react-router'
import { Alert, AlertDescription, Button, Spinner } from '@postxl/ui-components'
import { ApiError, foodly } from '../api'
import { AuthCard, AuthLink } from '../components/auth/AuthCard'
import { AuthField } from '../components/auth/AuthField'
import {
  EMPTY_EMAIL,
  EMPTY_INVITE_CODE,
  EMPTY_NAME,
  INVITE_CODE_HINT,
  INVITE_INVALID,
  PASSWORD_HINT,
  PASSWORD_MIN_LENGTH,
  REGISTRATION_CLOSED,
  TOO_MANY_ATTEMPTS,
} from '../components/auth/texts'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

const FIELDS = ['inviteCode', 'name', 'email', 'password'] as const
type Field = (typeof FIELDS)[number]
type Errors = Partial<Record<Field, string>>

const GENERIC = 'Registrieren hat nicht geklappt. Bitte versuch es noch einmal.'

function validate(values: Record<Field, string>): Errors {
  const errors: Errors = {}
  if (!values.inviteCode.trim()) errors.inviteCode = EMPTY_INVITE_CODE
  if (!values.name.trim()) errors.name = EMPTY_NAME
  if (!values.email.trim()) errors.email = EMPTY_EMAIL
  if (values.password.length < PASSWORD_MIN_LENGTH) errors.password = PASSWORD_HINT
  return errors
}

// 422 carries the backend's validation message; the client checks should already prevent it. Without
// a message in the body, ApiError's "HTTP 422" is no text for the user.
function errorText(err: unknown): string {
  if (err instanceof ApiError && err.status === 429) return TOO_MANY_ATTEMPTS
  if (err instanceof ApiError && err.status === 422 && err.fromBody) return err.message
  return GENERIC
}

// Codes are handed out in capitals. The field shows them that way (CSS) but keeps what was typed, so
// editing mid-string doesn't move the caret; the request gets the normalized code.
const normalizeCode = (code: string) => code.trim().toUpperCase()

const withParams = (path: string, params: Record<string, string | null>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
  const query = search.toString()
  return query ? `${path}?${query}` : path
}

// The invite code from a link leaves the URL (and with it the browser history) right away (#502). It waits in
// sessionStorage instead, so a reload of the tab still fills it in.
const CODE_KEY = 'foodly.register.code'
const storedCode = () => {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? ''
  } catch {
    return ''
  }
}
const storeCode = (code: string | null) => {
  try {
    if (code === null) sessionStorage.removeItem(CODE_KEY)
    else sessionStorage.setItem(CODE_KEY, code)
  } catch {
    // Blocked storage: the field still has the code until the tab reloads.
  }
}

export function Register() {
  useDocumentTitle('Konto anlegen · Foodly')
  const [params, setParams] = useSearchParams()
  const next = params.get('next')
  const [values, setValues] = useState(() => ({
    inviteCode: normalizeCode(params.get('code') ?? storedCode()),
    name: '',
    email: '',
    password: '',
  }))
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [errors, setErrors] = useState<Errors>({})
  const [takenEmail, setTakenEmail] = useState<string | null>(null)
  const [rejectedCode, setRejectedCode] = useState(false)
  const [closed, setClosed] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const refs = {
    inviteCode: useRef<HTMLInputElement>(null),
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
  }

  useEffect(() => {
    const code = params.get('code')
    if (code === null) return
    storeCode(normalizeCode(code))
    const rest = new URLSearchParams(params)
    rest.delete('code')
    setParams(rest, { replace: true })
  }, [params, setParams])

  const change = (field: Field) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setTouched((t) => ({ ...t, [field]: true }))
    if (field === 'email') setTakenEmail(null)
    if (field === 'inviteCode') setRejectedCode(false)
  }
  // Like Login: checked on leaving only once edited.
  const blur = (field: Field) => () => {
    if (touched[field]) setErrors((e) => ({ ...e, [field]: validate(values)[field] }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const found = validate(values)
    const firstInvalid = FIELDS.find((f) => found[f])
    if (firstInvalid) {
      // Rendered before focusing, so a screen reader announces the field together with its error.
      flushSync(() => setErrors(found))
      refs[firstInvalid].current?.focus()
      return
    }
    setErrors({})
    const email = values.email.trim()
    setBusy(true)
    setFailure(null)
    setTakenEmail(null)
    setRejectedCode(false)
    setClosed(false)
    try {
      // On success RedirectIfSignedIn leaves the page as soon as the session is stored.
      await foodly.auth.signUp(values.name.trim(), email, values.password, normalizeCode(values.inviteCode))
      storeCode(null)
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined
      const taken = err instanceof ApiError && err.status === 409
      flushSync(() => {
        setBusy(false)
        if (code === 'INVITE_INVALID') setRejectedCode(true)
        else if (code === 'REGISTRATION_CLOSED') setClosed(true)
        else if (taken) setTakenEmail(email)
        else setFailure(errorText(err))
      })
      if (code === 'INVITE_INVALID') refs.inviteCode.current?.focus()
      else if (taken) refs.email.current?.focus()
    }
  }

  const emailError = takenEmail ? (
    <>
      Diese E-Mail ist schon registriert.{' '}
      <AuthLink to={withParams('/login', { email: takenEmail, next })}>Anmelden</AuthLink>
    </>
  ) : (
    errors.email
  )

  return (
    <AuthCard
      title="Konto anlegen"
      footer={
        <>
          Schon ein Konto? <AuthLink to={withParams('/login', { next })}>Anmelden</AuthLink>
        </>
      }
    >
      <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {closed && (
          <Alert variant="destructive">
            <AlertDescription>{REGISTRATION_CLOSED}</AlertDescription>
          </Alert>
        )}
        <AuthField
          id="register-invite-code"
          label="Einladungscode"
          autoComplete="off"
          autoFocus={!values.inviteCode}
          value={values.inviteCode}
          onChange={change('inviteCode')}
          onBlur={blur('inviteCode')}
          error={rejectedCode ? INVITE_INVALID : errors.inviteCode}
          hint={INVITE_CODE_HINT}
          inputRef={refs.inviteCode}
          code
        />
        <AuthField
          id="register-name"
          label="Name"
          autoComplete="name"
          autoFocus={!!values.inviteCode}
          value={values.name}
          onChange={change('name')}
          onBlur={blur('name')}
          error={errors.name}
          inputRef={refs.name}
        />
        <AuthField
          id="register-email"
          label="E-Mail"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={change('email')}
          onBlur={blur('email')}
          error={emailError}
          inputRef={refs.email}
        />
        <AuthField
          id="register-password"
          label="Passwort"
          type="password"
          autoComplete="new-password"
          revealable
          value={values.password}
          onChange={change('password')}
          onBlur={blur('password')}
          error={errors.password}
          hint={PASSWORD_HINT}
          inputRef={refs.password}
        />
        {failure && (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}
        <Button type="submit" className="w-full touch:h-10" disabled={busy}>
          {busy && <Spinner className="size-4" />}
          Konto anlegen
        </Button>
      </form>
    </AuthCard>
  )
}
