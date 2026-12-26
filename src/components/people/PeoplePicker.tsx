// Pick people for a recipe (Teilen, #480) or a group (#481): name search, optional group chips, and the list of who
// is in, each with a role or without (`roles={false}`). A group is one entry of its own (#600), never its people. The
// lists live in the caller, which saves them as a whole.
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
import type { Group, GroupId, User, UserId } from '../../api/protocol'
import { useUserLookup, useUsersSettled } from '../../catalog/CatalogProvider'
import { groupMemberIds } from '../../api/views'
import { Skeleton } from '../Skeleton'
import { memberCount } from '../group/GroupRows'
import { ROW_DIVIDER } from '../rowDivider'
import { TriggerButton } from '../TriggerButton'

export type PersonRole = 'editor' | 'viewer'
// `initialRole` null: added since the picker opened. Those stay at the bottom in the order they came, so a row
// doesn't jump away while the user works on it; the others sort by the role they had when it opened.
export type PickedPerson = { id: UserId; role: PersonRole; initialRole: PersonRole | null }
export type PickedGroup = { id: GroupId; role: PersonRole; initialRole: PersonRole | null }

export type GroupShares = {
  picked: PickedGroup[]
  onChange: (groups: PickedGroup[]) => void
  // The groups the user is in: offered as chips, and the source of the names in the list.
  mine: Group[]
  // While they load, the list waits for its names.
  loading: boolean
  // Of groups the user isn't in, where the server tells them.
  names?: Map<GroupId, string>
}

