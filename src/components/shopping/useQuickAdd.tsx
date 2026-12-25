// „Mehrere auf einmal“ in „Artikel hinzufügen“ (#838): a sentence with several items, the items read from it to check,
// then all of them onto the list in one go. A hook, so the dialog around it stays the same while switching.
import { useId, useMemo, useRef, useState } from 'react'
import { Label, Textarea, toast } from '@postxl/ui-components'
import type { ShoppingList } from '../../api/protocol'
import { useIngredients } from '../../catalog/CatalogProvider'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useStillOpen } from '../../hooks/useStillOpen'
import { parseQuickEntry, type QuickItem } from '../../shopping/quickEntry'
import { sendItems } from '../../shopping/sendItems'
import type { SpeechEngine } from '../../native/speech'
import { PreviewRow } from './TakeoverPreview'
import { useVoiceInput } from './useVoiceInput'

const NONE: ReadonlySet<string> = new Set()

export function useQuickAdd({
  open,
  onClose,
  list,
  onSaved,
  onListGone,
  speech,
  autoRecord,
}: {
  open: boolean
  onClose: () => void
  list: ShoppingList
  onSaved: (list: ShoppingList) => void
  onListGone: () => void
  speech: SpeechEngine | null
  /** Record right away: opened with the microphone (#837). */
  autoRecord: boolean
}) {
  const id = useId()
  const { byId } = useIngredients()
  const coarse = useCoarsePointer()
  const stillOpen = useStillOpen(open)
  const [text, setText] = useState('')
  const [unticked, setUnticked] = useState(NONE)
  // Stored by a send that got only partly through; the next one leaves them out.
  const [sent, setSent] = useState(NONE)
  // The list changed since a request broke off: the person decides.
  const [ask, setAsk] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)

  const items = useMemo(() => parseQuickEntry(text, Object.values(byId)), [text, byId])
  const isTicked = ({ key }: QuickItem) => !unticked.has(key)
  const toSend = items.filter((item) => isTicked(item) && !sent.has(item.key))

  const voice = useVoiceInput({
    engine: speech,
    open,
    autoStart: autoRecord,
    locked: pending || sent.size > 0,
    text,
    setText,
    itemCount: items.length,
  })

  const textId = `${id}-text`
  const headingId = `${id}-items`
  const focus = () => document.getElementById(textId)?.focus()

  const submit = async () => {
    if (inFlight.current || voice.recording || toSend.length === 0) return
    inFlight.current = true
    setPending(true)
    setError(null)
    setAsk(false)
    const report = (message: string) => {
      if (stillOpen.current) setError(message)
      else toast.error(message)
    }
    const result = await sendItems(
      list.id,
      toSend.map((item) => item.input),
      { confirmed: ask, rest: sent.size > 0 },
    )
    inFlight.current = false
    setPending(false)
    // Also after a failure: the page then shows what the person has to judge.
    if (result.list) onSaved(result.list)
    const added = sent.size + result.added
    if (result.status === 'done') {
      toast.success(`${added} Artikel hinzugefügt`)
      setText('')
      setUnticked(NONE)
      setSent(NONE)
      // Not on touch: the keyboard stays shut (#639).
      if (stillOpen.current && !coarse) focus()
      return
    }
    if (result.reason === 'gone') {
      report(result.message)
      onClose()
      onListGone()
      return
    }
    setSent(new Set([...sent, ...toSend.slice(0, result.added).map((item) => item.key)]))
    setAsk(result.reason === 'changed')
    const partly = added > 0 ? `${added} von ${sent.size + toSend.length} Artikeln sind schon hinzugefügt. ` : ''
    report(partly + result.message)
  }

  const fields = (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={textId}>Artikel</Label>
        <Textarea
          id={textId}
          rows={3}
          placeholder="500 Gramm Mehl, Butter und 3 Eier"
          autoComplete="off"
          className="max-h-[30dvh]"
          // Once a part is on the list the text stays, so its items can be told apart from the rest.
          readOnly={pending || sent.size > 0 || voice.recording}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby={sent.size > 0 ? `${id}-locked` : undefined}
        />
        {sent.size > 0 && (
          <p id={`${id}-locked`} className="text-sm text-muted-foreground">
            Den Text kannst du wieder ändern, sobald auch der Rest auf der Liste ist.
          </p>
        )}
        {voice.control}
      </div>
      <div>
        {/* Silent while recording: the microphone would hear the screen reader count. */}
        <p
          id={headingId}
          role="status"
          aria-live={voice.recording ? 'off' : undefined}
          className="text-sm text-muted-foreground"
        >
          {items.length === 0
            ? 'Trenne Artikel mit Komma, „und“ oder einer neuen Zeile.'
            : `${items.length} Artikel erkannt`}
        </p>
        {items.length > 0 && (
          <ul aria-labelledby={headingId} className="mt-1 flex max-h-[35dvh] flex-col overflow-y-auto">
            {items.map((item) => (
              <PreviewRow
                key={item.key}
                row={{ ...item, pantry: false }}
                isTicked={isTicked}
                sent={sent}
                disabled={pending}
                onToggle={({ key }) => {
                  const next = new Set(unticked)
                  if (!next.delete(key)) next.add(key)
                  setUnticked(next)
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  )

  return {
    fields,
    focus,
    voice,
    form: {
      submitLabel: ask ? 'Trotzdem hinzufügen' : `${toSend.length} Artikel hinzufügen`,
      // Only what was checked goes onto the list, and while recording the items still change.
      submitDisabled: toSend.length === 0 || voice.recording,
      pending,
      error,
      onSubmit: () => void submit(),
    },
  }
}
