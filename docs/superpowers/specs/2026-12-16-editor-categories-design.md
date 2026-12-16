# Editor: Kategorien direkt zuordnen (#637)

## Ziel
Kategorien lassen sich im Rezept-Editor zuordnen, auch beim Anlegen. Kategorien bleiben persönlich, sie gehören nicht zum Rezeptinhalt und stehen nie im `PUT /recipes`.

## Bausteine
- **`useCategoryAssign`** (aus `RecipeCategoryChips.tsx` nach `components/category/useCategoryAssign.ts` ausgelagert). Es gibt zwei Ziele:
  - `{ kind: 'recipe', recipeId }`, wie heute: Ein Toggle schreibt sofort per `useCategoryActions().setRecipes`, nicht optimistisch. Ein Fehler wird angezeigt, der Katalog bleibt. Offline läuft es über die Queue (`categoryRecipes`).
  - `{ kind: 'local', selected, onChange }`: Ein Toggle ändert nur die lokale Auswahl. „Anlegen“ legt die Kategorie sofort an (`create`, Farbe `firstFreeColor`) und wählt sie lokal aus.
  - `CategoryAssign` bekommt `checked(category)`. `CategoryAssignPanel` braucht dadurch keine `recipeId` mehr. Das Verhalten der Chips bleibt gleich.
- **`CategoryField`** (`components/editor/CategoryField.tsx`) sitzt in `BasicsCard` unter „Tags“ und hat das Label „Kategorien“.
  - Die gewählten Kategorien erscheinen als getönte Chips (Kategorie-Farbe) mit ✕ zum Abwählen, im Stil der Tag-Chips.
  - Danach kommt der Trigger „+ Kategorie“. Er öffnet über `ResponsivePanel` das bestehende `CategoryAssignPanel` (Desktop: Popover, Handy: Sheet, wie bei den Chips).
  - Es erscheinen nur die eigenen Kategorien (`useCategories`), auch bei geteilten Rezepten.

## Neues Rezept / Kopie
- `RecipeEditor` hält `pickedCategories: UserCategoryId[] | null`, mit `null` = „unberührt“.
  - Neu: unberührt = keine Kategorie.
  - Kopie: unberührt = die Kategorien der Quelle, aus dem Katalog abgeleitet. Bei der ersten Änderung wird daraus eine feste Liste.
- **Nach dem Create bzw. Copy:**
  - Die Kategorien werden frisch gelesen (`foodly.listCategories()`; der PUT ersetzt die ganze Liste).
  - Ziel-IDs: die Auswahl, bei der unberührten Kopie die Kategorien der Quelle.
  - Für jede Ziel-ID wird `setRecipes(id, [...recipes, recipe.id])` aufgerufen. Damit ist der Katalog sofort gepatcht, wie heute `refreshCategories()`.
  - Gelöschte Kategorien werden übersprungen.
  - Fehler: Toast „Rezept angelegt, Kategorien konnten nicht zugeordnet werden.“ bzw. für die Kopie der bisherige Text.
- **Offline:** Das Create liefert die Temp-ID, `setCategoryRecipes` stellt sie in die Queue. `queue.ts` tauscht die Temp-ID nach dem Upload (Test).
- **Verwerfen:** Es entsteht keine Zuordnung. Eine per „+“ angelegte Kategorie bleibt. Eine geänderte Auswahl zählt für die Rückfrage beim Verlassen (`draftAtRisk`) als Änderung.

## Ergänzungen aus dem Spec-Review
- Bewusst kein `TagPicker`-Klon: Das Feld zeigt die Chips und öffnet für die Auswahl das bestehende `CategoryAssignPanel`. So nutzen Chips und Editor dieselbe Liste samt „Anlegen“. Auf dem Handy ist es ein Sheet, wie bei den Chips und bei #597.
- „Zurückrollen“ heißt, wie bei den Chips: Nichts ist optimistisch, der Katalog bleibt unverändert, der Fehler wird angezeigt. Im Editor steht er bei geschlossenem Panel unter dem Feld.
- Offline ist „Anlegen“ im Panel gesperrt (wie heute, `createCategory` braucht das Netz). Bestehende Kategorien lassen sich auswählen.
- Offline wird beim Anlegen die Kategorienliste aus dem Offline-Katalog gelesen. Fehlt dort eine Kategorie, kommt der Toast, das Rezept entsteht trotzdem. Diese Grenze gilt für die Chips genauso.
- Ohne Auswahl (und ohne Kopie) gibt es nach dem Anlegen keine Kategorie-Anfrage und kein Neuladen des Katalogs mehr. Mit Auswahl wird er über `useCategoryActions().setRecipes` gepatcht, auch bei der Kopie (statt `foodly.setCategoryRecipes` + `refreshCategories`).
- Während des Anlegens ist das Feld gesperrt.

## Tests
- Neues Rezept: zwei Kategorien → nach dem Anlegen in beiden zugeordnet, Katalog gepatcht; der Create-Body enthält keine Kategorien.
- Offline: Die Zuordnung geht mit der Temp-ID aus dem Create raus. Den Tausch nach dem Upload deckt `queue.test.ts` ab („an offline-created recipe gets the real id everywhere“: `create` + `categoryRecipes` mit Temp-ID → `PUT cat 5 42`).
- Bestehendes (geteiltes) Rezept: Toggle → sofort ein PUT pro Kategorie, nie ein Rezept-PUT. Ein Fehler lässt den Stand unverändert und zeigt ihn an. Es erscheinen nur die eigenen Kategorien.
- Verworfen: keine Zuordnung und keine Kategorie-Anfrage außer dem „+“-Anlegen.
- „+ Kategorie“: `firstFreeColor`, danach ausgewählt.
- Die Chips der Rezeptansicht sind unverändert, die bestehenden Tests sind grün.

## Nicht im Umfang
- Kategorien-Reihenfolge, Farben bearbeiten (bleibt bei `/categories`).
- Anzeige im Editor für Rezepte, die man nicht bearbeiten darf (der Editor ist dort nicht erreichbar).
