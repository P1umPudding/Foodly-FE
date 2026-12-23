# Planer: eigene Slots pro Plan (#778)

Stand 23.12.2026. Baut auf `2026-12-16-planer-einkauf-design.md` auf. Daniels Entscheidungen 1–7 vom 18.12. stehen in
#778 und gelten. **Kein Baustart ohne ausdrückliches Go eines Owners.** Die Fragen Q1–Q6 unten sind noch offen; bis zur
Antwort stehen in Spec und Issues die Empfehlungen, betroffene Issues tragen `needs-decision`.

## Begriffe

- **Slot:** eine Zeile des Tages in einem Plan (Frühstück, Snack …). Jeder Plan hat eigene Slots.
- **Überlegung:** ein Eintrag an einem Tag ohne Slot (`slotId: null`).

## Offene Fragen

| | Frage | Empfehlung |
|---|---|---|
| Q1 | Vorschlag des Dispatchers: Palette, Standard-Icons, Tippen am Handy | Farben aus `SUGGESTED_COLORS` (12, wie Kategorien). Frühstück `lucide:coffee` `#f59e0b`, Mittag `lucide:sun` `#10b981`, Abend `lucide:moon` `#7c3aed`. Tippen und Tastatur neben Ziehen |
| Q2 | Uhrzeit bestimmt die Sortierung (E7), aber die Reihenfolge ist auch frei änderbar (E2). Was gewinnt? | Beim Setzen einer Uhrzeit rückt der Slot einmal an die passende Stelle. Danach gilt die von Hand gesetzte Reihenfolge |
| Q3 | Ansicht „Alle“: mehrere Pläne mit verschiedenen Slots | Slots mit gleichem Namen teilen sich eine Zeile, Aussehen vom persönlichen Plan, weitere Slots folgen darunter |
| Q4 | Monat am Desktop: Heute stehen dort zwei Einträge mit Namen. Icons statt Namen? | Namen bleiben: eine Zeile pro belegtem Slot, Icon und Eintragsname, höchstens 3 Zeilen, dann „+n“. Nur Icons am Handy |
| Q5 | Woche kopieren: Heute bleibt die Kopie im selben Plan, dort sind die Slots immer gleich. Abweichen können sie nur beim Kopieren in einen anderen Plan. Soll das neu dazukommen? | Ja, Feld „Zielplan“, Standard derselbe Plan |
| Q6 | Zählen Überlegungen bei „Aus dem Plan“ (Einkauf), Tages-Nährwerten und „Heute geplant“? | Einkauf: nur mit Häkchen „Auch Überlegungen“, Standard aus. Nährwerte: nein. „Heute geplant“: ja, am Ende, mit Label „Überlegung“ |

## Datenmodell (Backend)

`meal_slots`: `id`, `user_id` oder `group_id` (genau eins, `ON DELETE CASCADE`), `name` (getrimmt, 1–30 Zeichen, je Plan ohne
Groß-/Kleinschreibung eindeutig), `icon` (Regel `is_creatable_icon_ref`), `color` (`#rrggbb`), `position`, `time`
(`HH:MM`, lokal, optional), `default_servings` (`NUMERIC(6,2)`, optional), `standard_meal`
(`breakfast`/`lunch`/`dinner` oder null, je Plan höchstens einmal, intern).

- Jeder Plan hat 1 bis 12 Slots. Neue Nutzer und Gruppen bekommen sofort die drei Standard-Slots.
- `meal_plan_entries.slot_id` ist nullable. Ein zusammengesetzter Check im Code stellt sicher, dass Slot und Eintrag zum
  selben Plan gehören. `meal` bleibt `NOT NULL` und ist nur noch die Sicht für alte Apps.
- Sortierung der Einträge: Datum, Slot-Position (ohne Slot zuletzt), `position`, `id`.

## Migration und alte Apps

Die Migration ist additiv. Alte APKs und Offline-Stände senden weiter `meal` und lesen `meal`.

1. Alle Pläne bekommen die drei Standard-Slots, `slot_id` wird aus `meal` gefüllt.
2. **Lesen:** Jeder Eintrag enthält `slotId` (oder null) und immer ein `meal` aus den drei alten Werten.
3. **Welches `meal`?** `standard_meal` des Slots. Bei eigenen Slots das des nächsten Standard-Slots davor in der
   Reihenfolge, sonst `breakfast`. Gibt es keinen Standard-Slot, `dinner`. Ohne Slot bleibt der alte Wert, neu `dinner`.
   Berechnet wird beim Schreiben des Eintrags. So sieht eine alte App jeden Eintrag, nur gröber einsortiert.
