// The symbol picker (#769, spec „Flow C“): every symbol of the icon build in one continuous, virtualised grid, sections
// in picker order (D2), each loading its index only once it comes into view, with a bar of category icons to jump.
// Popover at the trigger on desktop, sheet on the phone. A tap picks and closes; there is no save button. Above the
// grid: the search over all sections (flat hits, no bar), the style chips „Linie“/„Emoji“, „Kein Symbol“ and, on the
// phone, a line with the name of the symbol last focused or touched (#770).
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Button, Input, cn } from '@postxl/ui-components'
import {
  Apple,
  Ban,
  CookingPot,
  Flag,
  Lightbulb,
  PawPrint,
  Plane,
  Shapes,
  Smile,
  User,
  Volleyball,
  type LucideIcon,
} from 'lucide-react'
import { iconUrl } from '../../api/assets'
import {
  loadIconCategories,
  loadIconCategory,
  loadIconSearch,
  matchIcons,
  type IconCategory,
  type IconEntry,
  type IconSearchEntry,
} from '../../api/tagIcons'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { focusContainer } from '../../hooks/useFocusOnOpen'
import { ResponsivePanel, type PanelVariant } from '../ResponsivePanel'
import { ErrorState } from '../StateCard'
import { Skeleton } from '../Skeleton'
import { TagSymbol } from '../TagText'

const CELL = 40
const GRID_PADDING = 16 // the scroller's px-2
const HEAD = 28
const SUB = 24
const ERROR = 132

const CATEGORY_ICON: Record<string, LucideIcon> = {
  'essen-trinken': Apple,
  kochen: CookingPot,
  'tiere-natur': PawPrint,
  objekte: Lightbulb,
  smileys: Smile,
  menschen: User,
  reisen: Plane,
  aktivitaeten: Volleyball,
  symbole: Shapes,
  flaggen: Flag,
}

// „Essen & Trinken“ is split into its Unicode subgroups (spec); the line icons, which have none, come last, so the
// first screen needs only emoji files and no sprite.
const FOOD_SUBS: [string, string][] = [
  ['food-fruit', 'Obst'],
  ['food-vegetable', 'Gemüse'],
  ['food-prepared', 'Zubereitet'],
  ['food-asian', 'Asiatisch'],
  ['food-marine', 'Meeresfrüchte'],
  ['food-sweet', 'Süßes'],
  ['drink', 'Getränke'],
]
const FOOD_REST = 'Weitere Symbole'

type Section = { status: 'loading' } | { status: 'error' } | { status: 'ready'; entries: IconEntry[] }

// The two styles of the spec: Lucide/Tabler draw lines, Fluent is emoji.
export type IconStyle = 'line' | 'emoji'
const styleOf = (ref: string): IconStyle => (ref.startsWith('fluent:') ? 'emoji' : 'line')
const STYLES: [IconStyle, string][] = [
  ['line', 'Linie'],
  ['emoji', 'Emoji'],
]

// The hits of a search are one flat section without a head.
const SEARCH: IconCategory = { id: '', label: 'Suche', count: 0, index: '' }
const ONLINE_ONLY = 'Symbole gibt es nur online.'
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

// Back online, what failed offline loads again (the rows read isOffline when they are built).
function subscribeOnline(notify: () => void) {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}
const useOnline = () => useSyncExternalStore(subscribeOnline, () => !isOffline())

type Row =
  | { kind: 'head'; category: IconCategory }
  | { kind: 'sub'; category: IconCategory; label: string }
  | { kind: 'icons'; category: IconCategory; entries: IconEntry[] }
  | { kind: 'skeleton'; category: IconCategory; cells: number }
  | { kind: 'error'; category: IconCategory }
  | { kind: 'note'; category: IconCategory; text: string }

const ROW_SIZE: Record<Row['kind'], number> = {
  head: HEAD,
  sub: SUB,
  icons: CELL,
  skeleton: CELL,
  error: ERROR,
  note: CELL,
}

