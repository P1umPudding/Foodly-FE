// The editor's working copy of a recipe. Deliberately NOT the wire shape:
//
//  - every row carries a client-side `key` instead of a server id, because
//    PUT /recipes/{id} deletes and re-inserts nested rows — server ids change on
//    every save, so they cannot identify a row the user is editing;
//  - `sizeMode` makes the sizeNumber/sizeText either-or explicit rather than
//    leaving the UI to infer it from nulls;
//  - text fields are '' rather than null, so inputs stay controlled.

import { SERVINGS_LIMITS, formatSize, round2 } from '../cook/size'
import { joinAmount, splitAmount } from './amount'
import { shownName, type Countable } from '../glossary/plural'
import { amountUpper } from '../api/views'
import { sameTag } from '../api/tags'
import { TAG_TOKEN } from '../lib/tagTokens'
import type { CreateRecipe, ImageRef, IngredientId, Recipe, TagId } from '../api/protocol'

export type DraftIngredient = {
  key: number
  ingredient: IngredientId | null // catalog hit …
  text: string // … or free text; at least one must be set to survive the save
  amount: string // prefix included ("ca. 800"), split again on save
  unit: string
  displayName: string | null // the alias a catalog row was picked by (#608), null on free text
}

export type DraftStep = { key: number; text: string }
export type DraftNote = { key: number; text: string }

export type DraftSection = {
  key: number
  name: string
  ingredients: DraftIngredient[]
  steps: DraftStep[]
}

export type SizeMode = 'portions' | 'text'

export type Draft = {
  name: string
  source: string
  workMinutes: number | null
  overallMinutes: number | null
  sizeMode: SizeMode
  // NaN while the field holds no number.
  sizeNumber: number | null
  // Only for a recipe that came with more portions than the field takes (1200 cookies): its own count stays valid.
  sizeMax?: number
  sizeText: string
  sizeNote: string
  tags: TagId[]
  notes: DraftNote[]
  mainImage: ImageRef | null
  images: ImageRef[]
  sections: DraftSection[]
  // Never edited, but kept: PUT is a full replace, so dropping it would wipe the
  // string, and the detail page still falls back to it for old recipes without
  // workMinutes/overallMinutes.
  time: string | null
}

let counter = 0
export const nextKey = () => ++counter

export function newIngredient(): DraftIngredient {
  return { key: nextKey(), ingredient: null, text: '', amount: '', unit: '', displayName: null }
}

export function newStep(): DraftStep {
  return { key: nextKey(), text: '' }
}

export function newNote(): DraftNote {
  return { key: nextKey(), text: '' }
}

export function newSection(): DraftSection {
  return { key: nextKey(), name: '', ingredients: [newIngredient()], steps: [newStep()] }
}

export function emptyDraft(): Draft {
  return {
    name: '',
    source: '',
    workMinutes: null,
    overallMinutes: null,
    sizeMode: 'portions',
    sizeNumber: null,
    sizeText: '',
    sizeNote: '',
    tags: [],
    notes: [],
    mainImage: null,
    images: [],
    sections: [newSection()],
    time: null,
  }
}

// What a draft takes from a recipe; an export file's has no more than that (#647).
export type RecipeContent = Omit<
  Recipe,
  | 'id'
  | 'rating'
  | 'owner'
  | 'editors'
  | 'viewers'
  | 'editorGroups'
  | 'viewerGroups'
  | 'categoryShare'
  | 'myRole'
  | 'myAccessSince'
  | 'syncVersion'
>

export function toDraft(recipe: RecipeContent): Draft {
  return {
    name: recipe.name,
    source: recipe.source ?? '',
    workMinutes: recipe.workMinutes,
    overallMinutes: recipe.overallMinutes,
    sizeMode: recipe.sizeNumber !== null ? 'portions' : 'text',
    sizeNumber: recipe.sizeNumber,
    ...(recipe.sizeNumber !== null && recipe.sizeNumber > SERVINGS_LIMITS.max && { sizeMax: recipe.sizeNumber }),
    sizeText: recipe.sizeText ?? '',
    sizeNote: recipe.sizeNote ?? '',
    tags: [...recipe.tags],
    notes: recipe.notes.map((text) => ({ key: nextKey(), text })),
    mainImage: recipe.mainImage,
    images: [...recipe.images],
    time: recipe.time,
    sections: recipe.sections.map((section) => ({
      key: nextKey(),
      name: section.name ?? '',
      steps: section.steps.map((text) => ({ key: nextKey(), text })),
      ingredients: section.ingredients.map((line) => ({
        key: nextKey(),
        ingredient: line.ingredient?.id ?? null,
        text: line.text ?? '',
        amount: joinAmount(line.amountPrefix ?? '', line.amount ?? ''),
        unit: line.unit ?? '',
        displayName: line.displayName ?? null,
      })),
    })),
  }
}

// Empty stays allowed (no size given); text mode drops the number on save anyway.
// A note without a number would have nothing to stand next to.
export function sizeNumberError(
  draft: Pick<Draft, 'sizeMode' | 'sizeNumber' | 'sizeMax'> & Partial<Pick<Draft, 'sizeNote'>>,
): string | null {
  if (draft.sizeMode !== 'portions') return null
  const { min, max } = SERVINGS_LIMITS
  const n = draft.sizeNumber
  if (n === null) return draft.sizeNote?.trim() ? 'Zur Form gehört eine Anzahl Portionen.' : null
  if (n >= min && n <= Math.max(max, draft.sizeMax ?? 0)) return null
  return `Bitte eine Zahl von ${formatSize(min)} bis ${max} eingeben.`
}

