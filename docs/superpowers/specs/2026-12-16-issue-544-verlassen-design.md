# #544 — „Gruppe verlassen“ und „Aus meiner Liste entfernen“ für Nicht-Owner

Backend (Fork #24, v0.3.0, `resources/md/02_API_Design.md`, auf Prod):

- `DELETE /api/v1/groups/:id/members/me` → 204. Owner 409, kein Mitglied / unbekannt 404 (auch beim zweiten Aufruf).
  Eine Gruppe vergibt selbst keinen Zugriff: **Rezeptfreigaben über die Gruppe bleiben als Einzelfreigaben erhalten.**
  Damit ist der letzte Satz des Bestätigungstexts aus dem Issue bestätigt.
- `DELETE /api/v1/recipes/:id/members/me` → 204. Owner 409, kein Editor/Viewer / unbekannt 404. Danach ist das Rezept
  nicht mehr in `GET /recipes`, Suche, und `GET /recipes/:id` antwortet 403. Notiz, Bewertung und Kommentare bleiben
  gespeichert.

Nach #520 (⋯ erst ab zwei Einträgen). #597 stellt später alle Menüs auf `ResponsiveMenu` um; hier wird nur im
bestehenden `DropdownMenu`-Muster ergänzt, nichts umgebaut.

## API (`src/api/index.ts`)

- `foodly.leaveGroup(id)`: `requireOnline()`, REST `rest.del('/groups/{id}/members/me')`, Mock `groups.leave`.
- `foodly.leaveRecipe(id)`: `requireOnline()` (nicht in die Offline-Queue), REST `rest.del('/recipes/{id}/members/me')`,
  Mock `recipes.leave`. Nach Erfolg wird die Offline-Kopie entfernt (`removeCachedRecipe`, wie bei `deleteRecipe`);
  der Pin steckt im Cache-Eintrag und verschwindet mit ihm. Die Entfernung wird **abgewartet** (nicht im Hintergrund),
  damit die Liste nach der Navigation das Rezept offline nicht noch aus dem Cache zeigt; ein Fehler dabei wird
  ignoriert (der Austritt ist auf dem Server erfolgt).
  Noch wartende Offline-Änderungen an diesem Rezept bleiben in der Queue; beim Hochladen lehnt der Server sie ab und
  sie werden wie heute zu Konflikteinträgen (Inhalt bleibt im Profil erhalten). Bewusst kein Sonderfall: wer austritt,
  gibt den Zugriff und damit auch nicht hochgeladene Änderungen auf.
  Läuft gerade eine Hintergrund-Synchronisation, kann sie die Kopie aus einer älteren Suche wieder anlegen; die nächste
  Synchronisation entfernt sie (403 → `isRemovedError`). Selbstheilend, kein eigener Schutz.
- **404 gilt als Erfolg** (beide Methoden): Das Backend antwortet 404, wenn man schon draußen ist (zweiter Tab,
  doppelter Klick). Ziel ist erreicht, also Toast und Navigation statt eines Fehlers, bei `leaveRecipe` mitsamt
  Cache-Entfernung. Nur 409 und andere Fehler erscheinen im Dialog.
- Mock-Regeln wie das Backend:
  - `groups.leave`: unbekannt / nicht meine → 404, Owner → 409, sonst `CURRENT_USER_ID` aus `members`.
  - `recipes.leave`: unbekannt → 404, Owner → 409, weder Editor noch Viewer → 404. Sonst raus aus `editors`/`viewers`.
    Die Mock-Suche kennt keine unsichtbaren Rezepte (jedes Mock-Rezept ist für Nutzer 1 sichtbar), deshalb entfernt
    der Mock das Rezept danach aus `mockData.recipes` und aus den Kategorien, damit es aus Liste, Suche und
    „Geteilt mit dir“ verschwindet.

## Gruppe verlassen (`src/pages/GroupPage.tsx`)

- Nur für Nicht-Owner (`!isOwner`, `me !== null`): eine Einzelaktion in `HeaderActions`, also nach #520 ein
  Icon-Button (Ghost, `LogOut`, Tooltip + `aria-label` „Gruppe verlassen“), gleicher Aufbau wie „Gruppe löschen“
  beim Owner (Hover rot wie Löschen, da es eine trennende Aktion ist). Der Owner sieht ihn nicht.
- Offline: `aria-disabled` + Hinweis im Kopf „Verlassen ist offline nicht möglich.“ (`aria-describedby`), wie beim
  Owner „Bearbeiten und Löschen sind offline nicht möglich.“.
- Neuer `LeaveGroupDialog` (`src/components/group/`, Muster `DeleteGroupDialog`), Text wörtlich aus dem Issue:
  Titel „Gruppe ‚<Name>‘ verlassen?“, Beschreibung „Du siehst sie danach nicht mehr. Rezepte, die dir über die
  Gruppe freigegeben wurden, bleiben erhalten.“
  Buttons „Abbrechen“ / „Verlassen“ (destructive, Spinner, Schließen gesperrt während der Anfrage).
  Offline im offenen Dialog: Hinweis + gesperrter Button. Fehler: `Alert` im Dialog, Dialog bleibt offen.
- Erfolg: Toast „Gruppe verlassen“, `navigate('/groups', { replace: true })` (Zurück führt nicht auf die
  NotFound-Seite der verlassenen Gruppe). Bewusst `/groups` (wie im Issue), nicht `/` wie nach „Gruppe löschen“.
  `/groups` und die Startseite laden ihre Listen beim Mounten neu, die Gruppe
  ist dort weg.
- Abbrechen: keine Anfrage, Fokus zurück auf den Button.

## Aus meiner Liste entfernen (`src/pages/RecipeDetail.tsx`)

- `recipeMenuActions` bekommt die Aktion `'leave'` für Nicht-Owner (`!owner`), Reihenfolge nach `'offline'`
  (Owner hat `'delete'`, beide schließen sich aus).
- Im ⋯ (ab zwei Einträgen): Trenner, dann `DropdownMenuItem` „Aus meiner Liste entfernen“ mit `UserMinus`
  (`variant="destructive"`, wie „Löschen“). Offline `aria-disabled` (nicht `disabled`, sonst überspringt die Tastatur den Eintrag) mit `aria-describedby` auf einen sichtbaren Hinweis unter dem Kopf
  „Aus deiner Liste entfernen ist offline nicht möglich.“ (derselbe Hinweis beschreibt den Einzel-Button).
- Als einzige Aktion (Desktop, Offline-Modus aus): Icon-Button `UserMinus`, Tooltip/`aria-label`
  „Aus meiner Liste entfernen“, Hover rot wie „Rezept löschen“; offline `aria-disabled`.
- Neuer `LeaveRecipeDialog` (`src/components/recipe/`, Muster `DeleteRecipeDialog`), Text wörtlich aus dem Issue:
  Titel „‚<Rezept>‘ aus deiner Liste entfernen?“, Beschreibung „Du verlierst den Zugriff. <Owner> müsste es dir
  erneut freigeben. Eigene Kopien bleiben erhalten.“ (Owner-Name aus `useUser(recipe.owner)`, Fallback
  „Der Besitzer“). Buttons „Abbrechen“ / „Entfernen“. Offline im offenen Dialog: Hinweis + gesperrter Button. Fehler im
  Dialog.
- Erfolg: Toast „Aus deiner Liste entfernt“, `refreshCategories()` (das Rezept kann in eigenen Kategorien stecken),
  `navigate('/recipes', { replace: true })`.

## Tests

- `recipeActions.test.ts`: `'leave'` für Nicht-Owner, nie für Owner.
- `GroupPage.test.tsx`: Nicht-Owner sieht „Gruppe verlassen“, Owner nicht; Abbrechen ruft `leaveGroup` nicht;
  Bestätigen ruft `leaveGroup`, Toast, Navigation zu `/groups`; offline gesperrt.
- `RecipeDetail.leave.test.tsx`: Editor und Viewer sehen den Eintrag (⋯ und Einzel-Button), Owner nicht; Abbrechen
  ruft nichts; Bestätigen ruft `leaveRecipe`, navigiert zu `/recipes`; offline gesperrt.
- Fokus: nach „Abbrechen“ zurück auf den Auslöser (Gruppe: Button; Rezept: ⋯ bzw. Einzel-Button), getestet.
- 404 beim Bestätigen: Erfolg (Toast + Navigation), getestet.
- Mock-Tests (`src/mocks/*.test.ts`): Regeln von `groups.leave` / `recipes.leave` (204-Wirkung, 404, 409); nach dem
  Austritt fehlt die Gruppe in `groups.list` bzw. das Rezept in `recipes.search`.
- `src/api`-Test: `leaveRecipe` entfernt die Offline-Kopie samt Pin.
