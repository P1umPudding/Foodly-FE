import { toast } from '@postxl/ui-components'
import { NOT_SHAREABLE_TEXT } from '../../api/categoryErrors'
import type { RecipeId, UserCategory } from '../../api/protocol'
import { hasAudience } from './CategoryAudience'

// „Sehen dann auch“ promised more than the server could keep: the owner put in what they can't pass on (#885). Only its
// answer says so.
export function tellIfOnlyForYou(saved: UserCategory, added: RecipeId[]): void {
  const n = added.filter((id) => saved.privateRecipes?.includes(id)).length
  if (n === 0 || !hasAudience(saved)) return
  toast.info(n === 1 ? 'Nur für dich sichtbar' : `${n} Rezepte nur für dich sichtbar`, {
    description: n === 1 ? NOT_SHAREABLE_TEXT : 'Du siehst sie selbst nur über eine geteilte Kategorie.',
  })
}
