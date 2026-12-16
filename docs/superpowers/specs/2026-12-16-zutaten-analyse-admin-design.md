# Zutaten-Analyse im Admin-Bereich (#529) — Design

Stand 16.12.2026. Ziel-Issue: #529. Issues: Z1a #701, Z1b #702, BE1 #703, BE2 #704, Z2a #705, Z2b #706, Z3 #707, Z4a #708, Z4b #709, Z4c #710. Der Tag-Bereich ist ausgelagert nach #696 (nach dem Tag-Rework #695).

## Ziel

Kolja und Daniel sehen als Admins, welche Zutaten in echten Rezepten stehen. Daraus erweitern sie mit wenigen Klicks den Zutatenkatalog:

1. **Freitexte**: Zutatenzeilen ohne Katalog-Verknüpfung, gruppiert und nach Häufigkeit sortiert, mit Vorschlag „gehört zu X“ oder „neuer Eintrag“.
2. **Gemappte Zutaten**: Wie oft jeder Katalogeintrag in Rezepten verwendet wird.

Was die Admins entscheiden, landet in einer **Änderungsliste**. Daraus macht ein Agent einen Backend-PR (JSON + Migration). Wirksam wird die Liste nach Merge und Deploy.

## Entscheidungen

| Thema | Entscheidung | Quelle |
|---|---|---|
| Ort | Eigener Tab **„Zutaten“** im Admin-Bereich `/admin` von Foodly (#603), lazy geladen, nur für Admins | Kolja, `dec_ba70a969` |
| Schreibweg | Die App schreibt **nicht** in die DB. Sie erzeugt eine Änderungsliste (JSON), ein Agent setzt sie als Backend-PR um. Quelle des Katalogs bleibt `resources/data/ingredients.json` | Kolja, `dec_e0dbf08e` |
| Admin-Schutz | Admin-API aus #602 (`ADMIN_EMAILS`, 403 `ADMIN_ONLY`), im FE `isAdmin` aus #603 | #602/#603 |
| Datensparsamkeit | Nur Aggregate. Die Endpunkte liefern keine Nutzer, Rezepttitel, Rezept-IDs, Mengen oder Links, es gibt keine Drilldowns | Kolja, Kommentar in #529, 16.12. |
| Gruppierung | Im **FE**, als reines TS-Modul. Das Backend liefert nur Zählungen je exaktem Text | Lead (Architektur): testbar ohne DB; nutzt Plural- und Alias-Logik des FE; Datenmenge klein |
| Synonyme | Ein sicherer Treffer (Kern ist schon Name, Plural oder Synonym) erzeugt kein neues Synonym. Beim unsicheren Treffer gibt es die Checkbox „Als Synonym speichern“, Default aus, weil es oft ein Tippfehler ist. Bei „Zuordnen zu …“ ist sie Default an. Nur ein gespeichertes Synonym wird `displayName` | Lead: Synonyme lassen #607 künftige Eingaben automatisch verknüpfen, Tippfehler sollen kein Synonym werden |
| Backend-Abhängigkeit im FE | Die UI-Issues bauen gegen Mocks, der REST-Zweig folgt der Spec. Geprüft wird nach dem Deploy von BE1 (#703) (Muster wie ADR 0003, ohne Stub, weil nur Admins betroffen sind) | Lead |
| Diagramme | Einfache horizontale Balken mit Tailwind, keine Chart-Bibliothek | Lead: keine neue Abhängigkeit für Balken |

## User Flows

### A. Gemappte Zutaten ansehen
Profil → „Verwaltung“ → Tab „Zutaten“ → Unteransicht „Gemappt“. Die Tabelle zeigt jeden Katalogeintrag mit mindestens einer Rezeptzeile: Zutat, Kategorie, Zeilen, Rezepte und Synonyme (nur als Liste, ohne Zählung pro Synonym). Jede Spalte ist sortierbar, darüber gibt es einen Kategoriefilter (Multi-Select aus den 18 Kategorien) und ein Balkendiagramm der Top 20 nach aktueller Sortierung und aktuellem Filter (Zeilen oder Rezepte, je nach Sortierspalte; Standard: Rezepte).

### B. Freitexte zuordnen
Unteransicht „Freitexte“. Gezeigt werden Gruppen ähnlicher Freitexte, sortiert nach Rezepten absteigend. Pro Gruppe:
- Leittext (die häufigste Schreibweise), Zeilen, Rezepte und häufigste Einheit; aufgeklappt die einzelnen Schreibweisen mit ihren Zahlen.
- **Vorschlag:** „gehört zu *Zwiebel*“ (Treffer im Katalog über Name, Plural oder Alias, oder ähnlich) oder „neuer Eintrag“.
- **Aktionen:**
  - **Übernehmen** (Vorschlag annehmen)
  - **Zuordnen zu …** (Katalogsuche, gleiche Suche wie im Editor)
  - **Neuer Eintrag** (Dialog: Name, Plural, Kategorie, Synonyme; vorbelegt aus der Gruppe)
  - **Auftrennen** (eine Schreibweise in eine eigene Gruppe)
  - **Verschieben** (Schreibweise in eine andere Gruppe)
  - **Ignorieren** (kommt nicht in die Liste, z. B. „Salz und Pfeffer“)
- Über allen Gruppen zeigt die Leiste „Änderungsliste: 3 neue Einträge, 7 Synonyme, 41 Zeilen in 29 Rezepten“ die Buttons **Ansehen**, **Kopieren**, **Herunterladen** und **Verwerfen**.

Spalten und Balken wie in A, ohne Kategoriefilter, weil Freitexte keine Kategorie haben.

### C. Änderungsliste umsetzen
Ein Admin kopiert die Liste und gibt sie dem Dispatcher, z. B. „Katalog-Änderungsliste umsetzen“ mit dem JSON. Der Dispatcher legt ein `backend`-Issue an und startet einen Worker. Der Worker führt `resources/data/apply_catalog_changes.py` aus (kommt aus BE2 (#704)). Das Skript ergänzt `ingredients.json` und erzeugt die Einmal-Migration. Dann recherchiert der Worker die Nährwerte der neuen Einträge und öffnet den PR. Nach Merge und Deploy sind die Zeilen verknüpft und verschwinden aus „Freitexte“. Der Entwurf in der App wird danach mit „Verwerfen“ geleert.

## Screens und Zustände

- **Tab „Zutaten“** mit Unteransichten-Segment „Freitexte | Gemappt“. Die Unteransicht steht in der URL: `?tab=ingredients&view=texts|mapped`, dazu `sort` und `dir`, in der Ansicht „Gemappt“ zusätzlich `cat`.
- **Desktop:** Tabelle mit sortierbaren Spaltenköpfen. **Handy:** Liste mit einer Zeile je Eintrag (Name, darunter die Zahlen) und einem Sortier-Select oben. Gruppen klappen auf. Aktionen liegen im Zeilenmenü, am Handy als Sheet.
- **Balken:** horizontal mit Label und Zahl. Die Breite ist relativ zum Maximum und auf 5-%-Stufen gerundet, über eine **feste Liste literaler Klassen** (`w-[5%]` … `w-full`), weil Tailwind nur Klassen erzeugt, die wörtlich im Code stehen. Kein Inline-Style.
- **Laden:** Skeleton-Zeilen. **Fehler:** Hinweis mit „Erneut versuchen“ (`docs/architecture.md` §4). **Leer:** „Keine Freitext-Zutaten – alles ist verknüpft.“ bzw. „Noch keine verknüpften Zutaten.“ **403:** NotFound wie bei #603.
- **Änderungsliste „Ansehen“:** Dialog bzw. Sheet mit der Liste in Klartext (gruppiert nach „Neue Einträge“, „Neue Synonyme“, „Verknüpfungen“). Jeder Punkt lässt sich dort entfernen.

## Daten je Screen

| Screen | Quelle |
|---|---|
| Gemappt | `foodly.admin.ingredientUsage()` → `{ ingredientId, lines, recipes }[]`, verbunden mit dem Katalog aus `CatalogProvider` (Name, Kategorie, Aliase) |
| Freitexte | `foodly.admin.ingredientTexts()` → `{ text, lines, recipes, units }[]` + Katalog (für die Vorschläge) |
| Änderungsliste | lokal: `localStorage["foodly.admin.catalogDraft.v1"]`, an keinen Server gesendet |

## Wire-Typen (Vorschlag für das Backend, BE1 (#703))

```ts
// GET /api/v1/admin/ingredient-texts
type AdminIngredientText = {
  key: string // match key, computed in SQL only: lower(regexp_replace(btrim(text), '\s+', ' ', 'g'))
  text: string // most frequent spelling within the key
  lines: number // recipe_ingredients rows with ingredient_id NULL and this key
  recipes: number // distinct recipes among them
  units: { unit: string | null; lines: number }[] // top 3 by lines, unit normalized like normalizeUnit
}
// GET /api/v1/admin/ingredient-usage
type AdminIngredientUsage = { ingredientId: number; lines: number; recipes: number } // only entries with lines > 0
```
Beide Antworten haben die Form `{ data: [...] }`, ohne Paging (begrenzt: distinkte Freitexte bzw. Katalogeinträge). Gezählt werden alle Rezepte aller Nutzer. Ausgeliefert werden nur Aggregate. Ein Freitext darf Zahlen enthalten (z. B. „2 Zwiebeln“ aus alten Importen). Das ist der vom Nutzer eingegebene Zutatentext. `amount`, `amount_prefix` und Rezeptbezüge werden nicht ausgeliefert.

**`key` ist der einzige Abgleichschlüssel.** Das FE berechnet ihn nie selbst, sondern reicht ihn unverändert in die Änderungsliste weiter. Die Migration nutzt denselben SQL-Ausdruck. So können JS- und Postgres-Kleinschreibung (ß, Unicode-Leerzeichen) nicht auseinanderlaufen.

Die Zahlen einer Gruppe (mehrere `key`s) und der Änderungsliste sind Summen über die Keys. Ein Rezept mit zwei Schreibweisen zählt dabei doppelt. Die UI schreibt deshalb bei Gruppen und in der Leiste „bis zu N Rezepte“, die Zeilenzahl ist exakt.

## Änderungsliste (Format, Version 1)

```json
{
  "version": 1,
  "createdAt": "2026-12-16T22:00:00Z",
  "newEntries": [
    { "name": "Tahin", "plural": null, "category": "saucen_wuerzmittel", "aliases": ["Tahini", "Sesampaste"] }
  ],
  "newAliases": [
    { "ingredient": "Zwiebel", "alias": "Haushaltszwiebel" }
  ],
  "links": [
    { "key": "tahini, hell", "ingredient": "Tahin", "displayName": "Tahini", "suffix": "hell" },
    { "key": "haushaltszwiebeln", "ingredient": "Zwiebel", "displayName": "Haushaltszwiebel", "suffix": null }
  ],
  "ignored": ["salz und pfeffer"]
}
```
(`category` ist einer der 18 Werte von `IngredientCategory` in `src/api/protocol.ts`.)
- `ingredient` ist immer der **Name** (bestehend oder aus `newEntries`), nie eine ID. So kann das Skript die Liste gegen die JSON anwenden.
- `links[].key` ist der `key` aus BE1 (#703), unverändert übernommen.
- **`displayName`-Regel** (`catalogDraft`): Entspricht der Kern (nach dem Abschneiden des Zusatzes, im Singular) einem bestehenden Alias oder einem aus `newAliases` bzw. `newEntries[].aliases`, wird `displayName` dieser Alias in Katalog-Schreibweise. Entspricht er Name oder Plural, ist er `null`. Getestet.
- **`suffix`** ist der abgeschnittene Zusatz der **Leit-Schreibweise** (z. B. „hell“) oder `null`.
- **Keine Verknüpfung bei Mengenresten:** Beginnt ein Text mit einer Zahl oder Einheit (z. B. „2 Zwiebeln“), schlägt die App zwar die Zuordnung vor, erzeugt aber **keinen** `links`-Eintrag. Die Gruppe zeigt den Hinweis „Enthält Menge – wird nicht automatisch verknüpft“. Sonst ginge die Menge verloren, weil `amount` leer bleibt.
- **Prüfung beim Eintragen** („Neuer Eintrag“, „Zuordnen“, Synonym): Name, Plural und Synonyme werden case-insensitiv gegen den ganzen Katalog (Name, Plural, Aliase) und gegen den Entwurf geprüft. Bei einer Kollision gibt es einen Feldfehler („‚Lauchzwiebeln‘ ist schon ein Synonym von Frühlingszwiebel“) mit dem Angebot, stattdessen dorthin zuzuordnen.
- `ignored` hält „Ignorieren“ fest. Das Backend wertet es nicht aus, es dient nur der App.
- Nicht enthalten: Rezept-IDs, Nutzer, Mengen.

### Migration der Verknüpfungen (BE2 (#704), verbindlich)
In einem geclaimten `DO`-Block, im Stil von 022:
1. Die Zielzeilen in eine Temp-Tabelle sammeln: `(row_id, ingredient_id, suffix, display_name)`, wobei `ingredient_id IS NULL AND <key-Ausdruck>(text) = key`. `ingredient_id` kommt per Name-Lookup (case-insensitiv). `display_name` wird **nur** gesetzt, wenn per `JOIN ingredient_aliases` auf (`ingredient_id`, `lower(alias)`) der Alias wirklich existiert, in Katalog-Schreibweise. Sonst `NULL`, z. B. wenn ein Alias-Insert wegen einer Kollision übersprungen wurde.
2. `UPDATE recipe_ingredients SET ingredient_id, text = suffix` per Join auf `row_id`.
3. `UPDATE … SET display_name` per Join auf `row_id`. Das muss getrennt laufen, weil der Trigger aus 023 `display_name` bei jeder Änderung von `ingredient_id` löscht.
Zeilen, die schon verknüpft sind, werden nie verändert.

## Gruppierung (FE, reines Modul)

`src/admin/ingredientGrouping.ts` (neuer Ordner `src/admin/`, wie `src/planner/`):
1. **Normalisieren:** trim, Kleinschreibung, Mehrfach-Leerzeichen zusammenfassen, führende Mengen- und Einheitsreste entfernen (gleiche Logik wie `src/editor/ingredientLine.ts`).
2. **Zusätze abschneiden:** ab Komma; Klammerinhalt; bekannte Zubereitungswörter (gehackt, gewürfelt, frisch, fein, in Ringen, gerieben …, als Liste im Modul). Das Abgeschnittene wird zum `suffix`.
3. **Plural → Singular** über `src/glossary/plural.ts` und die `plural`-Felder des Katalogs.
4. **Katalog-Treffer:** exakt über Name, Plural oder Alias → „gehört zu X“ (sicher). Dafür wird das Matching des Editors aus `src/editor/ingredientLine.ts` (exakter Treffer, dann längster Präfix) als Funktion herausgelöst und wiederverwendet, nicht nachgebaut. Sonst Ähnlichkeit (Damerau-Levenshtein ≤ 2 bei Länge ≥ 5, sonst ≤ 1; Trigramm-Ähnlichkeit ≥ 0,5) → „gehört zu X?“ (unsicher, als solche markiert).
5. **Gruppen:** Texte mit gleichem Kern bilden eine Gruppe, ähnliche Kerne werden zusammengeführt (gleiche Schwellen). Deterministisch: gleiche Eingabe ergibt gleiche Gruppen.

Ausgabe: `{ key, lead, members: { text, lines, recipes, suffix }[], lines, recipes, topUnit, suggestion: { kind: 'existing', name, certain } | { kind: 'new', name, plural } }[]`.

## API-Nutzung und Architektur

- `foodly.admin.ingredientTexts()` und `foodly.admin.ingredientUsage()` in `src/api` mit REST- und Mock-Zweig und Mock-Daten in `src/mocks/data/`. Mock-Daten mit Fällen für Plural, Zusatz, Tippfehler und unbekannte Texte (§1).
- Seite: Erweiterung von `src/pages/Admin.tsx` (#603) um den Tab. Komponenten in `src/components/admin/`.
- Entwurf der Änderungsliste: `src/admin/catalogDraft.ts` (lesen, schreiben, Format v1, Zusammenfassung, `displayName`-Regel, Kollisionsprüfung), lokal gespeichert, Schlüssel versioniert. Der Entwurf gilt **pro Gerät und Browser**: Kolja und Daniel haben jeder ihren eigenen, das steht als Hinweis in der Leiste. Beim Laden entfernt die App `links` und `ignored`, deren `key` nicht mehr in `ingredient-texts` vorkommt (inzwischen verknüpft oder gelöscht), und meldet „N Punkte waren schon erledigt und wurden entfernt“.
- UI nur mit `@postxl/ui-components`, Tailwind, Texte nach `docs/design.md`.

## Nicht-Ziele

- Direktes Schreiben in die DB, Schreib-Endpunkte für den Katalog.
- Nährwerte, Dichte und Stückgewicht in der App erfassen (macht der Worker im PR).
- Tags (#696), Drilldown zu Rezepten, Änderungen an bestehenden Einträgen (umbenennen, löschen, Kategorie ändern).
- Verlauf: Welche Änderungslisten schon umgesetzt sind, zeigt die App nicht. Nach dem Deploy verschwinden die Texte von selbst.

## Risiken

- **Falsche Vorschläge:** Unsichere Treffer sind markiert, nichts wird ohne Klick übernommen.
- **Entwurf veraltet:** Ändern sich Freitexte zwischen Entwurf und Umsetzung, verknüpft die Migration nur Zeilen, die noch passen. Andere bleiben Freitext. Das Skript meldet Namen, die es nicht gibt, und Alias-Kollisionen als Fehler.
- **Suffix-Verlust:** Die Migration übernimmt den Zusatz als `text`, die Menge bleibt unverändert. Getestet über einen Migrationstest (BE2 (#704)).
- **Autoverknüpfen (#607)** greift für neue Speicherungen nach dem Deploy von selbst.

## Backend dependencies

| # | Was | Status |
|---|---|---|
| BE1 (#703) | `GET /admin/ingredient-texts`, `GET /admin/ingredient-usage` (nur Aggregate, `require_admin`) | fehlt → neues `backend`-Issue |
| BE2 (#704) | `resources/data/apply_catalog_changes.py` mit zwei Schritten. **(1) `merge`:** Änderungsliste v1 → `ingredients.json` ergänzen. Neue Einträge bekommen leere Felder, die der Worker danach füllt (`weightPlural`, Dichte, Stückgewicht, Unit-Weights, Nährwerte inkl. `saturatedFat`, `nutritionSource`). Nicht existierende Namen und Alias-Kollisionen sind Fehler. **(2) `migration`:** aus der **fertigen** JSON plus der Liste die Einmal-Migration im Stil von 022 erzeugen (Inserts inkl. `saturated_fat_100g`, Aliase, Verknüpfungen nach „Migration der Verknüpfungen“), danach `gen_ingredients_migration.py` für 015/024 und `check_ingredients.py`. Dazu ein Migrationstest im Stil von `test_ingredient_aliases_612_*` mit diesen Fällen: Zusatz, `display_name`, Trigger, schon verknüpfte Zeile unverändert, übersprungener Alias ergibt `display_name` NULL. Format v1 und Ablauf werden in `05_Ingredient_Catalog_Data.md` dokumentiert | fehlt → neues `backend`-Issue |
| — | `isAdmin`, `/admin`, `src/pages/Admin.tsx`, `foodly.admin.*` | kommt mit #603 (FE, offen). Die UI-Issues hängen an #603. BE1 (#703) wird erst für die echte Prüfung gebraucht. Reine Module (`src/admin/*`) können sofort entstehen |

## Open decisions

Keine. Ort und Schreibweg sind entschieden (siehe oben), die Gruppierung im FE habe ich als Lead entschieden.

## Review log

**16.12.2026, unabhängiger Review (Subagent).** Eingearbeitet:
- Blocker: Die Verknüpfungs-Migration läuft jetzt über eine Temp-Tabelle mit `row_id` und zwei UPDATEs. `display_name` wird nur per JOIN auf einen existierenden Alias gesetzt.
- Major: Expliziter `key` aus SQL statt FE-Kleinschreibung. Ungültiges Beispiel (Lauchzwiebeln ist schon Alias) ersetzt, Kollisionsprüfung im Dialog. BE2 (#704)-Reihenfolge: erst `merge` und Nährwerte, dann Migration aus der fertigen JSON, Neugenerierung von 015/024 und Migrationstest. `displayName`-Regel festgelegt. Keine automatische Verknüpfung bei Mengenresten.
- Minor: „bis zu N Rezepte“ bei summierten Zahlen. Feste Balkenklassen. Matching aus `ingredientLine.ts` wiederverwenden. Lebenszyklus des Entwurfs (`ignored`, Bereinigung beim Laden, pro Gerät). Die Felder für neue Einträge sind Aufgabe des Workers. Voraussetzungen (#603, BE1 (#703)) genannt.
- Designer nicht gefragt: reines Admin-Werkzeug ohne neue Gestaltungsmuster. Es nutzt Tabelle, Liste, Sheet und Dialog wie #603.
- Breakdown-Review 16.12.: Synonym-Regel und der Umgang mit der Backend-Abhängigkeit sind in die Entscheidungstabelle aufgenommen, der Speicherschlüssel ist versioniert.
