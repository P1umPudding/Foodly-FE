import { lazy } from 'react'
import { Routes, Route, useLocation, useParams } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { RedirectIfSignedIn, RequireAuth, ShellLayout } from './components/shell/RequireAuth'
import { Licenses } from './pages/Licenses'
import { Privacy } from './pages/Privacy'
import { BareLayout } from './components/shell/BareLayout'
import { Page } from './components/shell/Page'
import { Skeleton } from './components/Skeleton'
import { LazyRoute } from './components/RouteErrorBoundary'
import { AuthCardSkeleton } from './components/auth/AuthCard'
import { CategoryPageSkeleton } from './components/category/CategoryPageSkeleton'
import { CategoriesSkeleton } from './components/category/CategoryRowsSkeleton'
import { CookSkeleton } from './components/CookSkeleton'
import { GroupsPageSkeleton } from './components/group/GroupRows'
import { PlannerSkeleton } from './components/planner/PlannerSkeleton'
import { ShoppingSkeleton } from './components/shopping/ShoppingSkeleton'
import { EditorSkeleton } from './components/editor/EditorSkeleton'
import { SAFE_BOTTOM } from './components/editor/layout'
import { RecipeSkeleton } from './components/recipe/RecipeParts'
import { PublicCategorySkeleton } from './components/public/PublicCategorySkeleton'
import { NotFound } from './pages/NotFound'
import { Share } from './pages/Share'
import { RootRoute } from './pages/RootRoute'
import { RecipeList } from './pages/RecipeList'
import { RecipeDetail } from './pages/RecipeDetail'
import { useAuthSession } from './hooks/useAuthSession'
import { AndroidBackButton } from './native/AndroidBackButton'

// Start, list and detail are the usual first pages and stay in the entry chunk; the rarer pages load on demand
// (#221), the profile too since it carries the offline store (#354). The pages are named exports, React.lazy wants
// a default one.
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })))
const Register = lazy(() => import('./pages/Register').then((m) => ({ default: m.Register })))
const RecipeEditor = lazy(() => import('./pages/RecipeEditor').then((m) => ({ default: m.RecipeEditor })))
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })))
const CategoryPage = lazy(() => import('./pages/CategoryPage').then((m) => ({ default: m.CategoryPage })))
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })))
const Glossary = lazy(() => import('./pages/Glossary').then((m) => ({ default: m.Glossary })))
const Groups = lazy(() => import('./pages/Groups').then((m) => ({ default: m.Groups })))
const GroupPage = lazy(() => import('./pages/GroupPage').then((m) => ({ default: m.GroupPage })))
const RecipeFromPhoto = lazy(() => import('./pages/RecipeFromPhoto').then((m) => ({ default: m.RecipeFromPhoto })))
const Planner = lazy(() => import('./pages/Planner').then((m) => ({ default: m.Planner })))
const Shopping = lazy(() => import('./pages/Shopping').then((m) => ({ default: m.Shopping })))
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })))
const CookMode = lazy(() => import('./pages/CookMode').then((m) => ({ default: m.CookMode })))

const PublicRecipe = lazy(() => import('./pages/PublicRecipe').then((m) => ({ default: m.PublicRecipe })))
const PublicCategory = lazy(() => import('./pages/PublicCategory').then((m) => ({ default: m.PublicCategory })))
const Invite = lazy(() => import('./pages/Invite').then((m) => ({ default: m.Invite })))

const HOME = { to: '/', label: 'Zur Startseite' }

export function RecipeEditorRoute() {
  const { id } = useParams()
  const { key: entry } = useLocation()
  // RecipeEditor seeds its draft from useState once, and React Router reuses
  // the same fiber across these sibling routes — so without a key, navigating
  // new<->edit (or between two ids) would keep stale state and autosave against
  // the wrong recipe. Key on route identity to force a clean remount. A new recipe
  // also per history entry: Back from an imported draft to an earlier, empty
  // /recipes/new (after „Verwerfen“, #400) must show that empty one.
  return (
    <LazyRoute
      title={id ? 'Rezept bearbeiten' : 'Neues Rezept'}
      exit={HOME}
      fallback={
        <Page className={`pb-10 ${SAFE_BOTTOM}`}>
          <EditorSkeleton />
        </Page>
      }
    >
      <RecipeEditor key={id ?? `new:${entry}`} />
    </LazyRoute>
  )
}

