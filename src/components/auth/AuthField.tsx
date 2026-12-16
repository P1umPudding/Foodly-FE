// Label above, help or error text below (the error replaces the help text), wired with aria-invalid and
// aria-describedby. `revealable` adds the show-password button inside the field. `revealed` +
// `onRevealedChange` lift that state out, so one button can show a password and its repetition (#578).
import { useRef, useState, type FocusEvent, type ReactNode, type Ref } from 'react'
import { cn, Input, Label } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { Eye, EyeOff } from 'lucide-react'
import { TriggerButton } from '../TriggerButton'

type Props = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  type?: 'text' | 'email' | 'password'
  autoComplete: string
  autoFocus?: boolean
  error?: ReactNode
  hint?: string
  describedBy?: string
  revealable?: boolean
  revealed?: boolean
  onRevealedChange?: (revealed: boolean) => void
  // Ids of further inputs the show-password button reveals, for screen readers.
  revealsAlso?: string[]
  inputRef?: Ref<HTMLInputElement>
  // For codes typed by hand: no autocorrect or spellcheck, capitals on mobile keyboards and on screen.
  code?: boolean
}

export function AuthField({
  id,
  label,
  value,
  onChange,
  onBlur,
  type = 'text',
  autoComplete,
  autoFocus,
  error,
  hint,
  describedBy,
  revealable,
  revealed: revealedProp,
  onRevealedChange,
  revealsAlso = [],
  inputRef,
  code,
}: Props) {
  const [ownRevealed, setOwnRevealed] = useState(false)
  const revealed = revealedProp ?? ownRevealed
  const setRevealed = onRevealedChange ?? setOwnRevealed
  const boxRef = useRef<HTMLDivElement>(null)
  // Focus moving to the show-password button in the same box is not leaving the field: no check mid-typing.
  // Tabbing on from the button does leave it, so the button checks too.
  const blur = (e: FocusEvent<HTMLElement>) => {
    if (!boxRef.current?.contains(e.relatedTarget)) onBlur?.()
  }
  const note = error ?? hint
  const noteId = `${id}-note`
  const toggleLabel = revealed ? 'Passwort verbergen' : 'Passwort anzeigen'

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div ref={boxRef} className="relative">
        <Input
          id={id}
          ref={inputRef}
          type={revealed ? 'text' : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={blur}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={[note && noteId, describedBy].filter(Boolean).join(' ') || undefined}
          autoCapitalize={code ? 'characters' : undefined}
          autoCorrect={code ? 'off' : undefined}
          spellCheck={code ? false : undefined}
          className={cn('min-h-10', revealable && 'pr-10', code && 'uppercase')}
        />
        {revealable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <TriggerButton
                variant="ghost"
                size="icon"
                className="absolute top-0 right-0 size-10"
                aria-label={toggleLabel}
                aria-controls={[id, ...revealsAlso].join(' ')}
                onClick={() => setRevealed(!revealed)}
                onBlur={blur}
                // Keeps the focus (and the caret) in the field, also where clicking a button doesn't focus it.
                onMouseDown={(e) => e.preventDefault()}
              >
                {revealed ? <EyeOff /> : <Eye />}
              </TriggerButton>
            </TooltipTrigger>
            <TooltipContent>{toggleLabel}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {note && (
        <p id={noteId} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
          {note}
        </p>
      )}
    </div>
  )
}
