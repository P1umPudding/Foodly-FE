# Foodly – Design-Regeln

Verbindlich für jeden UI-PR, genau wie [`architecture.md`](architecture.md) für den Code. Werte stehen als Tokens in
`src/styles/theme.css` (Hell `:root`, Dunkel `.dark`) und `src/styles/styles.css` (`@theme`); diese Datei erklärt,
**wann** welcher Wert und welches Muster gilt. Zielbild und Screens im Detail: die klickbaren Mockups und ihre
Spezifikation unter `docs/design/redesign/` (`README.md` dort; `index.html` lokal über einen statischen Server öffnen).
**Weichen App und Mockup voneinander ab, gilt das Mockup** (Daniel, 2026-11-13). Ausnahmen nur, wo diese Datei eine
spätere Owner-Entscheidung festhält (z. B. §7 Tippflächen) oder ein Issue sie ausdrücklich nennt. Der Abgleich vom
13.11. steht in `docs/design/redesign/audit/`.

Eigentümer: Foodly Designer. Änderungen nur per PR (`lead/design-<slug>`), Entscheidungen von Kolja.

Neue Screens folgen diesen Regeln sofort. Bestehende Screens werden über die Redesign-Issues umgestellt; bis dahin
gilt: nichts Neues im alten Stil bauen.

---

## 1. Grundsätze

- **Ruhig und werkzeughaft.** Graue Oberfläche, Haarlinien, keine Schatten auf Flächen. Dicht, aber nicht gedrängt.
  Vorbilder: Discord, Reddit, X, Linear. Nicht: Instagram, Duolingo (keine Verspieltheit, keine großen Farbflächen,
  keine Gamification).
