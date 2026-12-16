import {
  forwardRef,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'
import { Input, Textarea, cn } from '@postxl/ui-components'
import { Hash } from 'lucide-react'
import { useTags } from '../../catalog/CatalogProvider'
import { useAddRecipeTag } from '../../editor/tagField'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { ResponsivePanel } from '../ResponsivePanel'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { bringIntoView, scrollParent } from './SuggestInput'
import { TagOptionList } from './TagOptionList'
import { takeTagName, tagOptions, type TagOption } from './tagOptions'

type Field = HTMLInputElement | HTMLTextAreaElement
type Selection = { start: number; end: number }

// The `#` before the caret that the quick path completes: at the start or after whitespace or „(“ (so „C#“ stays
// text), followed by no whitespace, brace or further `#`.
export function hashTrigger(text: string, caret: number): { start: number; query: string } | null {
  const m = /(?:^|[\s(])#([^\s{}#]*)$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[1].length - 1, query: m[1] } : null
}

type FieldProps = Omit<
  ComponentPropsWithoutRef<'input'> & ComponentPropsWithoutRef<'textarea'>,
  'value' | 'onChange'
> & {
  variant?: 'discreet'
}

// A recipe text field (title, Zusatz, step, note, section name, size) where `{tag}` tokens count (TAG_TOKEN), with two
// ways to insert one without knowing the syntax (#569): the „Tag einfügen“ button (desktop popover, phone sheet,
// like an emoji menu) inserts at the caret, and a `#` typed in the text opens the suggestions below the field, as
// with @-mentions. A picked or newly created tag becomes `{<name>}`. A new tag also joins the recipe's tags
// (useAddRecipeTag).
export function TagTextField({
  value,
  onValueChange,
  multiline = false,
  wrapperClassName,
  className,
  disabled,
  onBlur,
  onKeyDown,
  ...fieldProps
}: FieldProps & {
  value: string
  onValueChange: (value: string) => void
  multiline?: boolean
  wrapperClassName?: string
}) {
  const { list, add } = useTags()
  const addRecipeTag = useAddRecipeTag()
  const isDesktop = useIsDesktop()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // The postxl Textarea doesn't forward a ref: find the field in the wrapper.
  const field = () => rootRef.current?.querySelector<Field>('input:not([type=hidden]), textarea') ?? null

  // The field's last selection, for the button: the click blurs the field first.
  const selection = useRef<Selection | null>(null)
  // Where the caret goes once the value with the inserted token has rendered; tied to that value, so a parent that
  // ignored the change doesn't get its caret moved on some later edit.
  const pendingCaret = useRef<{ value: string; caret: number } | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  // The `#` that Escape closed: it stays closed until no `#` is active any more or another one is.
  const [dismissed, setDismissed] = useState<number | null>(null)
  // The highlighted option, valid for the query it was picked in; otherwise the first one once text follows the `#`.
  const [nav, setNav] = useState<{ query: string; index: number } | null>(null)

  const trigger = caret === null ? null : hashTrigger(value, caret)
  if (dismissed !== null && trigger?.start !== dismissed) setDismissed(null)
  const options = trigger ? tagOptions(list, trigger.query, { tokenOnly: true }) : []
  const expanded = trigger !== null && focused && trigger.start !== dismissed && options.length > 0
  const query = trigger?.query ?? ''
  const activeIndex = Math.min(nav && nav.query === query ? nav.index : query === '' ? -1 : 0, options.length - 1)
  const optionId = (i: number) => `${listId}-${i}`

  const track = (el: Field) => {
    const { selectionStart: start, selectionEnd: end } = el
    if (start === null || end === null) return
    selection.current = { start, end }
    setCaret(start === end ? start : null)
  }

  useLayoutEffect(() => {
    const el = field()
    const pending = pendingCaret.current
    pendingCaret.current = null
    if (!pending || !el || pending.value !== value) return
    el.setSelectionRange(pending.caret, pending.caret)
    track(el)
  }, [value])

  useLayoutEffect(() => {
    // Phones: the list opens below the field, where the on-screen keyboard may cover it (as SuggestInput's
    // keepListInView). Desktop leaves the page alone.
    const root = rootRef.current
    const container = root && scrollParent(root)
    if (isDesktop || !expanded || !container || !listRef.current) return
    bringIntoView(container, listRef.current)
    bringIntoView(container, root)
  }, [isDesktop, expanded, query])

  // Replaces [start, end) with the tag's token; false: the text makes no tag.
  const insert = (name: string, start: number, end: number): boolean => {
    const taken = takeTagName(list, name, add)
    if (!taken) return false
    if (taken.created) addRecipeTag(taken.id)
    const token = `{${taken.id}}`
    const next = value.slice(0, start) + token + value.slice(end)
    pendingCaret.current = { value: next, caret: start + token.length }
    onValueChange(next)
    return true
  }

  const pickHash = (option: TagOption) => {
    if (!trigger || caret === null) return
    // The whole `#word`, also the part behind the caret: a pick inside „#veg|etarisch“ leaves no tail.
    const tail = /^[^\s{}#]*/.exec(value.slice(caret))?.[0].length ?? 0
    insert(option.kind === 'tag' ? option.id : option.name, trigger.start, caret + tail)
    setNav(null)
  }

  const onFieldKeyDown = (e: KeyboardEvent<Field>) => {
    onKeyDown?.(e as KeyboardEvent<HTMLInputElement> & KeyboardEvent<HTMLTextAreaElement>)
    if (!expanded || !trigger) return
    if (e.key === 'Escape') {
      // Only the list closes. Radix sees Escape first (capture phase); a surrounding sheet that found the expanded
      // combobox has already prevented its own close (IngredientSheet), so defaultPrevented is no reason to skip this.
      e.preventDefault()
      e.stopPropagation()
      setDismissed(trigger.start)
      return
    }
    if (e.defaultPrevented) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const from = activeIndex < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : activeIndex
      const next = (from + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setNav({ query, index: next })
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      // The Enter that ends an IME composition belongs to the composition (229: Android keyboards report keys while
      // composing that way). With nothing highlighted (a bare `#`) Enter and Tab do what they always do; Tab only
      // takes an option picked with the arrow keys, so tabbing out of „… #3“ never creates a tag.
      if (e.nativeEvent.isComposing || e.keyCode === 229 || activeIndex < 0) return
      if (e.key === 'Tab' && nav?.query !== query) return
      e.preventDefault()
      pickHash(options[activeIndex])
    }
  }

  const sync = (e: SyntheticEvent<Field>) => track(e.currentTarget)

  const shared = {
    ...fieldProps,
    disabled,
    value,
    role: expanded ? 'combobox' : undefined,
    'aria-expanded': expanded ? true : undefined,
    'aria-controls': expanded ? listId : undefined,
    'aria-autocomplete': expanded ? ('list' as const) : undefined,
    'aria-activedescendant': expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined,
    className: cn(className, !disabled && 'pr-8'),
    onChange: (e: { currentTarget: Field }) => {
      onValueChange(e.currentTarget.value)
      track(e.currentTarget)
    },
    onSelect: sync,
    onFocus: (e: SyntheticEvent<Field>) => {
      setFocused(true)
      track(e.currentTarget)
    },
    onBlur: (e: SyntheticEvent<Field>) => {
      setFocused(false)
      setNav(null)
      onBlur?.(e as never)
    },
    onKeyDown: onFieldKeyDown,
    // No pause while composing: Android keyboards compose every word, the list would hide while the query is typed.
    onCompositionEnd: sync,
  }

  return (
    <div ref={rootRef} className={cn('group/tagfield relative', wrapperClassName)}>
      {multiline ? <Textarea {...shared} /> : <Input {...shared} />}
      {!disabled && (
        <TagInsertButton
          multiline={multiline}
          selection={() => selection.current ?? { start: value.length, end: value.length }}
          onInsert={insert}
          onClosed={() => {
            const el = field()
            if (!el) return false
            el.focus()
            const { start, end } = selection.current ?? { start: value.length, end: value.length }
            el.setSelectionRange(start, end)
            return true
          }}
        />
      )}
      {expanded && (
        <TagOptionList
          ref={listRef}
          id={listId}
          label={query === '' ? 'Meistgenutzte Tags' : 'Tag-Vorschläge'}
          options={options}
          activeIndex={activeIndex}
          optionId={optionId}
          onPick={pickHash}
          onHover={(index) => setNav({ query, index })}
          className="absolute top-full left-0 z-20 mt-1 max-h-60 w-max max-w-72 min-w-full rounded-md border bg-popover text-popover-foreground shadow-md"
        />
      )}
    </div>
  )
}

// The „Tag einfügen“ button and its panel: a search field over the tag suggestions. Without text the most used tags,
// while typing the matching ones plus „hinzufügen“; Enter takes the highlighted option, else the typed text.
function TagInsertButton({
  multiline,
  selection,
  onInsert,
  onClosed,
}: {
  multiline: boolean
  selection: () => Selection
  onInsert: (name: string, start: number, end: number) => boolean
  // Gives focus back to the field; false: the field is gone.
  onClosed: () => boolean
}) {
  const { list } = useTags()
  const isDesktop = useIsDesktop()
  const listId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const inserted = useRef(false)

  const options = open ? tagOptions(list, query, { tokenOnly: true }) : []
  const activeIndex = Math.min(active, options.length - 1)
  const optionId = (i: number) => `${listId}-${i}`

  const take = (name: string) => {
    const { start, end } = selection()
    if (!onInsert(name, start, end)) return
    inserted.current = true
    setOpen(false)
  }

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      inserted.current = false
      setQuery('')
      setActive(-1)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length === 0) return
      const from = activeIndex < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : activeIndex
      const next = (from + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (e.nativeEvent.isComposing) return
      const option = activeIndex >= 0 ? options[activeIndex] : null
      if (option) take(option.kind === 'tag' ? option.id : option.name)
      else take(query)
    }
  }

  return (
    <ResponsivePanel
      open={open}
      onOpenChange={onOpenChange}
      trigger={<InsertTrigger multiline={multiline} />}
      popover={{ align: 'end', className: 'w-72 p-0', 'aria-label': 'Tag einfügen' }}
      sheet={{ title: 'Tag einfügen', description: 'Tag an der Cursor-Position in den Text einfügen', scroll: false }}
      // Desktop: straight into the search. Phone: the most used tags stay visible until the search is tapped.
      onOpenAutoFocus={(e) => {
        if (!isDesktop) return
        e.preventDefault()
        searchRef.current?.focus()
      }}
      // After an insert the caret belongs in the field, behind the token, not on this button.
      onCloseAutoFocus={(e) => {
        if (inserted.current && onClosed()) e.preventDefault()
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="p-2 phone:px-4 phone:pt-1.5">
          <Input
            ref={searchRef}
            role="combobox"
            aria-label="Tag suchen"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="enter"
            placeholder="Tag suchen"
            className="phone:h-10"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(-1)
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {options.length > 0 ? (
          <TagOptionList
            id={listId}
            label={query.trim() === '' ? 'Meistgenutzte Tags' : 'Tag-Vorschläge'}
            options={options}
            activeIndex={activeIndex}
            optionId={optionId}
            onPick={(option) => take(option.kind === 'tag' ? option.id : option.name)}
            onHover={setActive}
            className="max-h-64 min-h-0 flex-1 px-2 pt-0 pb-2 phone:max-h-none phone:px-3 phone:pb-4"
          />
        ) : (
          <p role="status" className="px-3 pb-3 text-sm text-muted-foreground phone:px-4">
            Kein passender Tag.
          </p>
        )}
      </div>
    </ResponsivePanel>
  )
}

// Radix triggers pass their props and ref through here (asChild) onto the button inside the tooltip trigger.
const InsertTrigger = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'> & { multiline: boolean }>(
  function InsertTrigger({ multiline, className, ...props }, ref) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            ref={ref}
            {...props}
            variant="ghost"
            size="icon"
            aria-label="Tag einfügen"
            className={cn(
              // In the field's end. Desktop shows it while the field is hovered or focused (else it would sit in every
              // row), touch always; the hit area grows to 40 px on touch (design.md §7) without growing the button.
              'absolute right-1 size-6 rounded-sm text-muted-foreground after:absolute after:-inset-1 touch:after:-inset-2',
              multiline ? 'top-1.5' : 'top-1/2 -translate-y-1/2',
              'opacity-0 group-focus-within/tagfield:opacity-100 group-hover/tagfield:opacity-100 data-[state=open]:opacity-100 touch:opacity-100',
              className,
            )}
          >
            <Hash className="size-3.5" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>Tag einfügen</TooltipContent>
      </Tooltip>
    )
  },
)
