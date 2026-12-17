// „Freitexte“ (#707, spec Flow B, reading part): free-text lines grouped into similar spellings
// (`groupIngredientTexts`), each with its catalog suggestion. Sortable, with the top 20 as bars; no category filter,
// free texts have none.
import { useId, useMemo, useState } from 'react'
import { Carrot, ListChecks } from 'lucide-react'
import { Label } from '@postxl/ui-components'
import { addEntry, ignore, linkMembers, loadDraft, saveDraft, type CatalogDraftV1 } from '../../../admin/catalogDraft'
import { groupIngredientTexts, type IngredientGroup } from '../../../admin/ingredientGrouping'
import { userErrorText } from '../../../lib/errorMessage'
import { GroupRowsSkeleton } from '../../group/GroupRows'
import { EmptyState, ErrorState } from '../../StateCard'
import { AnalysisTable, type Header } from './AnalysisTable'
import { byText, sortRows, useAnalysisSort, type SortColumn } from './analysisSort'
import { TouchSwitch } from '../../TouchSwitch'
import { useRowDialogs } from '../useRowDialogs'
import { AssignDialog } from './AssignDialog'
import { GroupActions, type GroupAction } from './GroupActions'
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

type DialogTarget = { group: IngredientGroup; initialName: string | null; saveAliasDefault: boolean }

export function TextsView() {
  const state = useAnalysisData('texts')
  const sort = useAnalysisSort(TEXT_COLUMNS)
  const texts = state.status === 'ready' ? state.data : null
  const catalog = state.status === 'ready' ? state.catalog : null
  const groups = useMemo(() => (texts && catalog ? groupIngredientTexts(texts, catalog) : []), [texts, catalog])
  // The change list's draft (#702): stored on every action, so it outlives a reload.
  const [draft, setDraft] = useState(loadDraft)
  const change = (edit: (d: CatalogDraftV1) => CatalogDraftV1) => {
    const next = edit(draft)
    saveDraft(next)
    setDraft(next)
  }
  const [hideDone, setHideDone] = useState(true)
  const dialogs = useRowDialogs<'assign' | 'new', DialogTarget, string>((t) => t.group.key)
  const { dialog } = dialogs
  const hideDoneId = useId()

  const doneOf = (key: string): Done =>
    draft.links.some((l) => l.key === key) ? 'linked' : draft.ignored.includes(key) ? 'ignored' : null

  const act = (group: IngredientGroup, action: GroupAction) => {
    if (!catalog) return
    switch (action.kind) {
      case 'take':
        change((d) => linkMembers(d, group.members, action.ingredientName, { saveAlias: false, catalog }))
        return
      case 'assign':
        dialogs.open('assign', { group, initialName: action.initialName, saveAliasDefault: action.saveAliasDefault })
        return
      case 'new':
        dialogs.open('new', { group, initialName: null, saveAliasDefault: false })
        return
      case 'ignore':
        change((d) =>
          ignore(
            d,
            group.members.map((m) => m.key),
          ),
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
  if (groups.length === 0) return <EmptyState icon={Carrot} title="Keine Freitext-Zutaten – alles ist verknüpft." />

  const visible = hideDone ? groups.filter((g) => groupDone(g, doneOf) === null) : groups
  const rows = sortRows(visible, sort.column, sort.dir, byLead)
  const byLines = sort.column.key === 'lines'
  const menu = (g: IngredientGroup) => (
    <GroupActions group={g} onAction={(a) => act(g, a)} triggerRef={dialogs.triggerRef(g.key)} />
  )
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <TouchSwitch id={hideDoneId} checked={hideDone} onCheckedChange={setHideDone} />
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
              <TextGroupTableRow key={g.key} group={g} doneOf={doneOf} actions={menu(g)} />
            ))}
            phoneRows={rows.map((g) => (
              <TextGroupListItem key={g.key} group={g} doneOf={doneOf} actions={menu(g)} />
            ))}
          />
        </>
      )}
      {dialog?.kind === 'assign' && catalog && (
        <AssignDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          onCloseAutoFocus={dialogs.restoreFocus}
          group={dialog.target.group}
          draft={draft}
          catalog={catalog}
          initialName={dialog.target.initialName}
          saveAliasDefault={dialog.target.saveAliasDefault}
          onAssign={(name, saveAlias) => {
            change((d) => linkMembers(d, dialog.target.group.members, name, { saveAlias, catalog }))
            dialogs.close()
          }}
        />
      )}
      {dialog?.kind === 'new' && catalog && (
        <NewEntryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          onCloseAutoFocus={dialogs.restoreFocus}
          group={dialog.target.group}
          draft={draft}
          catalog={catalog}
          onSave={(entry) => {
            change((d) =>
              linkMembers(addEntry(d, entry), dialog.target.group.members, entry.name, { saveAlias: false, catalog }),
            )
            dialogs.close()
          }}
          onAssignInstead={(name) =>
            dialogs.open('assign', { group: dialog.target.group, initialName: name, saveAliasDefault: true })
          }
        />
      )}
    </div>
  )
}
