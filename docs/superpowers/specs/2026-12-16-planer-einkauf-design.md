# Planer und Einkauf — Design-Spec

Stand 2026-12-16. Wunsch von Daniel, Empfehlungen des Leads von Daniel übernommen (`dec_d76d963a…`). Design-Hinweise vom
Designer (16.12.). Mockup: `docs/design/redesign/` (Screens `planner`, `shopping`, Start „Heute geplant“, als Konzept).

## Ziel

- **Planer:** Ein Kalender mit Wochen- und Monatsansicht (keine eigene Tagesansicht, Daniel 16.12.). Pro Tag kann man für **Frühstück, Mittag und Abend**
  beliebig viele Einträge planen. Es gibt einen persönlichen Plan und einen Plan pro Gruppe.
- **Einkauf:** Einkaufslisten, entweder persönlich oder für eine Gruppe. Positionen lassen sich direkt aus geplanten
  Rezepten übernehmen. Abhaken wird zwischen allen Beteiligten synchronisiert.
- **Start:** Der Abschnitt „Heute geplant“ zeigt eine Vorschau auf den heutigen Tag.

## Entscheidungen (16.12., Daniel)

| # | Frage | Entscheidung |
|---|---|---|
| 1 | Wessen Plan | Es gibt einen persönlichen Plan **und** einen pro Gruppe. Die Ansicht ist kombiniert und filterbar („Alle / Ich / Gruppen“). |
| 2 | Art der Einträge | Ein Eintrag ist ein Rezept **oder** Freitext („Essen gehen“, „Reste“). |
| 3 | Rechte in Gruppen | **Alle Mitglieder** (Besitzer und Mitglieder der Gruppe) planen und bearbeiten Listen. |
| 4 | Sichtbarkeit von Rezepten | Im Gruppenplan dürfen nur Rezepte stehen, die **alle aktuellen Mitglieder der Gruppe sehen dürfen**. Es wird nicht automatisch geteilt. |
| 5 | Mengen | Gleiche Zutaten werden zu einer Position zusammengefasst, wenn sich ihre Einheiten umrechnen lassen. Sonst entstehen eigene Zeilen. Unter jeder Position steht „für A, B“. |
| 6 | Synchronisierung | Bei offener Liste fragt das FE **etwa alle 5 s** per ETag/304 nach, außerdem sofort, wenn die App wieder in den Vordergrund kommt. Ein WebSocket kommt erst später, zusammen mit der Live-Bearbeitung. |
| 7 | Offline | Abhaken funktioniert auch offline über die bestehende Warteschlange (`src/api/offline/queue.ts`) und wird danach nachsynchronisiert. |
| 8 | Mahlzeiten | Die drei Mahlzeiten sind fest: `breakfast`, `lunch`, `dinner` („Frühstück“, „Mittag“, „Abend“). |
| 9 | Reihenfolge | Zuerst kommen der Planer und „Heute geplant“, danach der Einkauf. Das Backend liefert jeweils vorher. |

Ebenfalls übernommen:
- **Portionen pro Eintrag:** Die Einkaufsliste rechnet die Mengen damit hoch.
- **„Einplanen“ und „Auf Einkaufsliste“** stehen in der Rezeptansicht.
- **Einträge verschieben** geht über „Verschieben“ (Tag und Mahlzeit ändern). Drag & Drop ist nicht nötig (Designer).
- **Woche kopieren.**
- **Vorrats-Zutaten:** Beim Übernehmen in die Liste sind Salz, Pfeffer, Öl usw. abwählbar.
- **Abgehakte Positionen** stehen unten, es gibt „Erledigte entfernen“, und es ist sichtbar, wer abgehakt hat.

**Handy-Tab-Leiste (Daniel, `dec_659f9771…`):** Start · Rezepte · Planer · Einkauf · Profil. Gruppen werden die erste Zeile im
Profil („Gruppen ›“, `/groups` als Profil-Unterseite wie `/categories`), der Abschnitt „Gruppen“ auf Start bleibt.