// Keyed like the editor: another recipe starts at step 1.
function CookModeRoute() {
  const { id } = useParams()
  return (
    <LazyRoute title="Kochen" bare exit={{ to: `/recipes/${id}`, label: 'Zum Rezept' }} fallback={<CookSkeleton />}>
      <CookMode key={id} />
    </LazyRoute>
  )
}

// Keyed like the editor: another category starts with a fresh page (dialog, scroll).
function CategoryPageRoute() {
  const { id } = useParams()
  return (
    <LazyRoute
      title="Kategorie"
      exit={HOME}
      fallback={
        <Page className="pb-10 phone:pb-24">
          <CategoryPageSkeleton />
        </Page>
      }
    >
      <CategoryPage key={id} />
    </LazyRoute>
  )
}

function GroupPageRoute() {
  const { id } = useParams()
  return (
    <LazyRoute
      title="Gruppe"
      exit={HOME}
      fallback={
        <Page className="pb-10 phone:pb-24">
          <Skeleton className="h-8 w-[40%] rounded-sm" />
        </Page>
      }
    >
      <GroupPage key={id} />
    </LazyRoute>
  )
}

// Both paths share the page, so the lists stay loaded while the user switches between them.
function ShoppingRoute() {
  return (
    <LazyRoute
      title="Einkauf"
      exit={HOME}
      fallback={
        <Page className="pb-10 phone:pb-24">
          <ShoppingSkeleton />
        </Page>
      }
    >
      <Shopping />
    </LazyRoute>
  )
}

// Keyed like the editor: another link starts with its own size and pictures.
function PublicRecipeRoute() {
  const { token } = useParams()
  return (
    <LazyRoute
      title="Rezept"
      bare
      fallback={
        <Page className="pb-10">
          <RecipeSkeleton />
        </Page>
      }
    >
      <PublicRecipe key={token} />
    </LazyRoute>
  )
}

// Both paths share the page, so the way back from a recipe finds the list, the search and the scroll position as left.
function PublicCategoryRoute() {
  const { token, id } = useParams()
  return (
    <LazyRoute
      title={id ? 'Rezept' : 'Kategorie'}
      bare
      fallback={<Page className="pb-10">{id ? <RecipeSkeleton /> : <PublicCategorySkeleton />}</Page>}
    >
      <PublicCategory key={token} />
    </LazyRoute>
  )
}

// Another invite, or another person signed in (also from another tab), starts without the last one's answer.
function InviteRoute() {
  const { token } = useParams()
  const userId = useAuthSession()?.userId
  return (
    <LazyRoute title="Einladung" bare fallback={<AuthCardSkeleton />}>
      <Invite key={`${token}:${userId}`} />
    </LazyRoute>
  )
}

