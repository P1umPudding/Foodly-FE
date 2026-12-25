// „Artikel hinzufügen“ and „Artikel bearbeiten“ (#824): name, amount, unit and note, editing also the category (#858).
// Adding suggests catalog entries and stays open for the next item, or takes several in one text (#838); editing can't
// change the catalog link, so its name is plain text. The caller keys it per opening.
import { useEffect, useId, useRef, useState } from 'react'
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@postxl/ui-components'
import { ListPlus, PenLine, Trash2 } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import {
  SHOPPING_ITEM_NAME_MAX,
  SHOPPING_LIST_ITEMS_MAX,
  SHOPPING_NOTE_MAX,
  SHOPPING_UNIT_MAX,
} from '../../api/shopping'
import type {
  IngredientCategory,
  IngredientId,
  ShoppingItem,
  ShoppingItemId,
  ShoppingItemPatch,
  ShoppingList,
} from '../../api/protocol'
import { useIngredients } from '../../catalog/CatalogProvider'
import { INGREDIENT_CATEGORY_LABELS } from '../../catalog/ingredientCategories'
import { catalogMatches } from '../../editor/catalogMatches'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useStillOpen } from '../../hooks/useStillOpen'
import type { SpeechEngine } from '../../native/speech'
import { errorMessage } from '../../lib/errorMessage'
import { amountInput, areaOf, categoryOrder, parseAmountInput, recipeCount } from '../../shopping/items'
import { AdminField } from '../admin/AdminField'
import { AdminFormDialog } from '../admin/AdminFormDialog'
import { UnitInput } from '../editor/IngredientRow'
import { SuggestInput } from '../editor/SuggestInput'
import { useQuickAdd } from './useQuickAdd'

const FREE_TEXT = '__freetext'
const FIELD = 'touch:h-10'
const tooLong = (text: string, max: number) => ([...text.trim()].length > max ? `Höchstens ${max} Zeichen.` : null)