Später, jeweils als eigenes Thema: Erinnerungen („Fleisch auftauen“), iCal-Export, Live-Sync per WebSocket.

## Backend (Fork `Stortox/foodly-backend`)

Die Datenbasis dafür gibt es schon: `ingredients.category` (18 Werte, z. B. `gemuese`, `milchprodukte_eier`) für die
Sortierung nach Supermarkt-Bereich, `ingredient_unit_weights`, `piece_weight_g` und `density_g_per_ml` für das Umrechnen,
und Gruppen mit wirksamer Rolle über `recipe_access` (#598). Datum im Plan: `DATE` ohne Zeitzone (der lokale Kalendertag
des Nutzers), Format `YYYY-MM-DD`.

### B-P: Planer (Issue siehe `plan.md`, Phase 10)

Tabelle `meal_plan_entries`:
- `id`
- **genau eines von** `user_id` (persönlich) **oder** `group_id`
- `date DATE`
- `meal` (`breakfast` | `lunch` | `dinner`)
- `position INT` (Reihenfolge innerhalb von Tag und Mahlzeit)
- **genau eines von** `recipe_id` **oder** `text` (1–120 Zeichen)
- `servings NUMERIC NULL` (wie die Dezimalzahl aus #634)
- `created_by`, `created_at`, `updated_at`

Endpunkte:
- `GET /meal-plan?from=YYYY-MM-DD&to=YYYY-MM-DD[&groupId=n|&personal=true]`: alle Einträge des Zeitraums (höchstens 62
  Tage, sonst 422), persönlich und aus allen Gruppen des Aufrufers, außer es ist gefiltert. Sortiert nach `date`,
  `meal`, `position`. Jeder Eintrag enthält:
  - `id`, `groupId | null`, `date`, `meal`, `position`, `servings`, `text`, `createdBy`
  - `recipe: { id, name, mainImage } | null` (`mainImage`: das Hauptbild als `ImageRef` `{ id, hash, name }` wie im Rezept-Detail, oder `null`). Hat der Aufrufer keinen
    Zugriff (mehr) auf das Rezept, kommt `recipe: { id, name: null, mainImage: null }`, und das FE zeigt „Kein Zugriff“.
  - Hülle `{ "data": [...] }` wie bei `/groups`, `servings` als JSON-Zahl.
  - Kein Paginieren.
- `POST /meal-plan/entries` `{ groupId?, date, meal, recipeId | text, servings? }` → 201, angehängt an das Ende der Mahlzeit.
- `PATCH /meal-plan/entries/:id` `{ date?, meal?, servings?, text? }`: Verschieben und Ändern. Ein verschobener Eintrag
  kommt ans Ende der Ziel-Mahlzeit. Der Plan, das Rezept und die Art (Rezept oder Freitext) lassen sich nicht ändern,
  dafür löscht man den Eintrag und legt einen neuen an. `text` gilt nur für Freitext-Einträge.
- `DELETE /meal-plan/entries/:id` → 204.
- `POST /meal-plan/copy` `{ groupId?, from, to, targetFrom }`: kopiert einen Zeitraum **innerhalb eines Plans** (`from`
  und `to` inklusive, höchstens 31 Tage, sonst 422) und hängt die Einträge an. Einträge, deren Rezept die Gruppe nach
  Regel 4 nicht mehr sehen darf, werden übersprungen. Antwort: `{ data: [neue Einträge], skipped: n }`.
- **Rechte:**
  - Persönliche Einträge: nur der Nutzer selbst.
  - Gruppeneinträge: Besitzer und Mitglieder der Gruppe.
  - Wer keinen Zugriff hat, bekommt 404.
- **Regel 4:**
  - Persönlich: Der Aufrufer muss das Rezept sehen dürfen.
  - Gruppe: **Alle aktuellen Personen der Gruppe** müssen es sehen dürfen (`recipe_access`), sonst
    `422 RECIPE_NOT_VISIBLE_TO_GROUP`.
  - Verliert später jemand den Zugriff, bleibt der Eintrag bestehen, und die Leseregel oben greift.
- **Löschen:** Wird die Gruppe gelöscht, verschwinden ihre Einträge (Cascade). Wird das Rezept gelöscht, verschwinden
  die Einträge ebenfalls.

### B-E: Einkauf (Issue siehe `plan.md`, Phase 11)

Tabellen:
- `shopping_lists`:
  - `id`
  - **genau eines von** `user_id` **oder** `group_id`
  - `name` (1–60 Zeichen)
  - `version BIGINT`: steigt bei jeder Änderung an der Liste oder ihren Positionen und ist die Grundlage für ETag und Polling
  - `created_by`, `created_at`, `updated_at`
- `shopping_list_items`:
  - `id`, `list_id`, `position`
  - `name` (Anzeigename, auch bei Katalog-Zutaten gespeichert)
  - `ingredient_id NULL`
  - `category` (Katalogkategorie oder `sonstiges`)
  - `amount NUMERIC NULL`, `unit TEXT NULL`, `note TEXT NULL`
  - `checked`, `checked_by`, `checked_at`
  - `created_by`, `created_at`
- `shopping_list_item_sources`: `(item_id, recipe_id, meal_plan_entry_id NULL)`. Daraus ergibt sich „für A, B“ und das
  „Erstellt aus n Rezepten“ der Liste.

Endpunkte:
- `GET /shopping-lists`: Listen des Aufrufers, persönlich und aus seinen Gruppen. Jede Liste mit `id`, `groupId`, `name`,
  `openCount`, `totalCount`, `version`, `updatedAt`.
- `POST /shopping-lists` `{ name, groupId? }`, `PUT /shopping-lists/:id` `{ name }`, `DELETE /shopping-lists/:id`.
- `GET /shopping-lists/:id`: Liste mit allen Positionen und `sources: [{ recipeId, recipeName | null }]` je Position (der
  Name nur bei Zugriff).
  - Liefert `ETag: "<version>"`. Bei passendem `If-None-Match` kommt **304** ohne Body. Das ist der günstige Weg für das
    5-s-Polling. Header für CORS freigeben wie bei #624.
- `POST /shopping-lists/:id/items` `{ items: [{ name, ingredientId?, amount?, unit?, note?, recipeId?, mealPlanEntryId? }] }`:
  fügt Positionen im Stapel hinzu, **mit Zusammenfassen auf dem Server:**
  - Eine **offene** Position mit derselben `ingredient_id` und derselben Einheit wird aufaddiert, die Quelle kommt hinzu.
  - Einheiten derselben Dimension werden umgerechnet: Masse (`g`, `kg`) und Volumen (`ml`, `l`). Das Ergebnis steht in der
    Basiseinheit der vorhandenen Position.
  - Alles andere, also andere Einheiten, Freitext, Stück gegen Gramm oder eine abgehakte vorhandene Position, wird eine
    eigene Zeile.
  - Antwort: die Liste wie bei GET.
  - Das Zusammenfassen auf dem Server ist bewusst gewählt: Fügen zwei Personen gleichzeitig etwas hinzu, entstehen
    keine doppelten Zeilen.
- `PATCH /shopping-lists/:id/items/:itemId` `{ checked?, name?, amount?, unit?, note?, position? }`:
  - `checked` **setzt** den Wert und schaltet nicht um. Dadurch ist der Aufruf idempotent und für die
    Offline-Warteschlange geeignet.
  - `checked: true` setzt `checked_by` und `checked_at`.
- `DELETE /shopping-lists/:id/items/:itemId`, `POST /shopping-lists/:id/clear-checked`.
- **Rechte:** wie beim Planer. Persönlich darf nur der Nutzer selbst, bei Gruppen alle Personen der Gruppe, sonst 404.
- **Löschen:** Wird die Gruppe gelöscht, verschwinden ihre Listen. Wird ein Rezept gelöscht, verschwindet nur der
  Eintrag in `sources`, die Position bleibt.

Mengen hochrechnen: Das FE schickt die bereits umgerechneten Mengen, also Rezeptmenge × (`servings` des Eintrags ÷
Rezeptgröße). Dafür nutzt es dieselbe Logik wie das Umrechnen in Detail und Koch-Modus. Der Server rechnet nur gleiche
Dimensionen zusammen.

## Frontend

Allgemeines:
- Datenzugriff nur über `src/api` (`foodly.mealPlan.*`, `foodly.shopping.*`), jeweils mit Mock- und REST-Zweig sowie
  Mock-Daten.
- Neue Seiten: `src/pages/Planner.tsx` (`/planner`) und `src/pages/Shopping.tsx` (`/shopping`, Liste per
  `/shopping/:id`).
- Navigation: Desktop-Sidebar in der Reihenfolge des Mockups (Start, Rezepte, Planer, Einkauf, Gruppen). Handy-Tab-Leiste: Start · Rezepte · Planer · Einkauf · Profil, Gruppen im Profil.

Planer (Designer, 16.12.):
- Kopf: „Heute“, ‹ ›, der Titel des Zeitraums, rechts das Segment Woche/Monat (am Handy in voller Breite darunter).
  Die Woche beginnt am Montag.
- Woche am Desktop: ein Raster aus 7 Tagen × 3 Mahlzeiten. Pro Zelle sind 2 Einträge sichtbar, ab 3 Einträgen erscheint
  „+n weitere“, das die Zelle aufklappt. „+“ erscheint bei Hover bzw. ist auf Touch immer da. Heute ist als Pill `bg-sidebar-accent` markiert.
- Woche am Handy: ein Abschnitt pro Tag mit klebendem Tageskopf (`sticky top-(--site-nav-h)`). Leere Mahlzeiten
  zeigen eine gestrichelte Zeile „+ Frühstück“.
- Monat: am Desktop höchstens 2 Einträge pro Zelle plus „+n“, ein Klick auf einen Tag lässt den Monat stehen und zeigt darunter die Liste des Tages (wie am Handy). Am Handy ein kompaktes Raster mit bis zu 3 Punkten pro
  Tag. Ein Tipp auf einen Tag zeigt dessen Liste darunter.
- Eintrag:
  - Ein Rezept erscheint mit Kategoriepunkt und Link. Freitext ist eine einfache Zeile.
  - Gruppeneinträge zeigen ein `Users`-Icon und den Gruppennamen im Label.
  - Ein Antippen öffnet die Bearbeitung (Dialog bzw. Sheet): Rezept oder Freitext, Tag, Mahlzeit, Plan, Portionen,
    Verschieben, Löschen.
- Leer: `EmptyState` „Noch nichts geplant“ mit „Rezept einplanen“.
- Die Rezeptauswahl im Gruppenplan zeigt nur Rezepte, die die Gruppe sehen darf. Den Rest prüft der Server (422).

„Heute geplant“ auf Start:
- Steht über „Zuletzt bearbeitet“, mit dem Link „Wochenplan“. Ohne Einträge wird der Abschnitt nicht gezeigt.
- Reihenfolge Frühstück → Mittag → Abend, jeweils mit Label. Rezepte erscheinen als Karten, Freitext als Zeile.
- Vergangene Mahlzeiten bleiben stehen.

Einkauf (Mockup §3.5):
- Am Desktop steht links die Spalte „Listen“ mit „+“. Am Handy schaltet der Titel die Liste um („Wocheneinkauf ▾“), das
  Sheet bietet „Neue Liste“.
- Positionen sind nach Supermarkt-Bereich gruppiert (`category`). Abgehakte stehen unten. „für A, B“ steht unter der
  Position, wer abgehakt hat, ist im Tooltip bzw. in der Meta-Zeile zu sehen.
- „+ Artikel“ fügt frei hinzu, „+ Rezept“ übernimmt ein einzelnes Rezept, „Aus dem Plan“ übernimmt einen Zeitraum. Im
  Vorschau-Dialog lassen sich Positionen abwählen, Vorrats-Zutaten sind vorab abgewählt.
- Synchronisierung: Polling alle 5 s, solange die Liste sichtbar ist (`document.visibilityState`), mit `If-None-Match`.
  Außerdem bei `onAppResume` und `online`.
- Abhaken ist optimistisch. Offline landet es in der Warteschlange, ein Konflikt bei 404 (Position gelöscht) wird still
  verworfen.

## Issue-Schnitt (Vorschlag für den Breakdown)

Backend:
- **B-P** Planer
- **B-E** Einkauf

Phase 10 Planer (FE, blockiert durch B-P):
- **P1** API-Schicht und Mocks
- **P2** Navigation und Seitengerüst `/planner` (nach der Tab-Entscheidung)
- **P3** Wochenansicht (Desktop-Raster, Handy-Liste)
- **P4** Monatsansicht
- **P5** Eintrag anlegen, bearbeiten, verschieben, löschen (Rezept oder Freitext, Plan, Portionen)
- **P6** „Einplanen“ im Rezept
- **P7** „Heute geplant“ auf Start
- **P8** Woche kopieren

Phase 11 Einkauf (FE, blockiert durch B-E):
- **E1** API-Schicht und Mocks
- **E2** Seite und Listenverwaltung
- **E3** Positionen: Gruppierung, Abhaken, frei hinzufügen, bearbeiten, „Erledigte entfernen“
- **E4** Polling-Sync
- **E5** Übernehmen aus Plan und Rezept (Hochrechnen, Vorrat abwählbar, „Auf Einkaufsliste“ im Rezept)
- **E6** Abhaken offline

## Phase 10 Planer: Umsetzung im Frontend

### Abläufe
1. **Woche ansehen:** `/planner` öffnet die aktuelle Woche (am Handy die Liste ab heute). Mit ‹ › und „Heute“ blättert man,
   mit dem Segment wechselt man zwischen Tag, Woche und Monat. Ansicht und Datum stehen in der URL
   (`?view=week&date=2026-12-14`), damit „Zurück“ und Links funktionieren.
2. **Einplanen im Planer:** „+“ an einer Mahlzeit öffnet „Einplanen“ (Dialog bzw. Sheet). Dort wählt man zwischen Rezept
   (Suche) und Freitext. Tag, Mahlzeit, Plan („Ich“ oder eine Gruppe) und Portionen sind vorbelegt. Die Portionen kommen
   aus `recipe.sizeNumber`. Ist das `null` (Freitext-Größe), gibt es kein Portionenfeld, und es wird `servings: null`
   gesendet, was Faktor 1 entspricht. Speichern hängt den Eintrag ans Ende der Mahlzeit an. Ohne Netz ist „Speichern“
   deaktiviert und zeigt den Offline-Hinweis wie bei den anderen Formularen.
3. **Einplanen aus dem Rezept:** „Einplanen“ in der Rezeptansicht öffnet dasselbe Formular. Vorbelegt sind das Rezept und
   heute, Abend. Danach erscheint ein Toast „Eingeplant für Mi 16.12., Abend“ mit „Ansehen“
   (`/planner?view=week&date=…`).
4. **Eintrag bearbeiten:** Ein Antippen bzw. „⋯“ öffnet den Eintrag. Darin lassen sich Portionen (bei Rezepten), Text (bei
   Freitext) und Tag/Mahlzeit ändern (Verschieben) sowie der Eintrag löschen. Plan und Rezept sind nur lesbar. Ein
   Rezepteintrag hat außerdem „Rezept öffnen“. Antwortet der Server beim Ändern oder Löschen mit 404, erscheint der Toast
   „Eintrag wurde inzwischen entfernt“, und die Ansicht lädt neu.
5. **Woche kopieren:** Im Wochenkopf steht unter „⋯“ der Punkt „Woche kopieren …“. Man wählt den Plan (Standard: „Ich“,
   bzw. die gefilterte Gruppe) und die Zielwoche (Standard: nächste Woche), dann folgt `POST /meal-plan/copy`. Der Toast
   lautet „8 Einträge kopiert“, mit dem Zusatz „, 1 übersprungen (für die Gruppe nicht sichtbar)“, falls etwas
   übersprungen wurde.
6. **Start:** Der Abschnitt „Heute geplant“ listet die heutigen Einträge. Rezepte erscheinen als kompakte Karten mit
   Hauptbild aus `mainImage`, ohne Bild mit Platzhalter. Ein Antippen öffnet das Rezept, „Wochenplan“ führt zu
   `/planner`. Der Abschnitt meldet sich bei `HomeSectionsProvider` an. Bei einem Ladefehler wird er still ausgeblendet,
   weil die Startseite keine Fehlerkarte pro Abschnitt zeigt.

URL des Planers: `?view=week|month&date=YYYY-MM-DD&plan=all|me|<groupId>`. Die Filter-Leiste „Alle / Ich / <Gruppe>“
steht unter dem Kopf. Bei mehreren Gruppen wird sie zum Auswahlmenü. Die Handy-Woche zeigt die ganze Woche und scrollt
beim Öffnen zu heute. „Heute“ wird bei `onAppResume` und bei Fokus neu berechnet, und die Daten laden dann neu, weil
andere Gruppenmitglieder inzwischen geplant haben können. Ein Polling gibt es im Planer nicht.

### Daten je Ansicht
- Woche, Tag und Monat laden `foodly.mealPlan.list({ from, to })` für den sichtbaren Zeitraum, beim Monat inklusive der
  Randtage im Raster. Der Filter „Alle / Ich / Gruppen“ filtert im FE, damit es nur einen Request gibt.
- Die Kategoriefarbe eines Rezepts kommt aus den eigenen Kategorien (`CatalogProvider`). Der Server liefert sie nicht,
  `categoryColor` aus dem Spec-Entwurf entfällt. Ohne Kategorie erscheint ein neutraler Punkt.
- Die Gruppennamen kommen aus `foodly.getGroups` (Catalog bzw. vorhandener Hook).
- Die Rezeptauswahl nutzt `useRecipeSearch` wie die Rezeptliste. Die Namenssuche läuft im Browser über die geladenen
  Seiten (`list/search.ts` `matchesSearch`), denn der Server hat keine Textsuche. Weitere Seiten werden beim Scrollen
  nachgeladen. Im Gruppenplan gilt zusätzlich `filters.group = <id>` (Rezepte, die alle Personen der Gruppe sehen).

### Architektur
- `src/api`: `foodly.mealPlan.list/create/update/remove/copy` mit REST- und Mock-Zweig. Die Mock-Daten liegen in
  `src/mocks/data/mealPlan.json` und haben Einträge relativ zu „heute“, damit Mock und Preview etwas zeigen. Die Typen
  stehen in `protocol.ts` (`MealPlanEntry`, `Meal`, Eingaben). Im Mock-Handler sind die Daten Tagesabstände zu heute.
  Hinzu kommt ein REST-Stub nach ADR 0003, bis #658 läuft (`StubFeature` `'mealPlan'`, localStorage, „Demo“-Hinweis;
  Gruppenpläne sind im Stub nur lokal). Damit ist das FE **nicht** durch #658 blockiert. Den Stub entfernt ein
  Folge-Issue, sobald #658 gemergt ist.
