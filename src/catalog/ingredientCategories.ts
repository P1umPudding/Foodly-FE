// The 18 catalog categories (`IngredientCategory`, backend `03_Data_Models.md`) with their labels, in the catalog's
// order. The backend sends only the slug.
import type { IngredientCategory } from '../api/protocol'

export const INGREDIENT_CATEGORY_LABELS: Record<IngredientCategory, string> = {
  gemuese: 'Gemüse',
  obst: 'Obst',
  kraeuter: 'Kräuter',
  gewuerze: 'Gewürze',
  getreide_mehl: 'Getreide & Mehl',
  nudeln_reis: 'Nudeln & Reis',
  huelsenfruechte: 'Hülsenfrüchte',
  nuesse_samen: 'Nüsse & Samen',
  milchprodukte_eier: 'Milchprodukte & Eier',
  fleisch: 'Fleisch',
  fisch: 'Fisch',
  oele_fette: 'Öle & Fette',
  backzutaten: 'Backzutaten',
  brot_backwaren: 'Brot & Backwaren',
  zucker_suesses: 'Zucker & Süßes',
  saucen_wuerzmittel: 'Saucen & Würzmittel',
  getraenke: 'Getränke',
  sonstiges: 'Sonstiges',
}

export const INGREDIENT_CATEGORIES = Object.keys(INGREDIENT_CATEGORY_LABELS) as IngredientCategory[]

export const isIngredientCategory = (value: string): value is IngredientCategory =>
  Object.prototype.hasOwnProperty.call(INGREDIENT_CATEGORY_LABELS, value)
