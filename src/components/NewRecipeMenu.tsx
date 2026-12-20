// „Neues Rezept“ (#644): every way to start a recipe in one menu. The entries only navigate; the URL import opens in
// the editor via `?import=url`, so its code stays in the editor's lazy chunk.
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router'
import { Camera, FilePlus, Link } from 'lucide-react'
import { ResponsiveMenu } from './ResponsiveMenu'
import { guardLeave } from '../editor/leaveGuard'

export const NEW_RECIPE_IMPORT_URL = '/recipes/new?import=url'

export function NewRecipeMenu({ trigger, align }: { trigger: ReactElement; align?: 'start' | 'end' }) {
  const navigate = useNavigate()
  // The entries are no links, so the editor's click listener can't hold them: they ask the leave guard themselves
  // (a draft at risk, photos still uploading; the desktop sidebar stays visible in the editor).
  const go = (to: string) => {
    const proceed = () => void navigate(to)
    if (!guardLeave(proceed)) proceed()
  }
  return (
    <ResponsiveMenu
      trigger={trigger}
      title="Neues Rezept"
      align={align}
      items={[
        { label: 'Leer anlegen', icon: FilePlus, onSelect: () => go('/recipes/new') },
        { label: 'Aus Link', icon: Link, onSelect: () => go(NEW_RECIPE_IMPORT_URL) },
        { label: 'Aus Foto', icon: Camera, onSelect: () => go('/recipes/new/photo') },
      ]}
    />
  )
}
