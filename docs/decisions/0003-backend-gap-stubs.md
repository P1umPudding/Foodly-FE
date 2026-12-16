# 0003 — Stubs für fehlende Backend-Funktionen (Alpha)

Status: angenommen (Daniel, 2026-10-29)

## Kontext

Ziel ist eine **Alpha** gegen das echte Backend (`web-api`). Bis das Backend
fertig ist, gibt es keine echten Nutzer. Einige Funktionen haben noch keinen
Endpoint: Bilder anzeigen (#9), Namen von Usern (#10), Ratings (#11),
Teilen (#12), Gruppen (#13), „hinzugefügt am“ (#14), Login (#15). Die UI dafür
soll trotzdem gebaut und bedienbar sein.

Den Weg gibt es schon für einen Fall: `foodly.listUsers` geht auch im REST-Modus
an den Mock-Responder (`src/api/index.ts`). (Nachtrag: entfallen mit FE #193,
Namen kommen seitdem über `foodly.getUsers` → `GET /users?ids=`.)

## Entscheidung

1. **Stubs leben nur in `src/api`.** Eine `foodly.*`-Methode ohne Endpoint hat im
   REST-Modus einen Stub-Zweig, Signatur wie der spätere REST-Aufruf. Komponenten
   merken keinen Unterschied. Wenn das Backend nachzieht, ändert sich nur diese
   Methode.
2. **Stub-Daten liegen lokal im Browser**, in `localStorage` unter dem Präfix
   `foodly.stub.`, geschlüsselt nach echten Backend-IDs (Rezept-ID, User-ID).
   Die Mock-JSONs aus `src/mocks/data` passen nicht zu echten IDs und werden
   dafür nicht genutzt. Mit `VITE_MOCK=1` bleibt alles wie bisher beim Mock-Responder.
   Ausnahme in beiden Modi: Notiz und Kommentare eines offline angelegten Rezepts warten unter seiner temporären
   id im Stub-Speicher, bis das Hochladen sie an den Server schickt (#452, #478).
3. **Register:** `src/api/stubs.ts` exportiert `STUBBED` (Menge der Features,
   z. B. `'sharing' | 'groups' | 'recognizeRecipe'`) und
   `isStubbed(feature)`. Im Mock-Modus ist nichts „gestubbt“ (alles ist Mock).
   `'myNotes'`, `'comments'` und `'myUnits'` sind seit #478 keine Stubs mehr (Fork #477: Notiz, Kommentare,
   `GET /users/me/units`). Alte Daten unter `foodly.stub.myNotes` / `foodly.stub.comments` werden für echte Rezepte
   nicht mehr gelesen und nicht hochgeladen.
   `'ratings'` und `'nutrition'` (#358) sind seit #476 keine Stubs mehr: Bewertungen gehen über
   `PUT`/`DELETE /recipes/{id}/ratings/me`, Nährwerte eines Imports im `POST`-Body (Fork #475). Alte Daten unter
   `foodly.stub.ratings` / `foodly.stub.nutrition` werden nicht mehr gelesen und nicht hochgeladen.
   `'recognizeRecipe'` (#359, Backend #28): Texterkennung auf Rezeptfotos; im REST-Modus ein leeres Ergebnis,
   die Prüf-Ansicht wird damit zum Formular für die manuelle Eingabe.
   `'mealPlan'` (#663, Backend #658): der Planer (`foodly.mealPlan.*`, `src/api/mealPlanStub.ts`). Einträge liegen pro
   Nutzer unter `foodly.stub.mealPlan`, Gruppenpläne nur in diesem Browser. Der Stub kennt `recipe_access` nicht: keine
   Prüfung nach Regel 4, `copy` überspringt nie. Ein gelöschtes Rezept oder eine gelöschte/verlassene Gruppe
   räumt die Einträge im Stub nicht ab (das Backend tut es per Cascade). Die REST-Aufrufe stehen schon in `src/api/mealPlan.ts`
   (`mealPlanRest`); mit #658 fällt nur `'mealPlan'` aus `STUBBED`.
4. **Sichtbar mit Hinweis:** Gestubbte Funktionen sind in der UI bedienbar und
   tragen einen kleinen Hinweis „Demo“ (eine gemeinsame Komponente, z. B.
   `<DemoHint feature="myNotes" />`, rendert nur bei `isStubbed`). Text: „Demo:
   wird noch nicht gespeichert“ bzw. „…nur in diesem Browser gespeichert“.
5. **Bilder** (erledigt durch FE #144, 2026-11: Liste, Detail und Editor zeigen
   im REST-Modus die echten Bilder über `GET /images/{hash}`; der Stub ist entfernt):
   Solange #9 offen war, sahen Rezepte im REST-Modus in Liste und Detail
   aus wie Rezepte ohne Foto (`showsRecipeImages`, inzwischen entfernt). Nur der
   Editor zeigte einen neutralen Platzhalter, damit hochgeladene Bilder
   verwaltbar blieben. Upload war schon echt.
6. Jeder Stub verweist im Code-Kommentar auf sein Backend-Issue.

## Konsequenzen

- Alpha-Daten aus Stubs sind pro Browser und gehen beim Wechsel aufs echte
  Backend verloren. Das ist in der Alpha akzeptiert.
- ~~Hochgeladene Bilder sind im REST-Modus bis #9 nur im Editor (als Platzhalter)
  sichtbar, nicht in Liste und Detail.~~ Erledigt durch FE #144.
- Tests: Stub-Zweige bekommen Unit-Tests in `src/api` (localStorage pro Test leeren).
- Wird ein Backend-Issue geschlossen: Stub-Zweig durch REST ersetzen, Feature aus
  `STUBBED` entfernen, `docs/backend-questions.md` nachziehen.