4. **Schreiben mit `meal`:** Der Eintrag landet im Slot mit diesem `standard_meal`, auch wenn der umbenannt wurde. Ist
   dieser Slot gelöscht, wird es eine Überlegung mit diesem `meal`. Nichts geht verloren, kein Fehler.
5. `PATCH` ohne `meal` und ohne `slotId` (z. B. nur Datum) lässt den Slot, wie er ist.
6. `meal` und `slotId` zusammen: `422`.

`meal` fällt erst weg, wenn keine alte App mehr unterwegs ist (eigenes Issue, nicht hier).

## API

```
MealSlot = { id, groupId|null, name, icon, color, position, time|null, defaultServings|null, entryCount }
GET    /meal-plan/slots                  alle Slots aller Pläne des Nutzers, nach Plan und position
POST   /meal-plan/slots                  { groupId?, name, icon, color, time?, defaultServings? }
PATCH  /meal-plan/slots/:id              dieselben Felder ohne groupId; null leert time/defaultServings
PUT    /meal-plan/slots/order            { groupId?, ids } — genau alle Slots des Plans, sonst 409 SLOTS_CHANGED
DELETE /meal-plan/slots/:id?moveTo=<id>  Einträge ans Ende des Ziel-Slots
DELETE /meal-plan/slots/:id?entries=delete
```

- `DELETE` ohne Parameter bei vorhandenen Einträgen: `409 SLOT_NOT_EMPTY`. Letzter Slot: `409 LAST_SLOT`. 13. Slot:
  `409 TOO_MANY_SLOTS`. Doppelter Name: `409 SLOT_NAME_TAKEN`. Fremder Plan: `404`.
- `entryCount` zählt alle Einträge des Slots, auch vergangene.
- `POST/PATCH /meal-plan/entries` nehmen `slotId` (auch `null`) statt `meal`. Ein Slot eines anderen Plans: `422 SLOT_NOT_IN_PLAN`.
- `POST /meal-plan/copy` bekommt optional `target: { groupId: number | null }` und
  `assignments: [{ entryId, date, slotId }]`. Ohne `target` bleibt alles wie heute. Im anderen Plan gilt je Eintrag: Zuordnung aus
  `assignments`, sonst Slot mit gleichem Namen (ohne Groß-/Kleinschreibung), sonst Überlegung.

## Oberfläche

- **Woche:** Zeilen sind die Slots des gewählten Plans, davor Icon in Slotfarbe (`text-cat-dot` über `categoryColorVars`).
  Emoji behalten ihre eigenen Farben. Der Kategoriepunkt vor dem Rezeptnamen bleibt.
- **Überlegungen:** eigener Bereich „Überlegungen“ am Ende des Tages, nur wenn belegt. Verschieben über „Eintrag bearbeiten“.
  Im Dialog steht „Ohne Slot“ als letzte Wahl.
- **Slots verwalten:** Eintrag „Slots verwalten …“ im Planer, Dialog (Desktop) bzw. Bottom-Sheet (Handy). Umsortieren am
  Griff wie bei den Kategorien (`useGripReorder`), dazu per Tastatur.
- **Monat am Handy:** je belegtem Slot ein Icon, höchstens 3, dann „+n“. Überlegungen zählen als neutrales Icon am Ende.
- **Woche kopieren in einen anderen Plan:** Sind die Slotnamen beider Pläne gleich, wird direkt kopiert, sonst öffnet
  sich die Zuordnung: Quellwoche links, Zielwoche rechts, am Handy untereinander. Gleiche Namen sind vorbelegt.

## Reihenfolge und Gates

Issues: BE1 #841, BE2 #842, BE3 #843, F1 #844, F2 #845, F3 #846, F4 #847, F5 #848, F6 #849, F7 #850, F8 #851, F9 #852, F10 #853.

BE1 → BE2 → BE3. FE: F1 → F2 → F3 → F4, dann F5 → F6 und F7; F8 nach F4; F9 nach F4 → F10.

- F1 ist im REST-Modus auf ein Backend mit BE1 angewiesen: **F1 erst mergen, wenn BE1 live ist.** F5 bis F7 erst, wenn
  BE2 live ist, F9 und F10 erst, wenn BE3 live ist.
- F3 (Einkauf, Nährwerte, Start) kommt **vor** F4. Erst F4 lässt Überlegungen entstehen.
- Keine Änderung an der nativen Hülle: Das kommt als Live-Update.

## Nicht hier

Vorlagen pro Wochentag, Nährwerte pro Slot, Erinnerungen, Offline-Planer, Ziehen von Einträgen in der Wochenansicht.
