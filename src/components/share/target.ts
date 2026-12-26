// How the share dialog's link sections name what is shared.
import type { ShareTarget } from '../../api/protocol'

export const THIS_THING: Record<ShareTarget['kind'], string> = {
  recipe: 'dieses Rezept',
  category: 'diese Kategorie',
}
export const THE_THING: Record<ShareTarget['kind'], string> = { recipe: 'das Rezept', category: 'die Kategorie' }
