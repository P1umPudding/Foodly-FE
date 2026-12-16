// A new password and its repetition (#578), for Register and later "Passwort ändern" (#579). The page keeps the
// values, the touched/blur logic and the errors; `newPasswordErrors` is the check, this component the two fields
// with one show-password button for both.
import { useState, type ReactNode, type Ref } from 'react'
import { AuthField } from './AuthField'
import { EMPTY_PASSWORD_REPEAT, PASSWORD_HINT, PASSWORD_MIN_LENGTH, PASSWORDS_DIFFER } from './texts'

export type NewPasswordErrors = { password?: string; passwordRepeat?: string }

export function newPasswordErrors(password: string, passwordRepeat: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {}
  if (password.length < PASSWORD_MIN_LENGTH) errors.password = PASSWORD_HINT
  if (!passwordRepeat) errors.passwordRepeat = EMPTY_PASSWORD_REPEAT
  else if (passwordRepeat !== password) errors.passwordRepeat = PASSWORDS_DIFFER
  return errors
}

type Props = {
  idPrefix: string
  label?: string
  password: string
  passwordRepeat: string
  onPasswordChange: (value: string) => void
  onPasswordRepeatChange: (value: string) => void
  onPasswordBlur?: () => void
  onPasswordRepeatBlur?: () => void
  errors: { password?: ReactNode; passwordRepeat?: ReactNode }
  passwordRef?: Ref<HTMLInputElement>
  passwordRepeatRef?: Ref<HTMLInputElement>
}

export function NewPasswordFields({
  idPrefix,
  label = 'Passwort',
  password,
  passwordRepeat,
  onPasswordChange,
  onPasswordRepeatChange,
  onPasswordBlur,
  onPasswordRepeatBlur,
  errors,
  passwordRef,
  passwordRepeatRef,
}: Props) {
  const [revealed, setRevealed] = useState(false)
  return (
    <>
      <AuthField
        id={`${idPrefix}-password`}
        label={label}
        type="password"
        autoComplete="new-password"
        revealable
        revealed={revealed}
        onRevealedChange={setRevealed}
        revealsAlso={[`${idPrefix}-password-repeat`]}
        value={password}
        onChange={onPasswordChange}
        onBlur={onPasswordBlur}
        error={errors.password}
        hint={PASSWORD_HINT}
        inputRef={passwordRef}
      />
      <AuthField
        id={`${idPrefix}-password-repeat`}
        label={`${label} wiederholen`}
        type="password"
        autoComplete="new-password"
        revealed={revealed}
        value={passwordRepeat}
        onChange={onPasswordRepeatChange}
        onBlur={onPasswordRepeatBlur}
        error={errors.passwordRepeat}
        inputRef={passwordRepeatRef}
      />
    </>
  )
}
