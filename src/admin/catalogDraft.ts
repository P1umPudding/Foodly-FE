// The draft of the catalog change list (#529, spec docs/superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md,
// „Änderungsliste (Format, Version 1)“). The admins collect new entries, aliases, links and ignored texts here; a
// worker turns the JSON into a backend PR. It never goes to our server and lives per device and browser; signing out
// clears it like every other `foodly.` key (`clearUserStorage`). Every
// function returns a new draft and leaves its input alone.
import { catalogForms } from '../glossary/plural'
import type { Ingredient, IngredientCategory } from '../api/protocol'
import type { IngredientGroupMember } from './ingredientGrouping'

export const DRAFT_STORAGE_KEY = 'foodly.admin.catalogDraft.v1'

export type DraftEntry = { name: string; plural: string | null; category: IngredientCategory; aliases: string[] }
export type DraftAlias = { ingredient: string; alias: string }
// `ingredient` is always a name (existing or from `newEntries`), never an id; `key` is the backend's, unchanged.
export type DraftLink = { key: string; ingredient: string; displayName: string | null; suffix: string | null }

export type CatalogDraftV1 = {
  version: 1
  createdAt: string
  newEntries: DraftEntry[]
  newAliases: DraftAlias[]
  links: DraftLink[]
  ignored: string[]
}

export type DraftItem =
  | { kind: 'entry'; name: string }
  | { kind: 'alias'; ingredient: string; alias: string }
  | { kind: 'link'; key: string }
  | { kind: 'ignored'; key: string }

type CatalogEntry = Pick<Ingredient, 'name' | 'plural' | 'aliases'>
type Member = Pick<IngredientGroupMember, 'key' | 'text' | 'lines' | 'core' | 'suffix' | 'hasAmount'>

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

export function emptyDraft(createdAt: string = nowIso()): CatalogDraftV1 {
  return { version: 1, createdAt, newEntries: [], newAliases: [], links: [], ignored: [] }
}

// --- Storage. Anything that isn't a valid v1 draft (an older format, broken JSON, blocked storage) is an empty one.

export function loadDraft(): CatalogDraftV1 {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY)
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    return isDraft(parsed) ? parsed : emptyDraft()
  } catch {
    return emptyDraft()
  }
}

export function saveDraft(draft: CatalogDraftV1): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, toJson(draft))
  } catch {
    // Blocked or full storage: the draft lives on in memory until the page closes.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
    // Blocked storage: nothing stored.
  }
}

const isString = (v: unknown): v is string => typeof v === 'string'
const isNullableString = (v: unknown) => v === null || isString(v)
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const arrayOf = (v: unknown, item: (x: unknown) => boolean) => Array.isArray(v) && v.every(item)

function isDraft(v: unknown): v is CatalogDraftV1 {
  return (
    isObject(v) &&
    v.version === 1 &&
    isString(v.createdAt) &&
    arrayOf(
      v.newEntries,
      (e) =>
        isObject(e) &&
        isString(e.name) &&
        isNullableString(e.plural) &&
        isString(e.category) &&
        arrayOf(e.aliases, isString),
    ) &&
    arrayOf(v.newAliases, (a) => isObject(a) && isString(a.ingredient) && isString(a.alias)) &&
    arrayOf(
      v.links,
      (l) =>
        isObject(l) &&
        isString(l.key) &&
        isString(l.ingredient) &&
        isNullableString(l.displayName) &&
        isNullableString(l.suffix),
    ) &&
    arrayOf(v.ignored, isString)
  )
}

// --- Edits

// What linking a group to `ingredientName` does about a synonym, for the dialogs to show before the click:
// `known` (already a spelling, `displayName` = its catalog alias or null), `inDraft` (stored before), `conflict`
// (another entry has the spelling; nothing is stored) or `new` (stored only with `saveAlias`). Null when the target is
// unknown or the group empty.
export type AliasPreview =
  | { state: 'known'; alias: string; displayName: string | null }
  | { state: 'inDraft'; alias: string }
  | { state: 'conflict'; alias: string; conflictWith: string }
  | { state: 'new'; alias: string }

const leadOf = (members: readonly Member[]) =>
  [...members].sort((a, b) => b.lines - a.lines || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0))[0]

const targetOf = (draft: CatalogDraftV1, ingredientName: string, catalog: readonly CatalogEntry[]) =>
  catalog.find((e) => same(e.name, ingredientName)) ?? draft.newEntries.find((e) => same(e.name, ingredientName))

