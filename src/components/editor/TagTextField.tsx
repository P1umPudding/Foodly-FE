import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ComponentPropsWithoutRef,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  cn,
  inputVariants,
} from '@postxl/ui-components'
import { Tag as TagIconGlyph, Trash2 } from 'lucide-react'
import { useTags } from '../../catalog/CatalogProvider'
import { findTag, hasTagSymbol, tagIdFor } from '../../api/tags'
import { useAddRecipeTag } from '../../editor/tagField'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { registerTagInsertTarget, type TagInsertTarget } from '../../editor/tagInsertTarget'
import { getTagInsertMode, setTagInsertMode, useTagInsertMode, type TagInsertMode } from '../../editor/tagInsertMode'
import { useKeyboardOpen, useVisualViewportInset } from '../../hooks/useVisualViewportInset'
import { reducedMotion } from '../../lib/reducedMotion'
import { TAG_TOKEN, tagTokenRanges, tokenTag } from '../../lib/tagTokens'
import { FOCUS_RING } from '../focusRing'
import { Segment } from '../list/Segment'
import { ResponsivePanel } from '../ResponsivePanel'
import { TagIcon } from '../TagText'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { bringIntoView, scrollParent } from './SuggestInput'
import { TagOptionList } from './TagOptionList'
import { takeTagName, tagOptions, type TagOption } from './tagOptions'
import { useTagSearch } from './useTagSearch'
import { VariantIconPicker } from './VariantIconPicker'
import {
  CHIP,
  getOffsets,
  isCanonical,
  offsetAt,
  readValue,
  renderValue,
  setOffsets,
  type Offsets,
} from './tagFieldDom'

