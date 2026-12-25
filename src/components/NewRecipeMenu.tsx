// „Neues Rezept“ (#644): every way to start a recipe in one menu. The entries only navigate; the URL and file imports
// open in the editor via `?import=url|file`, so their code stays in the editor's lazy chunks.
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router'
import { Camera, FilePlus, FileUp, Link } from 'lucide-react'
import { ResponsiveMenu } from './ResponsiveMenu'
import { guardLeave } from '../editor/leaveGuard'

export const NEW_RECIPE_IMPORT_URL = '/recipes/new?import=url'
export const NEW_RECIPE_IMPORT_FILE = '/recipes/new?import=file'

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
        { label: 'Leer anlegen', icon: FilePlus, onSelect: () => go('/recipes/new'), focus: 'self' },
        { label: 'Aus Link', icon: Link, onSelect: () => go(NEW_RECIPE_IMPORT_URL), focus: 'self' },
        { label: 'Aus Foto', icon: Camera, onSelect: () => go('/recipes/new/photo'), focus: 'self' },
        { label: 'Aus Datei', icon: FileUp, onSelect: () => go(NEW_RECIPE_IMPORT_FILE), focus: 'self' },
      ]}
    />
  )
}