export function ShoppingItemDialog({
  open,
  onClose,
  list,
  item,
  onSaved,
  onDeleted,
  onItemGone,
  onListGone,
  onCloseAutoFocus,
  speech = null,
  voice = false,
}: {
  open: boolean
  onClose: () => void
  list: ShoppingList
  /** null: add new ones */
  item: ShoppingItem | null
  onSaved: (list: ShoppingList) => void
  onDeleted: (id: ShoppingItemId) => void
  onItemGone: (id: ShoppingItemId) => void
  onListGone: () => void
  onCloseAutoFocus: (e: Event) => void
  speech?: SpeechEngine | null
  /** Opens with „Mehrere auf einmal“, recording (#837). */
  voice?: boolean
}) {
  const id = useId()
  const isDesktop = useIsDesktop()
  const coarse = useCoarsePointer()
  const onOpenAutoFocus = useFocusOnOpen(`[id="${id}-name"]`)
  const offline = useOffline()
  const { byId } = useIngredients()
  const catalog = Object.values(byId)

  const [name, setName] = useState(item?.name ?? '')
  const [ingredientId, setIngredientId] = useState<IngredientId | null>(null)
  const [amount, setAmount] = useState(amountInput(item?.amount ?? null))
  const [unit, setUnit] = useState(item?.unit ?? '')
  const [note, setNote] = useState(item?.note ?? '')
  const [category, setCategory] = useState<IngredientCategory>(item ? areaOf(item) : 'sonstiges')
  const standard = item?.defaultCategory && areaOf({ category: item.defaultCategory })
  const manyRecipes = item !== null && recipeCount([item]) > 1
  // Problems show once saving was tried; from then on they follow the typing.
  const [tried, setTried] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState('')
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const stillOpen = useStillOpen(open)
  const [several, setSeveral] = useState(voice)
  const quick = useQuickAdd({ open, onClose, list, onSaved, onListGone, speech, autoRecord: voice })

  const nameNow = useRef(name)
  useEffect(() => {
    nameNow.current = name
  }, [name])

  const parsedAmount = parseAmountInput(amount)
  const problems = {
    name: name.trim() === '' ? 'Gib einen Namen ein.' : tooLong(name, SHOPPING_ITEM_NAME_MAX),
    amount: parsedAmount === 'invalid' ? 'Gib eine Zahl ein, z. B. 1,5.' : null,
    unit: tooLong(unit, SHOPPING_UNIT_MAX),
    note: tooLong(note, SHOPPING_NOTE_MAX),
  }
  const shown = (field: keyof typeof problems) => (tried ? problems[field] : null)
  const field = (key: keyof typeof problems) => ({
    id: `${id}-${key}`,
    errorId: `${id}-${key}-error`,
    error: shown(key),
  })
  const inputProps = (key: keyof typeof problems) => ({
    id: `${id}-${key}`,
    'aria-invalid': shown(key) !== null || undefined,
    'aria-describedby': shown(key) ? `${id}-${key}-error` : undefined,
    className: FIELD,
    autoComplete: 'off',
  })
  // By id: SuggestInput and postxl's inputs don't all hand out a ref.
  const focusField = (key: keyof typeof problems) => document.getElementById(`${id}-${key}`)?.focus()

  const run = async (request: () => Promise<void>, failed: string) => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await request()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        onClose()
        if (item) onItemGone(item.id)
        else onListGone()
        return
      }
      const full = !item && e instanceof ApiError && e.status === 422 && list.items.length >= SHOPPING_LIST_ITEMS_MAX
      const message = full
        ? `Die Liste ist voll, mehr als ${SHOPPING_LIST_ITEMS_MAX} Artikel gehen nicht.`
        : errorMessage(e, failed)
      if (!stillOpen.current) toast.error(`„${name.trim()}“: ${message}`)
      setError(message)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const add = async () => {
    // A catalog name typed in full links its entry, like leaving the field does in the editor.
    const entry = ingredientId !== null ? byId[ingredientId] : catalogMatches(catalog, name).exact
    const itemName = entry?.name ?? name.trim()
    const saved = await foodly.shopping.addItems(list.id, [
      {
        name: itemName,
        ...(entry && { ingredientId: entry.id }),
        ...(typeof parsedAmount === 'number' && { amount: parsedAmount }),
        ...(unit.trim() && { unit: unit.trim() }),
        ...(note.trim() && { note: note.trim() }),
      },
    ])
    onSaved(saved)
    setAdded(itemName)
    setTried(false)
    // What was typed meanwhile already belongs to the next item.
    const next = nameNow.current !== name
    setName((now) => (now === name ? '' : now))
    setIngredientId((now) => (now === ingredientId ? null : now))
    setAmount((now) => (now === amount ? '' : now))
    setUnit((now) => (now === unit ? '' : now))
    setNote((now) => (now === note ? '' : now))
    if (!next) focusField('name')
  }

  const update = async (target: ShoppingItem) => {
    // Only what changed: someone else may have changed the rest meanwhile.
    const patch: ShoppingItemPatch = {
      ...(name.trim() !== target.name && { name: name.trim() }),
      ...(parsedAmount !== 'invalid' && amount !== amountInput(target.amount) && { amount: parsedAmount }),
      ...(unit.trim() !== (target.unit ?? '') && { unit: unit.trim() || null }),
      ...(note.trim() !== (target.note ?? '') && { note: note.trim() || null }),
      ...(category !== areaOf(target) && { category: category === standard ? null : category }),
    }
    if (Object.keys(patch).length > 0) onSaved(await foodly.shopping.updateItem(list.id, target.id, patch))
    onClose()
  }

  const submit = () => {
    const invalid = (['name', 'amount', 'unit', 'note'] as const).find((key) => problems[key] !== null)
    if (invalid) {
      setTried(true)
      focusField(invalid)
      return
    }
    void run(() => (item ? update(item) : add()), 'Speichern fehlgeschlagen')
  }

  const remove = (target: ShoppingItem) =>
    run(async () => {
      await foodly.shopping.removeItem(list.id, target.id).catch((e: unknown) => {
        // Someone else removed it first: gone is what was asked for.
        if (!(e instanceof ApiError && e.status === 404)) throw e
      })
      onDeleted(target.id)
      onClose()
    }, 'Löschen fehlgeschlagen')

  // The field to type in next, once it is there. Not on touch: the keyboard stays shut (#639).
  const shownSeveral = useRef(several)
  useEffect(() => {
    if (shownSeveral.current === several) return
    shownSeveral.current = several
    if (coarse) return
    if (several) quick.focus()
    else focusField('name')
  })

  const switchOff = pending || quick.form.pending || quick.voice.recording
  const { matches, exact } = catalogMatches(catalog, name)
  const typed = name.trim()

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title={item ? 'Artikel bearbeiten' : 'Artikel hinzufügen'}
      description={
        item
          ? 'Name, Menge, Einheit, Notiz und Kategorie ändern'
          : several
            ? 'Mehrere Artikel in einem Text eingeben und prüfen'
            : 'Name, Menge, Einheit und Notiz eingeben'
      }
      cancelLabel={item ? 'Abbrechen' : 'Fertig'}
      {...(several
        ? { ...quick.form, offlineHint: 'Hinzufügen ist offline nicht möglich.' }
        : { submitLabel: item ? 'Speichern' : 'Hinzufügen', pending, error, onSubmit: submit })}
      onOpenAutoFocus={voice ? quick.voice.onOpenAutoFocus : onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={(e) => {
        // The first Escape in an open suggestion list only closes the list (see SuggestInput).
        if ((e.target as Element | null)?.matches('[role=combobox][aria-expanded=true]')) e.preventDefault()
      }}
    >
      {!item && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-disabled={switchOff || undefined}
          className="gap-1.5 self-start touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => {
            if (!switchOff) setSeveral(!several)
          }}
        >
          {several ? <PenLine aria-hidden className="size-4" /> : <ListPlus aria-hidden className="size-4" />}
          {several ? 'Einzeln eingeben' : 'Mehrere auf einmal'}
        </Button>
      )}
      {several ? (
        quick.fields
      ) : (
        <>
          <AdminField label="Name" {...field('name')}>
            {item ? (
              <Input {...inputProps('name')} value={name} onChange={(e) => setName(e.target.value)} />
            ) : (
              <SuggestInput
                label="Name"
                placeholder="z. B. Butter"
                id={`${id}-name`}
                describedBy={shown('name') ? `${id}-name-error` : undefined}
                invalid={shown('name') !== null}
                inputClassName={FIELD}
                keepListInView={!isDesktop}
                value={name}
                onValueChange={(next) => {
                  setName(next)
                  setIngredientId(null)
                }}
                suggestions={
                  ingredientId !== null
                    ? []
                    : [
                        ...matches.map((i) => ({ id: String(i.id), label: i.name })),
                        ...(typed !== '' && !exact
                          ? [{ id: FREE_TEXT, label: `„${typed}“ als Freitext übernehmen` }]
                          : []),
                      ]
                }
                onSelect={(picked) => {
                  if (picked === FREE_TEXT) return
                  setIngredientId(Number(picked))
                  setName(byId[Number(picked)].name)
                }}
              />
            )}
          </AdminField>
          <div className="grid grid-cols-2 gap-3">
            <AdminField label="Menge" {...field('amount')}>
              <Input
                {...inputProps('amount')}
                aria-describedby={
                  [manyRecipes && `${id}-total`, shown('amount') && `${id}-amount-error`].filter(Boolean).join(' ') ||
                  undefined
                }
                inputMode="decimal"
                placeholder="z. B. 1,5"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </AdminField>
            <AdminField label="Einheit" {...field('unit')}>
              <UnitInput
                value={unit}
                onChange={setUnit}
                field={{
                  id: `${id}-unit`,
                  className: FIELD,
                  describedBy: shown('unit') ? `${id}-unit-error` : undefined,
                  invalid: shown('unit') !== null,
                }}
                keepListInView={!isDesktop}
              />
            </AdminField>
          </div>
          {manyRecipes && (
            <p id={`${id}-total`} className="-mt-2 text-sm text-muted-foreground">
              Gilt für die Gesamtmenge aus allen Rezepten.
            </p>
          )}
          <AdminField label="Notiz" {...field('note')}>
            <Input {...inputProps('note')} value={note} onChange={(e) => setNote(e.target.value)} />
          </AdminField>
          {item && (
            <CategoryField
              id={`${id}-category`}
              list={list}
              value={category}
              standard={standard}
              onChange={setCategory}
            />
          )}
          {!item && (
            <p role="status" className="min-h-5 text-sm text-muted-foreground">
              {added && `„${added}“ hinzugefügt`}
            </p>
          )}
        </>
      )}
      {item && (
        <Button
          type="button"
          variant="ghost"
          aria-disabled={pending || offline || undefined}
          className="gap-1.5 self-start text-destructive touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => void remove(item)}
        >
          <Trash2 aria-hidden className="size-4" />
          Artikel löschen
        </Button>
      )}
    </AdminFormDialog>
  )
}