export const ROLE_LABEL: Record<PersonRole, string> = { editor: 'Bearbeiter', viewer: 'Betrachter' }
type RoleHints = Record<PersonRole, string>
const RECIPE_ROLE_HINTS: RoleHints = {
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
// A recipe can be shared with a group the user isn't in; the server doesn't tell its name.
const UNKNOWN_GROUP = 'Andere Gruppe'

const SECTION_HEAD = 'px-1 text-xs font-semibold text-muted-foreground'

export function PeoplePicker({
  owner,
  people,
  onChange,
  roles = true,
  groups,
  addOnly = false,
  me = null,
  disabled = false,
  listLabel = 'Zugriff',
  emptyText,
  searchRef,
  listClassName,
  makeOwner,
  ownerIsMe = true,
  roleHints = RECIPE_ROLE_HINTS,
}: {
  // Shown first as „Besitzer“; the current user, except on the admin page (#603), which says so with `ownerIsMe`.
  owner: UserId
  people: PickedPerson[]
  onChange: (people: PickedPerson[]) => void
  roles?: boolean
  // Groups as entries of their own; none, no group section.
  groups?: GroupShares
  // The user may only add viewers (a viewer in „Teilen“): the entries that were there on opening are read-only, new ones
  // can still be taken out again.
  addOnly?: boolean
  // Marked „(du)“ and locked in the list: nobody takes their own rights away halfway through a save.
  me?: UserId | null
  disabled?: boolean
  listLabel?: string
  emptyText?: string
  searchRef?: RefObject<HTMLInputElement>
  // E.g. the desktop dialog's inner scroll, so search and footer stay put.
  listClassName?: string
  // „Zum Besitzer machen“ in the role menu of the rows `eligible` accepts; none, no entry.
  makeOwner?: MakeOwner
  ownerIsMe?: boolean
  // What each role may do, in the role menu.
  roleHints?: RoleHints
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

  const pickedGroups = groups?.picked ?? []
  const groupOf = (id: GroupId) => groups?.mine.find((g) => g.id === id)
  const groupName = (id: GroupId) => groupOf(id)?.name ?? groups?.names?.get(id) ?? UNKNOWN_GROUP
  const addable = groups?.mine.filter((g) => !pickedGroups.some((p) => p.id === g.id)) ?? []

  const addGroup = (group: Group) => {
    groups?.onChange([...pickedGroups, { id: group.id, role: 'viewer', initialRole: null }])
    setAnnouncement(`Gruppe ${group.name} hinzugefügt`)
    // Its chip is gone; the new entry takes the focus over.
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-remove="${groupKey(group.id)}"]`)?.focus(),
    )
  }

  const setRole = (id: UserId, role: PersonRole) => onChange(people.map((p) => (p.id === id ? { ...p, role } : p)))

  // Focus goes to the next row's ✕ (the previous one at the end), or the search field once none is left.
  const focusAfterRemoving = (key: string) => {
    const order = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-remove]') ?? [])]
    const index = order.findIndex((el) => el.dataset.remove === key)
    const next = order[index + 1] ?? order[index - 1]
    requestAnimationFrame(() => (next?.isConnected ? next : inputRef.current)?.focus())
  }

  const remove = (id: UserId) => {
    focusAfterRemoving(personKey(id))
    onChange(people.filter((p) => p.id !== id))
    setAnnouncement(`${nameOf(id)} entfernt`)
  }

  const removeGroup = (id: GroupId) => {
    focusAfterRemoving(groupKey(id))
    groups?.onChange(pickedGroups.filter((g) => g.id !== id))
    setAnnouncement(`Gruppe ${groupName(id)} entfernt`)
  }

  const rank = (p: PickedPerson | PickedGroup) => ROLE_ORDER.indexOf(p.initialRole ?? 'viewer')
  const byName = (a: PickedPerson, b: PickedPerson) => nameOf(a.id).localeCompare(nameOf(b.id), 'de')
  const initial = people
    .filter((p) => p.initialRole !== null)
    .sort((a, b) => (roles ? rank(a) - rank(b) : 0) || byName(a, b))
  const sorted = [...initial, ...people.filter((p) => p.initialRole === null)]
  const sortedGroups = [
    ...pickedGroups
      .filter((g) => g.initialRole !== null)
      .sort((a, b) => rank(a) - rank(b) || groupName(a.id).localeCompare(groupName(b.id), 'de')),
    ...pickedGroups.filter((g) => g.initialRole === null),
  ]
  // Only groups whose people are known, i.e. the user's own.
  const alsoVia = (id: UserId) =>
    sortedGroups.flatMap((g) => {
      const group = groupOf(g.id)
      return group && groupMemberIds(group).includes(id) ? [group.name] : []
    })
  const allNamed = settled && !(groups?.loading && pickedGroups.some((g) => g.initialRole !== null))
  // Once shown, the list stays: Teilen reads the lists again while it is open, and someone new in them must not blank
  // the rows the user works on.
  const [shownOnce, setShownOnce] = useState(allNamed)
  useEffect(() => {
    if (allNamed) setShownOnce(true)
  }, [allNamed])
  const namesReady = allNamed || shownOnce

  return (
    <div className="space-y-3">
      <PersonSearch exclude={[owner, ...ids]} onPick={add} disabled={disabled} inputRef={inputRef} />

      {addable.length > 0 && (
        <section className="space-y-1.5">
          <GroupChips groups={addable} onPick={addGroup} disabled={disabled} />
        </section>
      )}

      <section className="space-y-1">
        <h3 className={SECTION_HEAD}>{listLabel}</h3>
        {!namesReady ? (
          <div className="space-y-2" aria-busy>
            <span className="sr-only">Personen werden geladen</span>
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
          </div>
        ) : (
          <ul ref={listRef} className={cn('space-y-0', listClassName)}>
            <OwnerRow id={owner} isMe={ownerIsMe} />
            {sortedGroups.map((g) => (
              <GroupRow
                key={groupKey(g.id)}
                share={g}
                group={groupOf(g.id)}
                name={groupName(g.id)}
                roleHints={roleHints}
                locked={addOnly && g.initialRole !== null}
                roleLocked={addOnly}
                disabled={disabled}
                onRole={(role) => groups?.onChange(pickedGroups.map((p) => (p.id === g.id ? { ...p, role } : p)))}
                onRemove={() => removeGroup(g.id)}
              />
            ))}
            {sorted.map((p) => (
              <PersonRow
                key={personKey(p.id)}
                isMe={p.id === me}
                alsoVia={alsoVia(p.id)}
                locked={p.initialRole !== null && (addOnly || p.id === me)}
                roleLocked={addOnly}
                fallback={picked.get(p.id)}
                person={p}
                roles={roles}
                roleHints={roleHints}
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
        {namesReady && people.length === 0 && pickedGroups.length === 0 && emptyText && (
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
      <div data-vaul-no-drag className="flex flex-wrap gap-2 px-1 phone:flex-nowrap phone:overflow-x-auto">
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

const personKey = (id: UserId) => `person-${id}`
const groupKey = (id: GroupId) => `group-${id}`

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

type RowProps = {
  // Read-only: no ✕, the role as text.
  locked: boolean
  // The role can't be chosen, the row can still be removed.
  roleLocked: boolean
  roleHints: RoleHints
  disabled: boolean
  onRole: (role: PersonRole) => void
  onRemove: () => void
}

function PersonRow({
  person,
  fallback,
  roles,
  isMe,
  alsoVia,
  locked,
  roleLocked,
  roleHints,
  disabled,
  onRole,
  onRemove,
  makeOwner,
}: RowProps & {
  person: PickedPerson
  // The user as the search returned it, until (or if never) the catalog has them.
  fallback: User | undefined
  roles: boolean
  isMe: boolean
  // Names of the shared groups that give this person access, too.
  alsoVia: string[]
  makeOwner?: { disabled: boolean; onPick: () => void }
}) {
  const { user: known, unknown } = useUserLookup(person.id)
  const user = known ?? fallback
  const name = user?.name ?? (unknown ? UNKNOWN_NAME : '…')
  return (
    <li className={ROW}>
      <PersonAvatar user={user} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          {name}
          {isMe && <span className="text-muted-foreground"> (du)</span>}
        </span>
        {alsoVia.length > 0 && (
          <span className="text-xs text-muted-foreground">
            auch über {alsoVia.length === 1 ? 'Gruppe' : 'die Gruppen'} {alsoVia.join(', ')}
          </span>
        )}
      </span>
      {roles &&
        (locked || roleLocked ? (
          <span className="shrink-0 text-sm text-muted-foreground">{ROLE_LABEL[person.role]}</span>
        ) : (
          <RoleSelect
            role={person.role}
            roleHints={roleHints}
            name={name}
            personId={person.id}
            disabled={disabled}
            onRole={onRole}
            makeOwner={makeOwner}
          />
        ))}
      {!locked && <RemoveButton rowKey={personKey(person.id)} name={name} onRemove={onRemove} disabled={disabled} />}
    </li>
  )
}

function GroupRow({
  share,
  group,
  name,
  locked,
  roleLocked,
  roleHints,
  disabled,
  onRole,
  onRemove,
}: RowProps & {
  share: PickedGroup
  // Missing for a group the user isn't in: it can be removed, but the server refuses another role for it.
  group: Group | undefined
  name: string
}) {
  return (
    <li className={ROW}>
      {/* Grey, never a colour: groups aren't categories (design note #480). */}
      <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Users className="size-4 text-muted-foreground" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{name}</span>
        <span className="text-xs text-muted-foreground">
          {group ? memberCount(groupMemberIds(group).length) : 'Du bist nicht in dieser Gruppe'}
        </span>
      </span>
      {locked || roleLocked || !group ? (
        <span className="shrink-0 text-sm text-muted-foreground">{ROLE_LABEL[share.role]}</span>
      ) : (
        <RoleSelect role={share.role} roleHints={roleHints} name={name} disabled={disabled} onRole={onRole} />
      )}
      {!locked && <RemoveButton rowKey={groupKey(share.id)} name={name} onRemove={onRemove} disabled={disabled} />}
    </li>
  )
}

function RoleSelect({
  role,
  roleHints,
  name,
  personId,
  disabled,
  onRole,
  makeOwner,
}: {
  role: PersonRole
  roleHints: RoleHints
  name: string
  personId?: UserId
  disabled: boolean
  onRole: (role: PersonRole) => void
  makeOwner?: { disabled: boolean; onPick: () => void }
}) {
  return (
    <Select
      value={role}
      onValueChange={(v) => (v === MAKE_OWNER ? makeOwner?.onPick() : onRole(v as PersonRole))}
      disabled={disabled}
    >
      <SelectTrigger size="sm" className="w-32 shrink-0" aria-label={`Rolle von ${name}`} data-role-of={personId}>
        {/* Explicit value text: the items also carry their explanation line, which the trigger must not show. */}
        <SelectValue>{ROLE_LABEL[role]}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {ROLE_ORDER.map((r) => (
          <SelectItem key={r} value={r}>
            <span className="flex flex-col">
              <span>{ROLE_LABEL[r]}</span>
              <span className="text-xs text-muted-foreground">{roleHints[r]}</span>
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
  )
}

function RemoveButton({
  rowKey,
  name,
  onRemove,
  disabled,
}: {
  rowKey: string
  name: string
  onRemove: () => void
  disabled: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="ghost"
          size="icon"
          data-remove={rowKey}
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
  )
}
