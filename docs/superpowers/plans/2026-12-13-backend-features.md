# Backend-Funktionen im Fork — Ketten-Plan (BF1–BF7)

> Auftrag Daniel (2026-12-13, 23:34 UTC, über den Dispatcher): „alle Backend Issues vom Original Repo umsetzen, sodass das
> FE die auch unblocken kann“, mit möglichst wenigen Läufen. Grundlage: `docs/backend-questions.md` (B3–B5, B15–B19,
> B21–B24), `docs/decisions/0006-backend-fork-oracle.md`, Fork `Stortox/foodly-backend` @ `7d90aad`.
> Die Abschnitte BF1–BF7 sind die Issue-Texte (angelegt als #475–#481, Docs-PR #474, Karte F1–F6 `dec_c05b7f73`); der Titel ist jeweils die Überschrift ohne „BFx —“.

Alle Issues liegen im FE-Repo. Backend-Issues tragen das Label `backend`; ihr PR geht an `Stortox/foodly-backend`
(Branch `agent/issue-<n>` von `main`), das Issue verlinkt ihn. Lokale Checks für Backend-PRs (statt CI):
`scripts/check.sh` (= `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` gegen lokales
Postgres). FE-PRs: die üblichen lokalen Checks aus `CLAUDE.md`. Keine `Co-Authored-By`-Zeile, keine GitHub Actions.

## Fragen an die Owner (eine Karte)

**Entschieden (Daniel, 2026-12-13, `dec_c05b7f73`): F1–F6 jeweils (a), wie empfohlen.**

Jede Frage mit Empfehlung. Die Issue-Texte unten sind für die Empfehlung geschrieben; weicht eine Antwort ab, passt der
Lead das betroffene Issue vor dem Start an.

| # | Frage | Optionen | Empfehlung | Betrifft |
|---|---|---|---|---|
| F1 | **Gruppen ↔ Rezepte (B12).** Wie hängen Rezepte an einer Gruppe? | (a) Gruppe = Personenliste zum schnellen Teilen. „Rezepte der Gruppe“ = Rezepte, die mit **allen** Mitgliedern geteilt sind. Wer später dazukommt, sieht alte Rezepte nicht automatisch. (b) Echte Gruppenfreigabe: Rezept wird an die Gruppe geteilt, neue Mitglieder sehen es sofort. | (a). (b) baut die Zugriffsabfrage im ganzen Backend um; erst, wenn es jemand vermisst. | Kette C |
| F2 | **Kommentare: wer liest und schreibt?** | (a) Alle mit Zugriff aufs Rezept (Owner, Editoren, Viewer) lesen und schreiben. Löschen dürfen Autor und Rezept-Owner. Nicht bearbeitbar. (b) Wie (a), aber Viewer nur lesen. | (a) | Kette B |
| F3 | **Wer darf teilen?** | (a) Nur der Owner (wie in der API-Doku). (b) Editoren dürfen zusätzlich Viewer hinzufügen. | (a) | Kette C |
| F4 | **„N Rezepte“ im Profil (B19).** Was wird gezählt? | (a) Eigene Rezepte. (b) Alle sichtbaren (eigene + geteilte). | (a) | Kette A |
| F5 | **Foto-Import (OCR, Teil von #28).** | (a) Später. Jetzt nur der URL-Import über den Server; das Foto bleibt ein Formular zum Abtippen. (b) Jetzt: eigener OCR-Dienst (PaddleOCR) auf der VM. | (a). OCR ist ein eigener Dienst mit eigenem Betrieb, und PaddleOCR auf arm64 ist ungeprüft. | Kette B |
| F6 | **Nährwerte im Zutaten-Katalog (B23, FE #389).** | (a) Später, mit einer besseren Datenquelle (z. B. USDA FoodData Central, gemeinfrei). Die FE-Tabelle bleibt so lange. (b) Jetzt: Spalten im Katalog anlegen und die ~40 Werte aus dem FE übernehmen. | (a). (b) zieht dieselben groben Werte nur um, für Nutzer ändert sich nichts. **Unabhängig davon** speichert Kette A die Nährwerte importierter Rezepte im Backend. | – (#389 bleibt `parked`) |

Ohne eigene Frage, weil schon entschieden oder ohne Nutzerwirkung:
- **Facetten (B16):** Nur `total` (Gesamtzahl) kommt jetzt. Zahlen pro Tag/Zutat/Kategorie folgen, wenn die Filterleiste
  sie zeigen soll.
- **Lokale Demo-Daten** (Bewertungen, Notizen, Kommentare aus dem Browser-Speicher) werden nicht hochgeladen. Das sieht
  ADR 0003 so vor; in der Alpha sind das Testdaten.
- **Editor und Viewer schließen sich aus:** Setzt man jemanden als Editor, fliegt er aus `viewers` und umgekehrt.

## Ketten

Drei Worker parallel, jeder arbeitet seine Kette nacheinander ab: erst den Backend-PR, dann den FE-PR (Kette C: zwei
FE-PRs). Der FE-PR baut auf dem Vertrag aus dem Backend-Issue auf und testet gegen Mocks; gemergt wird er erst nach dem
Backend-PR.

| Kette | Issues | Inhalt | Schließt | Start |
|---|---|---|---|---|
| **A** Suche, Bewertungen, Favoriten | BF1 #475 (BE), BF2 #476 (FE) | Sortierung nach Datum, `total`, Bewertungen, „Favoriten“ bei Registrierung, Nährwerte importierter Rezepte | #369, #49, #289 | sofort möglich (F4 nur Detail) |
| **B** Notizen, Kommentare, Einheiten, Import | BF3 #477 (BE), BF4 #478 (FE) | Notiz, Kommentare, eigene Einheiten, Seitenabruf und Bild-Download für den URL-Import | #360, #371, #379, #398 | nach F2, F5 |
| **C** Teilen und Gruppen | BF5 #479 (BE), BF6 #480 (FE), BF7 #481 (FE) | Teilen-Endpunkte, Gruppen-Endpunkte, Teilen-Dialog, Gruppen anlegen und anzeigen | – (neue Funktion) | nach F1, F3; Designer-Notiz für BF6/BF7 vorab sinnvoll |

| # | Titel | Repo | Labels | Hängt an |
|---|---|---|---|---|
| BF1 (#475) | Backend: Sortierung nach Datum, Gesamtzahl, Bewertungen, „Favoriten“, Nährwerte am Rezept | BE | `agent-ready`, `backend` | – |
| BF2 (#476) | Bewertungen, Datums-Sortierung, Rezeptzahl und Nährwerte gegen das Backend | FE | `agent-ready` | BF1 (#475) |
| BF3 (#477) | Backend: Notiz, Kommentare, eigene Einheiten, Seitenabruf für den Import | BE | `agent-ready`, `backend` | – |
| BF4 (#478) | Notiz, Kommentare, Einheiten und URL-Import gegen das Backend | FE | `agent-ready` | BF3 (#477) |
| BF5 (#479) | Backend: Teilen (Editoren/Viewer) und Gruppen | BE | `agent-ready`, `backend` | – |
| BF6 (#480) | Teilen-Dialog im Rezept | FE | `agent-ready`, `ui` | BF5 (#479) |
| BF7 (#481) | Gruppen: anlegen, bearbeiten, Rezepte der Gruppe | FE | `agent-ready`, `ui` | BF5, BF6 (nutzt die Personenauswahl) |

**Konflikte vermeiden.** Alle drei Backend-PRs berühren `src/db/mod.rs`, `src/schema.rs`, `02_API_Design.md` und
`tests/api_tests.rs`; alle FE-PRs `src/api/index.ts`, `src/api/stubs.ts`, `src/api/protocol.ts` und den Mock-Responder.
Darum:
- **Migrationsnummern fest:** BF1 `008_default_favorites.sql` und `009_recipe_nutrition.sql`, BF3
  `010_recipe_notes_comments.sql`, BF5 keine (Tabellen `recipe_editors`, `recipe_viewers`, `groups`, `group_members`
  gibt es schon; falls doch nötig: `011_…`).
- Tests je Kette in einem eigenen `mod <thema>` am Ende von `tests/api_tests.rs`.
- **Merge-Reihenfolge A → B → C.** Wer später dran ist, rebased vor dem Merge auf `main` (Konflikte sind dann nur
  Listen-Einträge).
- Nach jedem Backend-Merge: Deploy auf der VM durch die Owner (`docs/deployment.md`), erst dann den FE-PR mergen.

---

## BF1 (#475) — Backend: Sortierung nach Datum, Gesamtzahl, Bewertungen, „Favoriten“, Nährwerte am Rezept

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette A). Vorlagen: klassenserver7b/Foodly-backend#16, #11 (mit Kommentar-Entwurf in `docs/backend-questions.md`, B3), #29, #17 (nur `total`).
> Backend-PR an `Stortox/foodly-backend` (Branch `agent/issue-<n>` von `main`), Issue verlinkt ihn. Lokale Checks: `scripts/check.sh` gegen lokales Postgres. Keine GitHub Actions.

**Context.** Das FE umgeht fünf Lücken mit Platzhaltern: Es sortiert „Zuletzt bearbeitet“ nur auf Seite 1 (#369), hält
Bewertungen im Browser und sortiert danach pro Seite (#49), kennt keine Gesamtzahl, neue Nutzer haben keine Kategorie
(#289), und Nährwerte importierter Rezepte liegen nur im Browser. Relevanter Code: `src/api/rest/recipes/mod.rs`
(Suche, Sortier-Arme ab ca. Zeile 600, Preview/Detail), `src/api/rest/auth.rs` (`register`), Tabelle `user_ratings`
(`004_recipes.sql`, gibt es schon).

**Behaviour.**
1. **Sortierung nach Datum** in `POST /recipes/search`: `sort.field` akzeptiert zusätzlich `createdAt` | `created_at`
   und `updatedAt` | `updated_at`. Tie-Breaker `id ASC` wie bei allen Feldern. Die 422-Meldung listet die neuen Felder.
2. **Gesamtzahl:** Die Suchantwort enthält `total` (Zahl aller Treffer über alle Seiten, mit denselben Filtern).
   Bestehende Felder bleiben unverändert.
3. **Bewertungen:** `PUT /recipes/{id}/ratings/me` (`{ "rating": 1..5 }` → `200 { user, rating }`) und
   `DELETE /recipes/{id}/ratings/me` (→ 204, auch wenn keine Bewertung da war). Beides braucht mindestens Viewer-Zugriff
   (sonst 403, unbekanntes Rezept 404, Wert außerhalb 1–5 → 422). `rating[]` ist in Preview **und** Detail gefüllt:
   `[{ user, rating }]` aller Nutzer. Eine Bewertung ändert `updatedAt` des Rezepts nicht.
4. **Sortierung nach Bewertung:** Schlüssel ist der Durchschnitt aller Bewertungen. Rezepte ohne Bewertung stehen in
   **beiden** Richtungen am Ende (`AVG` ohne `COALESCE`, `NULLS LAST`), dann `id ASC`.
5. **„Favoriten“:** `register` legt im selben Schritt eine Kategorie `Favoriten` an (`sort_order 0`, `color #e11d48`,
   leer). Sie ist eine normale Kategorie (umbenennen, löschen erlaubt, kommt nicht zurück).
   Migration `008_default_favorites.sql`: jeder bestehende Nutzer **ohne** Kategorien bekommt sie einmal (idempotent).
6. **Nährwerte am Rezept:** Migration `009_recipe_nutrition.sql` ergänzt `recipes.nutrition JSONB NULL`. `POST` und
   `PUT /recipes` akzeptieren optional `nutrition: { kcal, fat, carbs, protein, sugar?, fiber?, salt? } | null`
   (Zahlen ≥ 0, sonst 422), das Detail liefert es (`null`, wenn leer), die Preview nicht. Kopieren übernimmt es.
   Fehlt das Feld im `PUT`, bleibt der alte Wert (wie beim FE-Typ `nutrition?`); `null` löscht ihn.
7. `02_API_Design.md` und `03_Data_Models.md` beschreiben alles oben.

**Acceptance criteria.**
1. Suche mit `createdAt desc` bzw. `updatedAt desc` über mehr als eine Seite (z. B. 150 Rezepte, `limit=100`): alle
   Seiten aneinandergehängt ergeben jedes Rezept genau einmal, richtig sortiert.
2. `total` stimmt mit und ohne Filter (Test mit `accessRights: ["owner"]` und mit einem Tag-Filter).
3. Bewertung setzen, ändern, löschen; `rating[]` in Preview und Detail spiegelt es; Viewer darf bewerten, Fremder
   bekommt 403, `rating: 0` und `6` → 422.
4. `rating desc` und `asc` über zwei Seiten: Unbewertete stehen in beiden Richtungen zuletzt; gleiche Durchschnitte nach
   `id`.
5. Neuer Nutzer hat nach `register` genau eine Kategorie „Favoriten“; die Migration ergänzt sie bei Nutzern ohne
   Kategorien und lässt Nutzer mit Kategorien unverändert; zweiter Lauf ändert nichts.
6. `nutrition` round-trip über `POST`, `PUT` (fehlend = bleibt, `null` = gelöscht), Detail und Kopie; negativer Wert → 422.
7. `scripts/check.sh` grün.

**Non-goals.** Keine Facetten pro Tag/Zutat/Kategorie, keine Nährwerte im Zutaten-Katalog (F6), kein Activity-Feed.

---

## BF2 (#476) — Bewertungen, Datums-Sortierung, Rezeptzahl und Nährwerte gegen das Backend

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette A).
> Depends on: BF1 (Backend-PR gemergt und deployt, bevor dieser PR gemergt wird)
> Schließt #369, #49, #289.

**Context.** BF1 liefert Datums-Sortierung, `total`, Bewertungen und `nutrition`. Die Platzhalter im FE fallen weg:
`'ratings'` und `'nutrition'` in `STUBBED` (`src/api/stubs.ts`, ADR 0003), die Seite-1-Sortierung
`serverQuery`/`sortPage` in `src/api/index.ts` (#369), die Neusortierung pro Seite nach Bewertung (#49).

**Behaviour.**
- **Sortierung:** `RecipeSortField` um `createdAt`/`updatedAt` ergänzen; „Zuletzt bearbeitet“ und jede Datums-Sortierung
  gehen an den Server. `serverQuery`/`sortPage` und die clientseitige Neusortierung nach Bewertung entfallen.
- **Bewertungen:** `foodly.setRating` ruft im REST-Modus `PUT`/`DELETE /recipes/{id}/ratings/me`. `'ratings'` raus aus
  `STUBBED`, Stub-Code dazu entfernen (Lesen, Schreiben, Mischen in `rating[]`, `moveTempStubData` für Bewertungen).
  Der Demo-Hinweis an der Bewertung verschwindet. Offline-Verhalten wie heute bei anderen Schreibaktionen
  (`pendingSaves`/Offline-Queue, falls Bewertungen dort schon laufen; sonst Fehlermeldung wie beim Speichern).
- **Nährwerte:** `saveImportedNutrition` und das Speichern eines importierten Rezepts schicken `nutrition` im
  `POST`/`PUT`-Body; `'nutrition'` raus aus `STUBBED`, `readStubNutrition`/`writeStubNutrition`/`mergeStubNutrition`
  entfernen. `protocol.ts`: Kommentar an `nutrition` anpassen (Backend liefert es im Detail).
- **Rezeptzahl im Profil (B19, F4 = eigene):** Kopf zeigt „N Rezepte“ (Singular „1 Rezept“, bei 0 „Noch keine
  Rezepte“) aus `total` einer Suche `accessRights: ["owner"]`, `limit=1`. Ladefehler: Zeile weglassen, kein Fehlerkasten.
  Mock-Modus: Zahl aus den Mock-Daten.
- **Favoriten (#289):** kein Code. Prüfen, dass `/categories` eine vom Backend angelegte „Favoriten“ normal anzeigt;
  im PR-Body bestätigen.
- `docs/backend-questions.md`: B3, B15, B18, B19 und die `total`-Teilantwort von B16 auf „gelöst“, Platzhalter-Tabelle in
  `docs/plan.md` anpassen.

**Acceptance criteria.**
1. `index.recentlyEdited.test.ts` (angepasst): „Zuletzt bearbeitet“ schickt `sort: { field: "updatedAt", order: "desc" }`
   und sortiert nicht mehr selbst.
2. Test: Rating-Sortierung übernimmt die Server-Reihenfolge über zwei Seiten unverändert (#49).
3. `index.ratings.test.ts`: REST setzt und löscht über die Endpunkte; kein `foodly.stub.ratings` mehr im
   `localStorage`.
4. Importiertes Rezept mit Nährwerten: der Speicher-Request enthält `nutrition`; kein `foodly.stub.nutrition`.
5. Profil zeigt „12 Rezepte“ bei `total: 12`, „1 Rezept“, „Noch keine Rezepte“; Ladefehler → keine Zeile.
6. Mock-Modus läuft wie vorher (Bewertung, Profilzahl, Nährwerte).
7. Lokale Checks grün.

**Non-goals.** Keine Trefferzahlen in der Filterleiste, kein Hochladen alter Stub-Daten.

---

## BF3 (#477) — Backend: Notiz, Kommentare, eigene Einheiten, Seitenabruf für den Import

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette B). Vorlagen: B21, B22, B24 in `docs/backend-questions.md`, klassenserver7b/Foodly-backend#28 Teil 1 (angepasst, siehe unten). Entscheidungen F2 (a), F5 (a).
> Backend-PR an `Stortox/foodly-backend` (Branch `agent/issue-<n>` von `main`), Issue verlinkt ihn. Lokale Checks: `scripts/check.sh` gegen lokales Postgres. Keine GitHub Actions.

**Context.** Notiz, Kommentare und „Einheiten aus meinen Rezepten“ gibt es im FE nur im Browser-Speicher. Der URL-Import
läuft im Browser und scheitert dort meist an CORS. Das FE zerlegt die Seite schon selbst (`schema.org/Recipe`,
#358); vom Server braucht es nur den Abruf. Darum weicht BF3 bewusst von #28 ab: kein Entwurf vom Server, sondern
Seitenabruf und Bild-Download.

**Behaviour.**
1. **Migration `010_recipe_notes_comments.sql`:** `recipe_notes (recipe_id, user_id, text, updated_at, PK(recipe_id,
   user_id))` und `recipe_comments (id IDENTITY, recipe_id, user_id, text, created_at)`, beide `ON DELETE CASCADE`,
   Index auf `recipe_comments(recipe_id, created_at)`.
2. **Notiz** (privat pro Nutzer und Rezept, braucht Lesezugriff aufs Rezept, sonst 403/404 wie `GET /recipes/{id}`):
   - `GET /recipes/{id}/notes/me` → `200 { text, updatedAt }`; ohne Notiz `{ "text": "", "updatedAt": null }`.
   - `PUT /recipes/{id}/notes/me` `{ text }` → `200 { text, updatedAt }`. Text wird getrimmt, max. 5000 Zeichen (422).
     Leerer Text löscht die Notiz und antwortet `{ "text": "", "updatedAt": null }`.
   - Ändert `updatedAt` des Rezepts nicht.
3. **Kommentare** (F2 a: alle mit Zugriff lesen und schreiben):
   - `GET /recipes/{id}/comments?page=` → `{ data: [{ id, user, text, createdAt }], cursor }`, älteste zuerst,
     `limit` wie bei den anderen Listen (Standard 20, max. 100).
   - `POST /recipes/{id}/comments` `{ text }` → `201` mit dem Kommentar. Getrimmt, 1–2000 Zeichen (422).
   - `DELETE /recipes/{id}/comments/{commentId}` → 204. Nur Autor oder Rezept-Owner (sonst 403). Kommentar gehört nicht
     zu diesem Rezept → 404. Kein Bearbeiten.
   - Rate-Limit für `POST` wie bei anderen Schreib-Endpunkten, falls es dafür einen Topf gibt; sonst keins.
4. **Eigene Einheiten:** `GET /users/me/units` → `{ data: string[] }`: alle verschiedenen, nicht leeren `unit`-Werte aus
   Rezepten, deren Owner man ist, alphabetisch (Groß-/Kleinschreibung beibehalten, exakte Duplikate entfernt).
5. **Seitenabruf für den Import:**
   - `POST /import/page` `{ url }` → `200 { url, html }` (`url` = Adresse nach Weiterleitungen). Nur `http`/`https`;
     private, Loopback- und Link-Local-Adressen werden abgelehnt, **auch nach jeder Weiterleitung** und nach der
     DNS-Auflösung (SSRF); max. 5 Weiterleitungen, Timeout 10 s, max. 5 MB, nur `text/html`. Fehler im Envelope:
     `422 IMPORT_URL_INVALID` (Schema/Adresse), `422 IMPORT_BLOCKED` (private Adresse), `502 IMPORT_FETCH_FAILED`
     (Ziel antwortet nicht oder nicht 2xx), `413 IMPORT_TOO_LARGE`.
   - `POST /import/image` `{ url }` → lädt das Bild mit denselben Schutzregeln (Größe wie beim Upload, nur Bildtypen),
     speichert es über die bestehende Bild-Logik (Owner = anfragender Nutzer) und antwortet wie `POST /images`.
   - Beide nur mit Login, Rate-Limit pro Nutzer (z. B. 10/Min.).
6. `02_API_Design.md` und `03_Data_Models.md` beschreiben alles oben.

**Acceptance criteria.**
1. Notiz: anlegen, ändern, mit leerem Text löschen; ein zweiter Nutzer mit Zugriff sieht seine eigene, nicht die
   fremde; ohne Zugriff 403; 5001 Zeichen → 422.
2. Kommentare: Viewer kann schreiben und lesen; Reihenfolge älteste zuerst über zwei Seiten; Autor und Owner können
   löschen, ein anderer Viewer bekommt 403; leer / 2001 Zeichen → 422; Rezept löschen löscht Kommentare und Notizen.
3. `/users/me/units` liefert nur Einheiten eigener Rezepte (nicht geteilter), ohne leere und doppelte.
4. `/import/page`: Test mit lokalem Testserver liefert HTML; `http://127.0.0.1/`, `http://10.0.0.1/`,
   `http://169.254.169.254/` und eine Weiterleitung auf eine solche Adresse → `IMPORT_BLOCKED`; `ftp://` →
   `IMPORT_URL_INVALID`; Antwort über 5 MB → 413. (Für den Test darf die Sperre privater Adressen per Konfiguration
   abschaltbar sein, Standard an.)
5. `/import/image` speichert ein Bild und liefert `{ id, hash, name }`; Nicht-Bild → 422.
6. `scripts/check.sh` grün.

**Non-goals.** Kein Entwurf/Zerleger auf dem Server, kein Foto-Import (F5), keine Benachrichtigung bei neuen
Kommentaren, kein Bearbeiten von Kommentaren.

---

## BF4 (#478) — Notiz, Kommentare, Einheiten und URL-Import gegen das Backend

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette B).
> Depends on: BF3 (Backend-PR gemergt und deployt, bevor dieser PR gemergt wird)
> Schließt #360, #371, #379, #398.

**Context.** BF3 liefert die Endpunkte. Platzhalter heute: `src/api/myNotes.ts`, `src/api/comments.ts`,
`src/api/myUnits.ts` (Browser-Speicher, `'myNotes'`, `'comments'`, `'myUnits'` in `STUBBED`), `src/api/importPage.ts`
(Abruf im Browser mit CORS-Umweg über eingefügten Seitenquelltext).

**Behaviour.**
- **Notiz:** `foodly.getMyNote`/`setMyNote` rufen im REST-Modus `GET`/`PUT /recipes/{id}/notes/me`. `'myNotes'` raus aus
  `STUBBED`, Demo-Hinweis weg. Mock-Modus: Mock-Responder hält Notizen im Speicher wie andere Mock-Daten (nicht mehr im
  Stub-Speicher).
- **Kommentare:** `listComments` (alle Seiten bis `cursor = null`), `addComment`, `deleteComment` gegen die Endpunkte;
  `RecipeComment.id` bleibt im FE ein String (Adapter wandelt die Zahl). Der Parameter `recipeOwner` von `deleteComment`
  entfällt; der Löschen-Knopf erscheint weiter nur für Autor und Rezept-Owner. 403 beim Löschen → verständliche
  Fehlermeldung. `'comments'` raus aus `STUBBED`. Mock-Modus wie bei der Notiz, Beispielkommentare bleiben.
- **Einheiten:** `listMyUnits` ruft `GET /users/me/units`; `recordMyUnits`/`forgetMyUnits` und der Stub-Key `myUnits`
  entfallen; `'myUnits'` raus aus `STUBBED`, der DemoHint im Glossar-Filter verschwindet. Offline: zuletzt geladene Liste
  aus dem Offline-Cache, falls vorhanden.
- **URL-Import:** `foodly.fetchRecipePage` ruft im Web (REST-Modus) `POST /import/page` und übergibt `html` an den
  bestehenden Zerleger; das Bild lädt `POST /import/image` (liefert direkt ein `ImageRef` fürs `mainImage`).
  Fehlercodes → bestehende `ImportErrorKind` (`IMPORT_URL_INVALID` → `invalid`, `IMPORT_BLOCKED`/`IMPORT_FETCH_FAILED`/
  `IMPORT_TOO_LARGE` → `http`, Netzfehler → `offline`). Der Umweg „Seitenquelltext einfügen“ bleibt nur für den
  Mock-Modus und als Ausweg, wenn der Server `IMPORT_FETCH_FAILED` meldet. Nativ (Capacitor) ebenfalls über den
  Server, damit Web und App gleich arbeiten.
- `docs/backend-questions.md`: B17 (Teil 1), B21, B22, B24 auf „gelöst“; Platzhalter-Tabelle in `docs/plan.md`.

**Acceptance criteria.**
1. `index.myNotes.test.ts`: REST liest/schreibt über die Endpunkte; leerer Text löscht; kein `foodly.stub.myNotes`.
2. `index.comments.test.ts`: lädt mehrere Seiten, fügt hinzu, löscht; 403 zeigt eine Meldung; kein
   `foodly.stub.comments`.
3. `myUnits.test.ts`: REST nutzt den Endpunkt; Glossar-Filter ohne DemoHint.
4. Import-Test: Web-REST ruft `/import/page`, zerlegt das gelieferte HTML wie bisher; `IMPORT_BLOCKED` → Meldung
   „Die Seite konnte nicht geladen werden.“; Bild kommt über `/import/image`.
5. Mock-Modus: Notiz, Kommentare, Einheiten, Import (mit eingefügtem Quelltext) laufen wie vorher.
6. Lokale Checks grün.

**Non-goals.** Kein Foto-Import über den Server (F5), kein Hochladen alter Stub-Daten.

---

## BF5 (#479) — Backend: Teilen (Editoren/Viewer) und Gruppen

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette C). Vorlagen: klassenserver7b/Foodly-backend#12, #13. Entscheidungen F1 (a), F3 (a).
> Backend-PR an `Stortox/foodly-backend` (Branch `agent/issue-<n>` von `main`), Issue verlinkt ihn. Lokale Checks: `scripts/check.sh` gegen lokales Postgres. Keine GitHub Actions.

**Context.** Teilen und Gruppen sind in `02_API_Design.md` beschrieben, aber nicht geroutet. Die Tabellen gibt es
(`recipe_editors`/`recipe_viewers` mit `added_at`, `groups`, `group_members`). Eine Gruppe ist eine Personenliste zum
schnellen Teilen (F1 a). `myAccessSince` und `sort.field = "accessSince"` gibt es schon.

**Behaviour.**
1. **Teilen** (nur der Owner, F3 a; sonst 403, unbekanntes Rezept 404):
   - `PUT /recipes/{id}/editors` `{ userIds }` und `PUT /recipes/{id}/viewers` `{ userIds }` ersetzen die jeweilige Liste.
     Antwort bei beiden: `200 { editors, viewers }` (beide Listen, Abweichung von der bisherigen Doku, Doku anpassen).
   - Wer in die eine Liste kommt, fliegt aus der anderen. Wechselt jemand die Rolle, behält er sein `added_at`; wer neu
     dazukommt, bekommt `now()`; wer bleibt, behält seins.
   - Unbekannte User-IDs oder der Owner selbst in der Liste → 422. Max. 100 IDs pro Liste (422). Duplikate werden
     zusammengefasst.
   - Teilen ändert `updatedAt` des Rezepts nicht.
2. **Gruppen** (sichtbar für Owner und Mitglieder; ändern und löschen nur der Owner, sonst 403; Fremde 404):
   - `GET /groups` → `{ data: [{ id, name, owner, members }] }`, nach Name.
   - `GET /groups/{id}` → die Gruppe (neu, für die Gruppenseite).
   - `POST /groups` `{ name, members }` → `201` Gruppe; `PUT /groups/{id}` `{ name?, members? }` → `200`;
     `DELETE /groups/{id}` → 204 (Rezept-Zugriffe bleiben).
   - `name` getrimmt, 1–60 Zeichen; `members` ohne den Owner, nur bekannte IDs, max. 50 (sonst 422).
3. **Rezepte der Gruppe:** neuer Suchfilter `filters.group: <id>` in `POST /recipes/search`: Rezepte, die der Anfragende
   sieht **und** auf die jede Person der Gruppe (Owner und alle Mitglieder) Zugriff hat (Owner, Editor oder Viewer des
   Rezepts). Kombinierbar mit allen anderen Filtern und Sortierungen, `total` gilt mit. Gruppe nicht sichtbar → 404.
4. `02_API_Design.md` und `03_Data_Models.md` beschreiben alles oben.

**Acceptance criteria.**
1. Owner setzt Editoren und Viewer; ein Nutzer als Editor gesetzt verschwindet aus `viewers` und behält `myAccessSince`;
   Editor/Viewer/Fremder bekommen beim Setzen 403; Owner-ID oder unbekannte ID → 422.
2. Nach dem Teilen findet der Empfänger das Rezept in der Suche mit `accessRights: ["viewer"]` bzw. `["editor"]`;
   nach dem Entfernen nicht mehr.
3. Gruppen: anlegen, umbenennen, Mitglieder ändern, löschen; Mitglied sieht die Gruppe in `GET /groups` und
   `GET /groups/{id}`, darf sie nicht ändern (403); Fremder bekommt 404; Löschen lässt Rezept-Zugriffe stehen.
4. `filters.group`: Rezept mit allen Mitgliedern geteilt erscheint, Rezept mit nur einem Teil der Mitglieder nicht;
   `total` passt.
5. `scripts/check.sh` grün.

**Non-goals.** Keine echte Gruppenfreigabe (F1 b), kein „Gruppe verlassen“, keine Benachrichtigung beim Teilen,
Editoren dürfen nicht teilen.

---

## BF6 (#480) — Teilen-Dialog im Rezept

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette C).
> Depends on: BF5 (Backend-PR gemergt und deployt, bevor dieser PR gemergt wird)

**Context.** Teilen gibt es im FE noch nicht (Plan: „Teilen erst mit Backend #12, kein Demo-Stub“). Der Rezeptkopf soll
laut Redesign „Teilen“ tragen (`docs/design/redesign/README.md`, Detailseite: Desktop Text-Knopf, Handy Icon), Teilen
hat einen eigenen Dialog (nicht im Editor). Bausteine: `ResponsivePanel` (Sheet am Handy, Dialog am Desktop),
`foodly.getUsers` für Namen, `GET /users/search?q=` für die Suche, `RoleCollabIndicator`.

**Behaviour.**
- Knopf „Teilen“ im Rezeptkopf nur für den Owner (F3 a). Öffnet den Dialog „Rezept teilen“.
- Dialog:
  - Liste der Personen mit Zugriff: Avatar/Name, Rolle als Auswahl „Kann bearbeiten“ / „Kann ansehen“, Entfernen-Knopf.
    Der Owner steht oben als „Besitzer“, ohne Auswahl.
  - Feld „Person hinzufügen“: Suche über `/users/search` (ab 2 Zeichen, entprellt), Treffer antippen fügt als „Kann
    ansehen“ hinzu. Bereits enthaltene Personen erscheinen nicht in den Treffern.
  - Abschnitt „Gruppe hinzufügen“ (nur wenn man Gruppen hat, `GET /groups`): Gruppe antippen fügt alle Mitglieder und
    den Gruppen-Owner (außer sich selbst) als „Kann ansehen“ hinzu, wer schon drin ist, behält seine Rolle.
  - „Speichern“ schickt die fertigen Listen (`PUT editors`, dann `PUT viewers`) und schließt; „Abbrechen“ verwirft.
    Während des Speicherns gesperrt; Fehler → Meldung im Dialog, Eingaben bleiben.
- Nach dem Speichern zeigen Rezeptkopf, Liste (Rollen-/Teilen-Symbole) und Filter „Teilen-Status“ den neuen Stand
  (Detail neu laden bzw. Cache aktualisieren).
- Offline: Knopf deaktiviert mit Hinweis „Teilen geht nur online“.
- API-Schicht (`src/api`): `setEditors`, `setViewers`, `searchUsers`, `listGroups` (REST), Typen in `protocol.ts`.
  Mock-Responder kann Teilen (ändert `editors`/`viewers` der Mock-Rezepte) und Nutzersuche.
- Die Personenauswahl (Suche + Liste) als eigene Komponente bauen, BF7 nutzt sie wieder.
- Vorher eine kurze Design-Notiz beim Designer einholen, falls der Dispatcher sie bereitstellt; sonst die bestehenden
  Muster (Sheet/Dialog, Listenzeilen, `ROW_DIVIDER`) nutzen.

**Acceptance criteria.**
1. Nicht-Owner (Editor, Viewer) sehen keinen Teilen-Knopf.
2. Test: Person suchen, hinzufügen, Rolle auf „Kann bearbeiten“, speichern → genau ein `PUT editors` mit der ID und ein
   `PUT viewers` ohne sie.
3. Gruppe hinzufügen fügt fehlende Mitglieder als Viewer hinzu, lässt bestehende Rollen unverändert, sich selbst nicht.
4. Entfernen + Speichern schickt Listen ohne die Person; Abbrechen schickt nichts.
5. Speichern-Fehler zeigt eine Meldung, der Dialog bleibt offen mit den Eingaben.
6. Handy (Sheet) und Desktop (Dialog) per Test oder Screenshot im PR; Tastatur: Fokus im Dialog, Esc schließt.
7. Mock-Modus: Teilen funktioniert gegen den Mock. Lokale Checks grün.

**Non-goals.** Kein Teilen durch Editoren, kein Link-Teilen, keine Benachrichtigung.

---

## BF7 (#481) — Gruppen: anlegen, bearbeiten, Rezepte der Gruppe

> Aus dem Plan `docs/superpowers/plans/2026-12-13-backend-features.md` (Kette C).
> Depends on: BF5, BF6 (nutzt die Personenauswahl aus BF6)

**Context.** Gruppen laufen heute nur im Mock-Modus: die Startseiten-Kachel `src/components/home/Groups.tsx` zeigt im
REST-Modus „Gruppen kommen bald“, `src/pages/GroupPage.tsx` ist ein Platzhalter (#347), `foodly.listGroups` liefert im
REST-Modus `[]`, `groupsSupported` schaltet ab. F1 (a): „Rezepte der Gruppe“ = mit allen geteilt, Backend-Filter
`filters.group` aus BF5. Profil-Kopf soll die Gruppenzahl zeigen (`src/pages/Profile.tsx`, Kommentar B5).

**Behaviour.**
- `listGroups`, `getGroup`, `createGroup`, `updateGroup`, `deleteGroup` gegen REST; `groupsSupported` bzw. der
  „kommt bald“-Zweig entfällt. Mock-Responder kann alle fünf.
- **Startseite, Abschnitt Gruppen:** echte Gruppen (Owner und Mitglied); Kopf-Aktion „Neue Gruppe“. Leer: Hinweis
  „Noch keine Gruppen“ mit „Neue Gruppe“.
- **Neue Gruppe / Bearbeiten:** Dialog (`ResponsivePanel`) mit Name (Pflicht, max. 60) und Personenauswahl aus BF6.
  Speichern → `POST`/`PUT`, danach Gruppenseite bzw. aktualisierte Liste.
- **Gruppenseite `/groups/:id`:** Name, Mitglieder (Owner zuerst, mit „Besitzer“), Rezepte der Gruppe über
  `POST /recipes/search` mit `filters.group` (Listen-Darstellung wie Kategorie-Seite, Endlos-Scroll wie dort).
  Leer: „Noch keine Rezepte mit allen Mitgliedern geteilt“ und ein Satz, dass man Rezepte über „Teilen“ → „Gruppe
  hinzufügen“ teilt. Nur der Owner sieht „Bearbeiten“ und „Löschen“ (Bestätigung; Hinweis, dass geteilte Rezepte geteilt
  bleiben). 404 → `NotFound`.
- **Profil:** Gruppenzahl im Kopf neben der Rezeptzahl („2 Gruppen“), falls BF2 schon gemergt ist; sonst nur Gruppen.
- `docs/backend-questions.md`: B4, B5, B12 auf „gelöst“ (B12 mit F1 a); Platzhalter-Tabelle und Phase-5-Abschnitt in
  `docs/plan.md`.

**Acceptance criteria.**
1. REST: Startseite listet Gruppen aus `GET /groups`; „Gruppen kommen bald“ gibt es nicht mehr.
2. Neue Gruppe anlegen schickt `POST /groups` mit Name und Mitglied-IDs; leerer Name lässt sich nicht speichern.
3. Gruppenseite lädt Rezepte mit `filters.group`; Mitglied sieht keine Bearbeiten/Löschen-Knöpfe; Owner kann umbenennen
   und löschen (nach Bestätigung, danach zurück zur Startseite).
4. Unbekannte Gruppe → NotFound; Ladefehler → `ErrorState` mit „Erneut versuchen“.
5. Mock-Modus: alles oben gegen den Mock. Lokale Checks grün.

**Non-goals.** Keine echte Gruppenfreigabe, kein „Gruppe verlassen“, keine eigene Gruppen-Übersichtsseite in der
Navigation (Seitenleiste bleibt wie im Redesign).
