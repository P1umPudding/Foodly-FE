# 0011 — Lizenz: PolyForm Noncommercial 1.0.0

Status: angenommen von Kolja und Daniel mit dem Merge von PR #902 (#895, Wunsch von Daniel, 2026-12-24). Beide müssen
zustimmen, weil beide Code beigetragen haben.

## Kontext

Das Repo ist öffentlich und stand unter AGPL-3.0. Die erlaubt jedem auch den kommerziellen Vertrieb, solange der
Quellcode offen bleibt. Ein kommerzielles Angebot soll den Rechteinhabern vorbehalten sein, der Code aber einsehbar
bleiben.

## Entscheidung

- Das Frontend steht unter der PolyForm Noncommercial License 1.0.0
  (<https://polyformproject.org/licenses/noncommercial/1.0.0>): Lesen, nicht-kommerzielles Nutzen, Ändern und Weitergeben
  sind erlaubt, alles Kommerzielle braucht die Erlaubnis der Rechteinhaber.
- `LICENSE` enthält den offiziellen Text unverändert, davor die `Required Notice`, die bei jeder Weitergabe mitgehen
  muss. `package.json` nennt den SPDX-Bezeichner `PolyForm-Noncommercial-1.0.0`, die Seite „Über / Lizenzen“ zeigt den
  Text aus derselben Datei.
- Keine Lizenzköpfe in den Quelldateien. Das Backend hat eine eigene Lizenz und ist nicht betroffen.

## Folgen

- Foodly ist damit „source-available“, kein Open Source im Sinne der OSI.
- Der Wechsel wirkt nicht zurück: Bereits unter AGPL-3.0 veröffentlichte Stände bleiben für alle, die sie erhalten
  haben, unter AGPL-3.0 nutzbar, auch kommerziell.
- Fremdbestandteile behalten ihre Lizenz (z. B. `assets/*/LICENSE`, `src/content/licenses.json`, npm-Pakete).
- `@postxl/ui-components` (1.8.2) steht unter der „PostXL Non-Commercial License“. Für ein kommerzielles
  Foodly-Angebot brauchen auch wir eine kommerzielle Lizenz der PostXL GmbH, oder die Bibliothek muss ersetzt werden.
