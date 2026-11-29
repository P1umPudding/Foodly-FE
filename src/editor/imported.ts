// A new recipe started from something outside the editor: the photo review (#359) or the URL import (#358). It
// reaches /recipes/new as router state `{ imported }` and the editor reads it once as its starting draft; nothing is
// saved before „Anlegen“.
import type { Nutrition } from '../api/protocol'
import { emptyDraft, nextKey } from './draft'
import type { Draft } from './draft'

export type ImportInfo = { kind: 'photo' | 'url'; source?: string }

export type ImportedDraft = {
  // Only what the import found; the rest comes from an empty draft.
  draft: Partial<Draft>
  // URL imports may bring it (schema.org); the editor has no field for it yet.
  nutrition?: Nutrition | null
  info: ImportInfo
}

export const importedState = (imported: ImportedDraft) => ({ imported })

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const wellFormedSection = (s: unknown) => isObject(s) && Array.isArray(s.ingredients) && Array.isArray(s.steps)

// History state survives a reload, the key counter doesn't, so every row gets a fresh key. Anything not shaped like
// an import is ignored (null): an old or foreign state must not crash the editor.
export function readImported(state: unknown): ImportedDraft | null {
  const imported = isObject(state) ? state.imported : undefined
  if (!isObject(imported) || !isObject(imported.draft) || !isObject(imported.info)) return null
  const { draft } = imported
  if (draft.name !== undefined && typeof draft.name !== 'string') return null
  if (draft.notes !== undefined && !Array.isArray(draft.notes)) return null
  if (draft.sections !== undefined && !(Array.isArray(draft.sections) && draft.sections.every(wellFormedSection)))
    return null
  return imported as unknown as ImportedDraft
}

export function draftFromImported(imported: ImportedDraft): Draft {
  const base = emptyDraft()
  const { notes, sections, ...rest } = imported.draft
  return {
    ...base,
    ...rest,
    notes: notes?.map((n) => ({ ...n, key: nextKey() })) ?? base.notes,
    sections:
      sections && sections.length > 0
        ? sections.map((section) => ({
            ...section,
            key: nextKey(),
            ingredients: section.ingredients.map((i) => ({ ...i, key: nextKey() })),
            steps: section.steps.map((st) => ({ ...st, key: nextKey() })),
          }))
        : base.sections,
  }
}
