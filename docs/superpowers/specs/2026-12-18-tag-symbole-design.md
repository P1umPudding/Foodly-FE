# Tags mit eigenem Symbol (#695) — Design

Stand 18.12.2026. Ziel-Issue: Epic #695. Issues: S1, S2, S3a, S3b, S4a, S4b, S5a, S5b, S6, S7, S8, BE1, BE2 (Nummern nach dem Anlegen). Hängt an #686/#691 (Symbolregel in Listen), #700/#714 (Serversuche, kanonische Namen) und den laufenden Editor-Issues #757–#759. #696 (Tag-Nutzungsübersicht) kommt danach.

## Ziel

Ein Tag ist **Name + Symbol**. „Vegan“, „Vegan 🌱“ und „Vegan 🥦“ bestehen nebeneinander. Jeder Nutzer kann beim Anlegen eines Tags ein Symbol wählen und bekommt damit eine **neue Variante**. Wer eine andere Variante nutzt, behält seine. Symbole werden nie nachträglich an einer Variante geändert. Wer „ändert“, wechselt nur in seinem Rezept auf eine andere Variante.

## Entscheidungen

| Thema | Entscheidung | Quelle |
|---|---|---|
| Varianten-Modell | Tag = Name + Symbol, Varianten nebeneinander, jeder darf Symbole wählen, keine nachträgliche Änderung einer Variante | Kolja 16.12., #695 |
| Quellen | Lucide (ISC) und Tabler Icons outline (MIT) als Stil „Linie“; Fluent Emoji Flat (MIT) als Stil „Emoji“, bunt | Kolja 16.12. |
| Farbregel | Fluent Emoji ist eine bewusste Ausnahme von „Farbe nur aus Kategorien“ (`docs/design.md`) | Kolja 16.12. |
| Picker | Ganzer Katalog nach Unicode-Emoji-Kategorien (feinere Unterkategorien, wo es hilft), Lucide/Tabler einsortiert, jede Kategorie einzeln nachgeladen, globale Suche, Stil-Filter (Linie, Emoji; Multi-Select), „Essen & Trinken“ und „Kochen“ zuerst | Kolja 16.12. |
| Tag-Suche (Editor) | Alle Varianten aller Nutzer mit Verwendungszahl (`recipeCount`, global, #694) | Kolja 16.12. |
| Filter Rezeptliste | Nur Tags sichtbarer Rezepte, jede Variante einzeln, Multi-Select, jede Variante filtert genau sich selbst | Kolja 16.12. |
| Listen | Tag mit Symbol: nur das Symbol, Name als Tooltip (#686); Detailseite: Chips mit Namen | Kolja 16.12. |
| Lizenzseite | „Über / Lizenzen“ im Profil, eigenes kleines Issue | Kolja 16.12. |
| Tag-ID | **Deterministisch aus Name und Symbol:** `id = Name` ohne Symbol, `id = Name~ref` mit Symbol (z. B. `Vegan~fluent:1f331`). Damit bleiben alle heutigen IDs, Text-Tokens `{X}` und `recipe.tags` gültig. Das FE kann eine Variante offline bilden, ohne Rundreise. `~` ist in Tag-Namen nicht mehr erlaubt. | Lead (Architektur): keine Datenmigration für Tags ohne Symbol, Offline-Anlage bleibt wie bei freien Tags (#568) |
| Symbol-Referenz | `lucide:<name>`, `tabler:<name>` (outline), `fluent:<codepoints>` (z. B. `fluent:1f34e`, Sequenzen mit `-`, ohne FE0F), Altbestand `svg:<64 hex>`. Regex anlegbar: `^(lucide\|tabler\|fluent):[a-z0-9-]{1,64}$`, lesbar zusätzlich `^svg:[0-9a-f]{64}$` | Lead nach Review: Fluent-Dateinamen enthalten Leerzeichen und Sonderzeichen, Codepoints sind stabil |
| Kuratierte Tags | Gibt es als Rolle nicht mehr. Bestehende Tags mit Betreiber-SVG werden zur Variante `Name~svg:<hash>` und stehen weiter immer in `GET /tags`, weil Texte wie `{Portionen}` sie ohne Rezept-Tag nutzen. Die CLI `tag-icon` entfällt | Lead: jeder darf Symbole setzen |
| Anzeige | Angezeigt, gesucht und verglichen wird **immer der Name** (`parseTagId(id).name`), nie die ID. Identität = ID | Review (B3) |
| Tokens rendern | Ein `{X}` ist ein Tag, wenn X im Katalog steht **oder** eine gültige Ref hat. Gerendert wird nur aus der ID (`parseTagId`), ohne Katalog. Sonst bleibt der Text wie heute roh | Review (B1) |
| Schreibweise neuer Varianten | Übernimmt exakt die Schreibweise einer bestehenden Variante mit gleichem `tagKey(name)`, sonst kanonisch (#714) | Review (M11) |
| Umbenennungen | BE2 führt `tag_aliases(old_id, new_id)`. Jedes Speichern bildet Tags und Tokens über Aliase ab, damit alte Clients, die Offline-Queue und Entwürfe die Migration nicht rückgängig machen. Wiederverwendbar für #696 | Review (B4) |
| Freigabe-Reihenfolge | Erst das FE, das beide Formate versteht (F1), live, dann BE1 und BE2 | Review (B4) |
| Live-Update | Die Icons liegen in `dist` und damit auch im Live-Update-Zip. Budget: höchstens +4 MB Zip. Einzeldateien lagen bei +4,4 MB, deshalb #793 (Daniel, 19.12.): Linien-Symbole als Sprites, gemessen +2,1 MB; das Build-Skript bricht über dem Budget ab | Lead: einfacher Weg zuerst, messen |
| Darstellung „Linie“ | `<svg><use href="/tag-icons/<set>/<erstes-zeichen>.svg#i-<name>"/></svg>` (seit #793 ein Sprite je Set und erstes Zeichen des Namens, vorher `<name>.svg#i`). Das Build-Skript macht jedes Symbol zu `<symbol id="i-<name>">`, Strich `currentColor`, also Textfarbe in Hell und Dunkel. Keine Inline-Style-Ausnahme | Lead nach Review: `<img>` erbt `currentColor` nicht. Eine Maske bräuchte eine neue Inline-Ausnahme und `-webkit-`-Präfixe für alte WebViews |
| Darstellung „Emoji“ | `<img>` auf die statische Datei | Lead |
| Auslieferung | Statische Dateien unter `/tag-icons/` (pro Symbol eine SVG-Datei), die zur Build-Zeit aus npm-Paketen (Lucide, Tabler) und einer vendorten Fluent-Kopie erzeugt werden, plus JSON-Indizes je Kategorie und ein Suchindex | Lead: gleiche Herkunft (ohne Bearer, CSP-frei), im APK lokal, einzeln cachebar |

## User Flows

### A. Neuen Tag mit Symbol anlegen (Editor)
Rezept-Tags (`TagPicker`) oder Text („Tag einfügen“ / `#`): Man tippt „Vegan“. Die Liste zeigt alle Varianten mit diesem Namen, je Zeile Symbol 16 px, Name, dahinter `· 42` (`text-muted-foreground tabular-nums`). Darunter eine eigene Option „„Vegan“ mit Symbol …“ mit dem Icon `SmilePlus`. Gesucht wird nur im Namen, nie in der Ref. Das öffnet den **Symbol-Picker**. Nach der Auswahl wird die Variante `Vegan~<ref>` eingefügt (als Rezept-Tag bzw. als Token, im Modus „Symbol“ oder „Wort“ aus #759). Ohne Symbol gilt der bisherige Weg („‚Vegan‘ hinzufügen“), eine bestehende Variante wird übernommen.

### B. Symbol eines Tags im eigenen Rezept wechseln
Rezept-Tag-Chip im Editor → Menü „Symbol ändern …“ (Icon `Smile`) → Picker (mit „Kein Symbol“). Danach zeigt ein Chip ohne Symbol das `Hash`-Fallback. Das Rezept wechselt auf die gewählte Variante: In `recipe.tags` und in allen Tokens **dieses Rezepts** wird die alte ID durch die neue ersetzt. Andere Rezepte bleiben unberührt (siehe Open decisions D1).

### C. Picker
Bottom-Sheet am Handy, Popover/Dialog am Desktop. Desktop: Popover am Auslöser (`ResponsivePanel`, ca. `w-[344px]`, max. 420 px hoch). Handy: Sheet mit `PanelHead` „Symbol wählen“, feste Höhe ca. 70dvh. Oben das Suchfeld (Autofokus nur am Desktop) und die Stil-Chips „Linie“ und „Emoji“ (Toggles mit `aria-pressed`, beide an, der letzte aktive lässt sich nicht abwählen). Darunter eine horizontal scrollbare Leiste aus Kategorie-Icons (32 px, `aria-label`). Ein Tipp scrollt zum Abschnitt, der aktive Abschnitt bekommt die Pill `bg-sidebar-accent`. Das Raster scrollt durchgehend mit klebenden Abschnittsköpfen, zuerst „Essen & Trinken“ (Unterabschnitte Obst, Gemüse, Zubereitet, Asiatisch, Süßes, Getränke als Köpfe) und „Kochen“. Leere Kategorien (z. B. Flaggen) werden ausgeblendet. Jeder Abschnitt lädt seinen Index (`/tag-icons/index/<kategorie>.json`) erst, wenn er in Sichtweite kommt. Das Raster ist virtualisiert, weil eine Kategorie Tausende Symbole haben kann. Zellen 40×40 ohne Abstand, Symbol 24 px, Bilder lazy. Pfeiltasten bewegen sich im Raster (roving tabindex), Esc schließt, der Fokus geht zurück zum Auslöser. Ein Tipp übernimmt sofort und schließt, es gibt keinen Speichern-Button. Das aktuelle Symbol ist mit `bg-sidebar-accent` markiert. „Kein Symbol“ ist eine Ghost-Zeile über dem Raster mit dem Icon `Ban`, nur wenn schon ein Symbol gesetzt ist. Am Handy gibt es keinen Tooltip, deshalb zeigt eine Zeile unter der Leiste den Namen des fokussierten oder zuletzt berührten Symbols. Die Suche lädt beim ersten Tippen den Suchindex, findet über alle Kategorien und vergleicht Englisch und Deutsch (Emoji-Namen und Stichwörter aus CLDR `de`). Ein Raster mit 40-px-Tippflächen, Tooltip (Desktop) und `aria-label` mit dem Namen. Zustände: Laden als Skeleton-Raster aus 40er-Zellen (`bg-skel rounded-md`). Fehler als kompakter `ErrorState` mit „Erneut versuchen“. Keine Treffer: muted Zeile „Kein Symbol für „xyz“.“ Offline: Gecachte Symbole bleiben wählbar, sonst steht dort „Symbole gibt es nur online.“ Während einer Suche ist die Leiste ausgeblendet und die Treffer stehen flach.

### D. Filter Rezeptliste
Tag-Filter: Mehrfachauswahl aus den Tags sichtbarer Rezepte (`GET /tags` ohne `q`). Varianten stehen einzeln mit Symbol und Namen. Gleichnamige stehen nebeneinander, sortiert nach Name, dann „ohne Symbol“ zuerst.

### E. Lizenzen
Profil → „Über / Lizenzen“: Liste der eingebundenen Pakete mit Lizenz (Lucide ISC, Tabler MIT, Fluent Emoji MIT, Unicode/CLDR-Daten Unicode License v3) und vollem Lizenztext zum Aufklappen. Offline lesbar.

## Screens und Zustände
- Tag-Symbol überall über **eine** Komponente `TagIcon` (heute schon zentral): Ref aus der ID → Linie (`<svg><use>`), Emoji (`img`), `svg:` (heutiger Blob-Weg); unbekannte Ref oder Ladefehler → `fallback` (Name bzw. `Hash`). Größen nur über `TAG_ICON_SIZE`. Chip-Größe `xs` wird 14 px (`size-3.5`), weil Emoji bei 12 px kaum lesbar sind. Die Linien-Größen bleiben `square`, weil `<svg>` keine eigene Breite hat.
- Dunkler Modus: Einzelne Fluent-Emoji sind fast schwarz (Pfanne, schwarzes Herz). Das nehmen wir in Kauf und halten es in `docs/design.md` fest.
- **Alle Stellen, die heute die ID als Text zeigen oder durchsuchen, nutzen den Namen:** `TagText` (`{!X}` und Tags ohne Bild), `plainTagText` (Timer-Label, `RecipeRow`-Tooltip, `ShareRecipeDialog`, Seitentitel `RecipeDetail`, Planer `EntryDot`), `nutrition/compute.ts`, `editor/tagFieldDom.ts`, `TagPicker` (Chips, „Neuer Tag“), `list/filterLabels.ts`, `list/search.ts`, `tagOptions.ts`, `similarTag`, `alt`/`aria-label`. Ein Test prüft eine ID mit Ref an jeder dieser Stellen.
- Listen (#686/#691): `hasSymbol` liest das Symbol aus der ID, nicht mehr `svg`.
- Editor-Chips (#758): nur Symbol bei „als Symbol“.

## Daten je Screen
| Screen | Daten | Quelle |
|---|---|---|
| Tag überall | `id` → `{ name, icon }` | `parseTagId(id)` (rein, ohne Katalog) |
| Tag-Suche | Varianten mit `recipeCount` | `foodly.searchTags(q, limit)` (`GET /tags?q=`) |
| Filter | Tags sichtbarer Rezepte | `GET /tags` (CatalogProvider) |
| Picker | Kategorie-Index, Suchindex | statisch `/tag-icons/index/*.json` (über `src/api/tagIcons.ts`) |

## Wire-Typen (Vorschlag für das Backend)
```ts
interface Tag {
  id: TagId          // "Vegan" | "Vegan~fluent:1f331" | "Hauptgericht~svg:ab12…"
  name: string       // "Vegan"
  icon: string | null // "fluent:1f331" | "lucide:leaf" | "tabler:salad" | "svg:ab12…" | null
  svg: string | null // nur noch für svg:-Varianten (Pfad /tags/:id/icon), sonst null
  recipeCount?: number
  ownCount?: number
}
```
- **Rezept speichern:** `tags: string[]` nimmt IDs. Eine unbekannte ID wird angelegt: Der Teil vor dem ersten `~` ist der Name (kanonisiert wie heute, #714), der Rest ist die Ref. Eine Ref muss `^(lucide|tabler|fluent):[a-z0-9-]{1,64}$` sein, sonst `422`. `svg:` lässt sich nicht anlegen. Eine andere Schreibweise des Namens wird auf die bestehende Variante mit derselben Ref gemappt. Die gespeicherte ID ist immer `kanonischerName` bzw. `kanonischerName~ref`.
- **Eindeutigkeit:** `lower(id)` bleibt eindeutig, damit ist (lower(name), icon) eindeutig.
- **`GET /tags` ohne `q`:** nur Tags auf Rezepten, die der Nutzer sieht. Die Sonderrolle „kuratiert“ entfällt. **Mit `q`:** sucht auf `name` (nicht auf der Ref), liefert alle Varianten, Sortierung wie #694.
- **Symbol-Katalog im Backend:** keiner. Die Ref wird nur syntaktisch geprüft, und das FE zeigt für eine unbekannte Ref den Fallback.
- **Name-Teil:** Am ersten `~` wird geteilt. Normalisierung, Kanonisierung, Längenlimit (40) und Schreibweise gelten **nur für den Namen**, die Ref wird unverändert angehängt. Testfälle: `123~lucide:leaf`, `#vegan~fluent:1f331`, `🌶~tabler:pepper`, ein Name mit 40 Zeichen plus eine Ref mit 64 Zeichen.
- **Spalten:** `name`, `icon` und `CHECK (id = name || coalesce('~' || icon, ''))` (oder generierte Spalten). Der Index `lower(id)` bleibt. Die Suche nutzt den normalisierten `name` mit dem bestehenden `strpos`-Ranking. Der Zweig `svg IS NOT NULL OR` in der Suche entfällt, in der Liste ohne `q` bleiben die `svg:`-Varianten. `tags.list` über WebSocket (`02_API_Design.md`) bekommt dieselben Felder.
- **Migration (BE2):**
  - Jedes `tags`-Element mit `svg` wird zu `Name~svg:<hash>`, Legacy-Namen werden normalisiert (Whitespace).
  - IDs, die schon `~` enthalten, werden umbenannt (`~` → `-`) und geloggt.
  - Jede Umbenennung kommt in `tag_aliases` (CASCADE auf `recipe_tags`).
  - Danach werden die Text-Tokens umgeschrieben, `{X}` und `{!X}` auf die exakte ID (case- und whitespace-insensitiv, Aliase aufgelöst; unbekannte Tokens bleiben).
  - Die Spalten, in denen der Editor Tokens erlaubt (`TagTextField` in BasicsCard, IngredientRow/-Sheet, NotesEditor, SectionEditor, SizeField, StepRow): `recipes.name`, `time_display`, `size_text`, `size_note`, `notes[]` (TEXT-Array, je Element), `sections.name`, `steps.text`, `recipe_ingredients.text`/`amount`/`amount_prefix`/`unit`/`display_name` und die persönlichen Notizen (`recipe_notes.text`). Der BE-Worker gleicht die Liste mit dem Schema ab. Kommentare, Planer- und Einkaufseinträge sind nicht betroffen.
  - Dry-Run mit Zählung je Spalte im Log.
  - Jedes geänderte Rezept erhöht `sync_version` (nicht `updated_at`), damit Offline-Caches neu laden.
  - Die Umschreibung ist eine gemeinsame Funktion, die auch bei jedem Speichern läuft (nur Aliase und Case-Abgleich auf bestehende IDs). Idempotent, als Migration einmal aufgerufen (Claim wie bei 029).

## Icon-Assets (FE)
- Ein Build-Skript `scripts/build-tag-icons.mjs` schreibt nach `public/tag-icons/` (gitignored). Es läuft als Vite-Plugin (Dev, Build, Mock-Modus; laut #767 nicht unter Vitest, dort testet ein Fixture-Set). Die Ausgabe ist inhaltsgehasht (`index/<kategorie>.<hash>.json`, `search.<hash>.json`, `manifest.json` zeigt darauf):
  - `lucide/<erstes-zeichen>.svg`, `tabler/<erstes-zeichen>.svg` (outline, Sprites mit `<symbol id="i-<name>">`, #793: Einzeldateien kosteten das Live-Update-ZIP +4,4 MB, davon ~1,2 MB Header), `fluent/<slug>.svg` (Flat, einzeln),
  - `index/<kategorie>.json`: `[{ ref, label, labelDe?, sub? }]`,
  - `search.json`: `[{ ref, l: "<anzeigename, de sonst en>", k: "<suchbegriffe en+de>" }]` (`l` seit #770),
  - `licenses.json`: Lizenztexte für die Lizenzseite.
- Quellen (Versionen fest): `lucide-static` (nur Namen aus `tags.json`, ohne Alias-Dateien) und `@tabler/icons` (outline, ohne Kategorie „Brand“, wegen Markenlogos) als devDependencies. Die Kategorien von Lucide (`icons/*.json` aus dem Lucide-Repo zum gleichen Tag) werden vendort, ebenso Fluent Emoji Flat (nur Standard-Hautton, `Flat`-SVGs + `metadata.json`) nach `assets/fluent-emoji/` mit LICENSE. Unicode-Daten: `emoji-test.txt` (Gruppen/Untergruppen) und CLDR-Annotationen `de` inkl. `annotationsDerived` (npm `cldr-annotations-full` oder vendort), Unicode License v3. Alle SVGs laufen durch SVGO, Lucide und Tabler werden auf viewBox 24 und Strich 2 normiert.
- Kategorien: Fluent über Unicode-Gruppe und Untergruppe (Codepoints FE0F-normalisiert). Lucide und Tabler laufen über eine Mapping-Tabelle `scripts/tag-icon-categories.json` in die Gruppen, was nicht passt, landet in „Symbole“. „Kochen“ = Unicode-Untergruppe `dishware` + Lucide/Tabler-Küchen- und Kochsymbole (Liste in der Mapping-Tabelle).
- Größe (gemessen vor SVGO): Lucide ~2 200 Dateien / ~1 MB, Tabler outline ohne Brand ~5 300 / ~3 MB, Fluent Flat Standardton ~1 600 / ~5,4 MB, zusammen ~9 100 Dateien / ~9,5 MB. Grenzen: Pages 20 000 Dateien und 25 MiB je Datei, APK-Bundle-Zip 25 MiB (build-apk.sh prüft). Das Skript bricht ab bei mehr als 15 000 Dateien in `dist`, mehr als 12 MB unter `tag-icons/`, einem Suchindex über 400 KB gzip oder einer Kategorie-JSON über 200 KB gzip. Die gemessenen Zahlen kommen in den PR.
- Offline: `public/sw.js` bekommt eine Route für `/tag-icons/` (cache-first, Cache `foodly-icons-v<hash des Sets>`). `activate` darf diesen Cache nicht löschen, solange der Hash gleich ist. Indizes sind über den Inhaltshash versioniert, damit nach einem Paket-Update keine alten Indizes kommen. Im APK liegen die Dateien lokal.

## API-Nutzung und Architektur
- `src/api/tags.ts`: `parseTagId`, `tagIdFor(name, icon)`, `TAG_ICON_REF` (Regex), Normalisierung des Namens wie bisher; `~` wird beim Eingeben entfernt.
- `src/api/tagIcons.ts` (neu): `loadIconCategory(id)`, `loadIconSearch()` (über `manifest.json`, kein `fetch` außerhalb von `src/api`). `iconUrl(ref)` kommt nach `src/api/assets.ts` (architecture.md: Asset-URLs nur dort).
- Fixture-Liste mit Grenzfällen für FE und BE: `~` im Namen, `#`-Präfix, Name nur aus Emoji, Großbuchstaben, doppelte Leerzeichen, `{!…}`, Klammern, `svg:`-ID, unbekannte Ref.
- Mocks: Tags mit Varianten in `src/mocks/data`, `searchTags` findet über `name`.
- Komponenten: `TagIcon` (erweitert), `IconPicker` (neu, `components/tags/`), Integration in `TagPicker`, `TagOptionList`, `TagInsertPanel`.
- Styling: Tailwind. Es gibt keine neue Inline-Ausnahme. `docs/design.md` bekommt die Emoji-Ausnahme von der Farbregel: nur Fluent Flat, nur als Tag-Symbol, nie als Fläche oder Hintergrund.

## Nicht-Ziele
- Private Tags.
- Eigene SVG-Uploads durch Nutzer.
- Tag-Verwaltung (Umbenennen, Zusammenführen, Löschen): #696.
- Andere Emoji-Stile (3D, Color, High Contrast).

## Risiken
- **Bundle-Größe:** APK, Live-Update-Zip und Pages wachsen. Gegenmittel: nur Tabler outline, nur Fluent Flat, Grenzen im Skript.
- **Zahl der Varianten:** Bei vielen gleichnamigen Varianten wird die Suche lang. Gegenmittel: Sortierung nach `recipeCount`, limit 10 (#700).
- **Text-Migration:** Wer Texte umschreibt, kann Inhalte beschädigen. Gegenmittel: nur exakte Token-Muster, Tests mit Grenzfällen, Dry-Run-Log, Backup vor dem Deploy (`docs/deployment.md` §5).
- **Laufende Issues:** #757–#759 ändern dieselben Dateien. Die FE-Issues hier starten erst nach deren Merge.
- **Lizenz:** Lucide (ISC, Teile MIT von Feather), Tabler (MIT), Fluent (MIT) und die Unicode/CLDR-Daten (Unicode License v3) verlangen den Lizenzhinweis. Er kommt über die Lizenzseite und die mitgelieferten LICENSE-Dateien.
- **Inhaltsabgeleitete IDs:** Jede spätere Umbenennung oder Zusammenführung (#696) muss Tokens umschreiben. Dafür ist die Alias-Funktion aus BE2 gedacht.
- **Live-Update-Größe:** Jedes Release lädt die Icons im Zip neu (Budget +4 MB).

## Backend dependencies
1. **BE1 Varianten:** `name`- und `icon`-Spalte, deterministische ID, Anlegen beim Speichern, Ref-Validierung, `~` im Namen verboten, `GET /tags` liefert `name` und `icon`, die Liste ohne `q` enthält nur sichtbare Tags, die Suche läuft auf `name`. Doku `02_API_Design.md` und `03_Data_Models.md`.
2. **BE2 Migration:** Legacy-SVG-Tags werden zu `svg:`-Varianten, Text-Tokens werden auf exakte IDs umgeschrieben (auch die Datenseite von #757), die CLI `tag-icon` wird entfernt (README).

## Open decisions
- **D1 Symbol wechseln im eigenen Rezept:** Werden die Tokens im Text dieses Rezepts mit ersetzt?
  - Option a: ja, alle Tokens dieses Rezepts.
  - Option b: nein, nur `recipe.tags`.
  - **Empfehlung: a.** Sonst zeigt der Text ein anderes Symbol als der Chip.
- **D2 Reihenfolge der Kategorien nach „Essen & Trinken“ und „Kochen“:** Unicode-Reihenfolge (Smileys, Menschen, Tiere & Natur, Reisen, Aktivitäten, Objekte, Symbole, Flaggen). **Empfehlung:** Tiere & Natur und Objekte direkt nach „Kochen“, weil dort Kräuter, Pflanzen und Geräte stehen. Danach der Rest in Unicode-Reihenfolge.

## Review log
- 18.12. Unabhängiges Review (Subagent), alle Blocker und Major übernommen:
  - **B1:** Tokens werden ohne Katalog gerendert, `svg:`-Varianten bleiben immer gelistet.
  - **B2:** Normalisierung und Limit nur auf dem Namen.
  - **B3:** Anzeige über den Namen, Liste der Stellen.
  - **B4:** Aliase, `sync_version`, Freigabe-Reihenfolge FE → BE.
  - **M5:** echte Größen, ohne Brand und Aliase, SVGO.
  - **M6:** Budget für das Live-Update.
  - **M7:** Lucide-Kategorien vendort.
  - **M8:** Fluent-Codepoints.
  - **M9:** SW-Cache versioniert.
  - **M10:** `<svg><use>` statt Maske.
  - **M11:** Schreibweise bestehender Variante.
  - **M12:** `~` in alten IDs.
  - **M13:** CHECK-Constraint, WebSocket.
  - **M14:** Spaltenliste.
  - **M15:** Virtualisierung und Budgets.
  - Minor-Punkte übernommen: Interaktion, Dark Mode, `iconUrl` in assets.ts, Lizenzen, Dev-Build, `svg:`-Regex, #696-Kosten, leere Kategorien, Fixtures.
- 18.12. Designer (Foodly Designer): Popover/Sheet-Maße, durchgehendes Raster mit Abschnittsköpfen statt Tabs, 40er-Zellen, Chip 14 px, Stil-Chips als Toggles, „Kein Symbol“ als Ghost-Zeile, Zustände und Texte. Alles übernommen.