function groups(category: IconCategory, entries: IconEntry[]): { label: string | null; entries: IconEntry[] }[] {
  if (category.id !== 'essen-trinken') return [{ label: null, entries }]
  const known = new Set(FOOD_SUBS.map(([sub]) => sub))
  return [
    ...FOOD_SUBS.map(([sub, label]) => ({ label, entries: entries.filter((e) => e.sub === sub) })),
    { label: FOOD_REST, entries: entries.filter((e) => !e.sub || !known.has(e.sub)) },
  ].filter((g) => g.entries.length > 0)
}

function iconRows(category: IconCategory, entries: IconEntry[], columns: number): Row[] {
  const rows: Row[] = []
  for (let i = 0; i < entries.length; i += columns)
    rows.push({ kind: 'icons', category, entries: entries.slice(i, i + columns) })
  return rows
}

function skeletonRows(category: IconCategory, count: number, columns: number): Row[] {
  const rows: Row[] = []
  for (let left = count; left > 0; left -= columns)
    rows.push({ kind: 'skeleton', category, cells: Math.min(columns, left) })
  return rows
}

// Offline, a retry can't help: a quiet line instead. Symbols already cached stay pickable (service worker, #768).
const errorRow = (category: IconCategory): Row =>
  isOffline() ? { kind: 'note', category, text: ONLINE_ONLY } : { kind: 'error', category }

function buildRows(
  categories: IconCategory[],
  sections: Map<string, Section>,
  columns: number,
  styles: Set<IconStyle>,
): Row[] {
  const rows: Row[] = []
  for (const category of categories) {
    const section = sections.get(category.id)
    const entries = section?.status === 'ready' ? section.entries.filter((e) => styles.has(styleOf(e.ref))) : null
    // A loaded section with nothing in the chosen styles goes (e.g. „Flaggen“ with only „Linie“).
    if (entries?.length === 0) continue
    rows.push({ kind: 'head', category })
    if (section?.status === 'error') {
      rows.push(errorRow(category))
      continue
    }
    if (!entries) {
      // Placeholders as many as the section will need, so the scroll height (and the bar's jumps) hold.
      rows.push(...skeletonRows(category, category.count, columns))
      continue
    }
    for (const group of groups(category, entries)) {
      if (group.label) rows.push({ kind: 'sub', category, label: group.label })
      rows.push(...iconRows(category, group.entries, columns))
    }
  }
  return rows
}

const searchStatus = (rows: Row[]) => {
  const note = rows.find((r) => r.kind === 'note')
  if (note?.kind === 'note') return note.text
  return `${rows.reduce((n, r) => n + (r.kind === 'icons' ? r.entries.length : 0), 0)} Symbole`
}

type SearchState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; index: IconSearchEntry[] }

function searchRows(query: string, search: SearchState | null, columns: number, styles: Set<IconStyle>): Row[] {
  if (!search || search.status === 'loading') return skeletonRows(SEARCH, columns * 2, columns)
  if (search.status === 'error') return [errorRow(SEARCH)]
  const hits = matchIcons(search.index, query)
    .filter((hit) => styles.has(styleOf(hit.ref)))
    .map((hit): IconEntry => ({ ref: hit.ref, label: hit.l }))
  if (hits.length === 0) return [{ kind: 'note', category: SEARCH, text: `Kein Symbol für „${query.trim()}“.` }]
  return iconRows(SEARCH, hits, columns)
}

const entryName = (entry: IconEntry) => entry.labelDe ?? entry.label

