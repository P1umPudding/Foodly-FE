# Architektur — verbindliche Muster

Kurz und konkret. Gilt für jede PR; Abweichungen nur mit Decision-Note
(`docs/decisions/`). Stil-, Kommentar- und Git-Regeln stehen in `CLAUDE.md` und
werden hier nicht wiederholt.

> Stand: `main` (REST-Anbindung #12, Rezept-Editor #13, Skaile-Preview #21).

## 1. Datenzugriff nur über `src/api`

- Komponenten, Hooks und Seiten rufen **ausschließlich** `foodly.*` aus
  `src/api/index.ts`. Kein `fetch`, kein `WebSocket` außerhalb von `src/api`.
- Transport (`docs/decisions/0001-rest-transport.md`):
  - **REST** (`src/api/rest.ts`) für alles, was das Backend implementiert. Basis-URL
    `VITE_API_URL` (Default `/api/v1`, in Dev über den Vite-Proxy → `:8080`,
    `vite.config.ts`). Nie hardcoden.
  - **Mocks** (`src/mocks/index.ts`) über den `SocketClient`-Mock-Responder. Mit
    `VITE_MOCK=1` (die Skaile-Preview setzt das automatisch, außer `VITE_API_URL`
    oder `VITE_MOCK` sind in Env oder `.env*` gesetzt) läuft **alles** über Mocks;
    ohne wird der Mock-Responder gar nicht geladen (fehlende Endpoints: Stubs, s. u.).
  - **Stubs** für fehlende Endpoints im REST-Modus (Alpha): Zweig in der
    `foodly.*`-Methode, Daten in `localStorage` (`foodly.stub.*`), Register
    `src/api/stubs.ts` (`isStubbed`), UI-Hinweis „Demo“. Regeln:
    `docs/decisions/0003-backend-gap-stubs.md`.
  - **WebSocket** (`src/api/socket.ts`) ist für späteres Live-Editing reserviert und
    wird heute nicht verbunden.
- Jede neue `foodly.*`-Methode bekommt **beide Zweige** (`USE_MOCKS ? socket.request(...) : rest.*`)
  und einen Mock-Handler, damit `VITE_MOCK=1` vollständig bleibt.
- Fehlervertrag: Transport wirft `Error(message)` (REST: `error.message` aus dem
  Envelope, sonst `HTTP <status>`). Aufrufer fangen das über die Hooks (Abschnitt 4).
- Response-Hüllen (`{ data }`, `{ data, cursor }`) werden **in `foodly.*`** ausgepackt;
  Seiten sehen nur Domain-Typen. Cursor-Pagination: `collectPages` (`rest.ts`) für
  kleine Listen, `useRecipeSearch` für Infinite Scroll.
- Export (`src/export/`, #646): Rezepte als Foodly-ZIP oder schema.org. Formate, Feldzuordnung und Typ-Guard:
  [`decisions/0010-recipe-file-format.md`](decisions/0010-recipe-file-format.md). Er liest über
  `foodly.listRecipesForExport`/`getRecipeForExport` direkt vom Server, nie aus dem Offline-Cache.
- Import aus Datei (`src/import/recipeFile.ts`, #647): ein Rezept wird ein Entwurf im Editor, mehrere legt
  `importRecipes` nacheinander über `foodly.createRecipeOnline` an (nie über die Offline-Warteschlange). IDs aus der
  Datei zählen nicht, Zutaten und Tags werden über Namen gefunden. Einzige Ausnahme ist die Nutzer-ID der eigenen Bewertung (#831).
- Offline-Speicher (`src/api/offline`, #354/#355): gerätelokal (IndexedDB +
  Einstellungen in `localStorage`). Bei aktivem Offline-Modus schreiben
  `getRecipe`, `searchRecipes` und die Katalog-Reads in `foodly.*` durch und
  antworten ohne Netz aus dem Cache (`navigator.onLine === false` oder
  `NetworkError` aus `rest.ts`; HTTP-Fehler werfen wie bisher). Komponenten
  nutzen `foodly.offline.*`; nur die Profil-Einstellungen importieren
  Einstellungen und Speicher direkt.
  Schreibzugriffe (#356) gehen ohne Netz in die Warteschlange (`offline/queue.ts`,
  Store `queue`): sie wirken sofort lokal, Bearbeitungen eines Rezepts werden zu
  einem Request zusammengefasst, offline angelegte Rezepte haben bis zum Hochladen
  eine negative temporäre id (Alias-Map → echte id); Notiz und Kommentare dazu
  warten lokal und gehen nach dem Hochladen an den Server (#478); beim Leeren des
  Offline-Speichers werden sie verworfen (#452). Hochgeladen wird strikt in
  Reihenfolge vor jedem Download. Lehnt der Server eine Änderung ab (4xx außer
  401/408/429, `ApiError.status` aus `rest.ts`; #357), wird sie verworfen und als
  Konflikt-Eintrag (`offline/conflicts.ts`, Store `meta`) im Profil gezeigt
  (kopieren/verwerfen, kein Merge); die Warteschlange läuft weiter. Jeder andere
  Fehler (5xx, abgelaufene Sitzung) hält sie an. Ein Rezept-PUT trägt den
  `updatedAt`, auf dem die Änderung aufbaut, als `baseUpdatedAt` (#558); wurde das
  Rezept inzwischen woanders geändert, antwortet der Server 409 `STALE_RECIPE` und
  es gibt einen Konflikt-Eintrag, auch online. Lokale Kopien tragen nur
  Server-Stempel; nach eigenen Uploads geht die Basis auf den neuen Stempel weiter
  (Warteschlange und `latestBase`). Fotos, Kopieren und Kategorien
  anlegen/ändern/sortieren/löschen sind offline gesperrt; die Bedienelemente sind
  dann deaktiviert mit Hinweis (`useOffline`).
  Der Sync (#625, `offline/sync.ts`) lädt nur Geändertes: Er fragt einmal `GET /recipes/sync-state` und holt die
  gecachten Rezepte, deren `syncVersion`, `myRole` oder `myAccessSince` abweicht (nur Gleichheit, nie Zeit oder
  Reihenfolge); fehlt ein Rezept dort, wird es entfernt. Einmal am Tag und nach einem App-Update lädt er alle.
  Invariante: Eine Kopie trägt `syncVersion` nur, wenn ihr Inhalt genau so vom Server kam. Lokale Änderungen
  (`offline/localWrites.ts`) und Teiländerungen (`patchCachedRecipe`) lassen sie weg.
  Neue Felder im Rezept-Detail müssen im Backend die Version erhöhen.
  Kataloge (`me`, Tags, Zutaten, Kategorien, #626) fragt der Sync mit dem gespeicherten ETag an; bei 304 bleibt die
  Kopie. Daten und ETag schreibt `writeCatalog` in einer Transaktion, lokale Änderungen ohne ETag (verwirft den alten).
  Auch die normalen Katalog-Reads speichern den ETag. Mehrseitige Kategorien (> 100) haben keinen und laden immer.
  Einkaufslisten (#827, `offline/shoppingLists.ts`, Store `shopping`): jede Antwort zu einer geöffneten Liste wird
  gespeichert, sofern „Einkaufslisten speichern“ (Aus · Nur WLAN · Immer) es erlaubt; ohne Netz kommen Übersicht und
  Liste von dort. Offline geht nur das Abhaken. Bei gespeicherten Listen läuft **jeder** Haken durch die Warteschlange,
  auch mit Netz (`foodly.shopping.setChecked`): je Artikel wartet nur der letzte Zustand, Haken gehen in einem eigenen
  Lauf neben den Rezept-Änderungen und auf jeder Verbindung hinaus (`uploadTicks`), auch wenn „Hochladen“ auf „Nur WLAN“ steht. Ein 404
  (Artikel oder Liste gelöscht) entfällt ohne Konflikt-Eintrag. Die Seite legt wartende Haken über jede Server-Antwort
  (`queuedTicks`), das Polling (#825) überdeckt sie also nicht.

## 2. Typen: `protocol.ts` vs. View-Modelle

- `src/api/protocol.ts` = **Wire-Vertrag**, 1:1 zum Backend (camelCase, wie geliefert).
  Nur Typen, keine Logik. Write-Bodies eigene Typen (`CreateRecipe`, …), weil sie
  sich von den Read-Typen unterscheiden (IDs statt expandierter Refs).
- Abweichende Formen werden an der API-Grenze angepasst: `src/api/adapters.ts`
  (z. B. `previewToRecipe`).
- Abgeleitete Werte als **reine Funktionen** in `src/api/views.ts` (`myRole`,
  `collaborationState`, `averageRating`, `formatIngredient`, `scaleAmount`, …).
  Keine abgeleiteten Felder in die Wire-Typen schreiben.
- **Eigene Rolle** immer über `myRole(recipe, userId)`: Der Server liefert sie (`recipe.myRole`), weil Rezepte auch mit
  Gruppen geteilt sind (`editorGroups`, `viewerGroups`, #600). Nur alte Offline-Kopien ohne das Feld fallen auf die
  direkten Listen zurück (`roleOf`). Teilen (Backend #599): Besitzer und Bearbeiter ändern die Freigaben frei, Betrachter
  fügen nur Betrachter hinzu, den Besitz überträgt nur der Besitzer. Das löst F1 (a) („Gruppe nur als Vorauswahl“) und
  F3 (a) („nur der Besitzer teilt“) ab, Entscheidung vom 16.12.2026 (`docs/plan.md`, Abschnitt „Offene Punkte“,
  „Gruppen ↔ Rezepte“).
- **Geteilte Kategorien** (#877, Backend #870/#871): Ein Rezept kann auch nur über eine Kategorie sichtbar sein, dann
  steht der Nutzer in keiner Liste des Rezepts; `myRole` nennt trotzdem seine Rolle. `categoryShare` sagt, ob und wie
  Kategorien das Rezept weitergeben, und zählt in `collaborationState` wie eine Freigabe. Die Felder sind optional, weil
  alte Offline-Kopien sie nicht haben. Beteiligte einer Kategorie liest und ändert `foodly` einzeln
  (`getCategoryMembers`, `setCategoryMember`, `setCategoryGroup`, …), nie als ganze Liste. Die Regeln rechnet nur der Mock
  nach (`src/mocks/access.ts`, `categories.ts`).
  `listCategories` liefert eigene und geteilte Kategorien in der Reihenfolge des Nutzers (#878). Ändern und
  löschen darf nur der Besitzer (`isOwnCategory`), Rezepte hinzufügen auch ein Bearbeiter (`canAddTo`), entfernen der
  Besitzer alle und ein Bearbeiter die eigenen (`canRemoveFrom`, alle in `views.ts`). Jede Zuordnung ist ein eigener
  Aufruf (`addToCategory`, `removeFromCategory`, #885), nie die ganze Liste, damit niemand fremde Änderungen
  überschreibt. Offline wartet sie einzeln in der Warteschlange, `listCategories` legt Wartendes über die Antwort des
  Servers; wartende Listen aus der Zeit davor lädt die Warteschlange noch hoch.
  Teilen (`ShareCategoryDialog`, #879) liest beim Speichern erst den Stand und sendet nur die Unterschiede
  (`categoryShares.ts`), Entfernen zuerst; danach lädt der Katalog neu. Rahmen, Besitzübergabe und Listenabgleich teilt
  der Dialog mit dem des Rezepts (`src/components/share/`).
- **Öffentliche Links** (#516, Backend #515): Besitzer und Bearbeiter verwalten sie im Teilen-Dialog
  (`share/PublicLinks`), Änderungen gelten sofort. `/r/:token` (`pages/PublicRecipe`) zeigt das Rezept ohne Anmeldung:
  die Mehrzahl der Zutaten bringt die Antwort selbst mit (`IngredientRef.plural`, `weightPlural`, #896),
  `foodly.publicRecipe` geht ohne Bearer, Refresh und Offline-Cache; statt der Kataloge steht ein
  `StaticCatalogProvider` bereit, der nur die im Rezept genannten Tags kennt. `noindex` kommt als Meta-Tag und als
  Header für `/r/*` und `/c/*` (`src/securityHeaders.ts`). „In mein Foodly übernehmen“ (#876, `foodly.copyFromPublicLink`) legt
  Angemeldeten eine eigene Kopie an; abgemeldet führt der Knopf über `/login?next=…` zurück, kopiert wird erst dort.
  `/c/:token` (#881, Backend #872, `pages/PublicCategory`) zeigt genauso eine Kategorie mit Suche nach Namen,
  `/c/:token/recipes/:id` eines ihrer Rezepte. Beide Routen teilen sich die Seite, damit Liste, Suche und Scrollposition
  auf dem Rückweg erhalten bleiben (über die Anmeldung hinweg aus `sessionStorage`). Ein 404 beim Rezept heißt „Link unbekannt“ oder „nicht mehr in der Kategorie“; erst
  `foodly.publicCategory` unterscheidet das. Rahmen und Rezeptansicht liegen in `src/components/public/`.
- **Einladungslinks** (#873, Backend #868): `/invite/:token` (`pages/Invite`) zeigt ohne Anmeldung, wer wozu einlädt
  (`foodly.invites.preview`, ohne Bearer). Erst „Annehmen“ gibt die Rolle (`foodly.invites.accept`), auch nach dem
  Umweg über `/login?next=…` oder `/register?next=…` nie von selbst. `noindex` wie bei `/r/*`. Ein Toast, der erst in der
  App erscheinen soll, geht über `toastOnArrival` (`src/lib/arrivalToast.ts`), denn außerhalb gibt es keinen Toaster.
  Besitzer und Bearbeiter verwalten die Links im Teilen-Dialog (#874, `share/InviteLinks`). Beide Link-Arten bauen auf
  `share/LinkSection` und bekommen das geteilte Ding als `ShareTarget`. Rezept und Kategorie (#882, nur der Besitzer)
  teilen sich den Umschalter samt Abschnitten (`share/ShareKinds`). Wie viele Rezepte ein öffentlicher Kategorie-Link
  nicht zeigt, ergibt der Vergleich mit `foodly.publicCategory` (`category/PublicCategoryNotice`); scheitert er, fehlt
  nur der Satz. Die Farbe in der Einladungs-Vorschau liefert erst das Backend mit #949, bis dahin ist das Zeichen grau.
  Links gelten sofort, Personen und Gruppen erst mit „Speichern“. Beim Öffnen liest der Dialog die Freigaben neu, sonst
  fehlte in der Liste, wer inzwischen eine Einladung angenommen hat.
- Asset-URLs (Bilder, Tag-Icons) nur über `src/api/assets.ts` — eine Stelle für das
  Backend-Schema (Rezeptbilder: Lesen als `ImageRef`, Schreiben als IDs;
  angezeigt über das öffentliche `GET /images/{hash}`, FE #144). Tag-Symbole sind statische Dateien (unten,
  „Tag-Symbole“); `useTagIcon` ist der eine Hook, der `assets.ts` statt `foodly.*` aufruft. Die Betreiber-Symbole von
  früher (`Name~svg:<hash>`, `/tags/:id/icon`) gibt es seit #973 nicht mehr: `parseTagId` liest eine solche ID aus
  altem Offline-Speicher oder einer Datei als `Name` ohne Symbol.

## 3. Kataloge & globaler State

- `src/catalog/CatalogProvider.tsx` lädt Tags, Users, Ingredients und `me` einmal und
  stellt `byId`-Maps bereit. Neue globale Lookup-Daten gehören hierhin, nicht in
  Seiten-State. Ohne `me` rendert er statt der App einen Fehler mit „Erneut versuchen“.
  Die Kategorien des Nutzers lädt er beim Start und neu (im Hintergrund), wenn eine
  Rezept-Änderung ihre Mitglieder ändert: wer anlegt, kopiert oder löscht, ruft
  `useRefreshCategories()`. Änderungen von woanders (anderes Gerät, Freigabe, Import) holt
  er selbst (#636): beim Sichtbar-Werden bzw. nativen Resume, bei `online`, nach einem
  fertigen Offline-Sync (`foodly.offline.onSynced`) und wenn eine Rezeptliste
  (`useRecipeSearch` meldet jede Seite über `useNoteListedRecipes`) ein Rezept zeigt, das
  in keiner Kategorie steht und noch nicht gemeldet war (höchstens alle 30 s).
- App-weiter State als Provider in `src/App.tsx` oder, wenn er an der Sitzung hängt,
  in `RequireAuth` (z. B. `TimerProvider`: pro Nutzer, mit `key` auf die User-ID, umschließt
  die `AppShell`, damit Timer Navigation überleben). Kein globaler Store (kein
  Redux/Zustand) ohne Decision-Note.
- Feature-State als reine Reducer/Funktionen + Hook: Liste in `src/list/`
  (`state.ts`, `query.ts`, `url.ts`, `persistence.ts`, `useListState.ts`), Editor in
  `src/editor/` (`draft.ts`, `useAutosave.ts`, `access.ts`), Detail und Koch-Modus in `src/cook/` (`size.ts`: Größe als
  `?servings`/`?factor`; `checkedIngredients.ts`: abgehakte Zutaten als kleiner In-Memory-Store mit
  `useSyncExternalStore`, pro Rezept, ohne Web Storage — festgelegt in
  `docs/superpowers/specs/2026-11-13-detail-cook-redesign-design.md`).
- Persistenz im Browser nur über versionierte `localStorage`-Keys pro User
  (Muster: `src/list/persistence.ts`, `foodly:<feature>:<userId>`, `VERSION`).
- URL ist Quelle für teilbaren State (Filter in `src/list/url.ts`, Rezeptgröße in `src/cook/size.ts`).

## 4. Hooks & Lade-/Fehler-/Leer-Zustände

- One-shot-Reads: `useRequest(run, deps)` (`src/hooks/useRequest.ts`) →
  `loading | ready | error`.
- Paginierte Reads: `useRecipeSearch` (akkumuliert Seiten, reset bei Query-Wechsel). Schlägt eine Folgeseite
  fehl, bleibt der Cursor (`hasMore`), `loadMoreError` ist gesetzt und das Paging pausiert bis `retryLoadMore`
  (kein Auto-Retry über den Sentinel). Für andere Cursor-Listen (z. B. die Admin-Listen, #603) gilt dasselbe
  Muster über `usePagedList(fetchPage, key)`.
- Schreiben mit Autosave: `useAutosave` (Debounce, single-flight, Koaleszenz).
- Jede datengetriebene Ansicht rendert **alle drei** Zustände:
  - Laden → Skelette in der Form des Inhalts (postxl `Skeleton`, Redesign §1.7; z. B.
    Rezeptliste je Ansicht), postxl `Loader` nur für kleine Einzelbereiche,
  - Fehler → postxl `Alert` (Muster: `src/pages/RecipeDetail.tsx`),
  - Leer → expliziter Leer-Text, nie eine leere Fläche.
- Einzelaktionen (Upload, Kopie erstellen) melden Fehler per `Toaster`-Toast.
- Berechtigungen im UI sind UX, nicht Sicherheit: reine Prädikate (`canEdit`,
  `canViewRecipe`) neben den Views; das Backend erzwingt per 403.

## 5. Routing

- `BrowserRouter` + `<Routes>` in `src/App.tsx`; Seite = Komponente in `src/pages/`.
- Statische Segmente vor Parametern (`/recipes/new` vor `/recipes/:id`).
- Seiten mit seed-einmal-State per `key` auf die Route-Identität remounten
  (`RecipeEditorRoute` in `src/App.tsx`; `/recipes/new` je Verlaufseintrag, #400).
- Kein Data Router, also kein `useBlocker`. Ein neuer, noch nicht angelegter Entwurf fragt vor dem Verlassen
  („Entwurf verwerfen?“, #400): `useLeaveGuard` (`src/editor/`) fängt In-App-Links per Klick-Listener in der
  Capture-Phase ab und spielt den Klick nach „Verwerfen“ erneut ab; die Android-Zurück-Taste fragt `leaveGuard.ts`;
  Tab schließen über `beforeunload`. Browser-Zurück im Web und `navigate()` ohne Link bleiben offen (#424).
- Code-Splitting (#221): Start, Liste, Detail und 404 liegen im Einstiegs-Chunk (häufige erste Seiten);
  Editor, Koch-Modus, Kategorien, Kategorieseite, Profil (seit #354), Login und Registrierung lädt `React.lazy` nach. Jede lazy Route
  steckt einzeln in `LazyRoute` (`src/components/RouteErrorBoundary.tsx`), damit Shell und Tab-Leiste stehen bleiben:
  Fallback ist ein Skelett in Seitenform aus dem Einstieg (nie aus der Seite selbst importieren), ein gescheiterter
  Chunk zeigt `ErrorState`, „Erneut versuchen“ lädt die Seite neu (React.lazy merkt sich den Fehler). Neue seltene
  Seiten genauso einhängen; Tests warten auf lazy Seiten mit `await findBy…` oder `lazyPageLoaded()`
  (`src/test/lazyRoutes.ts`), nie darauf, dass ein früherer Test die Seite schon geladen hat.
- Einstiegs-Chunk und `@postxl/ui-components` (#309): postxl kommt als eine vorgebündelte Datei ohne PURE-Annotationen und
  lässt sich nicht tree-shaken; ungenutzte Komponenten bleiben im Einstieg. Den Code von postxl beim Build umschreiben ist
  ausgeschlossen (gilt als Patch). Ungenutzte postxl-Abhängigkeiten, die nur ihr eigener Top-Level-Code im Einstieg hält,
  kommen in die Liste in `src/treeshake.ts` (Kriterien dort). React Router 7 (#333, Begründung #334) gehört ebenfalls
  zum Start: sein Kern ist ein einziges Modul, das Foodly fast vollständig nutzt.
- Vendor-Chunks (#751, ersetzt die Regel „Limit knapp über die Einstiegsgröße“ aus #334): Der Einstieg war auf 971 kB
  gewachsen, vor allem durch Bibliotheken. Weil postxl ein Modul ist, landet jeder postxl-Export, den irgendein Chunk
  braucht (z. B. `Calendar` im Planer mit `react-day-picker` und `date-fns`), samt Abhängigkeiten im Einstieg. Das Limit
  von 800 kB wird nicht mehr angehoben. Stattdessen legt `output.manualChunks` (`src/vendorChunks.ts`) alle Bibliotheken,
  die der Einstieg statisch erreicht, in `vendor-react` (React, React DOM, Scheduler, React Router) und `vendor` (alle
  übrigen). Beim ersten Aufruf lädt der Browser damit gleich viel, aber in drei Dateien; schneller wird der Start
  dadurch nicht, auch nicht nach einem Deploy: Der Service Worker lädt bei einer neuen Version alle Shell-Dateien neu
  (`cache: 'reload'`), nur ohne ihn hilft der HTTP-Cache (`/assets/*` ist `immutable`, unveränderte Vendor-Chunks
  behalten ihren Hash). Weniger Code beim Start bräuchte PURE-Annotationen in postxl (upstream). Bibliotheken, die nur lazy Seiten importieren
  (jsQR, die dnd-kit-Kopie von Editor und Planer-Zuordnung, Capacitor), bleiben in lazy Chunks. Die Warnung meldet sich jetzt nur, wenn der
  App-Code des Einstiegs oder eine der beiden Vendor-Gruppen über 800 kB wächst; was beim Start insgesamt geladen wird
  (Stand #751 rund 976 kB), überwacht sie nicht mehr. Stand #751: Einstieg
  315 kB, `vendor` 480 kB, `vendor-react` 182 kB (roh, Web).
- Kein Data Router (`createBrowserRouter`) → kein `useBlocker`; Verlassen-Schutz via
  `beforeunload` + Flush bei Unmount. Lesezugriffe (`getRecipe`, `searchRecipes`) warten auf den
  noch laufenden Unmount-Save (`src/api/pendingSaves.ts`, max. 10 s); Requests deshalb in Effects
  starten, nicht im Render. Migration nur mit Decision-Note.
- Struktur (Phase 5 rev. 3, `docs/superpowers/specs/2026-07-07-phase-5-dashboard-app-restructure-design.md`;
  bei der Navigationsform hat das Redesign Vorrang, `docs/design/redesign/README.md` §1.6):
  `/recipes` Liste; `/` Start-Seite (`Home`, Spec rev. 3); mit mindestens einem Listen-Parameter
  (`LIST_PARAM_KEYS` in `src/list/url.ts`) leitet `/` samt Query und Hash auf `/recipes` weiter
  (`src/pages/RootRoute.tsx`). Abschnitte der Start-Seite sind `HomeSection`s
  (`src/components/home/`); sie melden ihren Zustand an `HomeSectionsProvider`, der die Karte
  „Nichts zu zeigen“ nur zeigt, solange keiner gemeldet ist oder alle leer sind. Kategorien nur
  als Filter `/recipes?cat=<id>` (keine eigene Route).
  `src/components/shell/`: `AppShell` mit `NAV_DESTINATIONS` (`nav.ts`, einzige Quelle,
  „Start“, „Rezepte“, „Planer“, „Einkauf“, „Gruppen“; Gruppen mit `tabBar: false` nur in der Seitenleiste, #672); ab 761 px (`useIsDesktop`) Seitenleiste
  (einklappbar, Kategorien, Profil), darunter Tab-Leiste + „+“-FAB + Avatar. Das Fenster
  bleibt der Scroll-Container; feste Seitenleisten nutzen `--shell-left`/`--shell-bottom`.
  Kopfzeile (#228): Unterseiten (Rezept, Kategorie, Editor) zeigen Zurück-Pfeil und Brotkrume
  „<Herkunft> / <Name>“. Seiten legen ihre Aktionen per `HeaderActions` (Portal) in die Kopfzeile
  und melden den Namen per `HeaderCrumbName` (`PageHeader.tsx`, ohne Router-Import); Dialoge
  bleiben im Seitenbaum. Die Herkunft merkt sich `useOrigin` je History-Eintrag (sessionStorage).
  Seiteninhalt in `Page` (max. 1080 px, Liste `wide` 1280 px).
  Groups-Routen erst nach B12 + Backend #13.
- Koch-Modus (#209): `/recipes/:id/cook` (`CookMode`, per `key` auf die id) liegt hinter `RequireAuth`, aber
  ohne `AppShell`. Unter `RequireAuth` wählt jede Route ihren Rahmen per Layout-Route: `ShellLayout`
  (`AppShell`) für alle anderen Seiten, `BareLayout` (nur `TimerPanelProvider`) für den Koch-Modus. Timer,
  Kataloge und der eine `Toaster` (`AppToaster`, Abstand je nach Route) hängen an `RequireAuth`, damit
  laufende Timer und ein offener Alarm-Toast den Wechsel Detail ↔ Koch-Modus überstehen. Der aktuelle
  Schritt steht nicht in der URL; ✕/„Fertig“/Esc gehen mit Verlauf zurück, sonst zu `/recipes/:id` mit
  dem Größen-Parameter.
- Anmeldung (#142): `/login` und `/register` liegen **außerhalb** von `AppShell` und
  `CatalogProvider` (hinter `RedirectIfSignedIn`); `/r/:token` und `/c/:token` (öffentliche Links, #516, #881) und `/invite/:token` (Einladung, #873) stehen außerhalb beider Guards; alle anderen Routen inkl. 404 hängen an
  `RequireAuth` (`src/components/shell/RequireAuth.tsx`), der ohne Sitzung synchron mit
  `replace` auf `/login?next=<pfad+query+hash>` umleitet und `TimerProvider` und `CatalogProvider` mit
  `key={userId}` rendert (die Shell kommt erst darunter, siehe Koch-Modus). `next` nur app-intern (`src/lib/safeNext.ts`). Nach dem
  Anmelden leitet `RedirectIfSignedIn` weiter, nicht die Seite. Im Mock-Modus ist immer
  jemand angemeldet: nichts geschützt, `/login` → `/recipes`.
- Sitzungsende (#143): Wie die Sitzung in diesem Tab endete, steht in
  `foodly.auth.sessionEnd()`. Abmelden hier → `/login` ohne `next`; Ablauf (`expired`) →
  `/login?next=…` mit Router-State `{ expired, email }` für Hinweis und Vorausfüllen; Abmelden in
  einem anderen Tab → `/login?next=…` ohne Hinweis.
- Aufräumen beim Abmelden (#502): `src/api/userStorage.ts` löscht alle
  `localStorage`-Keys, die mit `foodly.`, `foodly:` oder `foodly-` beginnen, außer den Geräte-Einstellungen
  (Theme, eingeklappte Sidebar, Offline-Einstellungen) und den Keys, die ihr eigener Code aufräumt (Sitzung,
  Offline-Besitzer); dazu den Offline-Speicher. Neue gerätebezogene Keys gehören in deren `KEEP`-Liste. Beim Ablauf
  bleibt alles (Offline-Nutzung durch dieselbe Person). Gelöscht wird nur im Tab, der abmeldet (`localStorage` teilen
  alle Tabs); ein anderer Tab sieht nicht, ob dort abgemeldet wurde oder die Sitzung ablief. Der Einladungscode aus `/register?code=` verlässt sofort die
  URL und wartet in `sessionStorage`.

## 6. UI & Styling

Verbindlich nach `CLAUDE.md`: nur `@postxl/ui-components` für Controls, Tooltips
über den Wrapper `src/components/Tooltip.tsx` (postxl-API; auf Touch öffnet ein
unkontrollierter Tooltip nie, #519), Tailwind first, keine Inline-Styles, Theme-Tokens nur in `theme.css` für
Light/Dark-Werte. Wiederverwendetes Styling = React-Komponente. Komponenten nach
Feature in `src/components/<feature>/`.

**Panels und Menüs** (#597): `ResponsivePanel` ist am Desktop ein Popover, `ResponsiveMenu` ein Dropdown; am Handy sind beide
ein Bottom-Sheet. Jedes Aktions- und Optionsmenü läuft über `ResponsiveMenu` (Einträge als `MenuItem[]`), nicht direkt über
`DropdownMenu`. Ausnahme: `SortMenu`, das es nur am Desktop gibt (am Handy sortiert `MobileListOptions`).

**Fokus beim Öffnen** (#639): Beim Öffnen auf Touch (`pointer: coarse`) bekommt kein Eingabefeld den Fokus, sonst springt
die Tastatur auf; der Dialog bzw. das Sheet selbst bekommt ihn. Mit Maus geht er ins Feld. Dafür `useFocusOnOpen`
(`onOpenAutoFocus`) und `useFocusOnMount` aus `src/hooks/useFocusOnOpen.ts` nutzen. Ausgenommen sind Felder, die man
gerade zum Schreiben angetippt hat, sowie Anmelden und Registrieren.

Kategorie-Farben (ADR [0002](decisions/0002-category-colors.md)): eine gespeicherte
Farbe, Rollen `dot/soft/ink/line` pro Theme aus `src/lib/categoryColor.ts`.
Einzige Inline-Ausnahme: der eine Helper setzt `--cat-*`-Custom-Properties am
Element, Komponenten nutzen nur `bg-cat-dot`, `bg-cat-soft`, `text-cat-ink`, `border-cat-line`.

Maschinell geprüft (`npm run lint`, `eslint.config.js`, alle Regeln `error`,
Altlasten in `eslint-suppressions.json`):

| Regel | setzt durch |
|---|---|
| `no-restricted-syntax` gegen `button`, `input`, `select`, `textarea`, `dialog` (JSX und `createElement`) | Controls nur aus `@postxl/ui-components` |
| `no-restricted-syntax` gegen `style`/`title` an DOM-Elementen | Tailwind statt Inline-Style; postxl `Tooltip` statt `title=""` (der `--cat-*`-Helper wird gespreizt und fällt nicht darunter) |
| `no-restricted-syntax` gegen `as Error` | Fehlertexte nicht per Cast lesen |
| `no-restricted-syntax` gegen Effekt-Callbacks ohne Block-Body (`useEffect`, `useLayoutEffect`, `useInsertionEffect`, auch als `React.*`) | Ein Effekt gibt React nur bewusst eine Cleanup-Funktion zurück (#211) |
| `no-restricted-syntax` gegen `BrowserRouter`/`MemoryRouter` ohne `useTransitions={false}` | Navigationen laufen wie in React Router 6 ohne `startTransition` (`useTransitions={false}`, App und Tests gleich, #297) |
| `@typescript-eslint/no-floating-promises`, `no-misused-promises` | Promises behandeln (§4), keine async-Handler, deren Fehler verloren gehen |
| `react-hooks/rules-of-hooks`, `exhaustive-deps` | Hook-Regeln |
| `import-x/no-extraneous-dependencies` | jeder Import steht in `package.json`, devDependencies nur in Tests/Configs |
| `import-x/no-restricted-paths` | `src/lib`, `src/api`, `src/list`, `src/import`, `src/nutrition` importieren nichts aus `src/components`; Geteiltes gehört nach `src/lib` (Tests ausgenommen) |
| `no-restricted-imports` (`@capacitor/*`, `@capacitor-community/*`) | Native APIs nur in `src/native/` (ADR [0005](decisions/0005-native-shell.md)); gilt für statische Importe, `import()` bleibt Konvention |
| `no-restricted-imports` (`Tooltip`, `TooltipTrigger`, `TooltipContent` aus `@postxl/ui-components`) | Tooltips nur über `src/components/Tooltip.tsx`, der auf Touch keinen Tooltip öffnet (#519); ausgenommen der Wrapper selbst |

Die beiden UI-Regeln ersetzen seit #750 `react/forbid-elements` und `react/forbid-dom-props` (eslint-plugin-react kann
kein ESLint 10) mit gleicher Reichweite und gleichen Meldungen; eine Ausnahme heißt deshalb
`eslint-disable-next-line no-restricted-syntax -- <Grund>` und schaltet auf der Zeile auch die übrigen Selektoren ab.

Tests (`*.test.ts(x)`, `src/test/`) dürfen rohe Elemente und `style` nutzen.
Begründete Einzelausnahme: `eslint-disable-next-line <regel> -- <grund>`.

## 6a. Native (`src/native/`)

Die App läuft zusätzlich in einer Capacitor-Hülle auf Android und iOS (ADR
[0005](decisions/0005-native-shell.md), Bauen und Prüfen: [`native.md`](native.md)). `src/native/` ist die einzige
Stelle, die native APIs anspricht: `platform.ts` (`isNative()`, `platform()`) liest das von der Hülle injizierte
`window.Capacitor`, ohne `@capacitor/core` zu importieren. Plugin-Adapter kommen ab N2 dazu und werden dynamisch
importiert, damit der Web-Entry-Chunk frei von Capacitor bleibt. Das Web bleibt Primärziel; ohne Hülle verhält sich
alles wie bisher.

- `backButton.ts` + `AndroidBackButton.tsx` (#325): die Android-Zurück-Taste. Ein offenes Overlay
  (`[role=dialog|alertdialog|menu|listbox][data-state="open"]`, das zuletzt im DOM stehende) bekommt ein `Escape`, vom
  fokussierten Element darin aus. Sonst geht es per React Router zurück (ohne Verlauf nach `/`). Auf `/` und `/login`
  schließt die App, auf `/register` nur ohne Verlauf. Eigene Overlays ohne Radix brauchen `data-state="open"`, wie die Lightbox.
- `timerNotifications.ts` (#328): Timer-Benachrichtigungen. Auf iOS bekommt jeder laufende Timer beim Wechsel in den
  Hintergrund eine lokale Benachrichtigung zu seiner Endzeit, bei der Rückkehr werden alle storniert; `TimerProvider` lässt
  einen im Hintergrund abgelaufenen Timer ohne Alarm auf `expired` springen. Auf Android übernimmt das eigene Plugin
  hinter `androidTimers.ts` (#656, [ADR 0012](decisions/0012-native-timer-plugin.md)) und zeigt auch laufende Timer mit
  Countdown, Pause und Stopp. Details: [`native.md`](native.md).
- `keepAwake.ts` (#326): `keepAwake()`/`allowSleep()` über das Keep-Awake-Plugin, in einer Warteschlange. `useWakeLock`
  nutzt nativ nur diesen Adapter (`supported` immer `true`), im Web die Screen Wake Lock API.
- `speech.ts` (#837): Spracherkennung für „Artikel einsprechen“. `speechEngine()` liefert `null`, wo es keine gibt
  (Browser, Gerät oder ältere Hülle), dann fehlt der Knopf. Einziger Adapter mit eigenem Web-Weg (Web Speech API), damit
  Pausen, Hintergrund und Fehler für beide an einer Stelle stehen. Details: [`native.md`](native.md).
- `openExternal.ts` (#326): öffnet eine URL im In-App-Browser. Der Quelle-Link in `RecipeDetail` ruft ihn nativ per
  `onClick` (mit `preventDefault`) auf; im Web bleibt er ein Link mit `target="_blank"`.
- `appShell.ts` (#324): Splash und Statusleiste. `main.tsx` ruft vor `bootstrap()` `startSplash()` (3-s-Fallback),
  `ThemeProvider` beim ersten Render `hideSplash()` (einmalig) und bei jedem Wechsel des aufgelösten Themes
  `setStatusBarStyle()`. Details: [`native.md`](native.md).
- `storage.ts` (#327): die Sitzung in Preferences (`loadAuth`/`saveAuth`, Schreiben in einer Warteschlange); seit #364
  auch die Offline-Einstellungen (`loadPref`/`savePref`, dieselbe Warteschlange).
  `auth.ts` liest nativ aus einem Speicher-Cache, den `bootstrap()` vor dem ersten Render lädt, und schreibt durch;
  eine alte Sitzung aus `localStorage` wird übernommen. Details: [`native.md`](native.md).
- `cacheFile.ts` (#646): schreibt eine im Browser erzeugte Datei in den Cache der App, `share.ts` teilt sie. Aufrufer
  nehmen `saveFile` (`src/lib/saveFile.ts`): im Web ein Download. Details: [`native.md`](native.md).
- `camera.ts` (#359, #405): Kamera oder Fotomediathek in einem Prompt (`getPhoto`), für „Rezept aus Foto“
  (`takeRecipePhoto`) und den QR-Scan im URL-Import (`takeQrPhoto`). Direkt die Kamera für „Fotos hinzufügen“ im Editor auf Android
  (`takeCameraPhoto`, #962). Im Web nie geladen. Details: [`native.md`](native.md).

### Tag-Symbole (Build, #767)

`scripts/build-tag-icons.mjs` läuft als Vite-Plugin (`buildStart`, auch `dev` und `--mode native`, nie unter Vitest)
und schreibt `public/tag-icons/` (gitignored): Lucide und Tabler (outline, ohne „Brand“) als Sprites
`lucide/<erstes-zeichen>.svg`, `tabler/<erstes-zeichen>.svg` (#793), Fluent als `fluent/<codepoints>.svg` (Flat,
ohne FE0F), dazu `manifest.json` → `index/<kategorie>.<hash>.json`, `search.<hash>.json` (en + de), `licenses.json`,
die Liste der Sprites und die Zahl der Emoji (für die Vollständigkeitsprüfung). Im Sprite ist jedes Linien-Symbol ein
`<symbol id="i-<name>">` mit `viewBox 0 0 24 24`, Strich 2 und `stroke="currentColor"`. Welches Sprite, ergibt sich aus dem
Namen allein (`lineSpriteChunk`, `lineSymbolId`), damit `iconUrl` ohne Index auskommt. Die Sprites sind ungleich groß
(bis rund 250 KB roh, 30 KB gzip, Tabler „c“); jedes wird einmal geladen und deckt dann alle seine Symbole ab.
`assets.ts` liest beim ersten Symbol eines Sprites dessen IDs (`<symbol id>`): fehlt die ID (unbekannter oder
umbenannter Name, veraltetes Sprite), fällt das Symbol auf den Namen zurück, denn `<use>` meldet dafür keinen Fehler.
Quellen: npm `lucide-static`, `@tabler/icons` (Versionen fest), vendort `assets/fluent-emoji/`, `assets/lucide/`
(Kategorien), `assets/unicode/` (`emoji-test.txt`, CLDR `de`). Kategorien: `scripts/tag-icon-categories.json`. Ein
Stempel (`node_modules/.cache/foodly-tag-icons.stamp`, Hash der Eingaben) überspringt einen Lauf ohne Änderung, solange die Ausgabe vollständig ist. Der erste Lauf (auch beim ersten `npm run dev`) dauert rund 15 s. **Budgets (Abbruch):** mehr als 15 000
Dateien in `dist`, mehr als 12 MB unter `tag-icons/`, Suchindex über 400 KB gzip, eine Kategorie-JSON über 200 KB gzip,
mehr als 4 000 000 Byte Anteil von `tag-icons/` am Live-Update-ZIP (geschätzt wie `zip -r -X`: Header je Eintrag plus
Deflate, `zipBytes`). Das Budget gilt nur für `tag-icons/`; was sonst ins ZIP wächst (JS-Chunks), deckt es nicht ab.
`precacheList` nimmt `tag-icons/` nie auf.

**Anzeige und Offline (#768):** `iconUrl(ref)` in `src/api/assets.ts` macht aus `lucide:`/`tabler:`/`fluent:` die URL
unter `tag-icons/` (gleiche Herkunft, ohne Bearer), bei Linien-Symbolen das Symbol im Sprite
(`lucide/l.svg#i-leaf`). Nur dort wird die Quelle eines Symbols aufgelöst; `TagSymbol` (`components/TagText.tsx`)
zeichnet Linien-Symbole als `<svg><use href="…"/></svg>` in der Textfarbe und Emoji als `<img loading="lazy">`, ein Fehler fällt auf den
Namen zurück. `public/sw.js` beantwortet `tag-icons/` cache-first aus `foodly-icons-v<set>` (`set` aus
`manifest.json`, vom Plugin `foodly:sw-precache` eingesetzt) und füllt den Cache beim Abruf, nur mit `200`-Antworten vom Typ SVG oder JSON: ein Sprite, einmal geladen, deckt
alle seine Symbole auch offline ab.
`activate` löscht ältere Icon-Caches und behält den des aktuellen Sets.

**Picker (#769):** `components/tags/IconPicker.tsx` (`onPick(ref | null)`, `current?`) in `ResponsivePanel`. Die Abschnitte
kommen aus `manifest.json` (`src/api/tagIcons.ts`, `loadIconCategories`/`loadIconCategory`), jeder Index lädt erst,
wenn eine seiner Platzhalter-Zeilen sichtbar ist (oder per Leiste angesprungen wird). Das Raster ist eine Liste von
Zeilen (Kopf, Unterkopf, 40er-Zellen, Skeleton, Fehler) in `@tanstack/react-virtual`; Höhe und Zeilenlage setzt es per
`style` (Inline-Ausnahme, CLAUDE.md). „Essen & Trinken“ gliedert sich nach Unicode-Untergruppen, die Linien-Symbole
stehen dort zuletzt, damit der erste Blick keine Sprites braucht. Tests rendern die Virtualisierung mit
`src/test/virtualLayout.ts` (`stubLayout`).
Über dem Raster (#770): die Suche (`loadIconSearch` beim ersten Tippen, `matchIcons`: jedes Wort in den Stichwörtern
en + de, Namen mit dem Suchanfang zuerst; Treffer flach, ohne Leiste und Kopf), der Segment-Schalter „Alle“/„Linie“/„Emoji“
(#963, beim Öffnen „Alle“; ein geladener Abschnitt ohne Treffer im Stil fällt weg), „Kein Symbol“ (nur mit
`current`, `onPick(null)`) und am Handy eine Namenszeile (fokussiertes oder zuletzt berührtes Symbol). Offline wird
aus einem Ladefehler „Symbole gibt es nur online.“; was der Service Worker schon hat, bleibt wählbar.

## 7. Tests

- Vitest + Testing Library, jsdom (`vite.config.ts`, Stubs in `src/test/setup.ts`).
- **Reine Logik wird unit-getestet** (Reducer, Mapper, Views, Adapter) — Datei
  `x.test.ts` neben `x.ts`.
- Komponenten/Seiten: Smoke- und Flow-Tests gegen den Mock-Pfad
  (Vorbild `src/pages/RecipeDetail.clone.test.tsx`, `RecipeEditor.test.tsx`).
- REST-Client-Tests mocken `fetch` (`src/api/rest.test.ts`).
- Visuelle Prüfung über Chrome MCP, nie Playwright ins Projekt.
- Vor PR: die fünf lokalen Checks aus `CLAUDE.md` (inkl. `npm run lint`).

## 8. Offene Architekturpunkte

- Auth/Token-Handling: Backend fertig (B7, PR #20); FE baut es in #141–#143
  (Spec `superpowers/specs/2026-11-08-auth-login-design.md`). Sitzung und
  Token-Refresh liegen seit #141 in `src/api/auth.ts`; Anmelden, Registrieren und
  Routen-Schutz seit #142 (§5), Abmelden (heute auf der Profilseite, #245) und Hinweis bei
  abgelaufener Sitzung seit #143. „Passwort ändern“ (`POST /auth/password`, #579) sendet `auth.ts` unter der
  Refresh-Sperre; die Antwort ersetzt das gespeicherte Token-Paar, kein Fehler meldet ab (falsches aktuelles
  Passwort = 403 `PASSWORD_INVALID`). Nativ liegt die Sitzung seit #327 in Preferences statt in
  `localStorage` (§6a).
