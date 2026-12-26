# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Git — pushing

**Interactive sessions: never push on your own.** Committing locally is fine;
push only when the user explicitly says "push" in that request, and that
approval does not carry over to later changes. (This isn't about deploys —
pushing `main` currently deploys nothing. The user just wants to decide when
work lands on the remote.)

**Exception: the agent pipeline.** Agents working an issue or lead task may
push their own pipeline branches without asking — see
[Agent-Pipeline](#agent-pipeline). Everything else (especially `main`) still
follows the rule above.

**Do NOT add a `Co-Authored-By` trailer** (or any AI / Claude co-author line) to
commits in this repo. This overrides any tool or harness default that asks for
an attribution trailer.

## Agent-Pipeline

Rules for agents running in the issue pipeline (a coordinating agent session,
the Dispatcher, hands issues to worker agents and relays merge requests):

- Agents **may push** branches named `agent/issue-<n>` (one per GitHub issue)
  and `lead/<slug>`.
- **`main` is never pushed directly** — no push, no force-push.
- **Merges only after explicit approval by Kolja or Daniel (either one is enough).** The merge decision goes
  through the Dispatcher; agents never merge PRs themselves.
- Specs and plans live in `docs/superpowers/` (`specs/`, `plans/`, see
  [`docs/` conventions](#docs-conventions)).
- **No `Co-Authored-By`** or other AI trailer — the rule above applies to
  pipeline commits too.
- **No GitHub Actions.** Never add `.github/workflows/` or any other
  GitHub-hosted CI to this repo (owner decision, see
  [`docs/decisions/0004-no-github-actions.md`](docs/decisions/0004-no-github-actions.md)).
  Only exception: `.github/workflows/deploy-fe.yml` (FE deploy on push to `production`,
  [`docs/decisions/0007-production-branch-deploy.md`](docs/decisions/0007-production-branch-deploy.md)); Kolja
  maintains it, agents never create or edit workflow files.
  Checks run locally instead: `npm ci`, `npm run build`,
  `npm test -- --passWithNoTests`, `npm run format:check`, `npm run lint`. A PR
  is only "ready" once all five pass locally and the PR description says so.

## Visual checks

For visual verification of the running app, use the **Chrome MCP** server (real
Chrome) — start/drive Chrome via the MCP tools. Avoid the Playwright-based
browser agent (it installs `@playwright/test` into the project, which must not
land in `package.json`).

## What this is

**Foodly** — a **frontend-only** React SPA (Vite + React Router + TypeScript)
that builds to static files, hosted on Cloudflare Pages; the backend runs on an
Oracle Cloud ARM VM under `api.<domain>` ([`docs/deployment.md`](docs/deployment.md)). The backend
lives in a separate repo, our fork
[`Stortox/foodly-backend`](https://github.com/Stortox/foodly-backend) (upstream
`klassenserver7b/Foodly-backend`; see
[`docs/decisions/0006-backend-fork-oracle.md`](docs/decisions/0006-backend-fork-oracle.md));
backend work is tracked here as issues labelled `backend`. The SPA talks to it
over a **REST API (`/api/v1`)**; a WebSocket is planned later for live editing.
There's no server code and no secrets in the repo.

## Architecture

- `src/` — the React app. Routing in `src/App.tsx`, theming in
  `src/theme/ThemeProvider.tsx`.
- `src/api/` — **the only place that talks to the backend.**
  - `index.ts` — the typed API surface (`foodly.*`). Each method has a REST
    and a mock branch, chosen by the build-time `VITE_MOCK`.
  - `rest.ts` — REST transport (`fetch`): base URL, bearer from the session
    (`auth.ts`) with one refresh + one retry on 401 (none for `/auth/*`), error
    contract (a non-OK response throws `ApiError` from `http.ts`, a rejected
    `fetch` `NetworkError`), `collectPages` for cursor pages.
  - `auth.ts` — the session: the only code that reads/writes the tokens
    (`localStorage["foodly.auth"]` on the web; natively an in-memory copy that
    `bootstrap()` loads from Preferences via `src/native/storage.ts` and every
    write goes through to) and sends `/auth/*`. `getAccessToken`
    refreshes 30 s before `exp`; at most one refresh at a time, across tabs via
    `navigator.locks` (the backend rotates refresh tokens and rate-limits
    refresh). `subscribe` reports changes and `signed-out` (`expired` |
    `signed-out`), also from other tabs. `changePassword` (`POST /auth/password`,
    #579) runs under the refresh lock and replaces the stored pair; a wrong
    current password is 403 `PASSWORD_INVALID`, no error signs out. Components use `foodly.auth.*`; in
    mock mode it is always signed in as user 1.
  - `protocol.ts` — wire types, 1:1 with the backend. `adapters.ts` — shape
    fixes at the API boundary (e.g. `previewToRecipe`). `views.ts` — derived
    values as pure functions. `tags.ts` — free tags (#568): the backend's name normalisation (trim, collapse spaces,
    no leading `#`, ≤ 40 characters), case-insensitive lookup and the canonical spelling of a new tag
    (`canonicalTagName`, #714; `newTagId` takes the spelling of a same-named variant instead, also for a new variant
    `Name~ref` from „„X“ mit Symbol …“, #772); a save creates unknown tags, there is no tag write of its own. A tag id is `Name` or
    `Name~ref` with a symbol (#695): `parseTagId` splits it (at the first `~` before a valid ref, `TAG_ICON_REF`), `tagIdFor`
    builds it; normalising, spelling and the 40-character limit apply to the name only, and shown is the name
    (`tagName`). A token with a ref renders without a catalog entry (`tokenTag` in `src/lib/tagTokens.ts`). `foodly.searchTags`
    searches all tags of all users (`GET /tags?q=&limit=`, #700) for the suggestions (`components/editor/useTagSearch`). `tagIcons.ts` — the symbol picker's catalogue (#769): `manifest.json`, the per-category indexes and the search index
    (`loadIconSearch`, `matchIcons`, #770) under `tag-icons/`, each loaded once, a failed load forgotten for a retry. `assets.ts` — image/icon URLs; tag icons load as cached blobs
    (the route needs the bearer, `<img>` can't send it), except `lucide`/`tabler`/`fluent` refs: static files under
    `tag-icons/` (`iconUrl(ref)`, #768), which `TagSymbol` in `components/TagText.tsx` draws (line icons as
    `<svg><use href="…"/></svg>` in the text colour, from a sprite per set and first character, #793; emoji as `<img>`). `shrinkImage.ts` — photos are scaled to ≤ 2048 px JPEG
    before `uploadImage` sends them (#524); `profilePicture.ts` renders the cut square of a profile picture at 512 px (#576), `cropPhoto.ts` the free cut of a recipe photo (#867).
  - `mealPlan.ts` — the planer (`foodly.mealPlan.*`, #663, Backend #658 `/meal-plan`): its REST calls
    (`mealPlanRest`) and the plan rules of the mock (order, positions, moving, copying, servings, slots, the error codes).
    `slots.*` are a plan's own rows of the day (#844, Backend #841 to #843); the UI plans by `slotId` only (#845), `meal`
    is for old apps. Plan dates are local calendar days (`src/planner/dates.ts`, never
    `toISOString`); tests run in `Europe/Berlin` (`vite.config.ts`).
  - `shopping.ts` — the shopping lists (`foodly.shopping.*`, #822, Backend #659 `/shopping-lists`): the REST calls
    (`shoppingRest`), the limits and the mock's item rules (checks, merging); the mock's lists live in
    `src/mocks/shopping.ts`. `get(id, version)` sends the version as `If-None-Match` and answers `SHOPPING_UNCHANGED` on 304.
  - `admin.ts` — the admin page's REST calls (`foodly.admin.*`, #603, Backend #602; the ingredient analysis
    `ingredientTexts`/`ingredientUsage`, #705, Backend #703) and `isAdminOnly` (403 `ADMIN_ONLY`); `me.isAdmin` comes
    from `GET /users/me`, the mock's admin routes live in `src/mocks/admin.ts`. The tab „Zutaten“
    (`components/admin/ingredients/`) is loaded lazily: „Freitexte“ (#707) and „Gemappt“ (#706) share the sortable
    table (`AnalysisTable`, `?sort&dir`, a list with a sort select on the phone) and the top-20 bars (`UsageBars`, widths
    from a fixed list of literal classes); the category labels are `src/catalog/ingredientCategories.ts`. The free-text groups' ⋯ menu
    (#708, `GroupActions`, `AssignDialog`, `NewEntryDialog`) only edits the local draft (`src/admin/catalogDraft.ts`),
    so those dialogs work offline (`AdminFormDialog` `local`). „Auftrennen“ and „Verschieben“ of a spelling (#709,
    `MoveDialog`) only regroup the running view (`groupIngredientTexts`' `placement`, rows keyed by `bucket`); a reload
    groups anew, a group with only some spellings done shows „teilweise“. The sticky bar „Änderungsliste“ (#710,
    `DraftBar`, `DraftDialog`) shows, copies, downloads and discards the draft; on load `prune` drops points whose key
    the backend no longer sends.
  - `pendingSaves.ts` — editor saves still in flight after unmount; `getRecipe` /
    `searchRecipes` wait for them (max. 10 s) so a GET can't overtake the PUT.
  - `offline/` — device-local offline store (IndexedDB `foodly-offline`) and the offline settings
    (`localStorage["foodly.offline.settings"]` on the web; natively in Preferences, loaded by `bootstrap()`). With
    offline mode on, `getRecipe`, `searchRecipes` and the catalog reads write through to it and fall back to it without network (`navigator.onLine === false` or a `NetworkError`
    from `rest.ts`, never on HTTP errors); `cache.ts` keeps the `maxRecipes` (setting, default 50, or all) most recently opened recipes plus pins within
    the limit, `sync.ts` refreshes those whose `syncVersion`, `myRole` or `myAccessSince` differs from `GET /recipes/sync-state` (delta sync, #625;
    all of them once a day and after an app update), the catalogs by ETag (`If-None-Match`, #626) and fills free places with not-yet-cached own, then shared recipes (#556); offline writes wait in `queue.ts` (temp ids for new recipes, uploaded in
    order before every download; `localWrites.ts` writes the local copy, without `syncVersion`, so the next sync loads it; a 4xx rejection becomes a conflict entry, `conflicts.ts`, and the upload goes
    on). `shoppingLists.ts` keeps opened shopping lists; ticks (`shoppingCheck`) go through the
    queue in an upload run of their own, on any connection (`uploadTicks`, #827). Components use `foodly.offline.*` (`docs/architecture.md` §1).
  - `socket.ts` — `SocketClient` (connect, auto-reconnect, request/response
    correlation, events), **reserved for future live editing** and never
    connected today. Its `{ id, type, payload }` envelope is unused today; the
    mock responder short-circuits `request()`.
- `src/native/` — **the only place for native (Capacitor) APIs**: `platform.ts`
  (`isNative()`, `platform()`) reads the `window.Capacitor` the native shell
  injects, without importing `@capacitor/core`; plugin adapters are imported
  dynamically so Capacitor stays out of the web entry chunk
  (`timerNotifications.ts`: timer notifications in the background; `androidTimers.ts`: running timers in Android's
  notifications, our own plugin in `android/app/src/main/java`, ADR 0012, #656; `keepAwake.ts`:
  keep the screen on for `useWakeLock`; `openExternal.ts`: external links in the
  in-app browser; `appShell.ts`: splash screen and status-bar style; `storage.ts`:
  the session, the offline settings and the offline store's owner in Preferences; `camera.ts`: camera or photo library for „Rezept aus Foto“,
  the QR scan of the URL import and the profile picture, the camera alone for „Fotos hinzufügen“ in the editor on Android (#962, `isAndroid()`);
  `appInfo.ts`: the app's versionName for the profile (#561) and its versionCode for „Nach Updates suchen“ (#562);
  `liveUpdate.ts`: live updates of the web bundle via `@capgo/capacitor-updater`, self-hosted, release APK only (#563;
  `src/api/liveUpdate.ts` runs it at start; `android/shell-version` must be raised with every native-shell change);
  `share.ts`: the system share sheet for „Link teilen“ (`src/lib/shareLink.ts` picks it, `navigator.share` or the clipboard);
  `speech.ts`: speech to text for „Artikel einsprechen“ on the shopping list (#837; in the browser the Web Speech API);
  `cacheFile.ts`: an exported file into the app's cache, for `shareNativeFile` (#646; `src/lib/saveFile.ts` picks it or a
  web download);
  `appState.ts`: `onAppResume` and `onAppPause`, the app back in the foreground or leaving it (#636, #837);
  `shareTarget.ts`: „Teilen an Foodly“ (#645), what another app shared to the Android app, from the app's own
  `ShareTargetPlugin.java` (`NativeShareListener` sends text to `/share`, a photo to „Rezept aus Foto“; the web app
  reaches `/share` through `share_target` in `manifest.webmanifest`);
  `network.ts`: Wi-Fi vs. mobile for the offline sync, natively from `@capacitor/network` (anything but Wi-Fi =
  mobile), on the web from `navigator.connection` (no type = Wi-Fi)). Lint
  forbids `@capacitor/*` (and `@capgo/*`) imports elsewhere. See
  [`docs/decisions/0005-native-shell.md`](docs/decisions/0005-native-shell.md)
  and [`docs/native.md`](docs/native.md) (build, sync, device checklist);
  `android/` and `ios/` are the generated Capacitor projects.
- `src/serviceWorker.ts` — registers `public/sw.js` in the web production build only (installable PWA, offline
  start): the worker precaches the app shell (list + build id filled in by `src/swPrecache.ts` via the Vite plugin),
  never `/api` or images; a new version waits for the „Neue Version verfügbar“ toast (`UpdateToast`) or the next
  start (`docs/native.md`, Web-App installieren; `docs/decisions/0008-pwa-app-shell-cache.md`).
- `scripts/build-tag-icons.mjs` — tag icons (#767): a Vite plugin (dev, build, native; never under Vitest, skipped by a
  stamp in `node_modules/.cache` when its inputs are unchanged and the output is complete) builds `public/tag-icons/` (gitignored; line icons as sprites, #793) from `lucide-static`, `@tabler/icons`
  (outline, no Brand) and the vendored `assets/fluent-emoji/`, `assets/lucide/`, `assets/unicode/`, with content-hashed
  indexes (`manifest.json`). Budgets abort the build: > 15 000 files in `dist`, > 12 MB under `tag-icons/`, search index
  > 400 KB gzip, a category index > 200 KB gzip, > 4 MB added to the live-update ZIP (`docs/architecture.md`, „Tag-Symbole“). The service worker never
  precaches `tag-icons/`; it caches them on demand in `foodly-icons-v<set>` (the manifest's `set` hash, injected like
  the build id) and keeps that cache on activate while the set is the same (#768).
- `src/mocks/` — mock responder + JSON data (`src/mocks/data/`), used only for
  `VITE_MOCK=1` (`bootstrap()` doesn't load it in REST mode).
- `src/catalog/` — `CatalogProvider` (tags, users, ingredients as `byId`
  maps, plus `me` and the user's categories; users are fetched on demand:
  `useUser(id)` reports unknown ids, batched into one `foodly.getUsers` call;
  `useUserLookup(id)` also says when a lookup settled without a user, `unknown`; the categories reload in the
  background on foreground, `online`, a finished offline sync and a list with recipes they don't know, #636).
  `src/list/` — recipe-list state (filters, sort, search, URL, persistence); `useListResults.ts` turns a state into
  hits and filter options, shared with „Rezepte hinzufügen“ on the category page (`components/category/AddRecipesDialog`,
  #899), whose state (`useLocalListState.ts`) stays out of the URL and the stored settings.
  `src/editor/` — recipe-editor draft + autosave (`tagField.ts`: a tag created in a recipe text joins the recipe's
  tags, #569; the text fields themselves are `components/editor/TagTextField`, „Tag einfügen“ and `#`; a contenteditable that shows tokens as chips, #570, DOM ↔ string in `tagFieldDom.ts`). `src/timers/` —
  cooking timers per user.
  `src/planner/` — the planer's helpers: `dates.ts` (local `YYYY-MM-DD`, weeks from Monday, month grid, labels),
  `urlState.ts` (`?view&date&plan`, the plan filter in the FE, several plans at once, #900), `grouping.ts` (days → rows),
  `slots.ts` (the rows of the chosen plans; slots of the same name share one, #845), `usePlanEntries.ts` (entries, slots,
  an unknown slot loads both again; `useOnReturn`: resume, visible tab, `online`), `useKeptRequest.ts` (a refresh keeps
  what is shown; `change` shows an edit before the reload). „Slots verwalten“ is `components/planner/SlotsDialog` with
  `SlotForm` (#848) and `SlotDelete` (#849).
  `src/shopping/` — the shopping page's helpers (#823): `lists.ts` (order, summaries, the last opened list per user in
  localStorage, name check), `useShoppingLists.ts`, `useShoppingList.ts` (one list; a 404 is `gone`, not an error;
  `setChecked` lays ticks over the server's answer until their request settles), `useListPolling.ts` (asks for a newer version every 5 s while visible, #825), `items.ts` (sections by supermarket area or by recipe, #887, sources, typed
  amounts, #824),
  `takeover.ts` (ingredients of recipes and plan entries as items: scaling, pantry, the server's limits),
  `useShoppingOffline.ts` (without network: whether lists can be ticked, #827), `quickEntry.ts` („Mehrere auf einmal“: a typed or dictated sentence → items, #838), `planSources.ts` (entries without a slot only with „Auch Überlegungen“, #846) and `sendItems.ts` (batches of 200; a request that broke off is never repeated by itself, #826), `createOnce.ts` (never the same list twice, #862; the list choice shared by recipe and planner is `components/shopping/useListTarget`). The categories' labels are `src/catalog/ingredientCategories.ts`, shared with the admin page.
  `src/admin/` — pure helpers of the admin's ingredient analysis (#529): `ingredientGrouping.ts` groups free-text
  ingredient lines into similar spellings with a catalog suggestion (reuses `matchCatalog`/`stripLeadingAmount` from
  `src/editor/ingredientLine.ts`); `catalogDraft.ts` is the draft of the catalog change list (format v1, synonym and
  `displayName` rule, name checks), kept in `localStorage["foodly.admin.catalogDraft.v1"]` and never sent to our server.
  `src/export/` — recipe export (#646): the Foodly ZIP and schema.org, its type guard for the import;
  `src/import/` — reading recipes: a page's JSON-LD (`jsonLd.ts`, URL import and files), QR codes, and files (#647: `recipeFile.ts`,
  `zipFile.ts` reads single ZIP entries from the file, `importRecipes.ts` creates several); mapping to a draft in
  `src/editor/importedFile.ts`; formats in `docs/decisions/0010-recipe-file-format.md`.
  `src/cook/` — state shared by recipe detail and cook mode: the size in the URL
  (`size.ts`) and ticked ingredients in memory (`checkedIngredients.ts`); cook mode's view and text size per device
  (`settings.ts`) and the scroll place of „Ganze Anleitung“ (`useInstructionsPlace.ts`), #894.
- `src/hooks/` — `useRequest` (run a request, track loading/ready/error),
  `useRecipeSearch` (cursor-paginated recipe search, infinite scroll), `usePagedList` (the same
  for any cursor-paged list, e.g. the admin lists),
  `useWakeLock`, `useCoarsePointer` (touch device, same query as the `touch:`
  variant), `useVisualViewportInset` (on-screen keyboard height as
  `--vv-inset`, for `BottomSheet`), `useRubberBand` (touch: only the page content springs at the page's ends,
  header and tab bar stay; the native overscroll effect stays off, #564/#628). `useSocketStatus` belongs to the future live editing: `ConnectionDot`
  (not rendered in the shell today) shows connected whenever the mock responder
  is installed (mock mode only; it sets the socket to open) and does **not** reflect REST/backend health.
- `src/components/` — shared UI (`ResponsivePanel`/`ResponsiveMenu`: desktop popover/dropdown, phone sheet;
  `BottomSheet` + `BottomSheetRoot`: every phone sheet, on `vaul` directly, swiped away, own drag gestures inside need
  `data-vaul-no-drag`, #655; `hooks/useSlideOut` where the caller unmounts the dialog on close;
  `FloatingButton`: the phone's round button above the tab bar, #859;
  `NewRecipeMenu`: „Neues Rezept“ → Leer · Aus Link (`/recipes/new?import=url` opens the URL import in the editor) ·
  Aus Foto · Aus Datei (`?import=file`, `import/ImportFileDialog`, #647), #644), plus `editor/`, `home/`, `list/`, `people/` (person search + list, for Teilen and groups; in Teilen a group is one entry with a role, #600), `photo/` („Foto zuschneiden“ for a single new photo,
  `usePhotoCrop`, #867), `planner/`, `recipe/`, `public/` (frame and recipe view of the public links, #881), `share/` (what the share dialogs of recipes and categories have in common, #874, #882), `shopping/`, `shell/`
  (app shell and navigation);
  `src/pages/` — `Home`, `RecipeList`, `RecipeDetail`, `CookMode`, `RecipeEditor`, `RecipeFromPhoto`, `Categories`, `CategoryPage`, `Groups`, `GroupPage`, `Planner`, `Shopping` (`/shopping`, `/shopping/:id`), `Profile`, `Admin` (admins only, #603), `NotFound`,
  `Login`, `Register` (outside the shell; every other route sits behind
  `RequireAuth`, see `docs/architecture.md` §5), `PublicRecipe` (`/r/:token`, #516: a recipe behind a public link, no session or catalogs), `PublicCategory` (`/c/:token` and `/c/:token/recipes/:id`, #881: the same for a category), `Invite` (`/invite/:token`, #873: an invite link, signed in or out; outside both guards too), and `Privacy` (`/datenschutz`, #623: outside both guards, signed in
  and out, not lazy so it reads offline; its text is `src/content/privacy.ts`).
- `src/styles/theme.css` holds the design-token VALUES (direction "Ruhig":
  greyscale chrome, colour only from categories — rules in
  [`docs/design.md`](docs/design.md)). `src/styles/styles.css` holds the Tailwind v4
  wiring (preflight ON).

### Backend access — conventions

Binding patterns: [`docs/architecture.md`](docs/architecture.md) §1
(Datenzugriff), decision: [`docs/decisions/0001-rest-transport.md`](docs/decisions/0001-rest-transport.md).
In short:

- **Always** go through `src/api` (`foodly.*`). Never call `fetch` or open a
  `WebSocket` in components, hooks or pages.
- Transport is **REST** via `src/api/rest.ts`. Base URL from
  `import.meta.env.VITE_API_URL` (default `/api/v1`); in dev the Vite proxy
  forwards `/api` to `http://localhost:8080` (same-origin; a cross-origin
  `VITE_API_URL` needs the app's origin in the backend's
  `CORS_ALLOWED_ORIGINS`). **Never hardcode URLs** — they come from env only.
- `VITE_MOCK=1` serves **everything** from `src/mocks`.
- Every `foodly.*` method has a mock and a REST branch
  (`USE_MOCKS ? socket.request(...) : rest.*`). A new method gets both
  branches and a mock handler.
- Missing backend endpoint in REST mode (Alpha): stub it inside `src/api`
  (localStorage, `src/api/stubs.ts`, "Demo" hint in the UI) — see
  [`docs/decisions/0003-backend-gap-stubs.md`](docs/decisions/0003-backend-gap-stubs.md).
- Errors: a non-OK REST response throws `ApiError` (`status`, `code`; the
  sign-in pages read it), a rejected `fetch` throws `NetworkError`; a failed
  token refresh and the mock transport throw a plain `Error`. Pages that branch
  on an error use `ApiError.status`, never the message (sign-in 401/429; detail,
  cook mode, editor 403 → „Kein Zugriff“, `RecipeLoadError`, #433); handle errors via
  the hooks (`useRequest` / `useRecipeSearch` surface it as an error state;
  in `useRecipeSearch` `error` is the first page; a failed `loadMore` keeps
  the cursor, sets `loadMoreError` and pauses paging until `retryLoadMore`).
- `socket.ts` is reserved for future live editing — don't build features on it.

## Commands

```bash
npm install
npm run dev          # local dev server (Vite)
npm run build        # tsc type-check + vite build -> dist/
npm run preview      # serve the build
npm test             # vitest run (jsdom, src/test/setup.ts)
npm run test:watch   # vitest in watch mode
npm run format       # prettier --write . (Skaile config: prettier.config.cjs)
npm run format:check # prettier --check . (no writes)
npm run lint         # eslint . (exit 0 required; legacy violations sit in eslint-suppressions.json)
npm run build:native # tsc + vite build --mode native (base /, mock by default) -> dist/
npm run cap:sync     # build:native + cap sync: copies dist/ into android/ and ios/ (docs/native.md)
npm run cap:assets   # icon + splash from assets/ into android/ and ios/ (public/ untouched)
```

### Environment

Copy `.env.example` to `.env.local`. Vite only exposes `VITE_*` vars to the
client; all of them are build-time, non-secret values.

| Var | Default | Purpose |
|-----|---------|---------|
| `VITE_API_URL` | `/api/v1` | REST base URL. The relative default goes through the Vite dev proxy to `http://localhost:8080`. |
| `VITE_MOCK` | unset (= REST) | `1` = serve everything from `src/mocks`. Any other value: REST. |
| `VITE_APP_URL` | unset (web: page origin) | Absolute web address of the app for shared links („Link teilen“, `src/lib/shareLink.ts`): `<VITE_APP_URL>/recipes/<id>`. Required for a native REST build (`src/nativeBuild.ts`); a native mock build without it hides „Link teilen“. |
| `VITE_BUNDLE_VERSION` | unset | Set only by `scripts/build-apk.sh` (the release's versionCode): the running bundle's version; turns live updates on (`src/native/liveUpdate.ts`, `docs/native.md`). |
| `VITE_WS_URL` | `''` | Reserved for future live editing. Passed to `SocketClient` but never connected. |
| `SKAILE_PREVIEW_BASE` | unset | Set by the Skaile preview (not a `VITE_` var, read in `vite.config.ts`): serves the app under that sub-path (`base`), opens the dev/preview server to the proxy host, and makes mock data the default (injects `VITE_MOCK=1` via `define`) unless `VITE_API_URL` or `VITE_MOCK` is set, in the process environment or a `.env*` file. Ignored by `--mode native` (`base` is always `/` there). |
| `.env.native` | `VITE_MOCK=1` | Committed env file for `npm run build:native` / `cap:sync`: the native build is a mock build by default. A REST build needs `.env.native.local` with `VITE_MOCK=`, an absolute `VITE_API_URL` and an absolute `VITE_APP_URL`; otherwise the build aborts (`src/nativeBuild.ts`). |

## Formatting

Prettier is set up with the shared Skaile config (`prettier.config.cjs`:
no semicolons, single quotes, 2-space, printWidth 120). `.md` files are
intentionally left alone (`.prettierignore`). Editors get format-on-save via
`.vscode/settings.json`.

Match that style as you write (the surrounding code already shows it). You
don't need `npm run format` before *every* commit — when you're doing a run of
small commits, skip it. **Do** run it:

- when a PR is finished / about to go up,
- after completing something larger (a feature, a sizable refactor),
- when formatting hasn't been applied in a while — a rough rule of thumb is
  ~5 commits without it, or right after one notably bigger change.

It's whitespace-only and safe to run anytime; a stray run that reformats
nothing is fine.

## Conventions

- Page: component in `src/pages/`, add a `<Route>` in `src/App.tsx`.

## `docs/` conventions

- `docs/plan.md` — roadmap (living document).
- `docs/architecture.md` — binding patterns for every PR; deviations need a
  decision note.
- `docs/decisions/NNNN-<slug>.md` — decisions (ADRs), e.g.
  `docs/decisions/0001-rest-transport.md`.
- `docs/backend-questions.md` — open questions about the backend contract
  (referenced as B1, B2, …).
- `docs/backlog.md` — backlog.
- `docs/phases/` — phase specs (`phase-N-<slug>.md`, plan as
  `phase-N-<slug>.plan.md`).
- `docs/superpowers/specs/` and `docs/superpowers/plans/` — design specs and
  implementation plans per feature (`YYYY-MM-DD-<slug>-design.md` /
  `YYYY-MM-DD-<slug>.md`).

## Linting

ESLint 10 (`eslint.config.js`) checks promise and hook bugs and the conventions
that tooling can see (which rule enforces what: `docs/architecture.md` §6). All
rules are `error`. Existing violations are counted in `eslint-suppressions.json`
(bulk suppressions) — **never add to it** (`--suppress-all` / `--suppress-rule`
are for the maintainer only). When you fix suppressed violations, run
`npx eslint . --prune-suppressions` and commit the smaller file. A justified
one-off exception is an `eslint-disable-next-line <rule> -- <reason>` comment on
that line, never a folder-wide override.

## Comments

Comments explain **why**, not **what** — well-named code already says what it
does. The main thing to avoid: a wall of comment above every function/type
restating its name and signature. Don't do that.

- Keep the non-obvious: a tricky invariant, a workaround and its reason, a
  protocol assumption, a deliberate edge-case choice. Delete comments that just
  restate the code.
- Reach for a better name before a comment. If a comment explains a variable or
  function, try renaming it first.
- **File header:** a short note on the file's role is fine (a few lines) — just
  don't let it grow into an essay.
- **Commented-out code** is OK when it earns its place (a documented alternative,
  a temporarily-disabled path) — say why it's there; otherwise delete it.
- `TODO`/`FIXME` only if actionable.

## UI / styling conventions

- Use `@postxl/ui-components` for all interactive UI — buttons, inputs,
  checkboxes, selects, dropdowns, dialogs, etc. Never hand-roll them with raw
  HTML controls (`<button>`, `<input>`, …).
- **Tooltips:** always use the wrapper `src/components/Tooltip.tsx` (`Tooltip` +
  `TooltipTrigger asChild` + `TooltipContent`, same API as postxl) — never the
  native `title=""` attribute and never these three from `@postxl/ui-components`
  (lint). On touch (`(pointer: coarse)`) an uncontrolled tooltip never opens; a
  controlled one (`open` set) is left alone (#519). The shared `TooltipProvider`
  (postxl) lives once at the app root (`src/App.tsx`); individual tooltips just
  need the trigger/content wrapper, not their own provider.
- **Touch: no hover or focus highlight**, not even `focus-visible` rings (`docs/design.md` §7, #761): one
  unlayered rule in `styles.css` zeroes ring and outline of every focused element on touch except text fields (and the label or
  swatch a hidden file/colour input draws its ring on), so components need no `touch:` ring fixes. Tailwind's `hover:` only fires on `(hover: hover)`;
  an own `focus:bg-*`/`focus:text-*` on a menu or select entry gets a
  `touch:[&:focus:not(:focus-visible)]:*` counterpart that keeps the resting look. postxl's own entry
  fill is dropped centrally by one rule in `styles.css`.
- Style components through their `variant`/`size` props, not by re-implementing
  their look in Tailwind. You MAY add Tailwind classes to tweak spacing/layout —
  just don't rebuild what a prop already does.
- Don't hand-size text: the compact text scale in `src/styles/styles.css`
  (`@theme { --text-* }`) drives sizing via tokens, so the component `size`
  props already render at the right proportions.
- **Tailwind first — for essentially everything. No inline styles (`style={{…}}`),
  and CSS is the rare exception, not a peer option.** (Inline exceptions: the one
  category-colour helper sets `--cat-*` custom properties, see
  `docs/decisions/0002-category-colors.md`; and `useVisualViewportInset` sets the
  keyboard inset `--vv-inset` and `--vv-height` on `BottomSheet`, values that change while the
  keyboard animates; `AvatarCropper` sets the picture's place `--crop-*` while it is dragged, `PhotoCropper` its frame's (#867); `ImageManager`'s tiles take dnd-kit's
  per-frame `transform`/`transition` while they are sorted, and its drag card the size of the slot under the finger, #643; `useRubberBand` moves the shell's `<main>` by
  `transform` while a finger pulls past the page's end on touch, #628; the `Lightbox` moves its image track by `transform`
  while a finger drags it and while it slides to the next image, #613, and scales and moves the shown image while it is
  zoomed, #614; the symbol picker's virtual grid (`components/tags/IconPicker.tsx`, `@tanstack/react-virtual`) sets its
  full height and each row's `transform`, #769; `useGripReorder` sets each row's offset `--drag-y` while one is dragged, #630.) Tailwind covers almost every
  case, *including one-off custom values* via arbitrary-value utilities:
  `w-[37.35px]`, `text-[13px]`, `gap-[3px]`, `bg-[#f59e0b]`, `grid-cols-[1fr_1.5fr]`,
  `translate-x-[2px]`, … — any property, any value. So **a custom number is never a
  reason to write CSS.** Likewise a *dynamic-but-discrete* value (e.g. quarter-fill
  star widths) maps to fixed utilities (`w-1/4 w-1/2 w-3/4 w-full`) or arbitrary
  values — not a `data-*`-attribute + CSS table.
  - **Reused styling → a styled React component** (Tailwind classes inside it),
    not a shared CSS class.
  - Reach for `styles.css` / raw CSS **only** when Tailwind genuinely can't express
    it: complex multi-step `@keyframes`, or styling browser-native / third-party
    elements you can't attach classes to. Keep it minimal — don't recreate
    utilities (colors, sizes, spacing, widths) as CSS rules. A new CSS rule for one
    of those is almost always the wrong call; if you're writing one, stop and find
    the Tailwind way first.
- `theme.css` holds the design tokens; **look, layout, wording and states follow [`docs/design.md`](docs/design.md)**. **If a
  value must differ by light/dark (e.g. an accent color), that's the one legit
  reason to add CSS here:** add the token to *both* the `:root` and `.dark` blocks,
  map it once
  in `styles.css` `@theme inline` (`--color-x: var(--x)`), then use the generated
  utility (`text-x`/`bg-x`). Do this *sparingly* — only for genuinely theme-able
  values, don't tokenize one-offs. (Example: `--star`, the rating-star gold.)
- `styles.css` restores Tailwind v3's default `border-color: var(--border)` (v4
  drops it, so a bare `border` would fall back to `currentColor` — too bright in
  dark, too dark in light). Add explicit `border-*` only to override.
- **Animations & `prefers-reduced-motion`:** decide per animation whether it
  should be gated. The theme-switch reveal (`ThemeSegment` in `src/components/ThemeMenu.tsx`) is intentionally
  user-initiated and runs regardless; gate larger/automatic motion behind
  reduced-motion.