- Ein neues Verzeichnis `src/planner/` enthält die reinen Datumsfunktionen (Wochenbeginn Montag, Zeitraum je Ansicht,
  `YYYY-MM-DD` in lokaler Zeit, Formatierung „Mo 14.12.“) sowie URL-Zustand und Gruppierung nach Tag und Mahlzeit. Alles
  ist mit Unit-Tests abgedeckt.
- Die Seite ist `src/pages/Planner.tsx`, die Komponenten liegen in `src/components/planner/`. Laden, Fehler und Leer
  folgen `docs/architecture.md` (`useRequest`, Skeleton, `EmptyState`, Fehler mit „Erneut versuchen“).
- Navigation:
  - `NAV_DESTINATIONS` bekommt Planer (`CalendarDays`). Einkauf (`ShoppingCart`) kommt erst mit Phase 11.
  - Ein Ziel bekommt ein Flag `tabBar: false`: Gruppen bleiben in der Sidebar, aber nicht in der Tab-Leiste. Die Reihenfolge
    in der Sidebar folgt dem Mockup.
  - Handy: Gruppen werden die erste Zeile im Profil. `/groups` und `/groups/:id` gehören zum Profilbereich
    (`inProfileSection`, `subpageOf`). `parentHref` führt von `/groups` zum Profil und von `/groups/:id` zu `/groups`. Der
    Profil-Tab ist dort aktiv.
  - Desktop: Gruppen bleibt ein eigener Sidebar-Eintrag und ist auf `/groups` und `/groups/:id` aktiv wie bisher.
  - Ein Helper `localISODate(date)` steht in `src/planner/`.