export default function App() {
  return (
    <TooltipProvider>
      <AndroidBackButton />
      {/* The timers, the catalog and the toasts live inside RequireAuth: timers belong to the signed-in user, and the
          sidebar and profile page need the categories and `me`, which need a session. Below it each route picks its
          frame; both frames share those providers, so timers and toasts survive the way into cook mode. */}
      <Routes>
        {/* Signed in and out alike, outside both guards; not lazy, so they read offline (#623, #775). */}
        <Route path="/datenschutz" element={<Privacy />} />
        <Route path="/lizenzen" element={<Licenses />} />
        {/* Public links (#516, #881): for anyone, so no session, no catalogs and no shell. */}
        <Route path="/r/:token" element={<PublicRecipeRoute />} />
        <Route path="/c/:token" element={<PublicCategoryRoute />} />
        <Route path="/c/:token/recipes/:id" element={<PublicCategoryRoute />} />
        {/* Invites (#873): signed in or out, so outside both guards. */}
        <Route path="/invite/:token" element={<InviteRoute />} />
        <Route element={<RedirectIfSignedIn />}>
          <Route
            path="/login"
            element={
              <LazyRoute title="Anmelden" bare fallback={<AuthCardSkeleton />}>
                <Login />
              </LazyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <LazyRoute title="Konto anlegen" bare fallback={<AuthCardSkeleton />}>
                <Register />
              </LazyRoute>
            }
          />
        </Route>
        <Route element={<RequireAuth />}>
          <Route element={<ShellLayout />}>
            <Route path="/" element={<RootRoute />} />
            <Route path="/recipes" element={<RecipeList />} />
            {/* before /recipes/:id — otherwise "new" is parsed as an id */}
            <Route path="/recipes/new" element={<RecipeEditorRoute />} />
            <Route
              path="/recipes/new/photo"
              element={
                <LazyRoute
                  title="Rezept aus Foto"
                  exit={HOME}
                  fallback={
                    <Page className={`pb-10 ${SAFE_BOTTOM}`}>
                      <EditorSkeleton />
                    </Page>
                  }
                >
                  <RecipeFromPhoto />
                </LazyRoute>
              }
            />
            <Route path="/recipes/:id" element={<RecipeDetail />} />
            <Route path="/recipes/:id/edit" element={<RecipeEditorRoute />} />
            {/* static segment: stays before /categories/:id */}
            <Route
              path="/categories"
              element={
                <LazyRoute
                  title="Kategorien"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10">
                      <CategoriesSkeleton />
                    </Page>
                  }
                >
                  <Categories />
                </LazyRoute>
              }
            />
            <Route path="/categories/:id" element={<CategoryPageRoute />} />
            {/* static segment: stays before /groups/:id */}
            <Route
              path="/groups"
              element={
                <LazyRoute
                  title="Gruppen"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10 phone:pb-24">
                      <GroupsPageSkeleton />
                    </Page>
                  }
                >
                  <Groups />
                </LazyRoute>
              }
            />
            <Route path="/groups/:id" element={<GroupPageRoute />} />
            {/* Only reachable by URL until the navigation gets it (P2, #672). */}
            <Route
              path="/planner"
              element={
                <LazyRoute
                  title="Planer"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10 phone:pb-24">
                      <PlannerSkeleton />
                    </Page>
                  }
                >
                  <Planner />
                </LazyRoute>
              }
            />
            <Route path="/shopping" element={<ShoppingRoute />} />
            <Route path="/shopping/:id" element={<ShoppingRoute />} />
            <Route
              path="/profile"
              element={
                <LazyRoute
                  title="Profil & Einstellungen"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10">
                      <CategoriesSkeleton />
                    </Page>
                  }
                >
                  <Profile />
                </LazyRoute>
              }
            />
            <Route
              path="/glossary"
              element={
                <LazyRoute
                  title="Abkürzungen & Mengen"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10">
                      <CategoriesSkeleton />
                    </Page>
                  }
                >
                  <Glossary />
                </LazyRoute>
              }
            />
            {/* Admins only (#603): reached from the profile; anyone else sees NotFound there. */}
            <Route
              path="/admin"
              element={
                <LazyRoute
                  title="Verwaltung"
                  exit={HOME}
                  fallback={
                    <Page className="pb-10">
                      <CategoriesSkeleton />
                    </Page>
                  }
                >
                  <Admin />
                </LazyRoute>
              }
            />
            {/* „Teilen an Foodly“ (#645): share_target of the web app, shared text in the Android app. */}
            <Route path="/share" element={<Share />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route element={<BareLayout />}>
            <Route path="/recipes/:id/cook" element={<CookModeRoute />} />
          </Route>
        </Route>
      </Routes>
    </TooltipProvider>
  )
}