export function aliasPreview(
  draft: CatalogDraftV1,
  members: readonly Member[],
  ingredientName: string,
  catalog: readonly CatalogEntry[],
): AliasPreview | null {
  const lead = leadOf(members)
  const target = targetOf(draft, ingredientName, catalog)
  if (!lead || !target) return null
  const alias = singular(lead.core, target)
  if (catalogForms(target).some((form) => same(form, alias)))
    return { state: 'known', alias, displayName: target.aliases?.find((a) => same(a, alias)) ?? null }
  const stored = draft.newAliases.find((a) => same(a.ingredient, target.name) && same(a.alias, alias))
  if (stored) return { state: 'inDraft', alias: stored.alias }
  const conflict = alias === '' ? null : validateName(alias, catalog, draft)
  if (conflict) return { state: 'conflict', alias, conflictWith: conflict.conflictWith }
  return { state: 'new', alias }
}

// Link a group's members to an entry (existing or new). A member with a leftover amount gets no link: its amount would
// be lost (spec, „Keine Verknüpfung bei Mengenresten“). Every link carries the lead spelling's Zusatz.
// Synonym rule (spec, „Synonyme“): is the lead's core already a spelling of the target, no new alias; the link shows an
// alias in its catalog spelling, a name or plural shows as is (`displayName` null). Otherwise `saveAlias` stores the
// core (singular) as a new alias and shows it, unless another entry already has that spelling (`validateName`); then,
// as without `saveAlias`, the link gets no `displayName`. An unknown `ingredientName` changes nothing: the list only
// names entries the catalog or the draft has.
export function linkMembers(
  draft: CatalogDraftV1,
  members: readonly Member[],
  ingredientName: string,
  { saveAlias, catalog }: { saveAlias: boolean; catalog: readonly CatalogEntry[] },
): CatalogDraftV1 {
  const lead = leadOf(members)
  const target = targetOf(draft, ingredientName, catalog)
  const preview = aliasPreview(draft, members, ingredientName, catalog)
  if (!lead || !target || !preview) return draft
  const name = target.name

  let next = draft
  let displayName: string | null = null
  if (preview.state === 'known') displayName = preview.displayName
  else if (preview.state === 'inDraft') displayName = preview.alias
  else if (preview.state === 'new' && saveAlias && preview.alias !== '') {
    const core = preview.alias
    displayName = core
    const entry = draft.newEntries.find((e) => same(e.name, name))
    next = entry
      ? {
          ...next,
          newEntries: next.newEntries.map((e) => (e === entry ? { ...e, aliases: [...e.aliases, core] } : e)),
        }
      : { ...next, newAliases: [...next.newAliases, { ingredient: name, alias: core }] }
  }

  const linked = members.filter((m) => !m.hasAmount)
  const keys = new Set(linked.map((m) => m.key))
  return {
    ...next,
    links: [
      ...next.links.filter((l) => !keys.has(l.key)),
      ...linked.map((m) => ({ key: m.key, ingredient: name, displayName, suffix: lead.suffix })),
    ],
    ignored: next.ignored.filter((key) => !keys.has(key)),
  }
}

// A core in the singular where the target's own plural shows how: „Haushaltszwiebeln“ for Zwiebel/Zwiebeln becomes
// „Haushaltszwiebel“. Anything else stays as written; the grouping already took the singular for new entries.
function singular(core: string, target: CatalogEntry | DraftEntry | undefined): string {
  const trimmed = core.trim()
  const plural = target?.plural?.trim()
  if (!target || !plural || same(plural, target.name)) return trimmed
  const lower = trimmed.toLowerCase()
  if (!lower.endsWith(plural.toLowerCase())) return trimmed
  const head = trimmed.slice(0, trimmed.length - plural.length)
  return head === '' ? target.name : head + target.name.toLowerCase()
}

// A new entry; one with the same name (any case) is replaced.
export function addEntry(draft: CatalogDraftV1, entry: DraftEntry): CatalogDraftV1 {
  const clean: DraftEntry = {
    name: entry.name.trim(),
    plural: entry.plural?.trim() || null,
    category: entry.category,
    aliases: entry.aliases.map((a) => a.trim()).filter(Boolean),
  }
  return { ...draft, newEntries: [...draft.newEntries.filter((e) => !same(e.name, clean.name)), clean] }
}

// Ignored texts drop out of the analysis; a link they had goes.
export function ignore(draft: CatalogDraftV1, keys: readonly string[]): CatalogDraftV1 {
  const drop = new Set(keys)
  return {
    ...draft,
    links: draft.links.filter((l) => !drop.has(l.key)),
    ignored: [...draft.ignored, ...keys.filter((k, i) => !draft.ignored.includes(k) && keys.indexOf(k) === i)],
  }
}