- **Keine Akzentfarbe.** `primary` ist die Textfarbe (dunkel auf hell, hell auf dunkel). Farbe kommt **nur** aus
  Kategorien – als Punkt, Chip, Kachel-Tönung oder 2-px-Linie. Statusfarben (`destructive`, `success`, `warning`,
  `star`) nur für ihre Bedeutung.
  - **Ausnahme Tag-Symbole (#695/#768):** Emoji aus Fluent Emoji **Flat** dürfen farbig sein, aber nur als Symbol eines
    Tags (Chip, Text-Token, Auswahl), nie als Fläche oder Hintergrund und in keinem anderen Stil (3D, Color, High
    Contrast). Linien-Symbole (Lucide, Tabler) haben keine eigene Farbe, sie zeichnen in der Textfarbe
    (`<svg><use href="…"/></svg>` auf ein Symbol im Sprite). Im dunklen Modus nehmen wir in Kauf, dass fast schwarze Emoji (z. B. 🍳, 🎱)
    schwach zu sehen sind; sie bekommen keine Aufhellung und keinen Hintergrund.
  - **Ausnahme Logo (#839, Daniel):** Die Kochmütze ist hellgrün (`#a6f01e`) auf dunkler Fläche (`#161616`, dunkler Modus
    `#2a2a2a`), im `BrandMark`, im Favicon, in den App-Icons und im Splash gleich. Die Tokens `--brand-mark` und
    `--brand-glyph` gelten nur dort: kein Grün für Knöpfe, Links oder andere Elemente. Der Schriftzug „Foodly“ bleibt
    Textfarbe.
- **Ohne Bilder vollständig.** Jede Ansicht muss ohne Rezeptfotos fertig aussehen (heute der Normalfall, B1). Fotos
  sind ein Bonus, nie Träger von Struktur.
- **Handy und Desktop, Hell und Dunkel sind gleichwertig.** Jeder UI-PR wird in allen vier Kombinationen geprüft.
- **`@postxl/ui-components` für alles Interaktive**, gestylt über `variant`/`size`. Siehe CLAUDE.md.

## 2. Tokens

### Farben (Utilities)

| Utility | Wofür |
|---|---|
| `bg-background` | Seite |
| `bg-card` + `border` | Karten, Listen-Container, Eingabeflächen |
| `bg-muted` / `bg-secondary` | ruhige Flächen: Skeletons, Foto-Platzhalter |
| `bg-tag` | Tag-Chips (`TagChip`) |
| `bg-seg` + `shadow-seg` | Segment-Schalter: Spur `bg-seg`, aktives Segment `bg-card` mit `shadow-seg` (dunkel ohne Schatten) |
| `bg-accent` | Hover-Fläche von Ghost-Buttons |
| `bg-hover` | Hover-Fläche der Rezeptzeilen (Liste, Kompakt), der Filterknöpfe und des Links „Alle Filter zurücksetzen“ (Mockup `--hover`) |
| `text-foreground` | Text, Titel, Icons in Aktionen |
| `text-muted-foreground` | Sekundärtext (Untertitel, Beschreibungen) und Meta: Zähler („14 Rezepte“), Zeiten, selbst gerenderte Platzhalter |
| `text-subtle-foreground` | nur Nicht-Text und großer Text (kein AA für kleinen Text, ≥ 3:1, Ausnahme siehe unten): Fortschrittsbalken eines pausierten Timers, Icons und Chevron der Filterknöpfe, Chevron der Gruppenköpfe, Rahmen des geöffneten Filterknopfs. Kleiner Text nur in genau zwei Fällen, die der Owner per Mockup bestätigt hat: Kopf „Kategorien“ in der Seitenleiste (12 px / 600, #246) und das Datum auf Start (13 px / 500, #242). Jeder weitere Fall braucht einen design.md-PR |
| `border-border` (Standard) / `border-border-strong` | Haarlinie (auch das ✕ im Filterknopf) / Hover- und Checkbox-Rand, aktiver Filterknopf |
| `border-divider` | leise Trennlinie zwischen Listenzeilen und Abschnitten (Mockup `--divider`, schwächer als `border`); Rezeptzeilen haben seit V3 (#229) keine Trennlinie, sie sind flach mit Hover-Fläche |
| `bg-sidebar`, `bg-sidebar-accent` | Seitenleiste, aktiver Navigationspunkt |
| `bg-primary text-primary-foreground` | **eine** Hauptaktion pro Ansicht („Neues Rezept“, „Speichern“) |
| `text-star` | Bewertungssterne |
| `bg-cat-soft`, `text-cat-ink`, `bg-cat-dot`, `border-cat-line` | Kategorie-Rollen, siehe 2.4 |

Keine eigenen Grau- oder Hex-Werte in Komponenten (`text-gray-500`, `bg-[#…]`). Fehlt eine Rolle, kommt sie als Token
hierher, nicht als Einzelwert in den Code.

Fokus-Ring (`--ring`, `--sidebar-ring`): bei voller Token-Deckkraft ≥ 3:1 auf allen Flächen, hell und dunkel
(WCAG 1.4.11), geprüft in `src/styles/focusRing.test.ts`; postxl-`ring-ring/50` halbiert die Deckkraft noch (~1,7:1, #77).

Meta-Text (Zähler, Zeiten): steht in `text-xs`/`text-sm`, also kleiner Text, für den AA ≥ 4,5:1 verlangt, und bleibt deshalb
`text-muted-foreground`. Gemessen nach WCAG 2.x mit den Token-Werten aus `theme.css` auf `background`, `card`/`popover`,
`muted`, `accent`/`hover`, `sidebar` und `sidebar-accent`: `subtle-foreground` erreicht hell 2,96–3,64:1 und dunkel
4,53–6,35:1, `muted-foreground` hell 5,55–6,83:1 und dunkel 6,55–9,18:1. Schlechtester Fall ist hell der aktive
Navigationspunkt (`bg-sidebar-accent`); `subtle` liegt dort mit 2,96:1 auch unter 3:1 und taugt dort nicht einmal für
großen Text oder Nicht-Text. Dunkel sind es `accent`, `hover` und `sidebar-accent` (alle L 0,30). Die Regel für kleinen Text
gilt in beiden Themes gleich, auch wenn `subtle` dunkel 4,5:1 erreicht. Siehe auch den Hinweis in
`src/components/recipe/IngredientLine.tsx` (#116).

Eingabe-Rahmen (`--input`, auch Rahmen und Füllung `dark:bg-input/30` der postxl-Felder und Outline-Buttons) und
`--border-strong` (gestrichelte Hinzufügen-Knöpfe, Checkbox-Rand): ≥ 3:1 gegen `background`, `card` und `popover`, hell
und dunkel (WCAG 1.4.11, #528). Hell L 0,65 (3,10–3,23:1), dunkel L 0,54 (3,17–3,67:1). Dunkle Flächen-Leiter
(L): `sidebar` 0,175 · `background` 0,19 · `card` 0,23 · `popover` 0,25 · `muted`/`secondary` 0,27 · `accent`/`hover`/
`sidebar-accent` 0,30. Geprüft in `src/styles/themeContrast.test.ts` (Text ≥ 4,5:1 auf `background`, `card`, `popover`,
`muted`, `accent`, `hover`, `sidebar`, `sidebar-accent`; Eingabe-Rahmen ≥ 3:1). Auf `muted` und den Hover-Flächen
(L 0,30) liegt `--input` dunkel darunter (3,01 bzw. 2,70:1): Eingabefelder stehen auf `card` oder `popover`.

### Radien – genau drei

| Klasse | px | Für |
|---|---|---|
| `rounded-sm` | 4 | Chips, Tags, Badges, Checkboxen |
| `rounded-md` / `rounded` | 6 | **jedes** Bedienelement: Buttons, Inputs, Textareas, Zeilen, Nav-Punkte, Segmente |
| `rounded-lg` | 8 | Karten, Fotos, Sheets, Popover, Dialoge |
| `rounded-full` | – | nur Avatare, Kategorie-Punkte, Schrittnummern, Switches, der Handy-FAB |

`rounded-xl` und größer sind auf 8 px gedeckelt; nicht verwenden. Verschachtelt: außen = innen + Abstand
(Segment-Schalter 6 + 2 = 8).

### Schrift

Inter für alles, selbst gehostet über `@fontsource-variable/inter` (kein externer Request: Datenschutz, offline in Capacitor). Die Text-Skala ist kompakt (`--text-base` 14 px). Zielbild Handy: 15 px Grundschrift; das kommt mit
dem Shell-/Detail-Issue (Override von `--text-base` unter 761 px), weil die heutigen Handy-Kopfzeilen dafür zu breit sind.

| Klasse | px | Rolle |
|---|---|---|
| `text-xs` | 12 | Badges, Chips, Meta unter Zeilen; das Tag-Symbol im Tag-Chip (`TagChip`, Auswahl, Filter) ist 14 px (`size-3.5`, `TAG_ICON_SIZE.xs`); in den 18-px-Symbolquadraten der Listen bleibt es 12 px (#686) |
| `text-sm` | 13 | Sekundärtext, Labels, Toolbar |
| `text-base` | 14 | Fließtext, Zeilentitel |
| `text-lg font-semibold` | 15 | Abschnittstitel; Zutaten und Schritte im Detail |
| `Brand` (`src/components/shell/BrandMark.tsx`) | 17 / 700, Laufweite −0,02em | Wortmarke: Seitenleiste, Handy-Kopf auf Start, Login/Registrierung; nur dort (Mockup `.brand`, #246) |
| `text-2xl font-display` | 26 / 650 | Seitentitel (genau einer pro Seite) |

Zahlen, die sich vergleichen lassen (Zeiten, Mengen, Zähler), mit `tabular-nums`. Keine weiteren Größen; Ausnahmen sind
der Koch-Modus (großer Schritttext, siehe Redesign-README, in fünf Stufen je Ansicht, #894: `CookStepText`) und die Kacheln (`RecipeTile`): Titel 17 px / 700
(Handy `text-lg`), Name der Typo-Kachel 22 px / 750 (Handy 17 px), beide nur dort. Ebenso das „+N“ auf der letzten
Galerie-Kachel im Rezept-Detail (`RecipeImages`): 20 px / 600, nur dort. Sheet- und Popover-Titel (`PanelHead`,
Mockup `.sheet-h`): 16 px / 650, nur dort. Die Tab-Leiste (`TabBar`, Mockup `.tabbar a`): Label 11 px / 500, Icon 22 px;
inaktiv `text-muted-foreground` (nicht das `subtle` des Mockups, wegen AA), aktiv `text-foreground`, nur dort (#246). Aktiver Tab:
Pill 56×32 `bg-sidebar-accent` (`rounded-full`) hinter dem Icon, wie der aktive Eintrag der Seitenleiste; blendet in
200 ms ein (wächst aus der Mitte), ohne Animation bei reduced-motion, kein Gleiten zwischen den Tabs (#629). Außerdem: Eingabefelder auf Touch 16 px (`pointer: coarse`, sonst zoomt
iOS beim Fokus). Das regelt eine zentrale Regel in `styles.css`, keine Klassen pro Feld; sie gilt auch bei der geplanten Handy-Grundschrift 15 px. Felder mit `text-xl` und größer
behalten ihre Größe.

### Abstände

Tailwind-Skala in 4-px-Schritten. Üblich: `gap-2` (8) in Zeilen, `gap-3`/`p-3` (12) in Karten, `gap-6` (24) zwischen
Abschnitten, Seitenrand `px-4` Handy / `px-6` Desktop. Trennlinien in Karten sind eigene Haarlinien mit 12 px Einzug,
**nie** `border-t` auf einer abgerundeten Zeile (die Linie biegt sich an den Enden hoch).

### Schatten

Flächen haben keinen Schatten (`shadow-xs`/`shadow-sm` sind bewusst leer). Nur schwebende Ebenen – Popover, Sheet,
Dialog, FAB – nutzen `shadow-md` oder größer.

### 2.4 Kategoriefarbe

Der Nutzer wählt **eine** Farbe pro Kategorie (Entscheidung Kolja, 29.10.2026). Daraus berechnet ein reines
TS-Util (`src/lib/categoryColor.ts`, eigenes Issue) vier Rollen pro Theme: Helligkeit fest, Sättigung gedeckelt,
Farbton bleibt (OKLCH). So ist jede Nutzerfarbe lesbar.

| Rolle | Einsatz | Hell L / max C | Dunkel L / max C |
|---|---|---|---|
| `dot` | Punkte, Swatches | 0,62 / 0,17 | 0,70 / 0,15 |
| `soft` | Chip-, Kachel-, Gruppenkopf-Fläche | 0,955 / 0,035 | 0,30 / 0,045 |
| `ink` | Text/Symbol auf `soft`, Kategorie-Label | 0,46 / 0,13 | 0,86 / 0,10 |
| `line` | Rahmen (die 2-px-Linie an Gruppen nutzt seit V3 #229 `dot`, wie im Mockup) | 0,84 / 0,08 | 0,50 / 0,09 |

- Spezifikation des Utils (Entscheidung: `docs/decisions/0002-category-colors.md`): Eingabe beliebige Hex-Farbe,
  Ausgabe `{ light, dark }` je mit den vier Rollen als sRGB-Hex. Ungültige Eingabe sowie Schwarz/Weiß/Grau
  (Chroma < 0,02) → neutrale Werte (die Defaults in `theme.css`). Ein Backend-Override `colorLight`/`colorDark`
  ist für das jeweilige Theme die Eingabe statt `color` und wird genauso normalisiert, für alle vier Rollen (ADR 0002), damit auch
  ein Override lesbar bleibt. Eine eigene Eingabe für Overrides gibt es im UI nicht. Tests: 14 Testfarben inkl. Navy, Blassgelb, Neongrün;
  Kontrast `ink` auf `soft` ≥ 4,5:1, `dot` gegen `background` ≥ 3:1.
- Angewendet wird das Ergebnis als CSS-Variablen auf dem Kategorie-Element: Dort stehen beide Varianten als
  `--cat-<rolle>-l` / `--cat-<rolle>-d` (z. B. `--cat-soft-l`, `--cat-soft-d`), und eine generische Regel in
  `styles.css` (`[data-cat]`, `.dark [data-cat]`) wählt daraus `--cat-<rolle>`. So braucht ein Theme-Wechsel kein
  Re-Render. Die Utilities `bg-cat-soft` usw. greifen `--cat-<rolle>` auf. Das ist die **einzige erlaubte
  Inline-Style-Ausnahme** (nur diese acht Variablen). Keine CSS Relative Color Syntax (ältere WebViews).
- Ohne Kategorie gelten die neutralen Defaults aus `theme.css` – das ist ein normaler, kein Fehlerzustand.
- Farbwahl: 12 im Farbton verteilte Vorschläge, eigene Farbe möglich, Hinweis bei < 20° Abstand zu einer vorhandenen.

## 3. Struktur und Navigation

- **Desktop/Tablet (ab 761 px):** linke Seitenleiste (`bg-sidebar`): oben „Neues Rezept“ (primary), dann die Ziele,
  dann „Kategorien“ (Punkt, Name, bei fremden das Zeichen `Users`, Anzahl), unten Profil (Avatar). Einklappbar auf 64 px mit Tooltips. Unter 1024 px
  startet sie eingeklappt; eine selbst gewählte Einstellung (pro Gerät gemerkt) hat Vorrang (#222). Kopfzeile: Titel
  oder Breadcrumb, Seitenaktionen, Timer-Knopf.
- **Handy (bis 760 px):** Tab-Leiste unten (Icon + Label) mit fünf Tabs: Start, Rezepte, Planer, Einkauf und rechts
  **Profil**, dessen Icon der Avatar in Icon-Größe ist (22 px, Initiale als Rückfall; #537). Gruppen haben am Handy
  keinen Tab, sie liegen im Profil (Daniel, 16.12., #672). Profil ist aktiv auf
  `/profile`, seinen Unterseiten `/categories` und `/glossary` und am Handy auch auf `/groups` und `/groups/:id`;
  `/groups` hat dort den Zurück-Pfeil zum Profil, eine Gruppenseite zu `/groups`. Kopfzeile mit Titel, Aktionen und Timer-Knopf,
  **kein Avatar** (Unterseiten haben links den Zurück-Pfeil). Höhe der Kopfzeile: Handy 48 px, Desktop 60 px, jeweils
  plus `env(safe-area-inset-top)` (`--site-nav-h`, Entscheidung Kolja, #629).
  Der Profil-Tab (Handy) bzw. der Profil-Eintrag unten in der Seitenleiste führt zur Profilseite `/profile` (#245):
  Kopf mit Avatar und Name (ohne Rezeptzahl bis B19), „Darstellung“ mit Segment „Design“ (Hell/Dunkel/System),
  „Gruppen ›“ (Handy und Desktop, #672), „Kategorien ›“. Im Kopf neben „Bearbeiten“ steht „Abmelden“ als Outline-Button in Rot (nur REST, #685);
  „Passwort ändern…“ ist eine Zeile im Bearbeiten-Dialog (gesperrt bei ungespeicherten Änderungen, „Erst speichern
  oder verwerfen“) und öffnet den Passwort-Dialog bzw. das Bottom-Sheet (#579). Wake-Lock bleibt auf der Rezeptseite (Daniel, 15.11.2026).
  `/profile` ist eine Hauptseite (kein Zurück-Pfeil, Handy-Titel „Profil“);
  Elternseite von `/categories` und `/glossary` ist das Profil. „Neues Rezept“ ist der runde FAB unten rechts über der Tab-Leiste.
  Auf einer geöffneten Einkaufsliste steht dort das Plus „Hinzufügen“ (#859): „Neuer Artikel“, „Aus Rezept“, „Aus dem Plan“; ab 761 px
  ist es ein Outline-Button „+ Hinzufügen“ in der Leiste über der Liste. Weitere runde Knöpfe stapeln sich darüber (`FloatingButtons`).
- **Nur echte Ziele zeigen** (Kolja/Lead, 29.10.2026): heute Start (`/`), Rezepte (`/recipes`), Planer (`/planner`,
  #672), Einkauf (`/shopping`, #823; aktiv auch auf einer Liste) und Gruppen (`/groups`, #495; aktiv auch auf einer Gruppenseite, am Handy nur über das Profil), auf dem Handy
  dazu Profil (#537). Keine Platzhalter-Einträge.
- **Zurück folgt dem Verlauf;** ohne Verlauf (Direktlink) zur logischen Elternseite (Rezept → Rezepte).
- **Ein Filter filtert nur**, er navigiert nie. Zur Kategorie-Seite führen Seitenleiste, Start-Kacheln und
  „Öffnen ›“ am Gruppenkopf.
- **⋯-Menü („Weitere Aktionen“) nur ab zwei Einträgen**, auf Handy und Desktop (Kolja, 15.12.2026, #520). Eine
  einzelne Aktion steht direkt als Icon-Button mit Tooltip und `aria-label` da; ein An/Aus als Toggle mit
  `aria-pressed`. In der Rezeptansicht hat ⋯ seit „Als Datei exportieren“ (#646) fast immer mindestens zwei Einträge;
  nur wer das Rezept allein über eine Gruppe sieht (#600), bekommt am Desktop ohne Offline-Modus den Export als Icon-Button.
  Löschen als Icon-Button: Ghost, `Trash2`, im Ruhezustand wie die anderen Kopfzeilen-Icons, rot (`text-destructive`, Fläche
  `bg-destructive/10`) erst bei Hover. Einträge im ⋯ haben alle links ein Icon (`size-4`, `gap-2`), keine leere
  Einrückung; An/Aus-Einträge zeigen ihren Zustand rechts als kleinen Schalter, an wie aus sichtbar
  (`menuitemcheckbox` mit `aria-checked`, Menü bleibt nach dem Umschalten offen).
- **Teilen-Dialog:** oben der Segment-Schalter „Personen und Gruppen“ · „Einladungslink“ · „Öffentlicher Link“ (#874),
  Betrachter sehen ihn nicht. Bei Kategorien ebenso (#882), nur für den Besitzer. Links gelten sofort, darum steht unten nur „Schließen“, solange an Personen und Gruppen
  nichts geändert ist. Ein Wechsel der Art verwirft nichts. „QR-Code“ je Link zeigt einen auf dem Gerät erzeugten Code, in
  jedem Design dunkel auf hell, am Handy so breit wie das Sheet (#875). Unter den Personen zeigt „Über Kategorien“ (#880)
  Besitzern und Bearbeitern, welche geteilten Kategorien das Rezept weitergeben, ohne deren Namen und ohne Aktion; je
  Zeile steht, wie man es beendet.

## 4. Seitentypen

- **Liste (Rezepte, Kategorie):** volle Breite, keine Filter-Spalte. Zeile 1 Suche · Sortierung · Ansicht
  (Kompakt / Detailliert = Standard / Kacheln); Zeile 2 Filterleiste mit Facetten-Knöpfen (Wert im Knopf, eigenes ✕;
  Desktop Popover, Handy Sheet); Zeile 3 Trefferzahl · „Alle Filter zurücksetzen“. Gruppiert nach Kategorie mit
  2-px-Linie in `cat-dot` („Ohne Kategorie“: `border`) und Sticky-Kopf (Chevron, Farbpunkt, neutraler Name 600,
  Anzahl muted; „Öffnen ›“ am Desktop erst bei Hover/Fokus, auf Touch immer); „Ohne Kategorie“ zuerst und eingeklappt.
  Rezeptzeilen flach ohne Rahmen, eine Meta-Zeile (Gesamtzeit „1 h 30 min“, ★, „von <Name>“).
  **Trefferzahl nennt nur, was bekannt ist** (`ResultCount`): „N Rezepte“ = sichtbare Rezepte („1 Rezept“), solange
  weitere Seiten ausstehen „N+ Rezepte“. Kein „x von y“, bis der Server eine Gesamtzahl liefert (B16). Beim Laden,
  bei Fehler und bei „0 + weitere Seiten“ bleibt der Platz leer (unsichtbar, `aria-hidden`), damit der Kopf nicht springt.
  Kategorie-Punkte (Zeilen, Kacheln, überall) haben auf dem Desktop **je Punkt** einen `Tooltip` mit dem
  Kategorienamen, „+N“ nennt die übrigen; wie die Zugriffs-Icons daneben. Trefferfläche größer als der Punkt.
- **Detail:** Desktop Bild links / Infos rechts, darunter Zutaten (2/5) und Schritte (3/5). Ohne Foto rückt der Text
  nach oben, kein leerer Rahmen. Zeitangaben in Schritten werden Timer-Chips.
- **Editor:** eine Spalte Inhalt, rechts Bilder, Notizen, Quelle. Zutatenzeile Desktop: Menge · Einheit · Zutat ·
  Zusatz · `⋮`; Handy: lesbare Zeilen, Bearbeiten im Sheet.
- **Planer, Woche** (Konzept `#/planner`, #861): Desktop 7 Tagesspalten ohne Linienraster, links schmal die Slots
  des Plans (#845): Icon in Slotfarbe (`text-cat-dot`, dekorativ), daneben der Name. Bei mehreren Plänen teilen
  gleichnamige Slots eine Zeile; Einträge ohne Slot stehen in einer letzten Zeile „Überlegungen“
  ohne Plus, nur wenn es welche gibt (#847); in der Tagesliste unter eigener Zwischenüberschrift.
  Ein Eintrag ist eine Karte (`rounded-lg border bg-card`, kein Schatten): Foto 16:10 randlos, Name `text-sm` 500 mit
  höchstens 3 Zeilen, unten der Kategoriepunkt. Die ganze Karte ist der Link, „⋯“ (Hover, Fokus, auf Touch immer)
  bearbeitet. Ohne Foto entfällt der Bildteil; lädt es nicht, bleibt er als grauer Platzhalter stehen, damit nichts
  springt. Mehrere Einträge stehen untereinander, nur der erste mit Foto, ab 3 „+n weitere“. Ein leerer Slot ist ein
  gestricheltes Feld mit Plus, ganz klickbar. Handy (und Tagesliste unter dem Monat): klebender Tageskopf, je Eintrag
  eine Zeile aus `RecipeThumb` (36 px), Slot mit Icon in `text-xs`, Name und Kategoriepunkt; leer ein gestricheltes
  36-px-Quadrat mit Plus und „Abend planen“. Tage gedämpft, heute kräftig mit der Marke „Heute“ (`bg-foreground`,
  `rounded-sm`). Freitext und „Kein Zugriff“ ohne Foto. Fotos laden erst in Bildschirmnähe (`lazy`).
  Monat (#851): je belegtem Slot sein Icon in Slotfarbe, höchstens 3, dann „+n“; Überlegungen zuletzt als neutrales
  Icon (`Lightbulb`), kein Kategoriepunkt. Desktop je Slot eine Zeile mit dem ersten Eintrag („+n“ = nicht gezeigte
  Einträge), Handy nur die Icons unter dem Datum („+n“ = weitere Slots).
  Kopf: Woche/Monat · „Heute“, rechts ‹ Zeitraum ›, „Einkaufsliste erstellen“ (#862; nur Icon am Handy und unter
  1024 px, in der Monatsansicht nicht) und „⋯“ mit „Woche kopieren …“ (nur Woche) und „Slots verwalten …“; am Handy
  steht der Zeitraum in einer zweiten Zeile.
  Woche kopieren (#852): „Plan“ und „Zielplan“ (Standard derselbe). In einem anderen Plan landen Einträge im
  gleichnamigen Slot; der Dialog nennt vorher, wie viele mangels Slot zu Überlegungen werden.
  Haben die Pläne andere Slots, führt „Weiter“ zu „Einträge zuordnen“ (#853, `CopyAssignment`): je Tag Quelle links und
  Ziel rechts (am Handy darunter), vorbelegt nach Slotnamen. Verschieben durch Ziehen (Touch: gedrückt halten) oder
  Eintrag wählen, dann das Ziel; die Ziele sind dann gestrichelt, die Leiste oben sagt jeden Schritt an.
  Planfilter (#900): „Alle“, „Ich“ und Gruppen, frei kombinierbar im Segment-Look; ab zwei Gruppen ein Menü mit Häkchen,
  das offen bleibt, der Knopf zeigt „WG“ bzw. „2 Gruppen“. Dialoge wählen dagegen genau einen Plan (`PlanFilter`).
  „Slots verwalten“ (#848): oben der Plan, darunter die Slots mit Griff, Icon, Name und „⋯“ (Bearbeiten, Nach oben,
  Nach unten), dann „Slot hinzufügen“. Das Formular (Symbol, Name, Farbe) ersetzt im selben Dialog bzw. Sheet die Liste.
  Farben nur aus der Palette, für Screenreader mit Namen; kein „Kein Symbol“. Jede Änderung gilt sofort, ohne eigenes
  Speichern der Liste; eine nicht gespeicherte Reihenfolge springt zurück und sagt es. Löschen (#849) fragt an derselben
  Stelle nach; bei Einträgen mit Wahl „In anderen Slot verschieben“ (vorausgewählt) oder „Einträge aus dem Plan
  entfernen“ (`destructive`). Der letzte Slot bleibt, das Menü sagt warum.
  Ein Slot kann eine ungefähre Uhrzeit haben (#850): „~16 Uhr“ in normaler Stärke hinter dem Namen, überall wo er mit Icon steht.
  Hat er Standard-Portionen, füllt „Einplanen“ damit vor, bis die Zahl von Hand geändert ist.
- **Start:** Kategorie-Kacheln (`bg-cat-soft`), „Zuletzt bearbeitet“ als Kacheln; muss ohne die Blöcke aus B4–B6
  vollständig wirken. Die Kategorie-Kacheln stehen auf dem Desktop im Auto-Fill-Raster, alle. Am Handy stehen sie im
  2-Spalten-Raster mit höchstens 6 Kacheln (Kolja, 16.12., #631). Bei mehr als 6 Kategorien kommen die ersten 5 und
  als 6. Kachel der Button „+N weitere“: neutral (`bg-muted`), keine Kategoriefarbe. Er klappt alle auf, darunter
  steht rechtsbündig „Weniger anzeigen“. Der Zustand gilt nur im Speicher.
- **Geteilte Kategorien (#878):** stehen zwischen den eigenen, in der Reihenfolge der Person. Fremde tragen in
  Seitenleiste, Kacheln und Chips das Zeichen `Users`, in Filter und Gruppenköpfen „von Anna“ hinter dem Namen. In
  „Kategorien“ und auf der Kategorieseite kommt die Rolle dazu: „von Anna, du kannst bearbeiten“. Statt Bearbeiten und
  Löschen gibt es „Kategorie verlassen“.
  Vor dem Hinzufügen steht an geteilten Kategorien „Sehen dann auch: Anna, Familie“. Wo nur andere entfernen dürfen,
  bleibt der Haken und ist gesperrt, mit dem Grund darunter. „Nur für dich sichtbar“ (`EyeOff`) markiert in der eigenen
  geteilten Kategorie Rezepte, die sich nicht weitergeben lassen; die Erklärung steht über der Liste (#885).
  „Teilen“ gibt es nur für den Besitzer, auf der Kategorieseite und im ⋯-Menü unter „Kategorien“ (#879). Der Dialog hat
  Rahmen und Personenliste des Rezept-Dialogs. Wird ein Bearbeiter entfernt, steht über „Speichern“, dass seine Rezepte
  aus der Kategorie verschwinden. Scheitert ein Teil, nennt der Dialog, wer nicht gespeichert ist, und zeigt den Stand des
  Servers.

## 5. Zustände

Jede Ansicht hat alle vier; ein PR ohne sie ist nicht fertig.

- **Laden:** `Skeleton` aus `src/components/Skeleton.tsx` (Shimmer wie im Mockup, Token `--skel`, steht bei
  `prefers-reduced-motion` still) in der Form des Inhalts (Zeilen mit Textbalken, Kacheln), kein Vollbild-Spinner.
  `Loader` nur in Buttons während einer Aktion.
- **Bausteine:** `EmptyState` und `ErrorState` aus `src/components/StateCard.tsx`; keine eigenen Leer- oder
  Fehlertexte daneben bauen.
- **Leer:** Leerzustand-Karte wie im Mockup (`#/states`): Icon im Kreis, Titel, ein Satz, höchstens eine Aktion
  (Daniel, 2026-11-13: Mockup gilt; vorher „kein großes Icon“).
- **Keine Treffer (Filter):** „Keine Rezepte gefunden“ / „Lockere die Filter oder such nach etwas anderem.“ +
  „Filter zurücksetzen“; nur Suche: „Nichts gefunden für „…““ / „Prüf die Schreibweise oder setz die Filter zurück.“
  (Mockup). Mit Suchtext bleibt der Hinweis auf den Zutaten-Filter als zweite Zeile (Ausnahme von „ein Satz“). Erst,
  wenn keine Seiten mehr ausstehen. Filtert der Client über geladene Seiten und es kommen noch welche, eine
  Skelett-Zeile statt Leer-Text (`RecipeList.tsx`).
- **Fehler:** `ErrorState`, neutrale Karte wie im Mockup (`#/states`) mit Icon, Satz und „↺ Erneut versuchen“, kein
  roter Alert (Daniel, 2026-11-13). Nachladen fehlgeschlagen: kompakte Karte unter der Liste.
  Aktion fehlgeschlagen: `toast`.
- **Kein Zugriff / nicht gefunden:** eigene Seite mit Weg zurück (`NotFound.tsx`).

## 6. Formulare

- Labels über dem Feld (`Label`), Hilfetext darunter in `text-sm text-muted-foreground`.
- Validierung beim Verlassen des Feldes, Fehlertext unter dem Feld in `text-destructive`, kein roter Rahmen allein.
- Editor speichert automatisch; Status („Gespeichert“) still in der Kopfzeile, kein Toast pro Speichern.
- Fokus: nur der `ring`-Rand, kein zusätzlicher Ring (siehe `styles.css`).

## 7. Handy und Touch

- Tippflächen mindestens 40 × 40 px auf **allen Touch-Geräten** (`touch:` = `pointer: coarse`, auch Tablet), gemessen
  an der klickbaren Fläche, nicht am Symbol (Icon-Buttons `size="icon"`). Mit Maus bleibt die Dichte. Layout hängt an
  der Breite (`phone:`), Tippflächen und Eingabe-Schrift an `touch:` (Daniel, 2026-11-13, Phase 6).
- Kopfzeilen-Buttons am Handy: sichtbar 40 px, Trefferfläche 44 px über ein unsichtbares `::after` (`HEADER_HIT`,
  `src/components/shell/headerHit.ts`); neue Buttons in der Kopfzeile bekommen es auch (#629).
- Eingabefelder auf Touch mit 16 px (sonst zoomt iOS beim Fokus); Zoomen der Seite nie sperren.
- Feste Leisten unten (Tab-Leiste, FAB, Sheets) halten `env(safe-area-inset-bottom)` frei; Sheets in
  `dvh`, ihre Aktionen bleiben über der Bildschirmtastatur.
- Unterseiten mit eigener Abschluss-Aktion (Editor „Fertig“, Koch-Modus) zeigen auf dem Handy keine Tab-Leiste.
- Koch-Modus (#894): Neben der Zutatenspalte (ab 1024 px) stehen Ansicht/Schriftgröße und Fußleiste nur beim
  Anleitungsbereich, die Spalte reicht bis unten. Zurück/Weiter sind reine Chevrons mit Label und Tooltip. „Ganze
  Anleitung“ zeigt alle Schritte ohne Fußleiste, Fortschritt und Blättern.
- Popover mit Inhalt (Filter, Timer, Formulare) werden auf dem Handy zu Bottom-Sheets mit Griff und Titel linksbündig
  (`BottomSheet` auf `vaul`, `PanelHead`). Geschlossen wird durch Wischen nach unten (am Griff oder am Inhalt, wenn der
  ganz oben steht) oder einen Tipp daneben; ein ✕ ist nicht zu sehen, „Schließen“ gibt es nur für Screenreader und
  Tastatur (Kolja, 16.12.2026, #655). Ausnahme Timer: Die Seite daneben bleibt bedienbar, ein Tipp dort schließt nicht,
  deshalb behält er das ✕ rechts (Ghost-Button 30 px, auf Touch 40 px), wie das Timer-Popover am Desktop.
  Listen- und Menü-Sheets (`expandable`) öffnen höchstens halb hoch und lassen sich auf 80 % ziehen; Formulare sind so
  hoch wie ihr Inhalt. Was im Sheet selbst gezogen wird (Regler, Räder, Bildausschnitt, Reihen zum seitlichen Scrollen),
  bekommt `data-vaul-no-drag`; wo der Inhalt fast nur daraus besteht oder eine Eingabe verloren ginge (eingefügter
  Text, angehakte Rezepte), zieht nur der Griff (`handleOnly`).
  Filter-Sheets haben unten „Zurücksetzen“ und „Anzeigen“ wie im Mockup (Daniel, 2026-11-13).
- Menüs: Desktop Dropdown, Handy Bottom-Sheet (`ResponsiveMenu`, Daniel, 16.12.2026, #597). Sheet-Zeilen über die volle
  Breite, mindestens 48 px hoch, Icon links, Löschen in der Fehlerfarbe, die getroffene Wahl mit ✓ rechts; Umschalter
  behalten den Schalter aus §3, der auch „aus“ zeigt. Eine Auswahl schließt das Sheet und läuft erst danach. Umschalter
  und Mehrfachauswahl lassen es offen. Einzige Ausnahme ist das Sortiermenü der Liste: Es gibt es nur am Desktop, am
  Handy steht dafür „Sortieren & Ansicht“.
- Horizontal scrollen nur für die Filterleiste und Chip-Reihen, nie für Inhalt.
- Kein Hover-only: alles, was ein Tooltip erklärt, braucht ein Label oder ist selbsterklärend.
- Auf Touch keine Tooltips, keine Hover- und keine Fokus-Hervorhebung (Kolja, 2026-12-15, #519). Tooltips laufen über
  `src/components/Tooltip.tsx`; ein angetippter Menü- oder Select-Eintrag bleibt nicht hinterlegt (postxl-Einträge über
  die Regel in `styles.css`, eigene `focus:`-Klassen mit `touch:[&:focus:not(:focus-visible)]:`-Gegenstück; ein
  Eintrag mit Tastaturfokus bleibt hinterlegt).
- Auf Touch kein Fokusring, auch nicht bei `focus-visible`; Eingabefelder behalten ihren Rahmen (Kolja,
  2026-12-18, #761). Nach dem Tippen auf der Bildschirmtastatur zählt der Browser einen von Radix gesetzten Fokus als
  Tastaturfokus. Eine globale Regel in `styles.css` (`@media (pointer: coarse)`, `:focus` außer Textfeldern) nullt Ring
  und Outline, keine Einzelkorrekturen; Schatten bleiben. Checkbox, Radio, Datei- und Farbwähler zählen als Bedienelemente
  (der Ring, den ein verstecktes Datei- oder Farbfeld an Label oder Farbfeld zeichnet, fällt mit weg). Bewusst in Kauf
  genommen: Mit externer Tastatur am Handy oder Tablet zeigen Bedienelemente keinen Fokus.

## 8. Text und Ton

- Deutsch, Du-Form, kurz, keine Ausrufezeichen, keine Emojis in UI-Texten (Kategorie-Symbole ausgenommen).
- Buttons sagen, was passiert: „Speichern“, „Kopie erstellen“, nicht „OK“.
- Zeiten „45 min“ / „1 h 30 min“, Bewertung mit Komma („4,5“), Mengen ohne unnötige Nullen („0,5“, nicht „0,50“).
  Ausnahme Arbeitszeit-Filter: Grenze immer in Minuten („≤ 90 min“ im Feld und im Filterknopf), weil Regler und Feld
  in Minuten arbeiten.
- Rollen: „Besitzer“, „Bearbeiter“, „Betrachter“ (Personenform, auch im Zugriff-Filter).

## 9. Do / Don't

| Do | Don't |
|---|---|
| Kategorie als Punkt/Chip/Linie (`bg-cat-dot`, `bg-cat-soft text-cat-ink`) | Kategoriefarbe als große Vollfläche oder Textfarbe auf Weiß |
| Neutral für Bedienelemente (siehe `SELECTED_CHIP` in `src/components/list/filters/DurationFilter.tsx`) | Lila oder eine andere Markenfarbe für Auswahl, Links, Fokus |
| Eine `primary`-Aktion pro Ansicht, Rest `outline`/`ghost` | Mehrere schwarze Buttons nebeneinander |
| `rounded-md` für Controls, `rounded-lg` für Karten | `rounded-xl`, `rounded-2xl`, Pillen-Buttons |
| Haarlinie + `bg-card` | Schatten auf Karten |
| `Tooltip` aus `src/components/Tooltip.tsx` | `title=""`, postxl-`Tooltip` direkt |
| Text-Tokens (`text-sm`) | `text-[13px]` für normalen Text |