- Nicht offline: Planer-Daten kommen nicht in den Offline-Speicher. Ohne Netz zeigt die Seite den Fehlerzustand.

### Nicht Teil von Phase 10
Drag & Drop, Erinnerungen, iCal, Offline-Planer, Live-Sync, Nährwerte pro Tag und Einkauf (Phase 11).

### Risiken
- **Zeitzonen:** `YYYY-MM-DD` immer aus lokaler Zeit bilden, nie aus `toISOString()`. Dazu ein Test bei UTC-Offset-Wechsel
  (Sommerzeit).
- **Rechte:** Fehlt einem Gruppenmitglied der Zugriff, antwortet der Server mit 422. Das FE zeigt dann eine verständliche
  Meldung („Nicht alle in der Gruppe sehen dieses Rezept“).
- **Navigation:** Das Umbauen der Tab-Leiste berührt AppShell und Origin-Logik. Es darf nicht parallel zu #629 laufen,
  sondern erst danach.
- **Gemeinsames Bearbeiten:** Gruppenpläne werden nur beim Öffnen, bei Resume und bei Fokus neu geladen. Konflikte
  fängt der 404-Toast ab. Das reicht für den Planer, Live-Sync gibt es erst beim Einkauf (Polling).

### Abhängigkeiten zum Backend
- `GET /meal-plan`, `POST/PATCH/DELETE /meal-plan/entries/:id`, `POST /meal-plan/copy` sowie der Fehlercode
  `RECIPE_NOT_VISIBLE_TO_GROUP`. Alles kommt mit #658, das selbst #598 braucht.
