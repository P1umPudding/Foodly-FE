# Offene Backend-/Protokollfragen

> **Seit 2026-12-13 bauen wir das Backend selbst** im Fork `Stortox/foodly-backend` (`decisions/0006-backend-fork-oracle.md`).
> Die Liste ist damit unsere Arbeitsliste: Ein offener Punkt wird als FE-Issue mit Label `backend` umgesetzt; die
> Verweise auf Issues bei klassenserver7b bleiben als Vorschlagstexte gültig.
> **Stand 2026-12-13:** B3, B4, B5, B12, B15, B16 (nur `total`), B17 (nur URL), B18, B19, B21, B22, B24 sind in
> `superpowers/plans/2026-12-13-backend-features.md` geschnitten (Ketten A–C, BF1–BF7, Fragen F1–F6). B23 wartet auf F6.
> F1–F6 entschieden (Daniel, 2026-12-13): alle (a). Damit B12 = (a) Gruppe als Vorauswahl, B23 später.
> **Stand 2026-12-14:** B17 (Teil 1: Seitenabruf und Bild-Download für den URL-Import), B21, B22, B24 im Fork gebaut
> (FE #477) und im FE angebunden (#478). Foto-Import (OCR) bleibt offen (F5).

Lebende Liste aller Fragen an den Backend-Vertrag (`klassenserver7b/Foodly-backend`,
Branch `main`, `resources/md/02_API_Design.md` + `03_Data_Models.md`), je mit
Vorschlag und Status. Gepflegt vom Lead.

Abgeglichen am **2026-11-13** gegen `main` @ `767603e` (PR #22 gemergt, Review unten,
„Review Backend-PR #22“),
Doku **und** Code unter `src/api/rest/`. `web-api` ist
seit PR #18 (2026-11-04) in `main` gemergt; `main` ist der Default-Branch, neue
Backend-PRs gehen gegen `main`.

**Status:** `gelöst` (im Backend vorhanden) · `FE-Arbeit` (Backend fertig, Frontend
muss nachziehen) · `offen` (Backend fehlt/unklar) · `Entscheidung` (Produktfrage für
Kolja) · `später` (nicht blockierend).
**Blockiert FE?** = ob eine konkrete Frontend-Arbeit ohne Antwort nicht fertig wird.

## Überblick

| #   | Thema                                   | Status      | Blockiert FE?           | Backend-Issue |
| --- | --------------------------------------- | ----------- | ----------------------- | ------------- |
| B1  | Bild-URL: `ImageId` → Datei             | gelöst      | –                       | [#9](https://github.com/klassenserver7b/Foodly-backend/issues/9) |
| B2  | User-Lookup für Namen (owner/editors)   | FE-Arbeit   | nein (FE #193)          | [#10](https://github.com/klassenserver7b/Foodly-backend/issues/10) |
| B3  | Ratings-Endpoints fehlen im Code        | gelöst (Fork #475, FE #476) | –         | [#11](https://github.com/klassenserver7b/Foodly-backend/issues/11) |
| B4  | Sharing-Endpoints fehlen im Code        | gelöst (Fork, #479) | –               | [#12](https://github.com/klassenserver7b/Foodly-backend/issues/12) |
| B5  | Groups-Endpoints fehlen im Code         | gelöst (Fork, #479) | –               | [#13](https://github.com/klassenserver7b/Foodly-backend/issues/13) |
| B6  | „added-at" pro viewer/editor + Feed     | FE-Arbeit (Feed offen) | nein (FE #196) | [#14](https://github.com/klassenserver7b/Foodly-backend/issues/14) |
| B7  | Echte Auth + CORS `Authorization`       | FE-Arbeit   | ja (REST-Modus braucht Login) | [#15](https://github.com/klassenserver7b/Foodly-backend/issues/15) |
| B8  | Tags anlegen (Katalog read-only)        | Entscheidung | nein                   | –             |
| B9  | `tagId = name`                          | später      | nein                    | –             |
| B10 | Schritt-Timer (`Step.duration`)         | später      | nein                    | –             |
| B11 | `UserCategory.icon`                     | später      | nein                    | –             |
| B12 | Gruppen ↔ Rezepte-Modell                | gelöst (#598, vorher F1 a) | –                     | –             |
| B13 | Verwaiste Bilder (GC)                   | später      | nein                    | –             |
| B14 | Doku-Drift (Status-Codes, Pagination)   | später      | nein                    | –             |
| B15 | Sortierung nach `created_at`/`updated_at` | gelöst (Fork #475, FE #476) | –     | [#16](https://github.com/klassenserver7b/Foodly-backend/issues/16) |
| B16 | Trefferzahlen/Facetten in der Suche      | `total` gelöst (Fork #475), Facetten offen | nein (FE ohne Zahlen) | [#17](https://github.com/klassenserver7b/Foodly-backend/issues/17) |
| B17 | Rezept-Import (URL + Foto)               | URL gelöst (#477/#478), Foto offen (F5) | nein |  [#28](https://github.com/klassenserver7b/Foodly-backend/issues/28) |
| B18 | Standard-Kategorie „Favoriten“           | gelöst (Fork #475) | –                | [#29](https://github.com/klassenserver7b/Foodly-backend/issues/29) |
| B19 | Rezeptzahl fürs Profil                   | gelöst (Fork #475 `total`, FE #476) | – | –             |
| B20 | Native Origins in `CORS_ALLOWED_ORIGINS` | Hinweis     | nein (Phase 7, REST-Build) | –          |
| B21 | Persönliche Notiz pro Rezept             | gelöst (#477/#478) | –                    | –        |
| B22 | Öffentliche Kommentare                   | gelöst (#477/#478) | –                    | –        |
| B23 | Nährwerte im Zutaten-Katalog             | offen, Issue fehlt | nein (FE #389, Platzhalter) | – |
| B24 | Einheiten der eigenen Rezepte            | gelöst (#477/#478) | –                    | –        |
| G1  | `createdAt` / `updatedAt` an Recipe     | FE-Arbeit   | –                       | –             |
| G2  | `UserRating` DB-only                    | gelöst      | –                       | –             |
| G3  | Tag-Icons (`GET /tags/{id}/icon`)       | entfallen (#973) | –                       | –             |
| G4  | Kategorien-Liste                        | gelöst      | –                       | –             |
| G5  | Sortfeld-Namen                          | gelöst      | –                       | –             |

Backend-Issues B1–B7 am 2026-10-27 angelegt (#9–#15, englisch, Text wie die
Abschnitte unten). Duplikat-Check vorher: keine Issues im Repo, nur PRs #1–#8.

---

## Offen und blockierend

### B1 — Bild-URL: `ImageId` → Datei

**Gelöst im Backend** durch PR #19 (gemergt 2026-11-05, schließt #9), so wie in
Vorschlag A: `Recipe.mainImage: { id, hash, name } | null`, `Recipe.images: { id,
hash, name }[]`, `RecipePreview.mainImage` ebenso. Im Write-Body bleiben es IDs.

**Gelöst im FE** durch #140: `protocol.ts` liest `ImageRef = { id, hash, name }`,
der Draft hält Refs, `toCreateRecipe` schickt nur IDs. Die Mocks expandieren die
IDs aus `recipes.json` zu Refs. Echte Bildanzeige im REST-Modus per
`<img src=/images/{hash}>` (die Route ist seit Backend-PR #20 öffentlich) ist
umgesetzt in FE #144; Profilbilder laufen über dieselbe Route.

### B2 — User-Lookup für Namen

**Problem.** Das Frontend löst `owner`/`editors`/`viewers` und `rating[].user` über
eine `byId`-Map auf (`CatalogProvider`). Das Backend hat nur `GET /users/me` und
`GET /users/search?q=` (Typeahead, schließt einen selbst aus) — kein Bulk-Lookup.
`listUsers` blieb daher gemockt; im REST-Modus fehlten Namen (bis FE #193).

**Vorschlag:** `GET /api/v1/users?ids=2,3,5` → `{ data: [{ id, name, profilePicture }] }`
(nur kompakte Felder, nur User, mit denen man ein Rezept/eine Gruppe teilt).
Alternativ Recipe expandiert `owner/editors/viewers` als `{ id, name }` — mehr Payload,
weniger Requests; A ist flexibler.

**Entsperrt (erledigt in FE #193):** `listUsers`-Mock entfernen; Rollen-/Rating-Anzeige mit echten Namen.

**Stand 2026-11-13:** Umgesetzt in Backend-PR #22 (gemergt 2026-11-13 als `767603e`) wie vorgeschlagen, aber **ohne** Beschränkung auf
Nutzer, mit denen man teilt (Review-Hinweis 2 unten). FE-Issue U2 = #193 (`superpowers/plans/2026-11-12-backend-22-followups.md`): Das FE lädt Namen bei Bedarf über `foodly.getUsers`, der `listUsers`-Mock ist entfernt.

### B3 — Ratings-Endpoints

**Gelöst (2026-12-14):** Fork-PR zu #475 routet `PUT`/`DELETE /recipes/{id}/ratings/me` (mind. Viewer, 1–5, sonst 422)
und füllt `rating[]` in Preview und Detail; die Sortierung nimmt den Durchschnitt, Unbewertete in beiden Richtungen
zuletzt, Tie-Breaker `id ASC`. FE #476 nutzt die Endpunkte (Offline über die Queue), der localStorage-Stub ist weg.

**Problem.** `PUT|DELETE /recipes/{id}/ratings/me` sind dokumentiert, aber nicht
geroutet; `rating` kommt immer leer zurück.

**Vorschlag:** wie dokumentiert umsetzen und `rating[]` in Preview + Detail füllen.

**Entsperrt:** Phase 4 „Rating abgeben"; Rating-Anzeige/-Sortierung im REST-Modus.

**Sortierung nach Bewertung (FE #49), Stand 2026-11-12.** Backend-`main` sortiert schon
serverseitig (`sort.field = "rating"`, `COALESCE(AVG(rating), 0.0)`); es fehlen nur Daten
(#11). Zwei Feinheiten passen nicht: Unbewertete zählen als 0 und stehen bei `asc` vorne,
und ohne Tie-Breaker (`recipes.id ASC`) können Rezepte beim Blättern doppelt erscheinen oder
fehlen. Vorschlag: Durchschnitt über alle Nutzer, Unbewertete in beiden Richtungen zuletzt,
immer `id ASC` als Tie-Breaker (für alle Sortierfelder). Von Kolja am 2026-11-12 als
Kommentar auf [#11](https://github.com/klassenserver7b/Foodly-backend/issues/11)
freigegeben. **Noch nicht gepostet:** Der Skaile-Bot darf im Backend-Repo nicht
kommentieren („Resource not accessible by integration“). Bitte Kolja oder Daniel posten.

<details><summary>Kommentar-Entwurf für Backend #11</summary>

````markdown
**Recipe search: sort by rating — unrated last and stable tie-breaker (follow-up to #11)**

**Context.** The frontend lists recipes via `POST /api/v1/recipes/search` with infinite scroll (offset pages, `limit=100`, following `cursor`). Users can sort by rating. Today `rating[]` is always empty (#11 not routed yet), so the frontend keeps ratings in a local stub and re-sorts each page on its own. Rated recipes from page 2 therefore show up after the unrated ones from page 1 (frontend issue P1umPudding/Foodly-FE#49). Once #11 lands, sorting must happen entirely on the server, across all pages.

`main` already has a `rating` sort arm (`src/api/rest/recipes/mod.rs`, `COALESCE(AVG(rating), 0.0)`). Two details would break the list for us:
1. Unrated recipes count as `0.0`, so with `order: "asc"` they come before all rated ones.
2. There is no tie-breaker after the sort field. Many recipes share the same average (and all unrated ones are tied), so with offset paging recipes can repeat or be skipped between pages.

**Proposed behavior** (no new parameters):
- Request: `"sort": { "field": "rating", "order": "desc" | "asc" }`, combinable with all `filters` and with `page`/`limit` as today.
- Sort key: average of all users' ratings for the recipe (`AVG(user_ratings.rating)`, 1–5), the same value the frontend shows as the average from `rating[]`.
- Recipes without any rating come **last in both directions** (`AVG` without `COALESCE`, `NULLS LAST`).
- Tie-breaker: always append `recipes.id ASC` after the sort field, so the order is total and stable across pages. Ideally do this for every sort field (`name`, `workTime`, `totalTime`, `accessSince`), not only `rating`.
- The recipe's position must not depend on the requesting user's own rating. It is the overall average, consistent with the `rating[]` data.

**Acceptance criteria:**
- [ ] With ratings on recipes spread across more than one page (e.g. 150 recipes, `limit=100`), `desc` returns all rated recipes ordered by average (highest first) before any unrated ones, across page 1 and page 2. (Integration test can insert `user_ratings` directly if #11 is not merged yet.)
- [ ] `asc` returns rated recipes lowest average first, unrated ones still last.
- [ ] Recipes with equal averages (and all unrated ones) are ordered by `id ASC`. Concatenating all pages yields every matching recipe exactly once.
- [ ] Combining `rating` sort with filters (e.g. `categories`, `maxWorkTime`) keeps the same rules.
- [ ] `02_API_Design.md` documents the rating sort semantics (average, unrated last, `id` tie-breaker).

**Unblocks (frontend):** P1umPudding/Foodly-FE#49. Together with #11 the frontend drops its per-page re-sort and its local rating stub.

---
_Filed by the Foodly frontend lead (P1umPudding/Foodly-FE). Context: `docs/backend-questions.md` (B3) in the frontend repo. Happy to adjust, it is a suggestion, not a requirement._
````

</details>

### B4 — Sharing-Endpoints

**Problem.** `PUT /recipes/{id}/editors|viewers` dokumentiert, nicht geroutet.

**Vorschlag:** wie dokumentiert umsetzen. Dazu: Soll ein User gleichzeitig in
`editors` und `viewers` stehen dürfen? Vorschlag: nein, Server verschiebt (setzt man
jemanden als Editor, fliegt er aus `viewers`) oder antwortet 422.

**Entsperrt:** Phase 4 „Teilen"-Dialog (inkl. Gruppen-Vorauswahl).

**Gelöst (2026-12-14):** im Fork umgesetzt (#479): nur der Owner teilt (F3 a), Editor und Viewer schließen sich aus, wer
die Rolle wechselt, behält sein `added_at`. Beide PUTs antworten `{ editors, viewers }`. FE: Teilen-Dialog (#480).
**Abgelöst (#599/#600):** F3 (a) gilt nicht mehr. Bearbeiter teilen frei, Betrachter fügen nur Betrachter hinzu.

### B5 — Groups-Endpoints

**Problem.** `GET|POST /groups`, `PUT|DELETE /groups/{id}` dokumentiert, nicht
geroutet (Migration `011_create_groups.sql` existiert).

**Vorschlag:** wie dokumentiert umsetzen.

**Entsperrt:** Phase 5 Gruppen-Seiten und Dashboard-Kachel gegen echte Daten (M1
läuft vorerst auf Mocks).

**Gelöst (2026-12-14):** im Fork umgesetzt (#479), dazu `GET /groups/{id}` und der Suchfilter `filters.group`. FE:
Gruppen anlegen, bearbeiten, löschen, Gruppenseite mit Rezepten, Gruppenzahl im Profil (#481).

### B6 — „added-at" pro viewer/editor + Activity-Feed

**Problem.** `recipe_editors` / `recipe_viewers` haben keine Zeitspalte. Die
Phase-5-Kachel „Kürzlich mit dir geteilt" braucht, *wann* man hinzugefügt wurde.
Der Activity-/Notification-Feed ist im Backend als „DB schema TBD" offen.

**Vorschlag (zweistufig):**
1. Sofort, klein: `added_at TIMESTAMPTZ NOT NULL DEFAULT now()` in beiden Tabellen;
   im Recipe nur für den aktuellen User ausliefern: `myAccessSince: string | null`
   (bei owner = `createdAt`). Optional `sort.field = "access_since"` in
   `/recipes/search`. Das reicht für die Kachel.
2. Später: `GET /api/v1/activity?page=` mit Einträgen
   `{ id, type: "recipe.shared" | "group.added" | …, actor, recipe?, group?, at, read }`.
   Nicht nötig für Phase 5, gemeinsam modellieren, wenn Notifications dran sind.

**Stand 2026-11-13:** Stufe 1 in Backend-PR #22 (gemergt als `767603e`): `added_at` in beiden Tabellen, `myAccessSince` an Preview
und Detail (Owner = `createdAt`, Editor vor Viewer), `sort.field = "accessSince"` (camelCase, nicht `access_since`).
Nebeneffekt: `accessRights:[owner]` + `accessSince desc` = „zuletzt erstellt“ serverseitig (FE D3 = #196, agent-ready nach #192). Die Kachel
„Kürzlich mit dir geteilt“ wird erst mit Teilen (B4, #12) geschnitten (Daniel, 2026-11-12): Ohne Teilen-Endpunkte
wird niemand Editor/Viewer.

**Entsperrt:** Phase 5 Milestone 2 (Recency-Kachel „hinzugefügt").

### B7 — Echte Auth + CORS

**Problem.** `auth_middleware` (`src/lib.rs`) akzeptiert jeden Bearer als User 1;
`/auth/*` ist nicht geroutet. CORS erlaubt Header per `*`, was `Authorization` laut
Fetch-Standard **nicht** abdeckt — direkte Cross-Origin-Requests scheitern am
Preflight (das FE umgeht das in Dev mit dem Vite-Proxy).

**Vorschlag:** `/auth/register|login|refresh` wie dokumentiert; CORS mit expliziter
`allow_headers([AUTHORIZATION, CONTENT_TYPE])` und konfigurierbarer Origin-Liste —
oder bewusst „nur same-origin hinter Reverse-Proxy" festlegen und dokumentieren.

**Entsperrt:** Login-Seite/Token-Handling im FE, echter Multi-User-Betrieb,
Prod-Deployment.

**Stand 2026-11-09: PR #20 gemergt** (`097b69d`). Vertrag auf `main` erneut geprüft,
unverändert gegenüber dem Stand vom 08.11.:
- `POST /auth/register` (201), `/auth/login`, `/auth/refresh` (Rotation, alter Token
  danach 401), `/auth/logout` (Body `refreshToken`, 204), `DELETE /auth/sessions`.
  Antwort `{ user, accessToken, refreshToken }` bzw. `{ accessToken, refreshToken }`,
  **kein** `expiresIn`: Ablauf steht im JWT (`exp`, Standard 15 Min.), Refresh 30 Tage.
- Fehler im Envelope `{ error: { code, message } }`: 401 `UNAUTHORIZED`, 409 bei
  doppelter E-Mail, 422 bei Passwort < 8 Zeichen, 429 `TOO_MANY_REQUESTS`.
- Rate-Limit: register/login/refresh teilen einen Topf pro IP (5/Min., Burst 5);
  Uploads 1/Min., Burst 10.
- CORS: explizit `Authorization` + `Content-Type`, Origins aus `CORS_ALLOWED_ORIGINS`
  (Standard `http://localhost:5173`).
- `GET /images/{hash}` öffentlich; `POST`/`DELETE /images` mit Owner.
  `GET /tags/{id}/icon` bleibt geschützt (G3-Lösung bleibt).
- Nicht enthalten: Passwort ändern/zurücksetzen, Konto löschen, E-Mail-Bestätigung.
- `POST /auth/logout` braucht einen gültigen Access-Token (Bearer) und löscht nur
  Refresh-Tokens des eigenen Nutzers.
- Seed: `cargo run --bin seed` legt `user1@example.com`, `user2@…`, `user3@…` an,
  Passwort `password123`.

**Review-Befunde vom 08.11.** — alle vor dem Merge behoben (`dd1ffa0`, `6d3b21f`,
`28d9b07`): Re-Upload behält den Owner, referenzierte Bilder werden beim Löschen
behalten, Konfig-Tabelle ergänzt. Der Review-Entwurf ist damit hinfällig und entfernt.

**FE jetzt (#141–#143, #146):** Login (+ ggf. Register), Token-Speicher, genau ein Refresh
gleichzeitig (auch über Tabs, wegen Rotation und Rate-Limit), 401 → Login, geschützte
Routen, `DEV_TOKEN` aus `src/api/rest.ts` entfernen. Entschieden (Daniel, 2026-11-08):
offene Registrierung, Tokens in `localStorage`. Spec:
`superpowers/specs/2026-11-08-auth-login-design.md`.

### Review Backend-PR #22 (2026-11-12, Lead; Re-Check 2026-11-13, gemergt als `767603e`)

PR [#22](https://github.com/klassenserver7b/Foodly-backend/pull/22) „bulk user lookup and access-since tracking“
@ `b39c380`, 28 Dateien. Geprüft gegen den FE-Code auf `main`. Folgen fürs FE:
`superpowers/plans/2026-11-12-backend-22-followups.md` (U1, U2) und Phase-5-Plan (D3).

1. **Sortierfelder:** Unbekannte `sort.field` → 422 statt Fallback auf `id`; `worktime`/`totaltime` sind keine Aliase
   mehr. Das FE sendet mit U1 (#192) `workTime`/`totalTime`.
2. **Datenschutz `GET /users?ids=`:** Jeder angemeldete Nutzer kann beliebige IDs (bis 100 pro Request, beliebig oft)
   zu Name und Profilbild auflösen und so alle Nutzer durchzählen. **Entschieden (Daniel, 2026-11-16): bleibt so**,
   weil man zum Teilen Personen auswählen muss und die Registrierung beschränkt ist. Kein Hinweis ans Backend.
3. **`myAccessSince` / `accessSince`:** passt zu B6 und zum FE-Bedarf. Tie-Breaker `id` ist jetzt immer gesetzt.
4. **Doku:** Filter-Arrays sind UND (B16), Statuscodes 201 → 200 (B14 erledigt), Zeitstempel als `+00:00`, `page`
   max. 10.000, Kategorie-Rezepte max. 500, `reorder` max. 100, Filter-Arrays max. 100 bzw. 10 (alles 422). Für das
   FE ohne Arbeit; die IDs sind jetzt i64, für JS-Zahlen unkritisch.

**Kommentar zum Posten** (der Lead kann im Backend-Repo nicht kommentieren; bitte von Kolja oder Daniel als
PR-Kommentar ablegen):

> Danke für den PR, das deckt B2 und B6 genau so ab, wie das Frontend es braucht. Zwei Hinweise aus Frontend-Sicht:
>
> 1. **Sortierfelder:** Mit dem PR antwortet `sort.field: "worktime"` / `"totaltime"` mit 422. Das Frontend schickt
>    heute genau diese Schreibweise und stellt direkt nach dem Merge auf `workTime` / `totalTime` um (FE-Issue
>    verlinkt). Falls ihr das Fenster dazwischen vermeiden wollt, könnten `worktime` / `totaltime` noch eine Weile als
>    Alias bleiben; sonst passt es so, wir mergen zeitnah nach.
> 2. **`GET /users?ids=` und Privatsphäre:** Aktuell kann jeder angemeldete Nutzer beliebige IDs zu Name und
>    Profilbild auflösen und damit alle Nutzer durchzählen. Für die Alpha ist das kein Problem. Vorschlag für später:
>    nur Nutzer zurückgeben, mit denen man ein Rezept (oder später eine Gruppe) teilt, plus sich selbst. Unbekannte bzw.
>    nicht sichtbare IDs fehlen ja schon jetzt einfach in der Antwort, das Frontend käme damit ohne Änderung klar.
>
> Kleinigkeit: Laut Doku sind die Filter-Arrays strikt UND. Damit ist die Teilfrage aus #17 beantwortet, das Frontend
> filtert Kategorien (ODER) weiter selbst.

---

## Entscheidungen (Kolja)

### B8 — Tags anlegen

Der Tag-Katalog ist read-only (kein `POST /tags`); ein unbekannter Tag im Rezept → 422.
Der Editor kann nur vorhandene Tags wählen.
**Optionen:** (a) kuratiert lassen (Admin pflegt), (b) User dürfen Tags anlegen
(`POST /tags { id }`, global), (c) private Tags pro User.
**Empfehlung:** (a) bis Tags editierbar werden müssen; sonst zuerst B9 lösen.

### B12 — Gruppen ↔ Rezepte

Gruppen sind nur Vorauswahl beim Teilen; später hinzugefügte Mitglieder sehen
alte Rezepte nicht. Phase 5 leitet „Rezepte der Gruppe" als „mit **allen**
Mitgliedern geteilt" ab.
**Optionen:** (a) so lassen (dokumentierter Trade-off), (b) echte Gruppenfreigabe
(`recipe_groups`-Tabelle, Zugriff = direkt ODER über Gruppe).
**Empfehlung:** (a) für Phase 4/5; (b) erst, wenn Nutzer es vermissen — kostet
Backend-Umbau der Zugriffsabfrage.

**Gelöst:** Daniel hat (a) entschieden (F1 a, 2026-12-13, `dec_c05b7f73`). „Rezepte der Gruppe“ liefert das Backend
über `filters.group` (#479), die Gruppenseite zeigt sie (#481).
**Abgelöst (Daniel, 16.12., #598/#600):** doch (b), Rezepte werden mit Gruppen geteilt (`PUT /recipes/{id}/groups`).

---

## Später / nicht blockierend

- **B16 Trefferzahlen:** Die Suche ist paginiert, deshalb kann das FE Zahlen pro
  Tag/Zutat/Kategorie und „N Rezepte anzeigen“ nicht korrekt zählen. Runde 1 der
  Filterleiste zeigt keine Zahlen. Vorschlag: opt-in `facets` im Request,
  `total` + `facets` in der Antwort; `total` allein wäre der erste Schritt. Im Issue
  außerdem gefragt: Ist `categories` im Filter UND (Doku) oder ODER (FE heute)?
  **Teilantwort (Doku in PR #22):** alle Filter-Arrays sind serverseitig strikt UND. Der Kategorie-Filter des FE
  (ODER) bleibt deshalb clientseitig. Zahlen/Facetten weiter offen.
  **`total` gelöst (2026-12-14, Fork #475):** Such-/Listenantwort tragen `total` (alle Treffer, gleiche Filter). Das FE
  nutzt es für die Profil-Rezeptzahl (B19, #476). Facetten pro Tag/Zutat/Kategorie bleiben offen.
  → [#17](https://github.com/klassenserver7b/Foodly-backend/issues/17)
- **B15 Sortierung nach Timestamps:** `POST /recipes/search` sortiert nur nach
  name/workTime/totalTime/rating/accessSince, alles andere → 422. Phase-5-Kachel
  „Your recent creations" sortiert bis dahin clientseitig hinter einem Helper
  (`recentCreations`). Vorschlag: `created_at` / `updated_at` als Sortfelder, plus
  `id` als Tie-Breaker. → [#16](https://github.com/klassenserver7b/Foodly-backend/issues/16)
  **Stand 2026-11-28 (#250):** Das FE sortiert „Zuletzt bearbeitet“ per `updatedAt`; im REST-Modus schickt
  `searchRecipes` die Suche ohne Sortierung und sortiert Seite 1 clientseitig (`src/api/index.ts`). Mit #16
  Server-Sortierung einschalten.
  **Stand 2026-11-16:** Der Backend-Maintainer will #16 und #17 erst mit Axum 0.9 (HTTP `QUERY`) umsetzen
  (Kommentar vom 09.11.; Axum aktuell 0.8.9). #16 braucht `QUERY` nicht (nur zwei Sortierfelder). Damit hängt
  FE #250. Offen: Backend bitten, #16 vorzuziehen, oder #250 vorerst clientseitig sortieren.
  **Gelöst (2026-12-14):** Fork #475 sortiert nach `createdAt`/`updatedAt` (auch snake_case), Tie-Breaker `id ASC`.
  FE #476 schickt „Zuletzt bearbeitet“ an den Server, die Seite-1-Sortierung im Client ist weg (#369).
- **B9 `tagId = name`:** Umbenennen bricht Referenzen. Erst relevant, wenn Tags
  editierbar werden (dann stabile `id` + `label`). Backend dokumentiert das schon.
- **B10 Schritt-Timer:** Doku `03_Data_Models` beschreibt `Step { id, text }`, API
  und Code liefern `steps: string[]`. Vorschlag: bei Bedarf als
  `steps: { text, durationSeconds: number | null }[]` umstellen (FE-Adapter fängt
  den Wechsel ab). Bis dahin Doku angleichen.
- **B11 `UserCategory.icon`:** optionales `icon: TagId | null`. Nice-to-have.
- **B13 Verwaiste/geteilte Bilder:** hochgeladen, nie gespeichert → bleiben liegen.
  Vorschlag: periodischer GC für Bilder ohne Referenz älter als 24 h. Der geteilte
  Teil ist mit PR #20 gelöst (Löschen behält referenzierte Bilder). Hinweis Uploads:
  Rate-Limit 1/Min. nach Burst 10 pro IP.
- **B14 Doku-Drift:** `POST /recipes` antwortet 200 statt dokumentiert 201;
  `GET /categories` ist paginiert, Doku zeigt flaches `{ data }`; `/tags`
  liefert `{ data }`, Doku-Konvention sagt „flat array". Nur Doku angleichen.

- **B17 Rezept-Import:** Entwurf (nichts gespeichert) im `CreateRecipe`-Format aus einer Rezept-URL
  (`schema.org/Recipe` JSON-LD, geprüft 2026-11-18 bei Chefkoch und EatSmarter) und aus Fotos (OCR mit PaddleOCR
  als eigener Dienst, keine KI-API, keine laufenden Kosten; Daniel, 2026-11-18). Gemeinsamer Zutaten-Zerleger, beim
  Foto zusätzlich `lines` für eine Prüf-Ansicht im FE. → [#28](https://github.com/klassenserver7b/Foodly-backend/issues/28)

- **B18 Standard-Kategorie „Favoriten“** (Daniel, 2026-11-18): Das Backend legt sie bei der Registrierung an
  (`order 0`, `#e11d48`, leer), als normale Kategorie (umbenennen/löschen erlaubt, kommt nicht zurück). Migration für
  bestehende Nutzer ohne Kategorien. FE braucht keinen Code, nur Prüfung nach dem Merge (FE #289).
  **Gelöst (2026-12-14, Fork #475):** `register` legt sie an, Migration `008_default_favorites.sql` einmalig für
  Bestandsnutzer ohne Kategorien (gelöschte kommen nicht zurück). `/categories` zeigt sie ohne Sonderfall (#476).
  → [#29](https://github.com/klassenserver7b/Foodly-backend/issues/29)

- **B19 Rezeptzahl fürs Profil** (Daniel, 2026-11-23): Das Mockup zeigt im Profil-Kopf „42 Rezepte“. Das FE
  kann die Zahl nicht ohne Zusatz-Request bestimmen: `User` hat keinen Zähler, die Suche ist paginiert und liefert
  keine Gesamtzahl. Vorschlag: `recipeCount` in `GET /users/me` oder `total` in der Suchantwort (B16). Offen:
  eigene oder alle sichtbaren Rezepte. Bis dahin zeigt das Profil keine Zahl (FE #304).
  **Gelöst (2026-12-14):** F4 = eigene Rezepte. Das Profil zeigt „N Rezepte“ aus `total` einer Suche
  `accessRights: ["owner"]`, `limit=1` (FE #476, Backend Fork #475); bei Ladefehler keine Zeile.
- **B20 Native Origins** (Phase 7, 2026-11-23): Die native App (Capacitor) läuft unter `capacitor://localhost` (iOS)
  und `https://localhost` (Android). Für einen REST-Build muss das Deployment beide in `CORS_ALLOWED_ORIGINS`
  aufnehmen und das Backend über HTTPS erreichbar sein. Reine Konfiguration, kein Code; kein Backend-Issue (Hinweis
  kommt beim Deployment). Details: `docs/native.md` (mit N1).

- **B21–B24 (Lead, 2026-11-30):** Seit 23.11. sind im FE Platzhalter gemergt, die ein Backend brauchen, für die es
  aber noch kein Backend-Issue gibt (der Lead kann in dieser Session keine anlegen, `gh` ist nicht verbunden):
  - **B21 Notiz** (#348/#360): `GET|PUT /api/v1/recipes/{id}/notes/me` → `{ text, updatedAt }`, privat pro Nutzer+Rezept,
    leerer Text löscht. Braucht nur Lesezugriff aufs Rezept.
  - **B22 Kommentare** (#349/#371): `GET|POST /api/v1/recipes/{id}/comments`, `DELETE /api/v1/comments/{id}` (nur
    Autor oder Rezept-Owner) → `{ id, user, text, createdAt }`, sichtbar für alle mit Zugriff aufs Rezept.
  - **B23 Nährwerte** (#351/#389): optionale Werte je Zutat im Katalog (kcal, Fett, KH, Protein je 100 g, Dichte g/ml,
    Stückgewicht). Aggregation pro Rezept macht das FE.
  - **B24 Einheiten** (#350/#379): `GET /api/v1/users/me/units` → verschiedene `unit`-Werte aus den eigenen Rezepten.
  Keiner blockiert die App (alle laufen lokal). Für B21/B22 erst die Produktfrage: echte Endpunkte jetzt anfragen
  oder nach der Alpha?

## Gelöst / Frontend muss nachziehen

- **G1 Timestamps:** `createdAt`/`updatedAt` liefert das Backend an Preview und
  Detail (`updatedAt` nur bei Inhaltsänderungen). **FE:** `protocol.ts` ergänzen,
  Phase-5-Kachel „Eigene zuletzt erstellt" auf `createdAt` umstellen (M2-Teil 1,
  nicht blockiert). **Stand 2026-11-12:** Typen kommen mit D3 (zusammen mit `myAccessSince`).
- **G2 `UserRating` DB-only:** Backend sagt explizit „never exposed". FE hat den Typ
  bereits auskommentiert — erledigt.
- **G3 Tag-Icons (entfallen seit #969/#973, die Route gibt es nicht mehr):** `GET /tags/{id}/icon` existiert. **FE (gelöst, #38):** Die Route
  liegt hinter der Bearer-Prüfung (`auth_middleware`) und antwortet ohne
  `Authorization` mit 401; `<img>` sendet keinen Header. Darum lädt `src/api/assets.ts`
  das Icon über `rest.getBlob` und zeigt eine gecachte Object-URL. Ohne Icon oder bei
  einem Ladefehler steht der Tag-Name.
- **G4 Kategorien:** `GET /categories` existiert (paginiert); FE nutzt es seit
  `feat/rest-backend-wiring`. Kategorie-Filter kann jetzt serverseitig laufen.
- **G5 Sortfelder:** Vor PR #22 akzeptierte das Backend `worktime|work_time` und `totaltime|total_time`.
  **Seit PR #22 (gemergt 2026-11-13)** gilt camelCase: nur noch `workTime|work_time`, `totalTime|total_time`
  (+ `accessSince`), alles andere 422. Das FE sendet mit U1 (#192) `workTime`/`totalTime`.

---

## Backend-Issues

Angelegt 2026-10-27 in `klassenserver7b/Foodly-backend`:

- B1 → [#9](https://github.com/klassenserver7b/Foodly-backend/issues/9)
- B2 → [#10](https://github.com/klassenserver7b/Foodly-backend/issues/10)
- B3 → [#11](https://github.com/klassenserver7b/Foodly-backend/issues/11)
- B4 → [#12](https://github.com/klassenserver7b/Foodly-backend/issues/12)
- B5 → [#13](https://github.com/klassenserver7b/Foodly-backend/issues/13)
- B6 → [#14](https://github.com/klassenserver7b/Foodly-backend/issues/14)
- B7 → [#15](https://github.com/klassenserver7b/Foodly-backend/issues/15)

Angelegt 2026-10-28:

- B15 → [#16](https://github.com/klassenserver7b/Foodly-backend/issues/16)

Angelegt 2026-10-29:

- B16 → [#17](https://github.com/klassenserver7b/Foodly-backend/issues/17)

Angelegt 2026-11-18:

- B17 → [#28](https://github.com/klassenserver7b/Foodly-backend/issues/28)
- B18 → [#29](https://github.com/klassenserver7b/Foodly-backend/issues/29)

Angelegt 2026-12-16 (Fork, als FE-Issue mit Label `backend`):

- Planer → #658 (erledigt, seit v0.4.0 auf Prod; FE gegen das echte Backend mit #673), Einkaufslisten → #659 (Phase 11). Spec: `superpowers/specs/2026-12-16-planer-einkauf-design.md`.
- Zutaten-Analyse (Admin, #529) → #703 (Lese-Endpunkte `GET /admin/ingredient-texts`, `GET /admin/ingredient-usage`, nur Aggregate) und #704 (Werkzeug `apply_catalog_changes.py`, Katalog bleibt in `ingredients.json`). Spec: `superpowers/specs/2026-12-16-zutaten-analyse-admin-design.md`.

Angelegt 2026-12-18 (Fork, als FE-Issue mit Label `backend`):

- Tag-Daten-Fix → #762 (Text-Tokens auf kanonische IDs umschreiben, Normalisieren beim Speichern).
- Tags mit eigenem Symbol (#695) → #763 (Varianten `name`/`icon`, ID `Name~ref`; entsperrt #772, #773) und #764 (Migration der Legacy-SVG-Tags, `tag_aliases`, Token-Umschreibung; nach #763 und #762). Löst B9 (`tagId = name`) teilweise: Umbenennungen laufen über Aliase. Spec: `superpowers/specs/2026-12-18-tag-symbole-design.md`.

Angelegt 2026-12-23 (Fork, als FE-Issue mit Label `backend`):

- Planer-Slots (#778) → #841 (`meal_slots`, `slotId` neben `meal`, alte Apps laufen weiter), #842 (Slots verwalten), #843 (`copy` mit Zielplan). Spec: `superpowers/specs/2026-12-23-planer-slots-design.md`.

Angelegt 2026-12-24 (Fork, als FE-Issue mit Label `backend`):

- Teilen (#866) → #868 (Einladungslinks für Rezepte), #869 (Kopie aus einem öffentlichen Link), #870 (Rolle über Kategorien in `recipe_access`), #871 (Kategorien teilen, verlassen, übergeben), #884 (Rezepte einzeln hinzufügen und entfernen, auch als Bearbeiter), #872 (Links für Kategorien). Spec: `superpowers/specs/2026-12-24-teilen-kategorien-links-design.md`.
- Dabei gefunden: `filters.categories` in `POST /recipes/search` prüft nicht, wem die Kategorie gehört. Behoben wird das mit #870.
