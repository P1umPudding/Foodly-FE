# Konflikterkennung beim Speichern von Rezepten (#558)

> **Ziel (Kolja, 15.12.):** Eine Änderung an einem Rezept, das inzwischen woanders geändert wurde, überschreibt es nicht
> mehr still, sondern wird als Konflikt gemeldet. Nur Erkennung, kein Zusammenführen. Backend: #557
> (Stortox/foodly-backend v0.3.0) ist auf Prod: `PUT /recipes/{id}` nimmt optional `baseUpdatedAt` (RFC 3339) und
> antwortet bei Abweichung mit **409 `STALE_RECIPE`**; ohne das Feld „last write wins“ wie bisher.

## Context
- Offline-Warteschlange (`src/api/offline/queue.ts`): ein 4xx beim Hochladen wird zum Konflikt-Eintrag (`rejected`,
  `conflicts.ts`), die Warteschlange läuft weiter, das Event `conflict` lässt den Editor verwerfen und neu laden (#392,
  #427). Ein 409 aus der Warteschlange läuft also schon durch diesen Weg.
- **Online** (Live-PUT, mit oder ohne Offline-Modus) wird ein 4xx heute nur geworfen: Autosave zeigt „Fehler“ mit
  „Erneut versuchen“. Mit 409 würde das endlos scheitern. Der Akzeptanztest „im Editor gespeichert → Konflikt-Eintrag,
  Editor lädt Serverstand“ verlangt daher, dass auch ein Live-409 zum Konflikt-Eintrag wird.
- `toLocalRecipe` (Antwort eines Offline-Schreibvorgangs, auch im Cache) setzt heute `updatedAt: now`. Dieser Stempel
  hat nie den Server gesehen; als Basis geschickt ergäbe er sofort einen Konflikt gegen uns selbst.

## Verhalten

### Wire / API
- `protocol.ts`: `UpdateRecipe = CreateRecipe & { baseUpdatedAt?: string }` (nur PUT; create/copy unverändert).
- `foodly.updateRecipe(id, input, { signal, baseUpdatedAt })`. Das Feld wird nur gesendet, wenn eine Basis bekannt ist
  (ohne `updatedAt`, z. B. alte Cache-Einträge oder `null`: kein Feld, „last write wins“).
- Mock (`recipes.update`): dieselbe Prüfung. Basis gesetzt und `Date.parse` ≠ `Date.parse(existing.updatedAt)` →
  `ApiError(409, 'STALE_RECIPE')`; unparsbar → `ApiError(400)`; ohne Basis oder ohne gespeicherten Stempel kein Check.
- Backend (#557): `updated_at` ändert sich nur beim Rezept-PUT, nicht bei Bewertung/Notizen; eine eingereihte Bewertung
  vor einem Update erzeugt also keinen Konflikt.

### Nur Server-Stempel als Basis
- `toLocalRecipe`: `updatedAt: base ? base.updatedAt : null` statt `now`. Eine lokale Kopie trägt so nie einen Stempel,
  den der Server nicht kennt (ohne Cache-Kopie bzw. bei offline angelegten Rezepten: `null` = keine Basis). Folge:
  Offline springt ein lokal bearbeitetes Rezept unter „Zuletzt bearbeitet“ erst nach dem Hochladen nach oben.
- Nach **jedem** erfolgreichen Upload (update oder create) bekommt die Cache-Kopie den `updatedAt` der Antwort, auch
  wenn noch Änderungen warten (dann nur der Stempel, der lokale Inhalt bleibt). Ein Neustart liest damit immer den
  letzten bekannten Server-Stempel.
- Der Editor merkt sich `loaded.updatedAt` und übernimmt nach jedem erfolgreichen Speichern ein nicht-leeres
  `result.updatedAt` (offline: der Stand des Caches).

### Warteschlange
- `update`-Op speichert `base?: string`. Beim Zusammenfassen (`enqueueOp`) bleibt die **erste** (älteste) Basis; in ein
  `create` gemergt gibt es keine Basis.
- Nach erfolgreichem Upload einer `update`- oder `create`-Op bekommen **alle** folgenden `update`-Ops desselben Rezepts
  den `updatedAt` der Antwort (gespeichert, übersteht einen Neustart). Sie bauen auf dem lokalen Stand auf, der diese
  Änderung schon enthält.
- **Eigene Stempel** (nur im Speicher, für einen offenen Editor): Jedes eigene erfolgreiche Speichern (live oder
  Upload) merkt sich je Rezept `Basis (oder keine) → neuer updatedAt`. Die Basis eines Aufrufers wird über diese Kette
  aufgelöst: beim Live-PUT direkt davor, beim Einreihen **im serial-Schritt von `enqueue`** (wie die Temp-Id-Aliase),
  damit ein Upload, der zwischen Aufruf und Einreihen fertig wird, nicht übersehen wird. Grund: Der Editor hält offline
  den alten Stempel; nach dem Hochladen wäre das nächste Speichern sonst ein Konflikt gegen uns selbst. Das deckt auch
  ein offline angelegtes Rezept ab (keine Basis → Stempel aus der create-Antwort). `resetQueueState` leert die Kette.

### Konflikt
- Text für `STALE_RECIPE` (per Code, nicht Nachricht): „Das Rezept wurde inzwischen an anderer Stelle geändert.“ – im
  Eintrag (`message`) und damit im Toast der Shell.
- Warteschlange: über `rejected` (Eintrag, Cache-Kopie weg, Warteschlange läuft weiter). Bei `STALE_RECIPE` einer
  `update`-Op werden die folgenden `update`-Ops desselben Rezepts (gleiche veraltete Basis, sie würden ebenso
  scheitern) mit entfernt; der Eintrag trägt den Inhalt der letzten (PUT ersetzt alles). Ein Eintrag statt mehrerer.
- **Live-PUT mit 409 `STALE_RECIPE`**: `updateRecipe` legt denselben Eintrag an (`recordConflict` in `queue.ts`: lädt
  die Konfliktliste des Nutzers erst, baut den Eintrag wie `rejected`, ändert die Warteschlange nicht, entfernt die
  Cache-Kopie), sendet das Event `conflict` und wirft danach weiter. Der Editor verwirft wie bei #392/#427 (Signal
  abgebrochen, Autosave reset, Hinweis, Neuladen vom Server); der Fehler wird wegen des abgebrochenen Signals ignoriert.
  Scheitert das Speichern der Liste (IndexedDB), kommt das Event trotzdem. Andere 4xx online bleiben wie heute.

### Bekannte Grenze
Konflikt-Einträge eines Live-409 werden auch ohne Offline-Modus im Gerätespeicher (IndexedDB) abgelegt, damit das Profil sie zeigt.
Ein PUT, den der Server angenommen hat, dessen Antwort aber verloren ging (`NetworkError`), wird eingereiht und mit
der alten Basis wiederholt → Konflikt gegen die eigene Änderung. Sicher (Eintrag mit „Meine Änderung kopieren“), aber
lästig; ein Vergleich mit dem Serverstand wäre der nächste Schritt, falls das in der Praxis auftritt.

## Nicht im Umfang
Zusammenführen, Anzeigen der fremden Änderung, Konflikte bei Bewertung/Kategorien/Löschen, Live-Bearbeitung.

## Tests
- `queue.test.ts`: Zusammenfassen behält älteste Basis; create-Merge ohne Basis; nach Upload übernimmt die folgende Op
  den neuen `updatedAt` (auch nach create); Stempel-Kette im enqueue-Schritt; Stale-Ablehnung nimmt Folge-Ops mit.
- Mock (`write.test.ts`): 409 bei abweichender Basis, 200 ohne/mit passender Basis, 400 unparsbar.
- `index.offlineWrite.test.ts`: offline bearbeitet, serverseitig (Mock direkt) geändert, Upload → Eintrag mit Text,
  nächste Op läuft weiter. Ohne bekannten `updatedAt` kein `baseUpdatedAt` im PUT-Body (REST).
- Tests, die „woanders ändern“, setzen den `updatedAt` des Mock-Rezepts ausdrücklich (Millisekunden-Stempel).
- Editor (Mock): zwei Autosaves nacheinander → beide ok; Mock direkt geändert, dann Autosave → Konflikt-Eintrag mit
  Text, Editor zeigt Serverstand.