- Vorhanden ist bereits: `filters.group` in `POST /recipes/search` und `GET /groups`.
- Das FE liest den Fehlercode über `ApiError.code === 'RECIPE_NOT_VISIBLE_TO_GROUP'`. Ein 404 bei Einträgen wird als
  „entfernt“ behandelt (siehe oben), nicht als „Kein Zugriff“-Seite.

### Offene Entscheidungen
Keine. Alle Produktfragen sind entschieden (dec_d76d963a, dec_659f9771).

### Review-Log (Phase 10)

Unabhängiger Review am 16.12.2026: 2 Blocker, 6 Major, 6 Minor, alle eingearbeitet.
- **Blocker:**
  - Bearbeiten erlaubt nur, was PATCH kann (Plan und Rezept nur lesbar).
  - Die Rezeptauswahl sucht im Browser, weil der Server keine Textsuche hat.
- **Major:**
  - Navigation mit `tabBar: false` und `/groups/:id` im Profilbereich.
  - Stub nach ADR 0003, damit das FE nicht blockiert ist.
  - Kopieren nur innerhalb eines Plans, inklusive, höchstens 31 Tage, mit `skipped`.
  - `mainImage` in der GET-Antwort für die Karten bei „Heute geplant“.
  - Neu laden bei Resume und Fokus, 404-Toast, `position` aus PATCH entfernt.
  - Portionen kommen aus `sizeNumber`, bei `null` kein Feld.
- **Minor:**
  - `localISODate` und Tagesabstände im Mock.
  - Handy-Woche scrollt zu heute.
  - Filter in der URL.
  - Antwort-Hülle und Fehlercode festgelegt.
  - „Einplanen“ offline deaktiviert.
  - Abhängigkeiten im Issue-Schnitt (siehe Breakdown).