// The `#` before the caret that the quick path completes: at the start or after whitespace or „(“ (so „C#“ stays
// text), followed by no whitespace, brace or further `#`.
export function hashTrigger(text: string, caret: number): { start: number; query: string } | null {
  const m = /(?:^|[\s(])#([^\s{}#]*)$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[1].length - 1, query: m[1] } : null
}

type FieldProps = Omit<ComponentPropsWithoutRef<'div'>, 'onChange' | 'children' | 'placeholder' | 'defaultValue'> & {
  variant?: 'discreet'
  placeholder?: string
  // Minimum height in lines (multiline); the field grows with its text.
  rows?: 1 | 2 | 3
  disabled?: boolean
}

// postxl's Textarea look (its variants aren't exported); `field-sizing` is moot, the field grows by itself.
const MULTILINE =
  'border-input aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 block w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] whitespace-pre-wrap break-words'
const MIN_ROWS = {
  1: 'min-h-[calc(1lh+1rem+2px)]',
  2: 'min-h-[calc(2lh+1rem+2px)]',
  3: 'min-h-[calc(3lh+1rem+2px)]',
} as const
// An input scrolls sideways instead of wrapping; `block` because postxl's `flex` would make every chip a flex item.
const SINGLE_LINE = 'block content-center overflow-x-auto overflow-y-hidden whitespace-pre [scrollbar-width:none]'
const PLACEHOLDER =
  'empty:before:pointer-events-none empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]'
const DISABLED = 'aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50'
// `expandOnFocus` (#638): in use, at least 4 lines and at most half of what the keyboard leaves visible (it overlays
// the page, so `dvh` alone would still count the part under it), scrolling inside; at rest at most 3 lines, the rest
// faded out.
// Scrolled into view it stays clear of the keyboard and the bar over it (#642): `scrollIntoView` only knows the page,
// not the keyboard overlaying it, hence the inset in the margin.
const EXPANDED =
  'min-h-[calc(4lh+1rem+2px)] max-h-[calc((100dvh-var(--vv-inset,0px))/2)] overflow-y-auto touch:scroll-mb-[calc(var(--vv-inset,0px)+3.5rem)]'
// The margin alone, for the fields that don't grow (#760).
const CLEAR_OF_KEYBOARD = 'touch:scroll-mb-[calc(var(--vv-inset,0px)+3.5rem)]'
const AT_REST = 'max-h-[calc(3lh+1rem+2px)] overflow-hidden'
const FADED = '[mask-image:linear-gradient(to_bottom,black_calc(100%-1lh),transparent)]'
const RESIZE = 'transition-[color,box-shadow,min-height,max-height] duration-200 ease-out'

type Snapshot = { value: string; caret: number }
type History = { stack: Snapshot[]; index: number; kind: string; at: number }
const HISTORY_LIMIT = 100
const newHistory = (value: string): History => ({ stack: [{ value, caret: value.length }], index: 0, kind: '', at: 0 })

// A recipe text field (title, Zusatz, step, note, section name, size) where `{tag}` tokens count (TAG_TOKEN). Each
// token shows as a chip (#570) with a menu „als Wort“/„als Symbol“/„Entfernen“; the value stays the string with
// braces. Two ways to insert a tag without knowing the syntax (#569): the „Tag einfügen“ button (desktop popover, phone
// sheet) inserts at the caret, and a `#` typed in the text opens the suggestions below the field, as with
// @-mentions. A picked or newly created tag becomes `{<name>}`; a new tag also joins the recipe's tags
// (useAddRecipeTag).
//
// The field is a contenteditable `div` (no editor library: text, line breaks and one atom are all it needs). The
// browser types into it itself (IME, autocorrect, dictation); every `input` is read back into the string
// (tagFieldDom.ts). Everything else (Enter, paste, cut, chip removal, inserts, undo) edits the string and lets the DOM
// follow. Rendering alone never reports a change, so showing a recipe never autosaves it.
export function TagTextField({
  value,
  onValueChange,
  multiline = false,
  wrapperClassName,
  className,
  disabled,
  onBlur,
  onKeyDown,
  placeholder,
  rows = 2,
  variant,
  expandOnFocus = false,
  onActiveChange,
  ...fieldProps
}: FieldProps & {
  value: string
  onValueChange: (value: string) => void
  multiline?: boolean
  wrapperClassName?: string
  // Multiline only: grows while in use (#638), see EXPANDED / AT_REST.
  expandOnFocus?: boolean
  // In use: the focus is in the field or in what belongs to it (its „Tag einfügen“ panel, a chip's menu).
  onActiveChange?: (active: boolean) => void
}) {
  const { list, add } = useTags()
  const addRecipeTag = useAddRecipeTag()
  const isDesktop = useIsDesktop()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)

  // The field's last selection, for the button: the click blurs the field first.
  const selection = useRef<Offsets | null>(null)
  // Where the caret goes once the value with an edit has rendered; tied to that value, so a parent that ignored the
  // change doesn't get its caret moved on some later edit. `focus`: take the focus back too (chip menu).
  const pendingCaret = useRef<{ value: string; caret: number; focus: boolean } | null>(null)
  // The last value this field reported; any other value came from outside and starts a new undo history.
  const reported = useRef(value)
  const history = useRef<History>(newHistory(value))
  const composing = useRef(false)
  const composition = useRef(0)
  const skipCompositionEnd = useRef(false)
  const [chips, setChips] = useState<HTMLElement[]>([])
  const [caret, setCaret] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  const expands = expandOnFocus && multiline
  const [active, setActive] = useState(false)
  // More text than the 3 lines at rest show.
  const [clipped, setClipped] = useState(false)
  const leaving = useRef<number | undefined>(undefined)
  const activeChange = useRef(onActiveChange)
  activeChange.current = onActiveChange
  // React focus events bubble through portals, so the panel and chip menus count as inside. Leaving is decided a tick
  // later: moving from the field to its panel is a blur followed by a focus, which must not shrink the field between.
  const markActive = (next: boolean) => {
    window.clearTimeout(leaving.current)
    const apply = () => {
      setActive(next)
      activeChange.current?.(next)
    }
    if (next) apply()
    else leaving.current = window.setTimeout(apply)
  }
  useEffect(() => {
    return () => window.clearTimeout(leaving.current)
  }, [])
  // Measured whenever the field's size settles: right after the blur it is still shrinking (and on phones still full
  // width), and a turned phone wraps the text anew.
  useLayoutEffect(() => {
    const el = fieldRef.current
    if (!expands || active || !el) return
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [expands, active, value])
  const refocus = () => {
    const el = fieldRef.current
    if (!el) return false
    // Read before focusing: the focus event tracks the browser's own caret (where it left the field) over it (#687).
    const { start, end } = selection.current ?? { start: value.length, end: value.length }
    el.focus()
    setOffsets(el, start, end)
    return true
  }
  // Touch: no button in the field; the keyboard bar's „Tag einfügen“ works on the focused field (#642). Not inside a
  // dialog (the ingredient sheet): its modal layer keeps the bar out of reach, so the field keeps its own button.
  const coarse = useCoarsePointer()
  const [inDialog, setInDialog] = useState(false)
  useLayoutEffect(() => {
    setInDialog(rootRef.current?.closest('[role="dialog"]') != null)
  }, [])
  const touch = coarse && !inDialog
  // On touch every field in use keeps clear of the keyboard and the „Tag“ button floating over it (#760), not only the
  // growing ones: a single-line field's caret sits at its right end, right under the button. Only while the keyboard
  // is open, like the button: with a hardware keyboard nothing floats and the page must not jump.
  const keyboard = useKeyboardOpen()
  const clears = touch && focused && !disabled && keyboard
  // Growing, and the keyboard opening, must not push the field out of sight. After the resize transition.
  useEffect(() => {
    if (expands ? !active : !clears) return
    const show = () => fieldRef.current?.scrollIntoView?.({ block: 'nearest' })
    const timer = window.setTimeout(show, reducedMotion() ? 0 : 200)
    const vv = window.visualViewport
    vv?.addEventListener('resize', show)
    return () => {
      window.clearTimeout(timer)
      vv?.removeEventListener('resize', show)
    }
  }, [expands, active, clears, value])
  // The keyboard's height, for the upper limit (the keyboard overlays the page, see useVisualViewportInset); followed
  // only by the field in use.
  const insetRef = useVisualViewportInset<HTMLDivElement>()
  const setRoot = useCallback(
    (el: HTMLDivElement | null) => {
      rootRef.current = el
      insetRef((expands ? active : clears) ? el : null)
    },
    [expands, active, clears, insetRef],
  )
  // The `#` that Escape closed: it stays closed until no `#` is active any more or another one is.
  const [dismissed, setDismissed] = useState<number | null>(null)
  // „mit Symbol …“ picked in the `#` list (#772): the name and the `#word` the token will replace.
  const [symbolFor, setSymbolFor] = useState<{ name: string; start: number; end: number } | null>(null)
  // The highlighted option, valid for the query it was picked in; otherwise the first one once text follows the `#`.
  const [nav, setNav] = useState<{ query: string; index: number } | null>(null)

  const trigger = caret === null ? null : hashTrigger(value, caret)
  if (dismissed !== null && trigger?.start !== dismissed) setDismissed(null)
  const found = useTagSearch(trigger?.query ?? '', focused)
  const options = trigger ? tagOptions(list, trigger.query, { tokenOnly: true, found }) : []
  const expanded = trigger !== null && focused && trigger.start !== dismissed && options.length > 0
  const query = trigger?.query ?? ''
  const activeIndex = Math.min(nav && nav.query === query ? nav.index : query === '' ? -1 : 0, options.length - 1)
  const optionId = (i: number) => `${listId}-${i}`

  const remember = (offsets: Offsets) => {
    selection.current = offsets
    setCaret(offsets.start === offsets.end ? offsets.start : null)
  }
  const track = () => {
    const el = fieldRef.current
    const offsets = el && getOffsets(el)
    if (offsets) remember(offsets)
  }

  const collectChips = () => {
    const found = [...(fieldRef.current?.querySelectorAll<HTMLElement>(`[${CHIP}]`) ?? [])]
    setChips((prev) => (prev.length === found.length && prev.every((c, i) => c === found[i]) ? prev : found))
  }

  const draw = (el: HTMLElement, next: string) => {
    renderValue(el, next, 'inline')
    collectChips()
  }

  // After every render, not only when `value` changes: a parent that didn't take a change leaves the DOM showing text
  // the value doesn't have.
  useLayoutEffect(() => {
    const el = fieldRef.current
    if (!el) return
    if (value !== reported.current) {
      reported.current = value
      history.current = newHistory(value)
    }
    const pending = pendingCaret.current?.value === value ? pendingCaret.current : null
    if (pending) pendingCaret.current = null
    // Never under an IME's feet: compositionend catches up.
    if (composing.current) return
    const hasFocus = el.ownerDocument.activeElement === el
    let at = pending?.caret ?? null
    if (readValue(el) !== value || !isCanonical(el, value)) {
      if (at === null && hasFocus) at = getOffsets(el)?.end ?? null
      draw(el, value)
    }
    if (at === null) return
    if (pending?.focus && !hasFocus) el.focus()
    if (el.ownerDocument.activeElement === el) {
      setOffsets(el, at)
      track()
    } else remember({ start: at, end: at })
  })

  useLayoutEffect(() => {
    // Phones: the list opens below the field, where the on-screen keyboard may cover it (as SuggestInput's
    // keepListInView). Desktop leaves the page alone.
    const root = rootRef.current
    const container = root && scrollParent(root)
    if (isDesktop || !expanded || !container || !listRef.current) return
    bringIntoView(container, listRef.current)
    bringIntoView(container, root)
  }, [isDesktop, expanded, query])

  const record = (next: string, at: number, kind: string) => {
    const h = history.current
    const now = Date.now()
    const merge = kind !== 'edit' && kind === h.kind && h.index > 0 && (kind.startsWith('compose') || now - h.at < 1000)
    h.stack = h.stack.slice(0, h.index + 1)
    if (merge) h.stack[h.index] = { value: next, caret: at }
    else {
      h.stack.push({ value: next, caret: at })
      if (h.stack.length > HISTORY_LIMIT + 1) h.stack.shift()
      h.index = h.stack.length - 1
    }
    h.kind = kind
    h.at = now
  }

  const report = (next: string) => {
    reported.current = next
    onValueChange(next)
  }

  // A disabled fieldset (the editor while creating) disables inputs, not a contenteditable: the field refuses itself.
  const locked = () => !!disabled || !!fieldRef.current?.closest('fieldset[disabled]')

  // An edit of ours ends a running IME composition: the DOM is drawn anew, and the compositionend that may still come
  // must not read the old composed text back over it (a `#` pick tapped while Gboard composes the query).
  const endComposition = () => {
    if (!composing.current) return
    composing.current = false
    skipCompositionEnd.current = true
  }

  // Replaces the value through the string; the DOM follows on the next render, the caret lands at `at`.
  const edit = (next: string, at: number, { focus = false } = {}) => {
    if (locked()) return
    endComposition()
    if (next === value) {
      const el = fieldRef.current
      if (!el) return
      if (focus) el.focus()
      setOffsets(el, at)
      track()
      return
    }
    pendingCaret.current = { value: next, caret: at, focus }
    record(next, at, 'edit')
    report(next)
  }

  const travel = (step: -1 | 1) => {
    const h = history.current
    const target = h.stack[h.index + step]
    if (!target || locked()) return
    endComposition()
    h.index += step
    h.kind = ''
    pendingCaret.current = { value: target.value, caret: target.caret, focus: false }
    report(target.value)
  }

  const currentSelection = (): Offsets => {
    const el = fieldRef.current
    return (el && getOffsets(el)) ?? selection.current ?? { start: value.length, end: value.length }
  }

  const replaceSelection = (text: string) => {
    const { start, end } = currentSelection()
    edit(value.slice(0, start) + text + value.slice(end), start + text.length)
  }

  // Replaces [start, end) with the tag's token, as the insert mode says (#759); false: the text makes no tag.
  const insert = (name: string, start: number, end: number): boolean => {
    const taken = takeTagName(list, name, add, found)
    if (!taken) return false
    if (taken.created) addRecipeTag(taken.id)
    const asWord = getTagInsertMode() === 'word' && hasTagSymbol(taken.tag)
    const token = `{${asWord ? '!' : ''}${taken.id}}`
    edit(value.slice(0, start) + token + value.slice(end), start + token.length)
    return true
  }

  const pickHash = (option: TagOption) => {
    if (!trigger || caret === null) return
    // The whole `#word`, also the part behind the caret: a pick inside „#veg|etarisch“ leaves no tail.
    const tail = /^[^\s{}#]*/.exec(value.slice(caret))?.[0].length ?? 0
    if (option.kind === 'symbol') setSymbolFor({ name: option.name, start: trigger.start, end: caret + tail })
    else insert(option.kind === 'tag' ? option.id : option.name, trigger.start, caret + tail)
    setNav(null)
  }

  // A chip's place in the value.
  const chipRange = (chip: HTMLElement) => {
    const el = fieldRef.current
    const parent = chip.parentNode
    if (!el || !parent || !el.contains(chip)) return null
    const start = offsetAt(el, parent, [...parent.childNodes].indexOf(chip))
    return { start, end: start + (chip.getAttribute(CHIP) ?? '').length }
  }

  const chipActions: ChipActions = {
    setToken: (chip, token) => {
      const range = chipRange(chip)
      if (range)
        edit(value.slice(0, range.start) + token + value.slice(range.end), range.start + token.length, { focus: true })
    },
    remove: (chip) => {
      const range = chipRange(chip)
      if (range) edit(value.slice(0, range.start) + value.slice(range.end), range.start, { focus: true })
    },
    leave: (chip, side) => {
      const range = chipRange(chip)
      const el = fieldRef.current
      if (!range || !el) return
      el.focus()
      setOffsets(el, side === 'before' ? range.start : range.end)
      track()
    },
  }

  // Native: React's onBeforeInput is the old `textInput` event and has no inputType.
  const beforeInput = useRef<(e: InputEvent) => void>(() => {})
  beforeInput.current = (e: InputEvent) => {
    const type = e.inputType
    if (locked()) e.preventDefault()
    else if (type === 'historyUndo' || type === 'historyRedo') {
      e.preventDefault()
      travel(type === 'historyUndo' ? -1 : 1)
    } else if (type.startsWith('format') || type === 'insertFromDrop' || type === 'deleteByDrag') {
      // Only text: no bold, no HTML dragged in.
      e.preventDefault()
    } else if (type === 'insertParagraph' || type === 'insertLineBreak') {
      e.preventDefault()
      if (multiline && !composing.current) replaceSelection('\n')
    } else if ((type === 'deleteContentBackward' || type === 'deleteContentForward') && e.cancelable) {
      // A chip goes in one step. (Keyboards that send this uncancellable delete natively; `input` reads the result.)
      const el = fieldRef.current
      const sel = el && getOffsets(el)
      if (!sel || sel.start !== sel.end) return
      const back = type === 'deleteContentBackward'
      const token = tagTokenRanges(value).find((r) => (back ? r.end : r.start) === sel.start)
      if (!token) return
      e.preventDefault()
      edit(value.slice(0, token.start) + value.slice(token.end), token.start)
    }
  }
  useEffect(() => {
    const el = fieldRef.current
    if (!el) return
    const listener = (e: Event) => beforeInput.current(e as InputEvent)
    el.addEventListener('beforeinput', listener)
    return () => el.removeEventListener('beforeinput', listener)
  }, [])

  const onSelectionChange = useRef(track)
  onSelectionChange.current = track
  useEffect(() => {
    const doc = fieldRef.current?.ownerDocument
    if (!doc) return
    const listener = () => {
      if (doc.activeElement === fieldRef.current) onSelectionChange.current()
    }
    doc.addEventListener('selectionchange', listener)
    return () => doc.removeEventListener('selectionchange', listener)
  }, [])

  // `<label for>` doesn't reach a div: a click on the label named by aria-labelledby focuses the field.
  const labelledBy = fieldProps['aria-labelledby']
  useEffect(() => {
    const label = labelledBy ? document.getElementById(labelledBy) : null
    const el = fieldRef.current
    if (!label || !el || disabled) return
    const onClick = () => {
      el.focus()
      setOffsets(el, readValue(el).length)
    }
    label.addEventListener('click', onClick)
    return () => label.removeEventListener('click', onClick)
  }, [labelledBy, disabled])

  // Reads what the browser typed. Typing within one second (or one IME composition, a word on a phone) is one undo step.
  const absorb = (kind: string) => {
    const el = fieldRef.current
    if (!el) return
    const next = readValue(el)
    const at = getOffsets(el)?.end ?? next.length
    if (next !== value) {
      record(next, at, kind)
      report(next)
    }
    collectChips()
    if (!composing.current && !isCanonical(el, next)) {
      // A typed `{…}` becomes a chip, browser leftovers (`<div>`, `<br>`) go; the caret keeps its place in the string.
      draw(el, next)
      setOffsets(el, at)
    }
    track()
  }

  const onInput = (e: FormEvent<HTMLDivElement>) => {
    const native = e.nativeEvent as InputEvent
    const type = native.inputType ?? ''
    const kind =
      type === 'insertCompositionText'
        ? `compose${composition.current}`
        : type === 'insertText'
          ? /\s/.test(native.data ?? '')
            ? 'edit'
            : 'type'
          : type.startsWith('delete') && !type.includes('By')
            ? 'delete'
            : 'edit'
    absorb(kind)
  }

  const onFieldKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e)
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey
    const key = e.key.toLowerCase()
    if (mod && (key === 'z' || (key === 'y' && !e.shiftKey))) {
      e.preventDefault()
      travel(key === 'y' || e.shiftKey ? 1 : -1)
      return
    }
    if (expanded && trigger) {
      if (e.key === 'Escape') {
        // Only the list closes. Radix sees Escape first (capture phase); a surrounding sheet that found the expanded
        // combobox has already prevented its own close (IngredientSheet), so defaultPrevented is no reason to skip.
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
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        // The Enter that ends an IME composition belongs to the composition (229: Android keyboards report keys
        // while composing that way). With nothing highlighted (a bare `#`) Enter and Tab do what they always do; Tab
        // only takes an option picked with the arrow keys, so tabbing out of „… #3“ never creates a tag.
        const taken =
          !e.nativeEvent.isComposing &&
          e.keyCode !== 229 &&
          activeIndex >= 0 &&
          (e.key === 'Enter' || nav?.query === query)
        if (taken) {
          e.preventDefault()
          pickHash(options[activeIndex])
          return
        }
      }
    }
    // A single line has no Enter (beforeinput covers the browser; this covers anything that only sends keys).
    if (e.key === 'Enter' && !multiline && !e.nativeEvent.isComposing) e.preventDefault()
  }

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    // Only text, never HTML. A token in another spelling of a known tag takes the catalog's, as `#VEG` does.
    e.preventDefault()
    if (locked()) return
    let text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    if (!multiline) text = text.replace(/\n/g, ' ')
    text = text.replace(TAG_TOKEN, (full, bang: string, id: string) => {
      const tag = findTag(list, id)
      return tag ? `{${bang}${tag.id}}` : full
    })
    replaceSelection(text)
  }

  // The clipboard gets the tokens, not the chips' names, so cut and paste keeps the tags.
  const onCopy = (e: ClipboardEvent<HTMLDivElement>, cut: boolean) => {
    const el = fieldRef.current
    const sel = el && getOffsets(el)
    if (!sel || sel.start === sel.end) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', value.slice(sel.start, sel.end))
    if (cut && !locked()) edit(value.slice(0, sel.start) + value.slice(sel.end), sel.start)
  }
  const barTarget = useRef<TagInsertTarget | null>(null)
  barTarget.current = {
    insert: (name) => {
      const { start, end } = selection.current ?? { start: value.length, end: value.length }
      return insert(name, start, end)
    },
    refocus,
  }
  useEffect(() => {
    if (!touch || !focused || disabled) return
    return registerTagInsertTarget({
      insert: (name) => barTarget.current?.insert(name) ?? false,
      refocus: () => barTarget.current?.refocus() ?? false,
    })
  }, [touch, focused, disabled])

  return (
    <div
      ref={setRoot}
      className={cn('group/tagfield relative', wrapperClassName)}
      onFocus={expands ? () => markActive(true) : undefined}
      onBlur={expands ? () => markActive(false) : undefined}
    >
      <div
        ref={fieldRef}
        {...fieldProps}
        contentEditable={disabled ? 'false' : 'true'}
        suppressContentEditableWarning
        role={expanded ? 'combobox' : 'textbox'}
        aria-multiline={multiline || undefined}
        aria-placeholder={placeholder}
        aria-disabled={disabled || undefined}
        aria-expanded={expanded ? true : undefined}
        aria-controls={expanded ? listId : undefined}
        aria-autocomplete={expanded ? 'list' : undefined}
        aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        data-placeholder={placeholder}
        tabIndex={disabled ? -1 : 0}
        className={cn(
          multiline ? cn(MULTILINE, MIN_ROWS[rows]) : cn(inputVariants({ variant }), SINGLE_LINE),
          'cursor-text',
          PLACEHOLDER,
          DISABLED,
          expands && (active ? EXPANDED : cn(AT_REST, clipped && FADED)),
          expands && !reducedMotion() && RESIZE,
          !expands && clears && CLEAR_OF_KEYBOARD,
          className,
          !disabled && !touch && 'pr-8',
        )}
        onInput={onInput}
        onKeyDown={onFieldKeyDown}
        onKeyUp={track}
        onMouseUp={track}
        onPaste={onPaste}
        onCopy={(e) => onCopy(e, false)}
        onCut={(e) => onCopy(e, true)}
        onFocus={() => {
          setFocused(true)
          track()
        }}
        onBlur={(e) => {
          // An IME that lost the field without a compositionend must not keep the value from being drawn.
          composing.current = false
          setFocused(false)
          setNav(null)
          onBlur?.(e)
        }}
        onCompositionStart={() => {
          composing.current = true
          skipCompositionEnd.current = false
          composition.current++
        }}
        // No pause while composing: Android keyboards compose every word, the list would hide while the query is typed.
        onCompositionEnd={() => {
          composing.current = false
          if (skipCompositionEnd.current) skipCompositionEnd.current = false
          else absorb(`compose${composition.current}`)
        }}
      />
      {chips.map((chip) =>
        createPortal(<FieldChip chip={chip} actions={chipActions} disabled={!!disabled} />, chip, chipKey(chip)),
      )}
      {!disabled && !touch && (
        <TagInsertButton
          multiline={multiline}
          selection={() => selection.current ?? { start: value.length, end: value.length }}
          onInsert={insert}
          onClosed={refocus}
        />
      )}
      {!disabled && (
        <VariantIconPicker
          name={symbolFor?.name ?? null}
          onPick={(name, ref) => {
            if (symbolFor) insert(tagIdFor(name, ref), symbolFor.start, symbolFor.end)
          }}
          onClose={() => setSymbolFor(null)}
          // Back to the caret: behind the new token, or in the `#word` when nothing was picked.
          onCloseAutoFocus={(e) => {
            if (refocus()) e.preventDefault()
          }}
        />
      )}
      {expanded && (
        // The keyboard stays in the field (combobox): mousedown on the switch or the list would blur it and close all.
        <div
          ref={listRef}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute top-full left-0 z-20 mt-1 w-max max-w-72 min-w-full rounded-md border bg-popover text-popover-foreground shadow-md"
        >
          <TagInsertModeSwitch className="px-2 pt-2" />
          <TagOptionList
            id={listId}
            label={query === '' ? 'Meistgenutzte Tags' : 'Tag-Vorschläge'}
            options={options}
            activeIndex={activeIndex}
            optionId={optionId}
            onPick={pickHash}
            onHover={(index) => setNav({ query, index })}
            className="max-h-60"
          />
        </div>
      )}
    </div>
  )
}

