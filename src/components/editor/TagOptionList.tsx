import { forwardRef } from 'react'
import { cn } from '@postxl/ui-components'
import { SmilePlus } from 'lucide-react'
import { useTags } from '../../catalog/CatalogProvider'
import { findTag, tagName } from '../../api/tags'
import { TagIcon } from '../TagText'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import type { Tag } from '../../api/protocol'
import type { TagOption } from './tagOptions'

export const tagOptionKey = (option: TagOption) =>
  option.kind === 'tag' ? option.id : `${option.kind === 'create' ? '+' : '~'}${option.name}`

// The listbox of tag suggestions (TagPicker, the text fields' `#` list and the „Tag einfügen“ panel). The keyboard
// stays on the caller's input, which points at the active option via aria-activedescendant (`optionId`).
export const TagOptionList = forwardRef<
  HTMLDivElement,
  {
    id: string
    label: string
    options: TagOption[]
    activeIndex: number
    optionId: (index: number) => string
    onPick: (option: TagOption) => void
    onHover: (index: number) => void
    className?: string
  }
>(function TagOptionList({ id, label, options, activeIndex, optionId, onPick, onHover, className }, ref) {
  const { byId, list } = useTags()
  const row = (option: TagOption, i: number) => (
    <div
      key={tagOptionKey(option)}
      id={optionId(i)}
      role="option"
      aria-selected={i === activeIndex}
      onClick={() => onPick(option)}
      onMouseMove={() => onHover(i)}
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 touch:min-h-10',
        i === activeIndex && 'bg-accent text-accent-foreground',
      )}
    >
      {option.kind === 'tag' ? (
        <TagRow tag={option.tag ?? byId[option.id] ?? findTag(list, option.id) ?? { id: option.id, svg: null }} />
      ) : option.kind === 'create' ? (
        <span className="min-w-0 truncate">„{option.name}“ hinzufügen</span>
      ) : (
        <>
          <SmilePlus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">„{option.name}“ mit Symbol …</span>
        </>
      )}
    </div>
  )
  // „mit Symbol …“ is always the last option (`tagOptions`). It stands below the scrolling ones, so it is in sight
  // however many there are and never covers the active one (#964).
  const last = options.length - 1
  const pinned = options[last]?.kind === 'symbol'
  const scrolling = pinned ? options.slice(0, last) : options
  return (
    <div
      ref={ref}
      id={id}
      role="listbox"
      aria-label={label}
      // mousedown would blur the input (and close the list) before a click on an option or the scrollbar lands.
      onMouseDown={(e) => e.preventDefault()}
      className={cn('flex flex-col p-1', className)}
    >
      {scrolling.length > 0 && (
        <div role="none" className="min-h-0 overflow-y-auto">
          {scrolling.map(row)}
        </div>
      )}
      {pinned && (
        <div role="none" className={cn('shrink-0', scrolling.length > 0 && 'mt-1 border-t pt-1')}>
          {row(options[last], last)}
        </div>
      )}
    </div>
  )
})

const usage = (n: number) => `in ${n} ${n === 1 ? 'Rezept' : 'Rezepten'}`

// One variant per row (#771): its symbol, the name, then `· N`, the recipes with it (`recipeCount`, global since #694; a
// server hit brings its own, #700), so same-named variants tell apart by symbol and use. No number for a tag not saved
// yet or without uses, not even a 0. On touch the tooltip never opens (Tooltip, #519).
function TagRow({ tag }: { tag: Tag }) {
  const count = tag.recipeCount ?? 0
  return (
    <>
      {/* While a symbol loads or when it fails, an empty square keeps the names in line. */}
      <TagIcon
        tag={tag}
        alt=""
        size="option"
        hashFallback
        fallback={<span aria-hidden className="size-4 shrink-0" />}
      />
      <span className="flex min-w-0 items-baseline">
        <span className="min-w-0 truncate">{tagName(tag)}</span>
        {count > 0 && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <span aria-hidden className="shrink-0 whitespace-pre text-muted-foreground tabular-nums">
                  {` · ${count}`}
                </span>
              </TooltipTrigger>
              <TooltipContent>{usage(count)}</TooltipContent>
            </Tooltip>
            <span className="sr-only">, {usage(count)}</span>
          </>
        )}
      </span>
    </>
  )
}