export function IconPicker({
  trigger,
  current = null,
  required = false,
  modal,
  onPick,
  open: controlled,
  onOpenChange,
  onCloseAutoFocus,
  onInteractOutside,
}: {
  // Rendered via asChild (ResponsivePanel): it must forward its ref, focus returns to it on close. Opened from a list
  // option instead (#772): an empty anchor, and the caller holds `open` and steers the focus on close.
  trigger: ReactElement
  current?: string | null
  // Without „Kein Symbol“ (a slot always has one, #848).
  required?: boolean
  // Inside a dialog: a popover beside it scrolls only when it is modal itself.
  modal?: boolean
  onPick: (ref: string | null) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onCloseAutoFocus?: (e: Event) => void
  onInteractOutside?: (e: Event) => void
}) {
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const touch = useCoarsePointer()
  const setOpen = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  const pick = (ref: string | null) => {
    onPick(ref)
    setOpen(false)
  }
  return (
    <ResponsivePanel
      trigger={trigger}
      open={open}
      onOpenChange={setOpen}
      modal={modal}
      onCloseAutoFocus={onCloseAutoFocus}
      onInteractOutside={onInteractOutside}
      onOpenAutoFocus={touch ? focusContainer : undefined}
      popover={{
        align: 'start',
        className: 'flex h-[min(420px,var(--radix-popover-content-available-height))] w-[344px] flex-col p-0',
        'aria-label': 'Symbol wählen',
      }}
      sheet={{
        title: 'Symbol wählen',
        description: 'Tippe ein Symbol an, um es zu übernehmen.',
        scroll: false,
        className: 'h-[70dvh]',
      }}
    >
      {(variant) => <IconPickerBody variant={variant} current={current} required={required} onPick={pick} />}
    </ResponsivePanel>
  )
}

function IconPickerBody({
  variant,
  current,
  required,
  onPick,
}: {
  variant: PanelVariant
  current: string | null
  required: boolean
  onPick: (ref: string | null) => void
}) {
  const touch = useCoarsePointer()
  const [categories, setCategories] = useState<IconCategory[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [styles, setStyles] = useState<Set<IconStyle>>(() => new Set(['line', 'emoji']))
  // On the phone there are no tooltips: a line under the bar names the symbol last focused or touched.
  const [shown, setShown] = useState('')

  useEffect(() => {
    let live = true
    setFailed(false)
    loadIconCategories().then(
      (list) => live && setCategories(list),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [attempt])

  // Back online after a failed load: try again (only on that change, a failure online keeps its retry button).
  const online = useOnline()
  const wasOnline = useRef(online)
  useEffect(() => {
    if (online && !wasOnline.current && failed) setAttempt((n) => n + 1)
    wasOnline.current = online
  }, [online, failed])

  // The last style on can't be switched off: an empty grid would hide every symbol.
  const toggle = (style: IconStyle) =>
    setStyles((prev) => {
      if (prev.has(style) && prev.size === 1) return prev
      const next = new Set(prev)
      if (!next.delete(style)) next.add(style)
      return next
    })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search and chips only once there is something to search and filter. */}
      {categories && (
        <div className="flex shrink-0 flex-col gap-2 px-2 pt-2">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Symbol suchen"
            aria-label="Symbol suchen"
            // Not on touch: the keyboard would cover half the panel before anything is chosen (#639).
            autoFocus={variant === 'popover' && !touch}
          />
          <div role="group" aria-label="Stil" className="flex items-center gap-1.5">
            {STYLES.map(([style, label]) => (
              <Button
                key={style}
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={styles.has(style)}
                onClick={() => toggle(style)}
                // As the duration presets: the fill alone is no 3:1 state cue, so a pressed chip also gets a stronger
                // border and weight.
                className={cn(
                  'touch:h-10',
                  styles.has(style) &&
                    'border-foreground/40 bg-sidebar-accent font-semibold hover:bg-sidebar-accent dark:border-foreground/40 dark:bg-sidebar-accent dark:hover:bg-sidebar-accent',
                )}
              >
                {label}
              </Button>
            ))}
          </div>
          {current && !required && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-start text-muted-foreground touch:h-10"
              onClick={() => onPick(null)}
            >
              <Ban aria-hidden />
              Kein Symbol
            </Button>
          )}
        </div>
      )}
      {failed ? (
        <div className="p-3">
          {isOffline() ? (
            <p className="text-sm text-muted-foreground">{ONLINE_ONLY}</p>
          ) : (
            <ErrorState compact title="Symbole konnten nicht geladen werden" onRetry={() => setAttempt((n) => n + 1)} />
          )}
        </div>
      ) : !categories ? (
        <SkeletonGrid />
      ) : (
        <IconGrid
          categories={categories}
          current={current}
          onPick={onPick}
          query={query}
          styles={styles}
          onShow={variant === 'sheet' ? setShown : undefined}
          nameLine={variant === 'sheet' ? shown : null}
        />
      )}
    </div>
  )
}

