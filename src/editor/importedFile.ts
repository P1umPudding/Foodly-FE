// Recipes from a file (#647) as imports: our own export, schema.org from a recipe app, or a saved web page.
// Ids in a file only hold on the server it came from, so ingredients and tags are found by name.
import type { Ingredient, IngredientId, Tag, TagId, UserId } from '../api/protocol'
import {
  canonicalTagName,
  findTag,
  parseTagId,
  sameTag,
  tagIdFor,
  tagKey,
  tagLength,
  tagName,
  TAG_MAX_LENGTH,
  TAG_ICON_REF,
} from '../api/tags'
import type { ExportedRecipe } from '../export/foodlyFormat'
import type { ImportedRecipe } from '../import/jsonLd'
import { isAlias } from '../glossary/plural'
import { TAG_TOKEN } from '../lib/tagTokens'
import { SERVINGS_LIMITS } from '../cook/size'
import { newNote, toDraft } from './draft'
import { importedFromRecipe, type ImportedDraft } from './imported'
import { matchCatalog } from './ingredientLine'

// `me`: whose rating in a Foodly export is the own one (#831).
export type ImportCatalog = { tags: readonly Tag[]; ingredients: readonly Ingredient[]; me: UserId | null }

export function importedFromExport(recipe: ExportedRecipe, catalog: ImportCatalog): ImportedDraft {
  const { ids: tags, rejected } = tagsFor(recipe.tags, catalog.tags)
  // Texts name their tags by id (`{Vegan}`): they follow the tag they get here. One that is no tag here stays readable
  // as its name; one with a symbol shows without being a tag.
  const retag = (text: string) =>
    text.replace(TAG_TOKEN, (_token, bang: string, id: string) => {
      const here = tags.get(id) ?? existingTag(id, catalog.tags)
      const { name, icon } = parseTagId(here ?? portable(id))
      return here !== undefined || icon !== null ? `{${bang}${tagIdFor(name, icon)}}` : name
    })
  // Old recipes may have less than the editor takes (0.25 portions); more than its 999 stays, as in a saved recipe.
  const sizeError = recipe.sizeNumber !== null && recipe.sizeNumber < SERVINGS_LIMITS.min
  const here = {
    ...recipe,
    name: retag(recipe.name),
    sizeNumber: sizeError ? null : recipe.sizeNumber,
    sizeText: sizeError
      ? [`${recipe.sizeNumber} ${retag(recipe.sizeText ?? 'Portionen')}`, recipe.sizeNote && retag(recipe.sizeNote)]
          .filter(Boolean)
          .join(' · ')
      : recipe.sizeText && retag(recipe.sizeText),
    sizeNote: recipe.sizeNote && retag(recipe.sizeNote),
    notes: recipe.notes.map(retag),
    mainImage: null,
    images: [],
    tags: distinct([...tags.values()]),
    sections: recipe.sections.map((section) => ({
      ...section,
      name: section.name && retag(section.name),
      steps: section.steps.map(retag),
      ingredients: section.ingredients.map((line) => {
        const text = line.text && retag(line.text)
        if (!line.ingredient) return { ...line, text }
        const { name } = line.ingredient
        // Only an alias this catalog has too: the server refuses any other.
        const alias = line.displayName ?? null
        const byName = matchCatalog(name, catalog.ingredients)
        // Named otherwise here, the entry may still know the spelling the line shows.
        const match =
          alias && (byName.ingredient === null || byName.text !== '')
            ? matchCatalog(alias, catalog.ingredients)
            : byName
        return match.ingredient !== null && match.text === ''
          ? {
              ...line,
              text,
              ingredient: { id: match.ingredient, name },
              displayName: aliasHere(catalog.ingredients, match.ingredient, alias) ?? match.displayName,
            }
          : { ...line, text: [alias || name, text].filter(Boolean).join(' '), ingredient: null, displayName: null }
      }),
    })),
  }
  const draft = toDraft(here)
  if (rejected.length > 0) draft.notes.push({ ...newNote(), text: rejectedNote(rejected) })
  const rating = recipe.rating.find(({ user }) => user === catalog.me)?.rating
  return {
    draft,
    nutrition: sizeError ? null : (recipe.nutrition ?? null),
    info: { kind: 'file' },
    ...(rating !== undefined && { rating }),
  }
}

function aliasHere(catalog: readonly Ingredient[], id: IngredientId, alias: string | null): string | null {
  const entry = catalog.find((i) => i.id === id)
  if (!entry || alias === null || !isAlias(entry, alias)) return null
  return entry.aliases?.find((a) => a.trim().toLowerCase() === alias.trim().toLowerCase()) ?? null
}

const rejectedNote = (words: string[]) => `Importiert. Weitere Stichworte: ${words.join(', ')}`

// Its keywords are the user's own tags, so unknown ones are created (#567).
export function importedFromSchema(recipe: ImportedRecipe, catalog: ImportCatalog): ImportedDraft {
  const { ids: tags, rejected } = tagsFor(recipe.keywords, catalog.tags)
  const imported = importedFromPage({ ...recipe, keywords: rejected }, catalog)
  const { draft } = imported
  return {
    ...imported,
    draft: {
      ...draft,
      source: draft.source || (recipe.credit ?? ''),
      tags: distinct([...tags.values()]),
      ...(recipe.portionsText !== null && { sizeText: recipe.portionsText }),
      notes: [...recipe.description.map((text) => ({ ...newNote(), text })), ...(draft.notes ?? [])],
    },
  }
}

// Like the URL import of the same page: known tags only, a page's keywords are written for search engines.
export function importedFromPage(recipe: ImportedRecipe, catalog: ImportCatalog): ImportedDraft {
  // The dialog hands the web image over separately.
  const { imageUrl: _handedOver, ...imported } = importedFromRecipe(recipe, null, catalog)
  return { ...imported, info: { ...imported.info, kind: 'file' } }
}

// The tag each name in the file gets here. `rejected`: too long for one.
function tagsFor(names: readonly string[], known: readonly Tag[]): { ids: Map<string, TagId>; rejected: string[] } {
  const ids = new Map<string, TagId>()
  const rejected: string[] = []
  for (const name of names) {
    const id = existingTag(name, known) ?? canonicalTagName(portable(name))
    if (tagKey(id) === '') continue
    if (tagLength(id) > TAG_MAX_LENGTH) rejected.push(name)
    else ids.set(name, id)
  }
  return { ids, rejected }
}

// The same tag. A name without a symbol also finds one of that name with a symbol; one with a symbol stays a tag of its
// own, as in the app it came from.
function existingTag(id: TagId, known: readonly Tag[]): TagId | undefined {
  const wanted = portable(id)
  const same = findTag(known, id) ?? findTag(known, wanted)
  if (same || parseTagId(wanted).icon !== null) return same?.id
  return known.find((tag) => tagKey(tagName(tag)) === tagKey(wanted))?.id
}

// The operator's own symbols (`svg:<hash>`) exist only on the server they came from.
function portable(id: TagId): TagId {
  const { name, icon } = parseTagId(id)
  return tagIdFor(name, icon !== null && TAG_ICON_REF.test(icon) ? icon : null)
}

const distinct = (ids: readonly TagId[]): TagId[] => ids.filter((id, i) => ids.findIndex((o) => sameTag(o, id)) === i)
