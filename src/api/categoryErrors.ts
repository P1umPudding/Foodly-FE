// Why the server refused to add a recipe to a category or remove it, as text (#885): its own messages are English.
import { ApiError } from './http'

export const NOT_SHAREABLE_TEXT =
  'Du siehst dieses Rezept selbst nur über eine geteilte Kategorie und kannst es nicht weitergeben.'
export const REMOVE_LOCKED_TEXT = 'Entfernen kann das nur der Besitzer oder wer es hinzugefügt hat'

// The limit has no code of its own.
export const isCategoryFull = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 422 && /at most \d+ recipes/.test(e.message)

export function categoryRecipeErrorText(e: unknown, add: boolean): string | undefined {
  if (!(e instanceof ApiError)) return undefined
  if (e.code === 'RECIPE_NOT_SHAREABLE') return NOT_SHAREABLE_TEXT
  if (e.status === 404) return 'Diese Kategorie gibt es nicht mehr oder sie ist nicht mehr mit dir geteilt.'
  if (e.status === 403)
    return add
      ? 'Du darfst in dieser Kategorie nichts mehr hinzufügen.'
      : 'Du darfst dieses Rezept nicht mehr aus der Kategorie entfernen.'
  if (isCategoryFull(e)) return 'Die Kategorie ist voll, mehr als 500 Rezepte gehen nicht.'
  if (e.status === 422) return 'Dieses Rezept kannst du nicht hinzufügen.'
  return undefined
}
