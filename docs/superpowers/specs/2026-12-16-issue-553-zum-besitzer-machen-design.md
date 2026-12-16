# #553 — Teilen-Dialog: Bearbeiter „Zum Besitzer machen“

Backend: `PUT /api/v1/recipes/:id/owner` `{ userId }` (Fork #24, v0.3.0, `02_API_Design.md`). Antwort: das Rezept wie
GET, für den Aufrufer (jetzt Bearbeiter). Fehler: 403 (nicht Owner), 404, 422 (Ziel ist man selbst oder kein direkter
Bearbeiter).

Das Teilen-Modell wird bald umgebaut (#598–#600). Deshalb bleibt die Änderung klein und lokal.

## API (`src/api`)

- `foodly.transferOwnership(recipeId, userId): Promise<Recipe>`: `requireOnline()`, REST `PUT /recipes/{id}/owner`,
  Mock `recipes.transferOwner`. Eine gecachte Offline-Kopie übernimmt die Antwort (`updateCached`, nur falls gecacht).
- Mock mit den Regeln des Backends: 404 unbekannt, 403 nicht Owner, 422 Ziel = Owner oder nicht in `editors`.
  Wirkung: `owner` = Ziel, Ziel raus aus `editors`, alter Owner rein (sortiert, `myAccessSince` = jetzt). `viewers`
  bleiben.

## Dialog (`ShareRecipeDialog` + `PeoplePicker`)

- `PeoplePicker` bekommt eine optionale Prop `makeOwner?: { eligible(person), disabled, onPick(id) }`.
  Für Einträge, die `eligible` annimmt, hat das Rollen-Menü (Select) einen dritten Punkt „Zum Besitzer machen“
  (Icon `Crown`, durch einen Trenner abgesetzt). Er ändert die Rolle nicht, sondern ruft `onPick`.
  Gruppen (`roles={false}`) nutzen das nicht und ändern sich nicht.
- Der Dialog nimmt nur den Eintrag an,, der **auf dem Server Bearbeiter ist und im Dialog Bearbeiter
  bleibt** (`saved.editors` enthält ihn und `role === 'editor'`). Betrachter, neu hinzugefügte Personen und noch nicht
  gespeicherte Bearbeiter bekommen den Punkt nicht (der Server würde mit 422 antworten). Den Dialog sieht ohnehin nur
  der Owner (`ShareRecipeButton` nur für Owner), also sehen Nicht-Owner die Aktion nie.
- Offline, während des Speicherns und nach 403/404 („gone“) ist der Punkt deaktiviert.
- Auswahl öffnet einen Bestätigungsdialog (`AlertDialog`):
  Titel „Zum Besitzer machen?“, Text „**<Name>** wird Besitzer von ‚<Rezeptname>‘. Du bleibst Bearbeiter. Rückgängig
  machen kann das danach nur <Name>.“, Buttons „Abbrechen“ und „Zum Besitzer machen“ (mit Spinner während der
  Anfrage, Schließen gesperrt solange sie läuft).
- Abbrechen: nichts passiert.
- Erfolg: Toast „<Name> ist jetzt Besitzer“, neuer Callback `onTransferred(recipe)` mit der Antwort, Dialoge
  schließen. Der Teilen-Dialog schließt, weil der bisherige Owner nicht mehr teilen darf. Den neuen Stand zeigt die
  Rezeptseite: `RecipeDetail` übernimmt das zurückgegebene Rezept (wie heute die Mitgliederlisten nach dem Speichern),
  dadurch verschwinden „Teilen“ und die übrigen Owner-Aktionen und der Kopf zeigt „von <Name>“. Kein zweiter GET.
  Nicht gespeicherte Änderungen im Teilen-Dialog verfallen dabei (wie bei „Abbrechen“); gibt es welche, sagt der
  Bestätigungstext das („Nicht gespeicherte Änderungen gehen verloren.“).
- **Bewusste Abweichung vom Issue-Text** („Der Dialog zeigt den neuen Stand“): Nach dem Wechsel darf der bisherige Owner
  nicht mehr teilen (jede PUT wäre 403), und `PeoplePicker` zeigt den Besitzer fest als „(du)“. Ein offener
  Teilen-Dialog könnte den neuen Stand also nicht richtig zeigen. Die Rezeptseite zeigt ihn sofort aus der Antwort
  (die Antwort ist das Rezept wie GET, also „neu geladen“ ohne zweiten Request).
- `RecipeDetail`: Das bestehende Overlay `shared` (an das geladene Objekt gebunden, beim nächsten Laden verworfen)
  nimmt statt nur der Listen einen Teil des Rezepts auf; nach dem Wechsel ist das das ganze zurückgegebene Rezept.
- Fokus: „Teilen“ verschwindet mit dem Dialog, also geht der Fokus auf den Rezepttitel (`h1`, `tabIndex={-1}`).
- Fehler: 422 und Netzfehler erscheinen im Bestätigungsdialog als `Alert` („Das hat nicht geklappt. Bitte versuch es
  noch einmal.“), der Dialog bleibt offen. 403/404 schließen die Bestätigung, und der Teilen-Dialog wechselt in seinen
  bestehenden Zustand „Du kannst dieses Rezept nicht mehr teilen.“ mit nur „Schließen“ (wie beim Speichern).
- Offline während die Bestätigung offen ist: Hinweis „Teilen geht nur online.“, der Button ist gesperrt.
- Fokus nach „Abbrechen“: zurück auf das Rollen-Menü des Eintrags.

## Tests

- `ShareRecipeDialog.test.tsx`: Punkt nur bei gespeicherten Bearbeitern, nicht bei Betrachtern/neuen; offline
  deaktiviert; Abbrechen ruft nichts auf; Erfolg ruft `transferOwnership`, Toast, `onTransferred`, `onClose`;
  Fehler bleibt im Bestätigungsdialog.
- `src/mocks/sharing.test.ts`: Regeln des Mocks (Wirkung, 403, 422).
- Mock-Test (`*.mock.test.tsx`): Rezeptseite → Teilen → Zum Besitzer machen → bestätigen; danach ist „Teilen“ weg
  und der Kopf zeigt den neuen Owner.
