// „Freitexte“ (#707, spec Flow B, reading part): free-text lines grouped into similar spellings
// (`groupIngredientTexts`), each with its catalog suggestion. Sortable, with the top 20 as bars; no category filter,
// free texts have none.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Carrot, ListChecks, MoveRight, Split } from 'lucide-react'
import { Label, toast } from '@postxl/ui-components'
import {
  addEntry,
  ignore,
  linkMembers,
  loadDraft,
  prune,
  saveDraft,
  type CatalogDraftV1,
} from '../../../admin/catalogDraft'
import {
  groupIngredientTexts,
  type IngredientGroup,
  type IngredientGroupMember,
  type Placement,
} from '../../../admin/ingredientGrouping'
import { userErrorText } from '../../../lib/errorMessage'
import { GroupRowsSkeleton } from '../../group/GroupRows'
import { EmptyState, ErrorState } from '../../StateCard'
import { AnalysisTable, type Header } from './AnalysisTable'
import { byText, sortRows, useAnalysisSort, type SortColumn } from './analysisSort'
import { TouchSwitch } from '../../TouchSwitch'
import { AdminRowMenu } from '../AdminRowMenu'
import { useRowDialogs } from '../useRowDialogs'
import { AssignDialog } from './AssignDialog'
import { DraftBar } from './DraftBar'
import { GroupActions, type GroupAction } from './GroupActions'
import { MoveDialog } from './MoveDialog'
import { NewEntryDialog } from './NewEntryDialog'
import { TextGroupListItem, TextGroupTableRow, groupDone, type Done } from './TextGroupRow'
import { UsageBars } from './UsageBars'
import { useAnalysisData } from './useAnalysisData'

export const TEXT_COLUMNS: SortColumn<IngredientGroup>[] = [
  { key: 'text', label: 'Freitext', numeric: false, compare: (a, b) => byText(a.lead.text, b.lead.text) },
  { key: 'lines', label: 'Zeilen', numeric: true, compare: (a, b) => a.lines - b.lines },
  { key: 'recipes', label: 'Rezepte', numeric: true, compare: (a, b) => a.recipesUpTo - b.recipesUpTo },
  {
    key: 'unit',
    label: 'Einheit',
    numeric: false,
    compare: (a, b) => byText(a.topUnit ?? '', b.topUnit ?? ''),
    missing: (g) => g.topUnit === null,
  },
]

const HEADERS: Header<IngredientGroup>[] = [
  ...TEXT_COLUMNS.map((c) => ({ key: c.key, label: c.label, numeric: c.numeric, sort: c })),
  { key: 'suggestion', label: 'Vorschlag' },
  { key: 'actions', label: 'Aktionen', hiddenLabel: true, className: 'w-10' },
]

export const byLead = (a: IngredientGroup, b: IngredientGroup) =>
  byText(a.lead.text, b.lead.text) || byText(a.key, b.key)

type DialogTarget = {
  group: IngredientGroup
  // „Verschieben“ of one spelling (from its own ⋯, or the group's when it is the only one)
  member?: IngredientGroupMember
  initialName: string | null
  saveAliasDefault: boolean
}

const memberTrigger = (m: IngredientGroupMember) => `m:${m.key}`