// `standard`: what „Zurücksetzen“ leads to.
function CategoryField({
  id,
  list,
  value,
  standard,
  onChange,
}: {
  id: string
  list: ShoppingList
  value: IngredientCategory
  standard: IngredientCategory | undefined
  onChange: (category: IngredientCategory) => void
}) {
  const differs = standard !== undefined && value !== standard
  return (
    <AdminField id={id} label="Kategorie" error={null} errorId={`${id}-error`}>
      <Select value={value} onValueChange={(v) => onChange(v as IngredientCategory)}>
        <SelectTrigger
          id={id}
          className="w-full text-left touch:h-10"
          aria-describedby={differs ? `${id}-standard ${id}-hint` : `${id}-hint`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {categoryOrder(list).map((c) => (
            <SelectItem key={c} value={c} className="touch:min-h-10">
              {INGREDIENT_CATEGORY_LABELS[c]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {differs && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span id={`${id}-standard`}>Standard: {INGREDIENT_CATEGORY_LABELS[standard]}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-10"
            aria-label="Kategorie zurücksetzen"
            onClick={() => {
              onChange(standard)
              // The button goes with the difference.
              document.getElementById(id)?.focus()
            }}
          >
            Zurücksetzen
          </Button>
        </div>
      )}
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        Gilt in dieser Liste auch, wenn du die Zutat wieder hinzufügst.
        {list.groupId !== null && ' Gilt für alle Mitglieder der Gruppe.'}
      </p>
    </AdminField>
  )
}
