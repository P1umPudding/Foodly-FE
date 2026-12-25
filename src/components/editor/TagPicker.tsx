import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button, Input } from '@postxl/ui-components'
import { Smile, X } from 'lucide-react'
import { useTags } from '../../catalog/CatalogProvider'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TagIcon } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { CatalogLoadError } from '../CatalogLoadError'
import {
  TAG_MAX_LENGTH,
  canonicalTagName,
  findTag,
  newTagId,
  normalizeTagName,
  parseTagId,
  sameTag,
  tagIconRef,
  tagIdFor,
  tagLength,
  tagName,
} from '../../api/tags'
import { tagOptions, type TagOption } from './tagOptions'
import { useListInPageView } from './useListInPageView'
import { useTagSearch } from './useTagSearch'
import { TagOptionList } from './TagOptionList'
import { VariantIconPicker } from './VariantIconPicker'
import { similarTag } from '../../lib/similarTag'
import type { Tag, TagId } from '../../api/protocol'

// One field with the chosen tags as chips and an input "Tag hinzufügen" (mockup `.tags-input`); the suggestions open
// right below it (a combobox, no popover with a search field of its own): on focus the most used tags, while typing
// the matching ones, local at once and the server's hits over all tags (#700) mixed in after them. Tags are free (#568):
// the backend creates an unknown tag when the recipe is saved, so Enter or a comma takes the typed text, an existing
// tag (case-insensitively, local or a server hit) or a new one in its canonical spelling (#714), which joins the catalog
// at once.
// Enter takes the highlighted option instead once one was picked with the arrow keys or the mouse.
// The list is rendered inline (no portal) and the keyboard stays on the input, which drives it via aria-activedescendant.
export function TagPicker({
  inputId,
  value,
  onChange,
  onReplace,
}: {
  inputId: string
  value: TagId[]
  onChange: (tags: TagId[]) => void
  // „Symbol ändern …“ (#773): `to` takes the place of `from`, in the recipe's texts too.
  onReplace: (from: TagId, to: TagId) => void
}) {
  const { byId, list, status, retry, add: addToCatalog, forget } = useTags()
  const listId = useId()
  const hintId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  // -1: nothing highlighted, so Enter takes the typed text.
  const [active, setActive] = useState(-1)
  // The tag just created: an existing one close to it („Meinst du …?“), and „Symbol wählen“ if it has none (#964).
  const [hint, setHint] = useState<{ created: TagId; similar: TagId | null } | null>(null)
  // Focus handed back after removing a chip shouldn't pop the suggestions open.
  const skipOpen = useRef(false)
  // The symbol picker is open: for a new tag „mit Symbol …“ (#772), or for the chip whose symbol changes (#773).
  const [symbolFor, setSymbolFor] = useState<{ name: string; chip?: TagId } | null>(null)
  // The chip the focus returns to after the picker; null: the field.
  const backTo = useRef<TagId | null>(null)
  const chipButtons = useRef(new Map<TagId, HTMLButtonElement>())

  const chosen = (id: TagId) => value.some((v) => sameTag(v, id))
  const tagOf = (id: TagId): Tag => byId[id] ?? findTag(list, id) ?? { id, svg: null }

  const typed = normalizeTagName(query)
  const found = useTagSearch(query)
  const known = (name: string) => findTag(list, name) ?? findTag(found, name)
  const tooLong = typed !== '' && !known(typed) && tagLength(canonicalTagName(typed)) > TAG_MAX_LENGTH
  const options = tagOptions(list, query, { excluded: chosen, found })
  const activeIndex = Math.min(active, options.length - 1)
  const optionId = (i: number) => `${listId}-${i}`

  const choose = (option: TagOption & { kind: 'tag' }) => {
    // A server hit joins the catalog with its icon and numbers.
    const id = option.tag ? addToCatalog(option.tag).id : option.id
    onChange([...value, id])
    setHint(null)
  }

  // false: the text can't become a tag (too long); it then stays in the field.
  const takeText = (raw: string, current: TagId[]): { ok: boolean; tags: TagId[] } => {
    const name = normalizeTagName(raw)
    if (name === '') return { ok: true, tags: current }
    const local = findTag(list, name)
    const existing = local ?? findTag(found, name)
    if (existing) {
      setHint(null)
      if (current.some((v) => sameTag(v, existing.id))) return { ok: true, tags: current }
      // A server hit joins the catalog with its icon and numbers.
      return { ok: true, tags: [...current, local ? local.id : addToCatalog(existing).id] }
    }
    if (current.some((v) => sameTag(v, name))) return { ok: true, tags: current }
    // The spelling of a same-named variant, else canonical (#714, #772).
    const canonical = newTagId([...list, ...found], name)
    if (tagLength(canonical) > TAG_MAX_LENGTH) return { ok: false, tags: current }
    const tag = addToCatalog(canonical)
    const similar = similarTag(
      tag.id,
      list.map((t) => t.id).filter((id) => !current.some((v) => sameTag(v, id))),
    )
    setHint(similar || !tagIconRef(tag) ? { created: tag.id, similar } : null)
    // The list would cover the hint; typing, an arrow key or a tap opens it again.
    setOpen(false)
    return { ok: true, tags: [...current, tag.id] }
  }

  const commit = (tags: TagId[], rest: string) => {
    if (tags !== value) onChange(tags)
    setQuery(rest)
    if (rest !== '') setOpen(true)
    setActive(-1)
  }

  // For a chip: „Symbol ändern …“ and the hint's „Symbol wählen“.
  const changeSymbol = (id: TagId) => {
    backTo.current = id
    setSymbolFor({ name: tagName(tagOf(id)), chip: id })
  }

  const pick = (option: TagOption) => {
    if (option.kind === 'tag') {
      choose(option)
      setQuery('')
      setActive(-1)
    } else if (option.kind === 'symbol') {
      backTo.current = null
      setSymbolFor({ name: option.name })
      setOpen(false)
      setActive(-1)
    } else {
      const { tags } = takeText(option.name, value)
      commit(tags, '')
    }
  }

  // A comma ends a tag, typed or pasted („Suppe, schnell“). Handled on change, not on keydown: phone keyboards often
  // send no key events for it.
  const onType = (text: string) => {
    setOpen(true)
    if (!text.includes(',')) {
      setQuery(text)
      setActive(-1)
      return
    }
    const parts = text.split(',')
    const last = parts.pop() ?? ''
    let tags = value
    for (let i = 0; i < parts.length; i++) {
      const taken = takeText(parts[i], tags)
      tags = taken.tags
      if (!taken.ok) return commit(tags, [...parts.slice(i), last].join(','))
    }
    commit(tags, last.trimStart())
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return setOpen(true)
      if (options.length === 0) return
      const from = activeIndex < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : activeIndex
      const next = (from + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      // Never submits anything. The Enter that ends an IME composition belongs to the composition.
      e.preventDefault()
      if (e.nativeEvent.isComposing) return
      if (open && activeIndex >= 0) pick(options[activeIndex])
      else if (typed !== '') {
        const { ok, tags } = takeText(query, value)
        if (ok) commit(tags, '')
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        setOpen(false)
      }
    } else if (e.key === 'Backspace' && query === '' && value.length > 0) {
      remove(value[value.length - 1])
    }
  }

  // The new variant, offline too: its id is name and ref, nothing the server hands out.
  const takeVariant = (name: string, ref: string | null) => {
    const id = tagIdFor(name, ref)
    const from = symbolFor?.chip
    if (from !== undefined && sameTag(from, id)) return
    // A server hit of just this variant joins with its numbers, as a picked hit does.
    const taken = addToCatalog(findTag(list, id) ?? findTag(found, id) ?? id).id
    if (from !== undefined) {
      onReplace(from, taken)
      forget(from)
      setHint(null)
      backTo.current = value.find((v) => sameTag(v, taken)) ?? taken
      return
    }
    if (!chosen(taken)) onChange([...value, taken])
    setQuery('')
    setHint(null)
  }

  const remove = (id: TagId) => {
    onChange(value.filter((t) => t !== id))
    forget(id)
    setHint(null)
  }

  const keepFocus = () => {
    skipOpen.current = true
    inputRef.current?.focus()
    skipOpen.current = false
  }

  // The retry button gives way to the loading hint: keep the keyboard in the field, without popping the list open.
  const retryTags = () => {
    retry()
    keepFocus()
  }

  const expanded = open && options.length > 0
  // Only while typing: the most used tags on focus don't move the page.
  useListInPageView(expanded && typed !== '', listRef, inputRef, typed, options.length)
  const noMatch = open && options.length === 0 && typed !== ''
  // Taken before the server's hits were there, a „new“ tag may exist after all: then it is no news.
  const onServer = useTagSearch(hint ? tagName({ id: hint.created }) : '')
  const shownHint = hint && value.includes(hint.created) && !findTag(onServer, hint.created) ? hint : null
  const similar = shownHint?.similar ?? null

  return (
    <>
      <div className="relative">
        {/* Hand-built field look (border, shadow, focus) because the chips sit inside it: the postxl Input only styles
          itself. Clicks on the field's free space focus the input, as in a native field. */}
        <div
          className="flex min-h-[38px] cursor-text flex-wrap items-center gap-1.5 touch:gap-x-2.5 touch:gap-y-[18px] rounded-md border border-input bg-transparent px-2 py-[5px] shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault()
              inputRef.current?.focus()
            }
          }}
        >
          {value.map((id) => (
            <span
              key={id}
              className="inline-flex h-[22px] max-w-full min-w-0 items-center gap-1 touch:gap-2.5 rounded-sm bg-tag pr-1 pl-2 text-xs font-medium text-muted-foreground"
            >
              <ResponsiveMenu
                align="start"
                title={tagName(tagOf(id))}
                trigger={
                  <TriggerButton
                    ref={(el) => {
                      if (el) chipButtons.current.set(id, el)
                      else chipButtons.current.delete(id)
                    }}
                    variant="bare"
                    // 40 px hit areas on touch (design.md §7) around the 22 px chip: this one and the ✕ meet, and the
                    // field's gaps keep them off the neighbouring chips, so no tap for the menu removes a tag.
                    className="relative inline-flex h-full min-w-0 cursor-pointer items-center gap-1 rounded-sm touch:min-w-8 touch:after:absolute touch:after:-inset-y-[9px] touch:after:right-0 touch:after:-left-2"
                  >
                    <TagIcon tag={tagOf(id)} alt="" size="xs" hashFallback />
                    <span className="truncate">{tagName(tagOf(id))}</span>
                  </TriggerButton>
                }
                items={[
                  {
                    label: 'Symbol ändern …',
                    icon: Smile,
                    onSelect: () => {},
                    // The picker opens once the menu is gone: its focus going back to the chip would close the picker.
                    focus: () => changeSymbol(id),
                  },
                ]}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${tagName(tagOf(id))} entfernen`}
                className="relative size-4 shrink-0 rounded-sm text-muted-foreground after:absolute after:-inset-1 touch:after:-inset-y-3 touch:after:-right-3.5 touch:after:-left-2.5"
                onClick={() => {
                  remove(id)
                  // The chip and its ✕ are gone: keep focus in the field.
                  keepFocus()
                }}
              >
                <X className="size-3" />
              </Button>
            </span>
          ))}
          <Input
            ref={inputRef}
            id={inputId}
            role="combobox"
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-describedby={tooLong ? hintId : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="enter"
            placeholder="Tag hinzufügen"
            value={query}
            className="h-7 min-w-[100px] flex-1 border-0 bg-transparent px-1 shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
            onChange={(e) => onType(e.target.value)}
            onFocus={() => {
              if (!skipOpen.current) setOpen(true)
            }}
            // Already focused, a tap brings the list back (closed for the hint, or with Escape).
            onClick={() => setOpen(true)}
            onBlur={() => {
              setOpen(false)
              setActive(-1)
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {expanded && (
          <TagOptionList
            ref={listRef}
            id={listId}
            label={typed === '' ? 'Meistgenutzte Tags' : 'Tag-Vorschläge'}
            options={options}
            activeIndex={activeIndex}
            optionId={optionId}
            onPick={pick}
            onHover={setActive}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 rounded-md border bg-popover text-popover-foreground shadow-md"
          />
        )}
        <VariantIconPicker
          name={symbolFor?.name ?? null}
          current={symbolFor?.chip === undefined ? null : tagIconRef(tagOf(symbolFor.chip))}
          onPick={takeVariant}
          onClose={() => setSymbolFor(null)}
          // Back to the chip, or into the field without popping the suggestions open, picked or not.
          onRefocus={() => {
            const chip = backTo.current === null ? undefined : chipButtons.current.get(backTo.current)
            if (chip) chip.focus()
            else keepFocus()
            return true
          }}
        />
        {/* Outside the listbox (only options belong in there); a live region, so typing into nothing is announced. */}
        <p role="status" id={hintId} className="absolute inset-x-0 top-full z-20">
          {noMatch && (
            <span className="mt-1 block rounded-md border bg-popover px-3 py-2 text-muted-foreground shadow-md">
              {tooLong ? `Tags haben höchstens ${TAG_MAX_LENGTH} Zeichen.` : 'Kein passender Tag.'}
            </span>
          )}
        </p>
      </div>
      {/* Below the field, so chips already on the recipe can still be removed while the catalog is missing. A live
          region, so the retry's loading and its outcome are announced, and so is the hint on a new tag. */}
      <div role="status">
        {/* Without the catalog nobody knows whether the tag is new. */}
        {shownHint && (similar !== null || status === 'ready') && (
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
            <span>Neuer Tag „{parseTagId(shownHint.created).name}“.</span>
            {similar !== null && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0 touch:min-h-10"
                onClick={() => {
                  onChange(
                    chosen(similar)
                      ? value.filter((v) => v !== shownHint.created)
                      : value.map((v) => (v === shownHint.created ? similar : v)),
                  )
                  forget(shownHint.created)
                  setHint(null)
                  keepFocus()
                }}
              >
                Meinst du ‚{tagName(tagOf(similar))}‘?
              </Button>
            )}
            {status === 'ready' && !tagIconRef(tagOf(shownHint.created)) && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0 touch:min-h-10"
                onClick={() => changeSymbol(shownHint.created)}
              >
                Symbol wählen
              </Button>
            )}
          </p>
        )}
        {status === 'error' && (
          <CatalogLoadError className="mt-1.5 px-0" text="Tags konnten nicht geladen werden." onRetry={retryTags} />
        )}
        {status === 'loading' && <p className="mt-1.5 text-sm text-muted-foreground">Tags werden geladen …</p>}
      </div>
    </>
  )
}