function SkeletonGrid({ cells = 24 }: { cells?: number }) {
  return (
    <div aria-busy className="flex flex-wrap p-2" data-testid="icon-picker-loading">
      <span className="sr-only">Symbole werden geladen</span>
      {Array.from({ length: cells }, (_, i) => (
        <div key={i} className="grid size-10 place-items-center">
          <Skeleton className="size-7" />
        </div>
      ))}
    </div>
  )
}

function IconGrid({
  categories,
  current,
  onPick,
  query,
  styles,
  onShow,
  nameLine,
}: {
  categories: IconCategory[]
  current: string | null
  onPick: (ref: string) => void
  query: string
  styles: Set<IconStyle>
  // The phone's name line; on the desktop there is none to fill.
  onShow?: (name: string) => void
  // The phone's name line under the bar (null: none, on the desktop).
  nameLine: string | null
}) {
  const searching = query.trim() !== ''
  const scroller = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(8)
  const [sections, setSections] = useState(() => new Map<string, Section>())
  const [focused, setFocused] = useState<string | null>(null)
  // Where a key moved the stop: focus follows once its cell is rendered (it may first have to scroll in, or load). A
  // ref, not state: the effect that sets it and the one that focuses can run in the same commit.
  const moveTo = useRef<string | null>(null)
  // A key went past the loaded cells into a section still loading: its first (or last) cell gets the focus.
  const [pending, setPending] = useState<{ category: string; edge: 'first' | 'last' } | null>(null)
  // The section jumped to from the bar stays active while its head is in view, even when it is too short to scroll
  // to the top (the last ones).
  const [jumped, setJumped] = useState<string | null>(null)

  // Whole 40 px cells across the scroller's content width (popover: 8; a phone sheet: as many as fit). clientWidth
  // leaves out a classic scrollbar but holds the padding.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setColumns(Math.max(1, Math.floor((el.clientWidth - GRID_PADDING) / CELL)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // What was asked for, outside state, so a load starts once however often a section is wanted.
  const requested = useRef(new Map<string, Section['status']>())
  const settle = useCallback((id: string, section: Section) => {
    requested.current.set(id, section.status)
    setSections((prev) => new Map(prev).set(id, section))
  }, [])
  const load = useCallback(
    (id: string) => {
      const now = requested.current.get(id)
      if (now === 'loading' || now === 'ready') return
      settle(id, { status: 'loading' })
      loadIconCategory(id).then(
        (entries) => settle(id, { status: 'ready', entries }),
        () => settle(id, { status: 'error' }),
      )
    },
    [settle],
  )

  // The search index loads on the first search and stays for the panel's life.
  const [search, setSearch] = useState<SearchState | null>(null)
  const loadSearch = useCallback(() => {
    setSearch({ status: 'loading' })
    loadIconSearch().then(
      (index) => setSearch({ status: 'ready', index }),
      () => setSearch({ status: 'error' }),
    )
  }, [])
  useEffect(() => {
    if (searching && !search) loadSearch()
  }, [searching, search, loadSearch])

  // Back online: failed sections and a failed search are forgotten, so they load again when wanted.
  const online = useOnline()
  useEffect(() => {
    if (!online) return
    setSearch((prev) => (prev?.status === 'error' ? null : prev))
    setSections((prev) => {
      const failed = [...prev].filter(([, section]) => section.status === 'error').map(([id]) => id)
      if (failed.length === 0) return prev
      const next = new Map(prev)
      for (const id of failed) {
        next.delete(id)
        requested.current.delete(id)
      }
      return next
    })
  }, [online])

  const rows = useMemo(
    () => (searching ? searchRows(query, search, columns, styles) : buildRows(categories, sections, columns, styles)),
    // `online`: offline, the rows say „nur online“ instead of offering a retry (errorRow reads it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searching, query, search, categories, sections, columns, styles, online],
  )
  // Keys by kind: a row that turns from placeholder into error (same count) must be measured anew.
  const getItemKey = useCallback((i: number) => `${rows[i].kind}:${rows[i].category.id}:${i}`, [rows])
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => ROW_SIZE[rows[i].kind],
    getItemKey,
    overscan: 3,
    // A row scrolled to by key stays clear of the sticky head.
    scrollPaddingStart: HEAD,
    // React 18: no flushSync from inside its lifecycle (TanStack's advice).
    useFlushSync: false,
  })
  const items = virtualizer.getVirtualItems()

  // Sections load when one of their placeholder rows is in view (not merely in the overscan).
  const offset = virtualizer.scrollOffset ?? 0
  const bottom = offset + (virtualizer.scrollRect?.height ?? 0)
  const wanted = items.flatMap((item) => {
    const row = rows[item.index]
    const inView = item.end > offset && item.start < bottom
    return !searching && inView && row?.kind === 'skeleton' && !sections.has(row.category.id) ? [row.category.id] : []
  })
  const wantedKey = [...new Set(wanted)].join(' ')
  useEffect(() => {
    if (wantedKey) wantedKey.split(' ').forEach(load)
  }, [wantedKey, load])

  const headIndex = (id: string) => rows.findIndex((r) => r.kind === 'head' && r.category.id === id)
  const inView = (index: number) => {
    const m = virtualizer.measurementsCache[index]
    return !!m && m.end > offset && m.start < bottom
  }

  // The section at the top of the grid: its head sticks there, and its pill in the bar is active.
  const top = items.find((item) => item.end > offset) ?? items[0]
  const jumpedHead = jumped ? headIndex(jumped) : -1
  const active =
    jumpedHead >= 0 && inView(jumpedHead) ? rows[jumpedHead].category : top ? rows[top.index].category : categories[0]

  const jump = (id: string) => {
    load(id)
    setJumped(id)
    const head = virtualizer.measurementsCache[headIndex(id)]
    if (head) virtualizer.scrollToOffset(head.start, { align: 'start' })
  }

  // Roving tabindex. The stop is a rendered cell: the focused one, else the current symbol, else the first in view,
  // so Tab always lands in the grid, wherever it was scrolled to.
  const rendered = items.flatMap((item) => {
    const row = rows[item.index]
    return row?.kind === 'icons' ? row.entries.map((e) => ({ ref: e.ref, visible: item.end > offset })) : []
  })
  const isRendered = (ref: string | null) => !!ref && rendered.some((cell) => cell.ref === ref)
  const tabStop = isRendered(focused)
    ? focused
    : isRendered(current)
      ? current
      : ((rendered.find((cell) => cell.visible) ?? rendered[0])?.ref ?? null)

  const focusCell = (index: number, ref: string) => {
    moveTo.current = ref
    setFocused(ref)
    virtualizer.scrollToIndex(index)
  }

  // The next row with cells (or a section still to load) from `from` in direction `dir`.
  const nextRow = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < rows.length; i += dir) {
      const row = rows[i]
      if (row.kind === 'icons' || row.kind === 'skeleton') return i
    }
    return -1
  }

  const toRow = (index: number, dir: 1 | -1, column: number | 'edge') => {
    const row = rows[index]
    if (row.kind === 'skeleton') {
      if (searching) return // the hits are still loading
      load(row.category.id)
      setPending({ category: row.category.id, edge: dir === 1 ? 'first' : 'last' })
      virtualizer.scrollToIndex(index)
    } else if (row.kind === 'icons') {
      const at = column === 'edge' ? (dir === 1 ? 0 : row.entries.length - 1) : Math.min(column, row.entries.length - 1)
      focusCell(index, row.entries[at].ref)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-ref]')
    const ref = cell?.dataset.ref
    if (!ref) return
    if (e.key === 'Enter') {
      e.preventDefault() // no click on top
      onPick(ref)
      return
    }
    const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key] as
      | [number, 1 | -1 | 0]
      | undefined
    if (!step) return
    e.preventDefault()
    const index = rows.findIndex((row) => row.kind === 'icons' && row.entries.some((x) => x.ref === ref))
    const row = rows[index]
    if (row?.kind !== 'icons') return
    const column = row.entries.findIndex((x) => x.ref === ref)
    if (step[0] === 0) {
      const at = column + step[1]
      if (at >= 0 && at < row.entries.length) return focusCell(index, row.entries[at].ref)
      const dir = step[1] as 1 | -1
      const next = nextRow(index, dir)
      if (next >= 0) toRow(next, dir, 'edge')
      return
    }
    const dir = step[0] as 1 | -1
    const next = nextRow(index, dir)
    if (next >= 0) toRow(next, dir, column)
  }

  // A section the keys went into has loaded: its edge cell takes the focus.
  const pendingSection = pending ? sections.get(pending.category) : undefined
  useEffect(() => {
    if (!pending || !pendingSection || pendingSection.status === 'loading') return
    setPending(null)
    const cells = rows.flatMap((row, index) =>
      row.kind === 'icons' && row.category.id === pending.category
        ? row.entries.map((e) => ({ index, ref: e.ref }))
        : [],
    )
    const target = pending.edge === 'first' ? cells[0] : cells[cells.length - 1]
    if (!target) return
    moveTo.current = target.ref
    setFocused(target.ref)
    virtualizer.scrollToIndex(target.index)
  }, [pending, pendingSection, rows, virtualizer])

  // A new search starts at the top of its hits; clearing it, at the top of the catalogue.
  useEffect(() => {
    virtualizer.scrollToOffset(0)
  }, [query, virtualizer])

  // After a key moved the stop, focus follows as soon as its cell is rendered.
  useEffect(() => {
    const target = moveTo.current
    if (!target) return
    const cells = scroller.current?.querySelectorAll<HTMLElement>('[data-ref]') ?? []
    const el = [...cells].find((c) => c.dataset.ref === target)
    if (!el) return
    moveTo.current = null
    el.focus()
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* While searching, the hits stand flat: no bar, no sticky head. */}
      {!searching && (
        <div
          role="group"
          aria-label="Kategorien"
          data-vaul-no-drag
          className="flex shrink-0 gap-0.5 overflow-x-auto border-b px-2 py-1.5"
        >
          {categories
            .filter((category) => headIndex(category.id) >= 0)
            .map((category) => {
              const Icon = CATEGORY_ICON[category.id] ?? Shapes
              const on = category.id === active.id
              return (
                <Button
                  key={category.id}
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label={category.label}
                  aria-current={on || undefined}
                  onClick={() => jump(category.id)}
                  className={cn(
                    'size-8 shrink-0 text-muted-foreground touch:size-10',
                    on && 'bg-sidebar-accent text-foreground',
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                </Button>
              )
            })}
        </div>
      )}
      {nameLine !== null && (
        <p
          data-testid="icon-picker-name"
          aria-hidden
          className="h-6 shrink-0 truncate px-3 pt-1 text-xs text-muted-foreground"
        >
          {nameLine}
        </p>
      )}
      {/* Hits and the empty search are announced; the grid itself is not. */}
      <p role="status" className="sr-only">
        {searching && search?.status === 'ready' ? searchStatus(rows) : ''}
      </p>
      <div className={cn('relative min-h-0 flex-1', searching && 'border-t')}>
        {!searching && (
          <div
            aria-hidden
            data-testid="icon-picker-sticky"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-7 items-center bg-popover px-2 text-xs font-semibold text-muted-foreground"
          >
            {active.label}
          </div>
        )}
        <div ref={scroller} className="h-full overflow-y-auto px-2" data-testid="icon-picker-scroll">
          <div
            role="group"
            aria-label={searching ? 'Suchergebnisse' : 'Symbole'}
            onKeyDown={onKeyDown}
            className="relative w-full"
            // eslint-disable-next-line no-restricted-syntax -- the virtual grid's full height (CLAUDE.md)
            style={{ height: virtualizer.getTotalSize() }}
          >
            {items.map((item) => {
              const row = rows[item.index]
              return (
                <div
                  key={item.key}
                  className="absolute top-0 left-0 w-full"
                  // eslint-disable-next-line no-restricted-syntax -- each row's place in the virtual grid (CLAUDE.md)
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <GridRow
                    row={row}
                    current={current}
                    tabStop={tabStop}
                    onPick={onPick}
                    onFocusCell={(entry) => {
                      setFocused(entry.ref)
                      onShow?.(entryName(entry))
                    }}
                    onShow={(entry) => onShow?.(entryName(entry))}
                    onRetry={(id) => (id === SEARCH.id ? loadSearch() : load(id))}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function GridRow({
  row,
  current,
  tabStop,
  onPick,
  onFocusCell,
  onShow,
  onRetry,
}: {
  row: Row
  current: string | null
  tabStop: string | null
  onPick: (ref: string) => void
  onFocusCell: (entry: IconEntry) => void
  onShow: (entry: IconEntry) => void
  onRetry: (id: string) => void
}) {
  switch (row.kind) {
    case 'head':
      return <h3 className="flex h-7 items-center text-xs font-semibold text-muted-foreground">{row.category.label}</h3>
    case 'sub':
      return <h4 className="flex h-6 items-center text-xs text-muted-foreground">{row.label}</h4>
    case 'skeleton':
      return (
        <div aria-hidden className="flex" data-testid="icon-picker-skeleton-row">
          {Array.from({ length: row.cells }, (_, i) => (
            <div key={i} className="grid size-10 place-items-center">
              <Skeleton className="size-7" />
            </div>
          ))}
        </div>
      )
    case 'note':
      return <p className="h-10 truncate px-1 text-sm leading-10 text-muted-foreground">{row.text}</p>
    case 'error':
      // As tall as ROW_SIZE.error, whatever the title wraps to: the virtual grid places the next row by that.
      return (
        <div className="h-[132px] overflow-hidden py-1">
          <ErrorState
            compact
            title={
              row.category === SEARCH
                ? 'Die Suche konnte nicht geladen werden'
                : `„${row.category.label}“ konnte nicht geladen werden`
            }
            onRetry={() => onRetry(row.category.id)}
          />
        </div>
      )
    case 'icons':
      return (
        <div className="flex">
          {row.entries.map((entry) => (
            <Button
              key={entry.ref}
              type="button"
              variant="ghost"
              data-ref={entry.ref}
              aria-label={entryName(entry)}
              aria-current={entry.ref === current || undefined}
              tabIndex={entry.ref === tabStop ? 0 : -1}
              onFocus={() => onFocusCell(entry)}
              onPointerDown={() => onShow(entry)}
              onClick={() => onPick(entry.ref)}
              className={cn('size-10 shrink-0 rounded-md p-0', entry.ref === current && 'bg-sidebar-accent')}
            >
              <TagSymbol
                tag={{ id: entry.ref, svg: null, icon: entry.ref }}
                src={iconUrl(entry.ref) ?? ''}
                alt=""
                className="size-6"
              />
            </Button>
          ))}
        </div>
      )
  }
}