// Removing an entry takes its aliases and links along (they'd name something that no longer comes); removing an alias
// (from `newAliases` or a new entry's `aliases`) takes it off the links that showed it, as only a stored alias may be a
// `displayName`.
export function removeItem(draft: CatalogDraftV1, item: DraftItem): CatalogDraftV1 {
  switch (item.kind) {
    case 'entry':
      return {
        ...draft,
        newEntries: draft.newEntries.filter((e) => !same(e.name, item.name)),
        newAliases: draft.newAliases.filter((a) => !same(a.ingredient, item.name)),
        links: draft.links.filter((l) => !same(l.ingredient, item.name)),
      }
    case 'alias':
      return {
        ...draft,
        newAliases: draft.newAliases.filter((a) => !(same(a.ingredient, item.ingredient) && same(a.alias, item.alias))),
        newEntries: draft.newEntries.map((e) =>
          same(e.name, item.ingredient) ? { ...e, aliases: e.aliases.filter((a) => !same(a, item.alias)) } : e,
        ),
        links: draft.links.map((l) =>
          same(l.ingredient, item.ingredient) && l.displayName !== null && same(l.displayName, item.alias)
            ? { ...l, displayName: null }
            : l,
        ),
      }
    case 'link':
      return { ...draft, links: draft.links.filter((l) => l.key !== item.key) }
    case 'ignored':
      return { ...draft, ignored: draft.ignored.filter((k) => k !== item.key) }
  }
}

export function isDone(draft: CatalogDraftV1, key: string): boolean {
  return draft.links.some((l) => l.key === key) || draft.ignored.includes(key)
}

// --- Checks and views

export type NameConflict = { conflictWith: string; as: 'name' | 'plural' | 'alias' }

// Whether a name, plural or alias for the draft is already taken, case-insensitive, in the catalog or the draft
// (spec, „Prüfung beim Eintragen“). `conflictWith` names the entry that has it.
export function validateName(
  name: string,
  catalog: readonly CatalogEntry[],
  draft: CatalogDraftV1,
): NameConflict | null {
  if (name.trim() === '') return null
  for (const entry of [...catalog, ...draft.newEntries]) {
    if (same(entry.name, name)) return { conflictWith: entry.name, as: 'name' }
    if (entry.plural && same(entry.plural, name)) return { conflictWith: entry.name, as: 'plural' }
    if (entry.aliases?.some((a) => same(a, name))) return { conflictWith: entry.name, as: 'alias' }
  }
  const alias = draft.newAliases.find((a) => same(a.alias, name))
  return alias ? { conflictWith: alias.ingredient, as: 'alias' } : null
}

export type DraftSummary = { newEntries: number; newAliases: number; lines: number; recipesUpTo: number }

// The bar's „3 neue Einträge, 7 Synonyme, 41 Zeilen in bis zu 29 Rezepten“: aliases count those of new entries too;
// lines and recipes add up the linked keys of `texts` (the backend's numbers), so a recipe may count twice.
export function summary(
  draft: CatalogDraftV1,
  texts: readonly { key: string; lines: number; recipes: number }[],
): DraftSummary {
  const linked = new Set(draft.links.map((l) => l.key))
  const counted = texts.filter((t) => linked.has(t.key))
  return {
    newEntries: draft.newEntries.length,
    newAliases: draft.newAliases.length + draft.newEntries.reduce((sum, e) => sum + e.aliases.length, 0),
    lines: counted.reduce((sum, t) => sum + t.lines, 0),
    recipesUpTo: counted.reduce((sum, t) => sum + t.recipes, 0),
  }
}

// Drop links and ignored texts whose key no longer comes from the backend (linked or deleted since).
export function prune(
  draft: CatalogDraftV1,
  currentKeys: Iterable<string>,
): { draft: CatalogDraftV1; removed: number } {
  const current = new Set(currentKeys)
  const links = draft.links.filter((l) => current.has(l.key))
  const ignored = draft.ignored.filter((k) => current.has(k))
  const removed = draft.links.length - links.length + draft.ignored.length - ignored.length
  return { draft: removed === 0 ? draft : { ...draft, links, ignored }, removed }
}

// The list as the worker gets it: two spaces, the keys in the spec's order whatever order the objects have.
export function toJson(draft: CatalogDraftV1): string {
  const ordered = {
    version: draft.version,
    createdAt: draft.createdAt,
    newEntries: draft.newEntries.map((e) => ({
      name: e.name,
      plural: e.plural,
      category: e.category,
      aliases: e.aliases,
    })),
    newAliases: draft.newAliases.map((a) => ({ ingredient: a.ingredient, alias: a.alias })),
    links: draft.links.map((l) => ({
      key: l.key,
      ingredient: l.ingredient,
      displayName: l.displayName,
      suffix: l.suffix,
    })),
    ignored: draft.ignored,
  }
  return JSON.stringify(ordered, null, 2)
}
