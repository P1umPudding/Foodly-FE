# „Kopie erstellen“ als Entwurf im Editor (#542)

Backend: `POST /recipes/{id}/copy` nimmt seit v0.3.0 (#541) optional einen `CreateRecipe`-Body. Mit Body wird das
Rezept aus dem Body angelegt (Name 1:1, Aufrufer ist Owner, keine Mitglieder, Bilder der Quelle erlaubt), Antwort 200.
Kategorien setzt das FE.

## Verhalten

1. **Einstieg.** „Kopie erstellen“ (Detailseite) navigiert zu `/recipes/new?copyOf=<id>` (push, kein replace: Zurück
   führt zum Original). Kein Server-Aufruf beim Klick.
2. **Editor im Kopie-Modus.** `RecipeEditor` liest `copyOf` einmal beim Mount (`isNew` und gültige positive Zahl,
   sonst normales „Neues Rezept“). Er lädt die Quelle über `foodly.getRecipe(copyOf)` (Skeleton während des Ladens,
   `RecipeLoadError` bei Fehler, wie beim Bearbeiten). Der Entwurf ist `toDraft(quelle)`: Name ohne Zusatz, Abschnitte,
   Zutaten, Schritte, Notizen, Tags, Titelbild + Bilder in Reihenfolge, Quelle, Zeiten (inkl. `time`), Größe. Die
   Nährwerte der Quelle (`nutrition`) werden beim Anlegen mitgeschickt, solange die Größenart gleich geblieben ist
   (Portionenzahl ja/nein wie bei der Quelle): sie gelten pro Portion bzw. ohne Zahl fürs ganze Rezept. Die „Neues
   Rezept aus …“-Zeile wird nicht gezeigt. Kein Rechte-Check: `editable` ist im Kopie-Modus immer `true` (die Quelle
   wird getrennt von `loaded` geladen), jede Rolle mit Lesezugriff darf kopieren. Titel bleibt „Neues Rezept“.
   Die Kategorien erscheinen nicht im Entwurf (der Editor hat keine Kategorie-UI); sie werden beim Anlegen übernommen.
3. **Kein Autosave.** `recipeId` bleibt `null`, damit bleibt Autosave aus (wie bei „Neues Rezept“). Angelegt wird erst
   mit „Anlegen“.
4. **Anlegen.** `foodly.copyRecipe(sourceId, { ...toCreateRecipe(draft), nutrition })` statt `createRecipe`. Danach:
   - Kategorien: Für jede eigene Kategorie, die die Quelle enthält, `foodly.setCategoryRecipes(kategorie, [...recipes,
     kopie.id])`, danach `refreshCategories()` wie bisher beim Anlegen. Die Liste kommt frisch von `foodly.listCategories()` beim Anlegen
     (PUT ersetzt die ganze Liste, ein veralteter Katalog würde fremde Änderungen überschreiben). Fehler hier brechen nicht ab: Toast „Kopie angelegt, Kategorien konnten nicht übernommen
     werden.“ und weiter zur Kopie.
   - Bilder-Cleanup wie beim Anlegen (`lastSaved`, `uploads.release`), Tag-Refresh, `navigate('/recipes/<kopie>',
     { replace: true })`.
   - Fehler beim Kopieren: Toast „Kopie konnte nicht angelegt werden: …“, Entwurf bleibt.
5. **Bilder.** Die Bilder der Quelle werden nie hochgeladen und nie gelöscht: `uploads.protect(imageIdsOf(draft))`
   beim Übernehmen (gleiche Bytes erneut hochgeladen → gleiche Id → nicht löschen). Neu hochgeladene Bilder folgen der
   bestehenden Upload-Cleanup-Logik.
6. **Verlassen ohne Anlegen.** Kein Server-Aufruf. „Entwurf verwerfen?“ (bestehender `useLeaveGuard`) fragt nur, wenn
   der Entwurf gegenüber dem aus der Quelle gebauten Entwurf geändert wurde (Referenzvergleich gegen diesen, nicht
   gegen `startDraft`, das beim ersten Render noch `null` ist); bewusst anders als beim Import, eine
   unveränderte Kopie geht ohne Rückfrage verloren — das Original existiert ja weiter. Ebenso `beforeunload`.
7. **Offline.** `copyRecipe` bleibt `requireOnline()`. „Kopie erstellen“ ist offline deaktiviert (`aria-disabled`, mit
   Hinweis „Kopie erstellen ist offline nicht möglich.“ über `aria-describedby`, Muster wie „Aus meiner Liste
   entfernen“), Desktop-Icon und Handy-Menüeintrag. Wer `/recipes/new?copyOf=…` offline direkt öffnet, sieht die Quelle
   aus dem Offline-Speicher; „Anlegen“ scheitert dann mit dem `requireOnline`-Toast.
8. **Handy.** Das Kopie-Icon im Header entfällt auf Handys (für alle Rollen); „Kopie erstellen“ steht im ⋯-Menü für
   Owner, Editor und Viewer (`recipeMenuActions` bekommt `'copy'` bei `!isDesktop`, vor den destruktiven Einträgen,
   ohne Separator). Desktop bleibt beim Icon-Button für alle Rollen. Menüeinträge im bestehenden Muster (#597 stellt
   später um).

## API / Mock

- `foodly.copyRecipe(id: RecipeId, input: CreateRecipe): Promise<Recipe>` — REST `rest.post('/recipes/{id}/copy',
  input)`, Mock `recipes.copy { id, input }`. Die Variante ohne Body entfällt (kein anderer Aufrufer).
- Mock `recipes.copy`: Quelle muss existieren (sonst `Error('recipe … not found')`, Mock-Konvention), legt das Rezept wie `recipes.create` aus `input`
  an (`storeTags`, `expand`, Owner = aktueller Nutzer, keine Mitglieder), **kein** „(Kopie)“, **keine** Kategorien
  (setzt das FE).

## Detailseite

`onClone`, `cloning`, `cloneError`, `cloneAttempt` und `refreshCategories` nach Kopie entfallen; der Button/Eintrag
navigiert nur noch.

## Tests

- Editor (`RecipeEditor.copy.test.tsx`): öffnet mit allen Inhalten und Bildern der Quelle, Name unverändert; bis
  „Anlegen“ kein `copyRecipe`/`createRecipe`/`updateRecipe`, auch nach Edits und Wartezeit (Autosave aus); Anlegen
  ruft `copyRecipe(5, …)` mit Bildern als Ids und Nährwerten, setzt die Kategorien der Quelle, navigiert zur Kopie;
  Verwerfen nach Edit legt nichts an; Ladefehler der Quelle zeigt `RecipeLoadError`.
- Mock (`mocks`): Kopie mit Body übernimmt Namen 1:1, Owner = aktueller Nutzer, Bilder gleich, keine Kategorien.
- Detail: Klick navigiert zu `/recipes/new?copyOf=5` ohne `copyRecipe`; Handy: Eintrag im ⋯-Menü für Owner, Editor,
  Viewer; offline deaktiviert (Desktop-Icon und Menüeintrag) mit Hinweis; `recipeMenuActions` mit `'copy'`.
- Bestehende Klon-Tests (`RecipeDetail.clone`, `.route`, `.head`) werden auf das neue Verhalten umgestellt.
