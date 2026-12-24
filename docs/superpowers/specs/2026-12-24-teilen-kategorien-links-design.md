# Kategorien teilen und Einladungslinks (#866)

Stand 24.12.2026. **Kein Baustart ohne ausdrückliches Go eines Owners.** Daniels Entscheidungen vom 24.12. stehen im
Epic #866 und gelten. Baut auf dem Teilen-Modell vom 16.12. auf (#598 bis #600, #515, #516).

## Entscheidungen P2–P7 (Daniel, 24.12.2026)

Daniel hat „Alle Empfehlungen“ gewählt. Mit P6 gelten auch die übrigen Annahmen im Epic.

| | Frage | Entscheidung | Betrifft |
|---|---|---|---|
| P2 | Wer ein Rezept nur über eine geteilte Kategorie sieht: Darf er es in eine andere geteilte Kategorie weitergeben? | Nein. Weitergeben kann man, was einem gehört oder was direkt oder per Gruppe mit einem geteilt ist | B3, B6, F11 |
| P3 | Wer einen Einladungslink bekommt, aber kein Konto hat: Reicht der Link zum Registrieren? Heute braucht jeder einen Einladungscode | Nein, der Code bleibt nötig. Die Seite sagt das und führt zu „Konto anlegen“ | F1 |
| P4 | Legt jemand ein fremdes Rezept in eine geteilte Kategorie, sehen es deren Beteiligte. Was sieht der Besitzer des Rezepts? | Im Teilen-Dialog „Kategorie von Anna, hinzugefügt von Ben, 3 Personen“, ohne Kategorienamen. Beenden kann er das, indem er Ben den Zugriff nimmt | B4, F8 |
| P5 | Dürfen Bearbeiter und Betrachter über die Kategorie ein Rezept weiterteilen wie heute bei Gruppen (Bearbeiter alles, Betrachter nur weitere Betrachter)? Direkt Hinzugefügte behalten den Zugriff, auch wenn die Kategorie-Freigabe endet | Ja, eine Regel für alle Wege | B3 |
| P6 | Gelten die übrigen Annahmen im Epic wie dort beschrieben? | Ja | alle |
| P7 | Verlässt ein Bearbeiter die Kategorie oder wird er entfernt: Verschwinden die Rezepte, die er hinzugefügt hat? | Ja. Wird er nur Betrachter, bleiben sie | B3, F6, F7 |

P1 (Besitz übergeben) hat sich vorher erledigt: Seit die Rechte an der Person hängen, die ein Rezept hinzugefügt hat, geht bei einer
Übergabe nichts verloren. Die Übergabe ist wie im Epic angenommen enthalten (B4, F7).

## Nachtrag von Daniel (24.12.2026)

„Bearbeiter sollen auch Rezepte in die Kategorie hinzufügen können, nur nicht löschen, außer die die man selbst hinzugefügt
hat.“ Der Besitzer entfernt alle. Name, Farbe, Löschen, Freigabe und Links bleiben beim Besitzer.

## Von mir festgelegt (bitte widersprechen, wenn falsch)

- Einladungslinks zu Rezepten erstellen, sehen und widerrufen Besitzer und Bearbeiter, wie bei öffentlichen Links.
  Betrachter laden weiter nur Personen und Gruppen zum Ansehen ein. Links gehören zum Rezept, nicht zum Ersteller.
- Die Vorschau eines Einladungslinks ist ohne Anmeldung sichtbar: Name des Einladenden, Titel, Bild, Rolle. Sonst nichts.
- Jede Person kann einen Link nur einmal einlösen. Wer entfernt wurde oder gegangen ist, braucht einen neuen Link.
- Höchstens 20 aktive Einladungslinks je Rezept oder Kategorie. Begrenzung 1 bis 100 Personen oder keine.
- Eine übernommene Kopie heißt wie das Original (kein „(Copy)“) und gehört dem, der sie übernimmt.
- Rezepte aus einer mit einer Gruppe geteilten Kategorie erscheinen auch auf der Gruppenseite.
- Ein Rezept steht nur einmal in einer Kategorie. Es zählt, wer es zuerst hinzugefügt hat. Ist diese Person nicht mehr
  dabei, übernimmt es, wer es erneut hinzufügt.

## Rechte

`recipe_access` ist die einzige Stelle, die Rollen ableitet. Sie bekommt einen dritten Weg:

1. `recipe_base_access`: genau die heutige View (Besitzer, direkt, Gruppe).
2. `recipe_access` = `recipe_base_access` plus Kategorien, stärkste Rolle gewinnt.

Rolle über eine Kategorie = die **schwächere** aus Rolle in der Kategorie und Basis-Rolle der Person, die das Rezept
hinzugefügt hat (`added_by`). Besitzer zählt als Bearbeiter, über eine Kategorie wird niemand Besitzer des Rezepts. Hat sie
keine Basis-Rolle, gibt es keinen Zugriff. Weil nur die Basis-Rolle zählt, gibt es keine Ketten und keine Kreise (P2).