const orNull = (s: string): string | null => (s.trim() === '' ? null : s.trim())

export function toCreateRecipe(draft: Draft): CreateRecipe {
  return {
    name: draft.name.trim(),
    tags: draft.tags,
    source: orNull(draft.source),
    time: draft.time,
    workMinutes: draft.workMinutes,
    overallMinutes: draft.overallMinutes,
    sizeNumber: draft.sizeMode === 'portions' && draft.sizeNumber !== null ? round2(draft.sizeNumber) : null,
    sizeText: orNull(draft.sizeText),
    sizeNote: draft.sizeMode === 'portions' ? orNull(draft.sizeNote) : null,
    notes: draft.notes.map((n) => n.text.trim()).filter((t) => t !== ''),
    mainImage: draft.mainImage?.id ?? null,
    images: draft.images.map((image) => image.id),
    sections: draft.sections.map((section) => ({
      name: orNull(section.name),
      steps: section.steps.map((s) => s.text.trim()).filter((t) => t !== ''),
      // A row with neither an ingredient nor text is a 422 server-side; an empty
      // trailing row is normal while typing, so drop it instead of failing.
      ingredients: section.ingredients
        .filter((line) => line.ingredient !== null || line.text.trim() !== '')
        .map((line) => {
          const { amountPrefix, amount } = splitAmount(line.amount)
          return {
            ingredient: line.ingredient,
            text: orNull(line.text),
            amount: orNull(amount),
            amountPrefix: orNull(amountPrefix),
            unit: orNull(line.unit),
            displayName: line.ingredient === null ? null : (line.displayName ?? null),
          }
        }),
    })),
  }
}

export function move<T extends { key: number }>(rows: T[], key: number, delta: -1 | 1): T[] {
  const from = rows.findIndex((r) => r.key === key)
  const to = from + delta
  if (from === -1 || to < 0 || to >= rows.length) return rows
  const next = [...rows]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

export const isBlank = (line: DraftIngredient) =>
  line.ingredient === null && [line.text, line.amount, line.unit].every((v) => v.trim() === '')

// The phone's reading row (#217), split like `ingredientParts` for the detail page. `amount` already carries the prefix
// ("ca. 800"), so it is not joined with one again. On a catalog row `text` is the Zusatz, on a free-text row the name.
export function draftLineParts(
  line: DraftIngredient,
  byId: Record<IngredientId, Countable | undefined>,
): { quantity: string; name: string; extra: string } {
  const quantity = [line.amount, line.unit]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' ')
  if (line.ingredient === null) return { quantity, name: line.text.trim(), extra: '' }
  const entry = byId[line.ingredient]
  const name = entry
    ? shownName(line.displayName, entry, amountUpper(splitAmount(line.amount).amount), line.unit)
    : (line.displayName ?? '')
  return { quantity, name, extra: line.text.trim() }
}

// "Mehrere einfügen": the empty placeholder row a new section starts with is replaced, not left above the pasted rows.
export function appendIngredients(rows: DraftIngredient[], added: Omit<DraftIngredient, 'key'>[]): DraftIngredient[] {
  let end = rows.length
  while (end > 0 && isBlank(rows[end - 1])) end--
  return [...rows.slice(0, end), ...added.map((line) => ({ ...newIngredient(), ...line }))]
}

// Another variant of a recipe tag (#773): on the recipe's tags and in every token of its texts, `{X}` stays `{X}` and
// `{!X}` stays `{!X}`. A variant already on the recipe isn't added twice.
export function replaceTag(draft: Draft, from: TagId, to: TagId): Draft {
  const text = (value: string) =>
    value.replace(TAG_TOKEN, (full, bang: string, id: string) => (sameTag(id, from) ? `{${bang}${to}}` : full))
  const present = draft.tags.some((t) => !sameTag(t, from) && sameTag(t, to))
  return {
    ...draft,
    name: text(draft.name),
    source: text(draft.source),
    sizeText: text(draft.sizeText),
    sizeNote: text(draft.sizeNote),
    time: draft.time === null ? null : text(draft.time),
    tags: present ? draft.tags.filter((t) => !sameTag(t, from)) : draft.tags.map((t) => (sameTag(t, from) ? to : t)),
    notes: draft.notes.map((note) => ({ ...note, text: text(note.text) })),
    sections: draft.sections.map((section) => ({
      ...section,
      name: text(section.name),
      ingredients: section.ingredients.map((line) => ({
        ...line,
        text: text(line.text),
        amount: text(line.amount),
        unit: text(line.unit),
      })),
      steps: section.steps.map((step) => ({ ...step, text: text(step.text) })),
    })),
  }
}

// Applied to the current draft per finished upload, so a batch of uploads (or an edit made meanwhile) never works
// from a stale copy. The image goes to the end; position 1 is the main image (the Titelbild, #523), so an older
// recipe with images but no main one gets its first image as main.
export function addImage<T extends Pick<Draft, 'mainImage' | 'images'>>(draft: T, image: ImageRef): T {
  const [mainImage, ...images] = [...(draft.mainImage === null ? [] : [draft.mainImage]), ...draft.images, image]
  return { ...draft, mainImage, images }
}
