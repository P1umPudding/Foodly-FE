// „Neues Rezept“ (#644): every way to start a recipe in one menu. The entries only navigate; the URL import opens in
// the editor via `?import=url`, so its code stays in the editor's lazy chunk.
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router'
import { Camera, FilePlus, Link } from 'lucide-react'
import { ResponsiveMenu } from './ResponsiveMenu'

export const NEW_RECIPE_IMPORT_URL = '/recipes/new?import=url'

export function NewRecipeMenu({ trigger, align }: { trigger: ReactElement; align?: 'start' | 'end' }) {
  const navigate = useNavigate()
  return (
    <ResponsiveMenu
      trigger={trigger}
      title="Neues Rezept"
      align={align}
      items={[
        { label: 'Leer anlegen', icon: FilePlus, onSelect: () => void navigate('/recipes/new') },
        { label: 'Aus Link', icon: Link, onSelect: () => void navigate(NEW_RECIPE_IMPORT_URL) },
        { label: 'Aus Foto', icon: Camera, onSelect: () => void navigate('/recipes/new/photo') },
      ]}
    />
  )
}