Auch der Besitzer der Kategorie bekommt so Zugriff auf Rezepte, die Bearbeiter hinzufügen.

Eine Zeile zählt nur, solange `added_by` Besitzer oder Beteiligter der Kategorie ist, direkt oder über eine Gruppe (P7). Das
leitet die View ab. Gruppenaustritt, Entfernen und Rollenwechsel brauchen deshalb keinen eigenen Aufräum-Code.

`since` über eine Kategorie = das späteste aus Freigabe, Aufnahme des Rezepts und Gruppenbeitritt.

### Was eine Rolle über die Kategorie auslöst

| Stelle | Wirkung | Zu tun |
|---|---|---|
| Lesen, Bearbeiten, Bewerten, Notizen, Kommentare, Kopieren | folgt `effective_role` | nichts |
| Suche, Liste, `accessRights`, `accessSince` | folgt der View | nichts |
| Filter `shareStates` und `group` | lesen die Freigabe-Tabellen direkt, ein Rezept in einer geteilten Kategorie gälte als „Privat“ | B3 |
| Filter `categories` | prüft heute nicht, ob die Kategorie dem Aufrufer gehört. Mit einer fremden ID lässt sich abfragen, welche eigenen sichtbaren Rezepte darin liegen | B3 |
| Offline-Sync | `sync-state` liest die View: Rolle und Entzug kommen an, der Abgleich steht in #625. Neue Rezepte füllen freie Plätze nach den eigenen, das Limit bleibt | Test in B3 |
| `syncVersion` | neues Feld `categoryShare` im Rezept braucht Trigger | B3 |
| Planer, persönlich | Rezept ist planbar. Nach Entzug bleibt der Eintrag als „Kein Zugriff“ | Test in B3 |
| Planer, Gruppe | Mit der Gruppe geteilte Kategorie macht ihre Rezepte für den Gruppenplan planbar | Test in B3 |
| Einkaufsliste | Quelle erlaubt. Nach Entzug bleibt der Artikel, der Rezeptname fehlt | Test in B3 |
| Rezept verlassen | Antwort nennt heute immer die Gruppe | B4, F8 |
| Rezept-Besitz übergeben | geht weiter nur an direkte Bearbeiter | nichts |
| **Frontend: `myRole`, `canViewRecipe`** | leiten die Rolle aus `editors`/`viewers` ab und **blenden Rezepte aus**, die man nur über Gruppe oder Kategorie sieht | F5 (Teile evtl. schon in #600) |

## Datenmodell (Backend)

- `user_category_members` (`category_id`, `user_id`, `role` editor/viewer, `added_at`), PK aus beiden IDs.
- `user_category_groups` (`category_id`, `group_id`, `role`, `added_at`), PK aus beiden IDs.
- `user_category_positions` (`user_id`, `category_id`, `sort_order`): eigene Position fremder Kategorien.
- `user_category_recipes` bekommt `added_by` (bestehende Zeilen: der Besitzer) und `added_at`. `PUT /categories/:id/recipes`
  schreibt nur noch Unterschiede, sonst gingen beide bei jeder Änderung verloren.
- `share_invites` (`id`, `recipe_id` oder `category_id`, genau eins, `role`, `token` wie bei öffentlichen Links, `created_by`,
  `created_at`, `expires_at`, `revoked_at`, `max_uses`) und `share_invite_uses` (`invite_id`, `user_id`, `accepted_at`).
- `category_public_links` wie `recipe_public_links`.

Alles mit `ON DELETE CASCADE` an Kategorie, Rezept, Gruppe und Nutzer (`created_by`: `SET NULL`).

## API

```
Invite = { id, token, role, createdAt, createdBy, expiresAt|null, maxUses|null, uses }
GET/POST /recipes/:id/invites            { role, expiresAt?, maxUses? }
DELETE   /recipes/:id/invites/:inviteId
GET      /public/invites/:token          { kind, title, image|null, recipeCount|null, role, inviter: { displayName }, expiresAt }
POST     /invites/:token/accept          { kind, id, role, changed }

POST     /recipes/from-public-link       { recipeToken } oder { categoryToken, recipeId }

UserCategory += { myRole, shared, myRecipes, privateRecipes, hasPublicLink }
PUT/DELETE /categories/:id/recipes/:recipeId   Besitzer und Bearbeiter; Bearbeiter entfernen nur eigene
PUT      /categories/:id/owner           { userId }, nur an direkte Bearbeiter
GET      /categories?include=shared      eigene und geteilte; ohne Parameter wie heute nur eigene
GET      /categories/:id/members         { owner, members: [{ userId, role, addedAt }], groups: [{ groupId, name, role, addedAt }] }
PUT/DELETE /categories/:id/members/:userId   { role }
PUT/DELETE /categories/:id/groups/:groupId   { role }
DELETE   /categories/:id/members/me      verlassen
GET      /recipes/:id/access             { categories: [{ ownerId, addedBy, role, personCount }] }, nur Besitzer und Bearbeiter
Recipe, RecipePreview += { categoryShare: 'editor' | 'viewer' | null }

GET/POST /categories/:id/invites, DELETE …/:inviteId
GET/POST /categories/:id/public-links, DELETE …/:linkId
GET      /public/categories/:token
GET      /public/categories/:token/recipes/:recipeId
```

Fehler: unbekannter Link `404`, abgelaufen oder widerrufen `410 LINK_GONE`, voll `410 INVITE_USED_UP`, schon eingelöst und
nicht mehr dabei `409 INVITE_ALREADY_USED`. Fremde Kategorie `404`, Beteiligte ohne Recht `403`.

- Personen und Gruppen einer Kategorie werden **einzeln** gesetzt, nicht als ganze Liste. Nimmt jemand eine
  Einladung an, während der Dialog offen ist, wirft „Speichern“ ihn sonst wieder hinaus.
- `myRecipes`: vom Aufrufer hinzugefügt, also auch als Bearbeiter entfernbar.
- `privateRecipes`: vom Besitzer hinzugefügt, aber nicht weitergebbar. Nur er bekommt sie, für andere fehlen sie. Bearbeiter
  können solche Rezepte nicht hinzufügen (`422 RECIPE_NOT_SHAREABLE`).
- `hasPublicLink`: Es gibt einen aktiven öffentlichen Link. Für den Hinweis beim Hinzufügen, den Link selbst sieht nur der
  Besitzer.

## Alte Apps

- `GET /categories` ohne Parameter liefert weiter nur eigene Kategorien. Alte Apps böten fremde sonst zum Bearbeiten an.
- `PUT /categories/:id/recipes` (ganze Liste) bleibt für den Besitzer. Es entfernt **nie** Rezepte, die andere hinzugefügt
  haben: Eine alte App mit veralteter Liste würde sie sonst löschen. Die neue App ändert einzeln, auch offline.
- Alle neuen Felder kommen dazu, keins fällt weg. `PUT /categories/order` mit nur eigenen IDs bleibt gültig.
- Eine alte App zeigt Rezepte, die man nur über eine Kategorie sieht, in der Liste nicht. Das ist heute bei Gruppen
  genauso und erledigt sich mit dem Live-Update.
- Keine Änderung an der nativen Hülle. Links öffnen wie heute im Browser, nicht in der App.

## Oberfläche

- Routen ohne Anmeldung: `/invite/:token` (Vorschau und Annehmen), `/r/:token` (#516), `/c/:token` (öffentliche Kategorie). Alle mit
  `noindex`, die Header kommen aus `src/securityHeaders.ts`.
- Teilen-Dialog: oben die Art wählen, „Personen und Gruppen“, „Einladungslink“, „Öffentlicher Link“. Personen gelten erst mit
  „Speichern“, Links sofort. Derselbe Aufbau für Rezepte und Kategorien.
- Geteilte Kategorien stehen zwischen den eigenen, mit „von Anna“ und ohne Bearbeiten der
  Kategorie selbst. Bearbeiter können Rezepte zuordnen. Die Reihenfolge ist persönlich.

## Reihenfolge und Gates

Issues: B1 #868, B2 #869, B3 #870, B4 #871, B5 #872, F1 #873, F2 #874, F3 #875, F4 #876, F5 #877, F6 #878, F7 #879,
F8 #880, F9 #881, F10 #882, dazu nach Daniels Nachtrag B6 #884 und F11 #885.

- **Vorher:** #600, dann #516 (beide offen, Backend dafür ist live).
- **Teil 1, Rezepte:** B1 #868 und B2 #869 unabhängig voneinander. Dann F1 #873 → F2 #874 → F3 #875. F4 #876 nach B2.
- **Teil 2, Kategorien teilen:** B3 #870 → B4 #871 und B6 #884. Dann F5 #877 → F6 #878 → F11 #885 (auch nach B6) → F7 #879
  (auch nach F2). F8 #880 nach F2 und F5.
- **Teil 3, Links für Kategorien:** B5 #872 (nach B1, B2, B4), dann F9 #881 (nach F4) → F10 #882 (auch nach F3 und F7).

Jeder Teil ist für sich nutzbar und kann einzeln released werden.

**Merge-Gates** (`main` kann jederzeit released werden, deshalb erst mergen, wenn das Backend **live** ist):

| Issue | erst mergen, wenn live ist |
|---|---|
| F1 #873, F2 #874 | B1 #868 |
| F4 #876 | B2 #869 |
| F5 #877 (damit auch F6 bis F8) | B4 #871 |
| F11 #885 (damit auch F7) | B6 #884 |
| F9 #881, F10 #882 | B5 #872 |

F1 kommt vor F2 und F9 vor F10, damit niemand Links erstellt, deren Seite es noch nicht gibt. F11 kommt vor F7, damit
Bearbeiter Rezepte hinzufügen können, sobald sich Kategorien teilen lassen.

## Nicht hier

Benachrichtigungen über neue Freigaben, Links direkt in der App öffnen (braucht eine
neue APK), Name und Farbe durch Bearbeiter ändern, Kategorie als Ganzes übernehmen.