const chipKeys = new WeakMap<HTMLElement, string>()
let chipCount = 0
function chipKey(chip: HTMLElement): string {
  let key = chipKeys.get(chip)
  if (!key) chipKeys.set(chip, (key = `chip-${++chipCount}`))
  return key
}

type ChipActions = {
  setToken: (chip: HTMLElement, token: string) => void
  remove: (chip: HTMLElement) => void
  leave: (chip: HTMLElement, side: 'before' | 'after') => void
}

// The chip's face, rendered into the span renderValue made: the menu trigger itself, so the menu needs no anchor.
// `{X}` of a tag with an icon shows only the icon („als Symbol“, as TagText, #758), its name in the label and, on the
// desktop, in a tooltip; while the icon loads or when it is broken, the name. `{!X}` and tags without an icon show the
// name („als Wort“); a tag the catalog doesn't know is outlined dashed.
function FieldChip({ chip, actions, disabled }: { chip: HTMLElement; actions: ChipActions; disabled: boolean }) {
  const { byId } = useTags()
  const token = chip.getAttribute(CHIP) ?? ''
  const [, bang, id] = /^\{(!?)([^{}]+)\}$/.exec(token) ?? ['', '', token]
  // A tag in the catalog or a variant whose id carries a symbol ref, shown by its name (#765/#766); an unknown id as is.
  const known = tokenTag(id, byId)
  const tag = known?.tag
  const name = known?.name ?? id
  const hasIcon = !!tag && hasTagSymbol(tag)
  const asSymbol = hasIcon && bang !== '!'
  const label = `Tag ${name}, ${!tag ? 'unbekannt' : asSymbol ? 'als Symbol' : 'als Wort'}`

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      actions.remove(chip)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      actions.leave(chip, e.key === 'ArrowLeft' ? 'before' : 'after')
    }
  }

  return (
    <DropdownMenu modal={false}>
      {/* Kept closed for other chips (their name is visible) rather than left out, so the trigger keeps its place in
          the tree. */}
      <Tooltip open={asSymbol ? undefined : false}>
        {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs (see RecipeDetail). */}
        <DropdownMenuTrigger asChild disabled={disabled}>
          <TooltipTrigger asChild>
            <span
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-label={label}
              onKeyDown={onKeyDown}
              className={cn(
                'cursor-pointer rounded-sm px-1 py-px whitespace-nowrap select-none focus-visible:ring-ring/50',
                FOCUS_RING,
                tag ? 'bg-muted' : 'border border-dashed border-border-strong',
              )}
            >
              {asSymbol ? <TagIcon tag={tag} alt="" size="sm" fallback={name} /> : name}
            </span>
          </TooltipTrigger>
        </DropdownMenuTrigger>
        {asSymbol && <TooltipContent>{name}</TooltipContent>}
      </Tooltip>
      <DropdownMenuContent align="start">
        {tag && (
          <>
            <DropdownMenuRadioGroup
              value={asSymbol ? 'symbol' : 'word'}
              onValueChange={(v) => {
                // Radix reports the active item too; „als Wort“ of a tag without an icon must not become `{!X}`.
                if ((v === 'symbol') !== asSymbol) actions.setToken(chip, v === 'word' ? `{!${id}}` : `{${id}}`)
              }}
            >
              <DropdownMenuRadioItem value="word">als Wort</DropdownMenuRadioItem>
              {hasIcon && <DropdownMenuRadioItem value="symbol">als Symbol</DropdownMenuRadioItem>}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem className="gap-2" onSelect={() => actions.remove(chip)}>
          <Trash2 className="size-4" />
          Entfernen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
  selection: () => Offsets
  onInsert: (name: string, start: number, end: number) => boolean
  // Gives focus back to the field; false: the field is gone.
  onClosed: () => boolean
}) {
  const isDesktop = useIsDesktop()
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const inserted = useRef(false)

  return (
    <ResponsivePanel
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) inserted.current = false
      }}
      trigger={<InsertTrigger multiline={multiline} />}
      popover={{ align: 'end', className: 'w-72 p-0', 'aria-label': 'Tag einfügen' }}
      sheet={TAG_INSERT_SHEET}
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
      <TagInsertPanel
        searchRef={searchRef}
        onTake={(name) => {
          const { start, end } = selection()
          if (!onInsert(name, start, end)) return
          inserted.current = true
          setOpen(false)
        }}
      />
    </ResponsivePanel>
  )
}

