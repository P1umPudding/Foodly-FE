// Pick people for a recipe (Teilen, #480) or a group (#481): name search, optional group chips, and the list of who
// is in, each with a role or without (`roles={false}`). The list lives in the caller, which saves it as a whole.
// Look and wording: design note in #480 (§3, §5).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Crown, Plus, Search, Users, X } from 'lucide-react'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  cn,
} from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { foodly } from '../../api'
import { userImageSrc } from '../../api/assets'
import type { Group, User, UserId } from '../../api/protocol'
import { useUserLookup, useUsersSettled } from '../../catalog/CatalogProvider'
import { Skeleton } from '../Skeleton'
import { ROW_DIVIDER } from '../rowDivider'
import { TriggerButton } from '../TriggerButton'

export type PersonRole = 'editor' | 'viewer'
// `initialRole` null: added since the picker opened. Those stay at the bottom in the order they came, so a row
// doesn't jump away while the user works on it; the others sort by the role they had when it opened.
export type PickedPerson = { id: UserId; role: PersonRole; initialRole: PersonRole | null }

export const ROLE_LABEL: Record<PersonRole, string> = { editor: 'Bearbeiter', viewer: 'Betrachter' }
const ROLE_HINT: Record<PersonRole, string> = {
  editor: 'Kann das Rezept ändern',
  viewer: 'Kann das Rezept nur ansehen',
}
const ROLE_ORDER: PersonRole[] = ['editor', 'viewer']
// Not a role: picking it in the role menu asks the caller to hand over the ownership (#553).
const MAKE_OWNER = 'make-owner'

export type MakeOwner = { eligible: (person: PickedPerson) => boolean; disabled: boolean; onPick: (id: UserId) => void }

export const MIN_QUERY = 2
const DEBOUNCE_MS = 300
const MAX_HITS = 5
const UNKNOWN_NAME = 'Unbekannte Person'

const SECTION_HEAD = 'px-1 text-xs font-semibold text-muted-foreground'

