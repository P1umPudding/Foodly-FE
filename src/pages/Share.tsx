// „Teilen an Foodly“ (#645): the target of the web app's share_target and of a text shared to the Android app. A link
// opens the URL import with it, fetched at once; plain text is not read as a recipe. `replace`: Back from the import
// must not land here again, which would start the same import over.
import { Navigate, useSearchParams } from 'react-router'
import { Link2Off } from 'lucide-react'
import { EmptyState } from '../components/StateCard'
import { NewRecipeMenu } from '../components/NewRecipeMenu'
import { TriggerButton } from '../components/TriggerButton'
import { Page } from '../components/shell/Page'
import { firstSharedLink } from '../lib/sharedLink'

export function Share() {
  const [params] = useSearchParams()
  const link = firstSharedLink(params.get('url'), params.get('text'), params.get('title'))
  if (link !== null) {
    return <Navigate replace to={`/recipes/new?${new URLSearchParams({ import: 'url', url: link }).toString()}`} />
  }
  return (
    <Page className="pb-10">
      <h1 className="sr-only">Teilen</h1>
      <EmptyState
        icon={Link2Off}
        title="Kein Link gefunden"
        description="Geteilt wurde nur Text. Rezepte lassen sich aus einem Link oder einem Foto anlegen."
        action={
          <NewRecipeMenu
            trigger={
              <TriggerButton variant="outline" size="sm">
                Neues Rezept
              </TriggerButton>
            }
          />
        }
      />
    </Page>
  )
}