export function TextsView() {
  const state = useAnalysisData('texts')
  const sort = useAnalysisSort(TEXT_COLUMNS)
  const texts = state.status === 'ready' ? state.data : null
  const catalog = state.status === 'ready' ? state.catalog : null
  // Auftrennen and Verschieben (#709) hold only for the running view: a reload groups anew.
  const [placement, setPlacement] = useState<Placement>(new Map())
  const splits = useRef(0)
  const groups = useMemo(
    () => (texts && catalog ? groupIngredientTexts(texts, catalog, placement) : []),
    [texts, catalog, placement],
  )
  // The change list's draft (#702): stored on every action, so it outlives a reload.
  const [draft, setDraft] = useState(loadDraft)
  const store = (next: CatalogDraftV1) => {
    saveDraft(next)
    setDraft(next)
  }
  // On every load: links and ignored texts whose key the backend no longer sends were done (linked or deleted since).
  // Idempotent, so a second run (Strict Mode, a retry) removes nothing and says nothing.
  useEffect(() => {
    if (!texts) return
    const { draft: next, removed } = prune(
      loadDraft(),
      texts.map((t) => t.key),
    )
    if (removed === 0) return
    store(next)
    toast(
      removed === 1
        ? '1 Punkt war schon erledigt und wurde entfernt.'
        : `${removed} Punkte waren schon erledigt und wurden entfernt.`,
    )
  }, [texts])
  const hideDoneRef = useRef<HTMLButtonElement>(null)
  const emptyRef = useRef<HTMLDivElement>(null)
  // After an action: say what happened (the row may vanish, „Erledigte ausblenden“), and give the focus a place when
  // the row's ⋯ is gone.
  const change = (group: IngredientGroup, edit: (d: CatalogDraftV1) => CatalogDraftV1, done: string) => {
    const next = edit(draft)
    store(next)
    const open = group.members.filter((m) => !next.links.some((l) => l.key === m.key) && !next.ignored.includes(m.key))
    if (open.length === group.members.length) toast('Nichts verknüpft: Jede Schreibweise enthält eine Menge.')
    else toast(done)
    if (hideDone && open.length === 0) setTimeout(() => hideDoneRef.current?.focus())
  }
  const [hideDone, setHideDone] = useState(true)
  const dialogs = useRowDialogs<'assign' | 'new' | 'move', DialogTarget, string>((t) =>
    t.member && t.group.members.length > 1 ? memberTrigger(t.member) : t.group.bucket,
  )
  const { dialog } = dialogs
  dialogs.fallback.current = hideDoneRef.current
  // „Stattdessen zuordnen“ swaps the dialogs; the leaving one must not send the focus back to the row first.
  const swapping = useRef(false)
  // After „Verschieben“ the spelling's ⋯ is gone: the focus goes to the ⋯ of the group it joined.
  const movedTo = useRef<string | null>(null)
  const restoreFocus = (e: Event) => {
    if (movedTo.current !== null) {
      e.preventDefault()
      dialogs.focus(movedTo.current)
      movedTo.current = null
      return
    }
    if (swapping.current) {
      swapping.current = false
      e.preventDefault()
      return
    }
    dialogs.restoreFocus(e)
  }
  const hideDoneId = useId()

  const doneOf = (key: string): Done =>
    draft.links.some((l) => l.key === key) ? 'linked' : draft.ignored.includes(key) ? 'ignored' : null

  const place = (member: IngredientGroupMember, bucket: string) =>
    setPlacement((p) => new Map(p).set(member.key, bucket))

  const split = (member: IngredientGroupMember) => {
    // A bucket of its own each time: splitting a spelling out of a group it was split into before must still work.
    const bucket = `s:${member.key}:${++splits.current}`
    place(member, bucket)
    toast(
      hideDone && doneOf(member.key) !== null
        ? `„${member.text}“ ist jetzt eine eigene Gruppe, erledigt und ausgeblendet.`
        : `„${member.text}“ ist jetzt eine eigene Gruppe.`,
    )
    // Its ⋯ in the opened group is gone; the new group's ⋯ takes the focus (or the switch, when the group is hidden).
    setTimeout(() => dialogs.focus(bucket))
  }

  // A partly done group acts on its open spellings only: what is done stays as decided (after a reload, #709).
  const openPart = (group: IngredientGroup): IngredientGroup =>
    groupDone(group, doneOf) === 'partial'
      ? { ...group, members: group.members.filter((m) => doneOf(m.key) === null) }
      : group

  const act = (whole: IngredientGroup, action: GroupAction) => {
    if (!catalog) return
    const group = openPart(whole)
    switch (action.kind) {
      case 'take':
        change(
          group,
          (d) => linkMembers(d, group.members, action.ingredientName, { saveAlias: false, catalog }),
          `„${group.lead.text}“ → ${action.ingredientName} in der Änderungsliste.`,
        )
        return
      case 'assign':
        dialogs.open('assign', { group, initialName: action.initialName, saveAliasDefault: action.saveAliasDefault })
        return
      case 'new':
        dialogs.open('new', { group, initialName: null, saveAliasDefault: false })
        return
      case 'move':
        dialogs.open('move', { group, member: group.lead, initialName: null, saveAliasDefault: false })
        return
      case 'ignore':
        change(
          group,
          (d) =>
            ignore(
              d,
              group.members.map((m) => m.key),
            ),
          `„${group.lead.text}“ ignoriert.`,
        )
    }
  }

  if (state.status === 'loading')
    return (
      <div aria-busy>
        <GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />
      </div>
    )
  if (state.status === 'error')
    return (
      <ErrorState
        title="Freitexte konnten nicht geladen werden"
        description={userErrorText(state.error)}
        onRetry={state.retry}
      />
    )
  const bar = (
    <DraftBar
      draft={draft}
      texts={texts ?? []}
      onChange={store}
      onDiscarded={() => (hideDoneRef.current ?? emptyRef.current)?.focus()}
    />
  )
  // The bar stays when nothing is left to do: after a deploy the draft still waits for „Verwerfen“ (spec, Flow C).
  if (groups.length === 0)
    return (
      <div className="flex flex-col gap-3">
        {bar}
        {/* Focusable for after „Verwerfen“, when the bar was the last thing to focus here. */}
        <div ref={emptyRef} tabIndex={-1} className="outline-none">
          <EmptyState icon={Carrot} title="Keine Freitext-Zutaten – alles ist verknüpft." />
        </div>
      </div>
    )

  const visible = hideDone
    ? groups.filter((g) => {
        const done = groupDone(g, doneOf)
        return done === null || done === 'partial'
      })
    : groups
  const rows = sortRows(visible, sort.column, sort.dir, byLead)
  const byLines = sort.column.key === 'lines'
  const menu = (g: IngredientGroup) => (
    <GroupActions group={g} onAction={(a) => act(g, a)} triggerRef={dialogs.triggerRef(g.bucket)} />
  )
  const memberMenu = (g: IngredientGroup) => (m: IngredientGroupMember) => (
    <AdminRowMenu
      label={m.text}
      ariaLabel={`Aktionen für die Schreibweise „${m.text}“`}
      disabled={false}
      triggerRef={dialogs.triggerRef(memberTrigger(m))}
      items={[
        // Not `immediate`: the ⋯ the menu would give the focus back to is gone, `split` places it.
        { label: 'Auftrennen', icon: Split, onSelect: () => split(m) },
        {
          label: 'Verschieben …',
          icon: MoveRight,
          onSelect: () => dialogs.open('move', { group: g, member: m, initialName: null, saveAliasDefault: false }),
        },
      ]}
    />
  )
  return (
    <div className="flex flex-col gap-3">
      {bar}
      <div className="flex items-center gap-2">
        <TouchSwitch ref={hideDoneRef} id={hideDoneId} checked={hideDone} onCheckedChange={setHideDone} />
        <Label htmlFor={hideDoneId} className="leading-[inherit]">
          Erledigte ausblenden
        </Label>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title="Alle Freitexte sind erledigt."
          description="Sie stehen in der Änderungsliste oder sind ignoriert."
          compact
        />
      ) : (
        <>
          <UsageBars
            title={byLines ? 'Top 20 nach Zeilen' : 'Top 20 nach Rezepten (bis zu)'}
            bars={rows.map((g) => ({ id: g.key, label: g.lead.text, value: byLines ? g.lines : g.recipesUpTo }))}
          />
          <AnalysisTable
            label="Freitext-Gruppen"
            headers={HEADERS}
            sort={sort}
            desktopRows={rows.map((g) => (
              <TextGroupTableRow
                key={g.bucket}
                group={g}
                doneOf={doneOf}
                actions={menu(g)}
                memberActions={memberMenu(g)}
              />
            ))}
            phoneRows={rows.map((g) => (
              <TextGroupListItem
                key={g.bucket}
                group={g}
                doneOf={doneOf}
                actions={menu(g)}
                memberActions={memberMenu(g)}
              />
            ))}
          />
        </>
      )}
      {dialog?.kind === 'assign' && catalog && (
        <AssignDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          onCloseAutoFocus={restoreFocus}
          group={dialog.target.group}
          draft={draft}
          catalog={catalog}
          initialName={dialog.target.initialName}
          saveAliasDefault={dialog.target.saveAliasDefault}
          onAssign={(name, saveAlias) => {
            change(
              dialog.target.group,
              (d) => linkMembers(d, dialog.target.group.members, name, { saveAlias, catalog }),
              `„${dialog.target.group.lead.text}“ → ${name} in der Änderungsliste.`,
            )
            dialogs.close()
          }}
        />
      )}
      {dialog?.kind === 'move' && dialog.target.member && (
        <MoveDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          onCloseAutoFocus={restoreFocus}
          member={dialog.target.member}
          groups={groups.filter((g) => g.bucket !== dialog.target.group.bucket)}
          onMove={(target) => {
            const member = dialog.target.member
            if (!member) return
            place(member, target.bucket)
            toast(`„${member.text}“ nach „${target.lead.text}“ verschoben.`)
            movedTo.current = target.bucket
            dialogs.close()
          }}
        />
      )}
      {dialog?.kind === 'new' && catalog && (
        <NewEntryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          onCloseAutoFocus={restoreFocus}
          group={dialog.target.group}
          draft={draft}
          catalog={catalog}
          onSave={(entry) => {
            change(
              dialog.target.group,
              (d) =>
                linkMembers(addEntry(d, entry), dialog.target.group.members, entry.name, { saveAlias: false, catalog }),
              `Neuer Eintrag „${entry.name}“ in der Änderungsliste.`,
            )
            dialogs.close()
          }}
          onAssignInstead={(name) => {
            swapping.current = true
            dialogs.switchTo('assign', { group: dialog.target.group, initialName: name, saveAliasDefault: true })
          }}
        />
      )}
    </div>
  )
}