export const TAG_INSERT_SHEET = {
  title: 'Tag einfügen',
  description: 'Tag an der Cursor-Position in den Text einfügen',
  scroll: false,
} as const

// The search and the suggestions of „Tag einfügen“: behind the field's button (desktop) and behind the keyboard bar
// (touch, #642). Mounted while the panel is open, so every opening starts with an empty search.
export function TagInsertPanel({
  searchRef,
  onTake,
}: {
  searchRef?: RefObject<HTMLInputElement>
  onTake: (name: string) => void
}) {
  const { list, add } = useTags()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const ownSearch = useRef<HTMLInputElement>(null)
  const search = searchRef ?? ownSearch
  // „mit Symbol …“ (#772): the symbol picker opens over this panel; a pick inserts and closes both.
  const [symbolFor, setSymbolFor] = useState<string | null>(null)

  const found = useTagSearch(query)
  const options = tagOptions(list, query, { tokenOnly: true, found })
  const activeIndex = Math.min(active, options.length - 1)
  const optionId = (i: number) => `${listId}-${i}`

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
      if (option) take(option)
      else {
        // A server hit for the typed name: its spelling, and it joins the catalog before the field takes it.
        const hit = !findTag(list, query) && findTag(found, query)
        onTake(hit ? add(hit).id : query)
      }
    }
  }

  const take = (option: TagOption) => {
    if (option.kind === 'create') return onTake(option.name)
    if (option.kind === 'symbol') return setSymbolFor(option.name)
    onTake(option.tag ? add(option.tag).id : option.id)
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <VariantIconPicker
        name={symbolFor}
        onPick={(name, ref) => onTake(tagIdFor(name, ref))}
        onClose={() => setSymbolFor(null)}
        // Not picked: back to the search. Picked, this panel closes too and its own close moves the focus.
        onCloseAutoFocus={(e) => {
          if (!search.current) return
          e.preventDefault()
          search.current.focus()
        }}
        anchorClassName="absolute top-0 left-0"
      />
      <div className="p-2 phone:px-4 phone:pt-1.5">
        <Input
          ref={search}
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
        <TagInsertModeSwitch className="pt-2" />
      </div>
      {options.length > 0 ? (
        <TagOptionList
          id={listId}
          label={query.trim() === '' ? 'Meistgenutzte Tags' : 'Tag-Vorschläge'}
          options={options}
          activeIndex={activeIndex}
          optionId={optionId}
          onPick={take}
          onHover={setActive}
          className="max-h-64 min-h-0 flex-1 px-2 pt-0 pb-2 phone:max-h-none phone:px-3 phone:pb-4"
        />
      ) : (
        <p role="status" className="px-3 pb-3 text-sm text-muted-foreground phone:px-4">
          Kein passender Tag.
        </p>
      )}
    </div>
  )
}

