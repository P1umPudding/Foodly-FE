import { forwardRef } from 'react'
import { cn } from '@postxl/ui-components'
import { useTags } from '../../catalog/CatalogProvider'
import { findTag } from '../../api/tags'
import { TagIcon } from '../TagText'
import type { TagOption } from './tagOptions'

export const tagOptionKey = (option: TagOption) => (option.kind === 'tag' ? option.id : `+${option.name}`)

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
  return (
    <div
      ref={ref}
      id={id}
      role="listbox"
      aria-label={label}
      // mousedown would blur the input (and close the list) before a click on an option or the scrollbar lands.
      onMouseDown={(e) => e.preventDefault()}
      className={cn('overflow-y-auto p-1', className)}
    >
      {options.map((option, i) => (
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
            <>
              <TagIcon
                tag={byId[option.id] ?? findTag(list, option.id) ?? { id: option.id, svg: null }}
                alt=""
                size="sm"
                hashFallback
              />
              <span className="min-w-0 truncate">{option.id}</span>
            </>
          ) : (
            <span className="min-w-0 truncate">„{option.name}“ hinzufügen</span>
          )}
        </div>
      ))}
    </div>
  )
})