export function PeoplePicker({
  owner,
  people,
  onChange,
  roles = true,
  groups = [],
  disabled = false,
  listLabel = 'Zugriff',
  emptyText,
  searchRef,
  listClassName,
  makeOwner,
  ownerIsMe = true,
}: {
  // Shown first as „Besitzer“; the current user, except on the admin page (#603), which says so with `ownerIsMe`.
  owner: UserId
  people: PickedPerson[]
  onChange: (people: PickedPerson[]) => void
  roles?: boolean
  // Chips for „Gruppe hinzufügen“; none, no section.
  groups?: Group[]
  disabled?: boolean
  listLabel?: string
  emptyText?: string
  searchRef?: RefObject<HTMLInputElement>
  // E.g. the desktop dialog's inner scroll, so search and footer stay put.
  listClassName?: string
  // „Zum Besitzer machen“ in the role menu of the rows `eligible` accepts; none, no entry.
  makeOwner?: MakeOwner
  ownerIsMe?: boolean
}) {
  const [announcement, setAnnouncement] = useState('')
  const ownSearchRef = useRef<HTMLInputElement>(null)
  const inputRef = searchRef ?? ownSearchRef
  const listRef = useRef<HTMLUListElement>(null)

  const ids = people.map((p) => p.id)
  // Skeletons only until the people who were there on opening have names. Someone picked from the search brings
  // their name along (`picked`), so adding never blanks the list or waits for a lookup.
  const [picked, setPicked] = useState<Map<UserId, User>>(() => new Map())
  const atOpening = people.filter((p) => p.initialRole !== null).map((p) => p.id)
  const { settled } = useUsersSettled([owner, ...atOpening])
  const { users } = useUsersSettled(ids)
  const userOf = (id: UserId) => users.find((u) => u.id === id) ?? picked.get(id)
  const nameOf = (id: UserId) => userOf(id)?.name ?? UNKNOWN_NAME

  const add = (user: User) => {
    setPicked((m) => new Map(m).set(user.id, user))
    onChange([...people, { id: user.id, role: 'viewer', initialRole: null }])
    setAnnouncement(`${user.name} hinzugefügt`)
  }

  // Group owner and members, without me and whoever is already in; they come in as viewers, the rest keep their role.
  const addGroup = (group: Group) => {
    const present = new Set([owner, ...ids])
    const fresh = [...new Set([group.owner, ...group.members])].filter((id) => !present.has(id))
    onChange([...people, ...fresh.map((id): PickedPerson => ({ id, role: 'viewer', initialRole: null }))])
    setAnnouncement(
      fresh.length === 0
        ? `Alle aus ${group.name} haben schon Zugriff`
        : fresh.length === 1
          ? '1 Person hinzugefügt'
          : `${fresh.length} Personen hinzugefügt`,
    )
  }

  const setRole = (id: UserId, role: PersonRole) => onChange(people.map((p) => (p.id === id ? { ...p, role } : p)))

  const remove = (id: UserId) => {
    // Focus goes to the next row's ✕ (the previous one at the end), or the search field once the list is empty.
    const order = sorted.map((p) => p.id)
    const index = order.indexOf(id)
    const next = order[index + 1] ?? order[index - 1]
    onChange(people.filter((p) => p.id !== id))
    setAnnouncement(`${nameOf(id)} entfernt`)
    requestAnimationFrame(() => {
      const target = next === undefined ? null : listRef.current?.querySelector<HTMLElement>(`[data-remove="${next}"]`)
      ;(target ?? inputRef.current)?.focus()
    })
  }

  const rank = (p: PickedPerson) => ROLE_ORDER.indexOf(p.initialRole ?? 'viewer')
  const byName = (a: PickedPerson, b: PickedPerson) => nameOf(a.id).localeCompare(nameOf(b.id), 'de')
  const initial = people
    .filter((p) => p.initialRole !== null)
    .sort((a, b) => (roles ? rank(a) - rank(b) : 0) || byName(a, b))
  const sorted = [...initial, ...people.filter((p) => p.initialRole === null)]

  return (
    <div className="space-y-3">
      <PersonSearch exclude={[owner, ...ids]} onPick={add} disabled={disabled} inputRef={inputRef} />

      {groups.length > 0 && (
        <section className="space-y-1.5">
          <GroupChips groups={groups} onPick={addGroup} disabled={disabled} />
        </section>
      )}

      <section className="space-y-1">
        <h3 className={SECTION_HEAD}>{listLabel}</h3>
        {!settled ? (
          <div className="space-y-2" aria-busy>
            <span className="sr-only">Personen werden geladen</span>
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
          </div>
        ) : (
          <ul ref={listRef} className={cn('space-y-0', listClassName)}>
            <OwnerRow id={owner} isMe={ownerIsMe} />
            {sorted.map((p) => (
              <PersonRow
                key={p.id}
                fallback={picked.get(p.id)}
                person={p}
                roles={roles}
                disabled={disabled}
                onRole={(role) => setRole(p.id, role)}
                onRemove={() => remove(p.id)}
                makeOwner={
                  makeOwner?.eligible(p)
                    ? { disabled: disabled || makeOwner.disabled, onPick: () => makeOwner.onPick(p.id) }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
        {settled && people.length === 0 && emptyText && (
          <p className="px-1 text-sm text-muted-foreground">{emptyText}</p>
        )}
      </section>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

type SearchState = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; hits: User[] } | { status: 'error' }

function PersonSearch({
  exclude,
  onPick,
  disabled,
  inputRef,
}: {
  exclude: UserId[]
  onPick: (user: User) => void
  disabled: boolean
  inputRef: RefObject<HTMLInputElement>
}) {
  const inputId = useId()
  const [query, setQuery] = useState('')
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const hitsRef = useRef<HTMLUListElement>(null)
  const term = query.trim()

  useEffect(() => {
    if (term.length < MIN_QUERY) {
      setState({ status: 'idle' })
      return
    }
    let active = true
    setState({ status: 'loading' })
    const timer = setTimeout(() => {
      foodly.searchUsers(term).then(
        (hits) => active && setState({ status: 'ready', hits }),
        () => active && setState({ status: 'error' }),
      )
    }, DEBOUNCE_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [term, attempt])

  const hits = state.status === 'ready' ? state.hits.filter((u) => !exclude.includes(u.id)).slice(0, MAX_HITS) : []

  const pick = (user: User) => {
    onPick(user)
    setQuery('')
    inputRef.current?.focus()
  }

  // ↓ from the field into the hits, ↑/↓ between them, ↑ from the first back to the field.
  const hitButtons = () => [...(hitsRef.current?.querySelectorAll<HTMLElement>('[data-hit]') ?? [])]
  const onFieldKey = (e: KeyboardEvent) => {
    // Enter takes the first hit; it must never submit the form around the picker (that would save).
    if (e.key === 'Enter') {
      e.preventDefault()
      if (hits[0]) pick(hits[0])
      return
    }
    if (e.key !== 'ArrowDown') return
    const first = hitButtons()[0]
    if (first) {
      e.preventDefault()
      first.focus()
    }
  }
  const onHitKey = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const buttons = hitButtons()
    const next = e.key === 'ArrowDown' ? buttons[index + 1] : buttons[index - 1]
    ;(next ?? (e.key === 'ArrowUp' ? inputRef.current : null))?.focus()
  }

  return (
    <div className="space-y-1">
      <Label htmlFor={inputId} className="sr-only">
        Person hinzufügen
      </Label>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={inputId}
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onFieldKey}
          placeholder="Name suchen"
          autoComplete="off"
          disabled={disabled}
          className="pl-8"
        />
      </div>
      {state.status === 'loading' && (
        <div className="space-y-1 py-1" aria-busy>
          <span className="sr-only">Suche läuft</span>
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      )}
      {state.status === 'error' && (
        <div className="flex items-center gap-2 px-1">
          <p className="text-sm text-destructive">Suche fehlgeschlagen.</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAttempt((n) => n + 1)} disabled={disabled}>
            Erneut versuchen
          </Button>
        </div>
      )}
      {state.status === 'ready' && hits.length === 0 && (
        <p className="px-1 text-sm text-muted-foreground">Niemand gefunden</p>
      )}
      {hits.length > 0 && (
        <ul ref={hitsRef} aria-label="Treffer" className="space-y-0.5">
          {hits.map((user, i) => (
            <li key={user.id}>
              <Button
                type="button"
                variant="ghost"
                data-hit
                onClick={() => pick(user)}
                onKeyDown={(e: KeyboardEvent) => onHitKey(e, i)}
                disabled={disabled}
                aria-label={`${user.name} hinzufügen`}
                className="h-auto min-h-9 w-full justify-start gap-2 px-1 font-normal hover:bg-accent phone:min-h-10"
              >
                <PersonAvatar user={user} />
                <span className="min-w-0 flex-1 truncate text-left">{user.name}</span>
                <Plus aria-hidden className="size-4 text-muted-foreground" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function GroupChips({
  groups,
  onPick,
  disabled,
}: {
  groups: Group[]
  onPick: (group: Group) => void
  disabled: boolean
}) {
  return (
    <>
      <h3 className={SECTION_HEAD}>Gruppe hinzufügen</h3>
      {/* A chip row: wraps on the desktop, scrolls sideways on the phone (design.md §7). */}
      <div className="flex flex-wrap gap-2 px-1 phone:flex-nowrap phone:overflow-x-auto">
        {groups.map((g) => (
          <Button
            type="button"
            key={g.id}
            variant="outline"
            size="sm"
            onClick={() => onPick(g)}
            disabled={disabled}
            className="shrink-0 gap-1.5"
          >
            <Users aria-hidden className="size-4" />
            {g.name}
          </Button>
        ))}
      </div>
    </>
  )
}

function PersonAvatar({ user }: { user: User | undefined }) {
  return (
    <Avatar className="size-7 shrink-0">
      {user?.profilePicture && <AvatarImage src={userImageSrc(user.profilePicture)} alt="" />}
      <AvatarFallback className="bg-muted text-xs">{user ? user.name.charAt(0).toUpperCase() : '?'}</AvatarFallback>
    </Avatar>
  )
}

const ROW = cn('flex min-h-10 items-center gap-2 px-1 py-1', ROW_DIVIDER)

function OwnerRow({ id, isMe }: { id: UserId; isMe: boolean }) {
  const { user } = useUserLookup(id)
  return (
    <li className={ROW}>
      <PersonAvatar user={user} />
      <span className="min-w-0 flex-1 truncate text-sm">
        {user?.name ?? UNKNOWN_NAME}
        {isMe && <span className="text-muted-foreground"> (du)</span>}
      </span>
      <span className="text-sm text-muted-foreground">Besitzer</span>
    </li>
  )
}

function PersonRow({
  person,
  fallback,
  roles,
  disabled,
  onRole,
  onRemove,
  makeOwner,
}: {
  person: PickedPerson
  // The user as the search returned it, until (or if never) the catalog has them.
  fallback: User | undefined
  roles: boolean
  disabled: boolean
  onRole: (role: PersonRole) => void
  onRemove: () => void
  makeOwner?: { disabled: boolean; onPick: () => void }
}) {
  const user = useUserLookup(person.id).user ?? fallback
  const name = user?.name ?? UNKNOWN_NAME
  return (
    <li className={ROW}>
      <PersonAvatar user={user} />
      <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
      {roles && (
        <Select
          value={person.role}
          onValueChange={(v) => (v === MAKE_OWNER ? makeOwner?.onPick() : onRole(v as PersonRole))}
          disabled={disabled}
        >
          <SelectTrigger size="sm" className="w-32 shrink-0" aria-label={`Rolle von ${name}`} data-role-of={person.id}>
            {/* Explicit value text: the items also carry their explanation line, which the trigger must not show. */}
            <SelectValue>{ROLE_LABEL[person.role]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {ROLE_ORDER.map((role) => (
              <SelectItem key={role} value={role}>
                <span className="flex flex-col">
                  <span>{ROLE_LABEL[role]}</span>
                  <span className="text-xs text-muted-foreground">{ROLE_HINT[role]}</span>
                </span>
              </SelectItem>
            ))}
            {makeOwner && (
              <>
                <SelectSeparator />
                <SelectItem value={MAKE_OWNER} disabled={makeOwner.disabled}>
                  <span className="flex items-center gap-2">
                    <Crown aria-hidden className="size-4" />
                    Zum Besitzer machen
                  </span>
                </SelectItem>
              </>
            )}
          </SelectContent>
        </Select>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            variant="ghost"
            size="icon"
            data-remove={person.id}
            aria-label={`${name} entfernen`}
            onClick={onRemove}
            disabled={disabled}
            className="size-8 shrink-0 phone:size-10"
          >
            <X className="size-4" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>Entfernen</TooltipContent>
      </Tooltip>
    </li>
  )
}