const INSERT_MODES: { value: TagInsertMode; label: string }[] = [
  { value: 'symbol', label: 'Symbol' },
  { value: 'word', label: 'Wort' },
]

// „Symbol | Wort“ over the suggestions (#759). A pointer never takes the focus from the search or the field (that would
// open the phone's keyboard or close the `#` list); in the panel Tab reaches it from the search.
function TagInsertModeSwitch({ className }: { className?: string }) {
  const mode = useTagInsertMode()
  return (
    <div onMouseDown={(e) => e.preventDefault()} className={cn('flex', className)}>
      <Segment
        aria-label="Einfügen als"
        value={mode}
        onChange={setTagInsertMode}
        options={INSERT_MODES}
        withLabels
        itemClassName="h-7 px-2.5 touch:h-9"
      />
    </div>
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
            variant="secondary"
            size="icon"
            aria-label="Tag einfügen"
            className={cn(
              // In the field's end, a filled button so it reads as one (#642); shown while the field is hovered or
              // focused, else it would sit in every row. Mouse only: touch uses the keyboard bar instead.
              'absolute right-1 size-6 rounded-md bg-muted text-muted-foreground shadow-none after:absolute after:-inset-1',
              multiline ? 'top-1.5' : 'top-1/2 -translate-y-1/2',
              'opacity-0 group-focus-within/tagfield:opacity-100 group-hover/tagfield:opacity-100 data-[state=open]:opacity-100',
              className,
            )}
          >
            <TagIconGlyph className="size-3.5" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>Tag einfügen</TooltipContent>
      </Tooltip>
    )
  },
)
