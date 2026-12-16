# Passwort ändern (#579)

Backend: `POST /api/v1/auth/password` (Stortox/foodly-backend#24, v0.3.0, `resources/md/02_API_Design.md`).
Bearer, Body `{ currentPassword, newPassword }`, 200 = neue Sitzung wie `login` (`user`, `accessToken`,
`refreshToken`); alle Refresh-Tokens des Nutzers sind danach gelöscht (andere Geräte abgemeldet).
Fehler: **403 `PASSWORD_INVALID`** (aktuelles Passwort falsch, Klarstellung im Issue statt 401), 401 `UNAUTHORIZED`
(Access-Token ungültig), 422 (neu < 8 Zeichen oder gleich dem alten), 429 (Rate-Limit pro Nutzer).

## Sitzung (`src/api/auth.ts`)

`changePassword(currentPassword, newPassword): Promise<void>`

- Token per `getAccessToken()` (refresht vorher, wenn fällig). Ohne Sitzung: Fehler, nichts gesendet.
- Gesendet wird **unter der Refresh-Sperre** (`navigator.locks` `foodly-auth-refresh`; ohne Web Locks nach dem
  laufenden Refresh dieses Tabs), mit dem dann gespeicherten Access-Token. Sonst könnte ein Refresh mit dem alten
  Refresh-Token den Server nach dem Wechsel erreichen, 401 bekommen und die Sitzung als abgelaufen beenden.
  Ein Refresh, der danach die Sperre bekommt, sieht das neue Refresh-Token und nimmt dessen Access-Token.
- Eigener `fetch` in `auth.ts` (einziger Sender von `/auth/*`), **kein** Refresh-Retry, **kein** `expireIfCurrent`:
  jede Nicht-200-Antwort wirft `apiError(res)` und lässt die gespeicherte Sitzung unberührt, kein `signed-out`.
  Ein 401 hier ist ein Grenzfall (Token gerade frisch geholt); er wird als allgemeiner Fehler gezeigt, die normale
  Sitzungslogik merkt ein echtes Ablaufen beim nächsten Request.
- 200: Das neue Paar ersetzt die gespeicherte Sitzung (`email` bleibt). Nur wenn noch derselbe Nutzer angemeldet
  ist; wurde zwischendurch abgemeldet oder ein anderer Nutzer angemeldet, wird das neue Paar per `logout` widerrufen
  statt gespeichert. Das alte Paar wird **nicht** per `logout` widerrufen (der Server hat es schon gelöscht).
  Das Speichern wird abgewartet (nativ höchstens 3 s, wie bei Login und Refresh): das alte Refresh-Token ist auf
  dem Server schon tot. `notify()` danach; gleicher Nutzer → wie beim Refresh kein Listener-Aufruf nötig, andere Tabs lesen
  `localStorage` bei jedem Zugriff neu (bewusste Abweichung vom Issue-Wortlaut „`subscribe` meldet die Änderung“:
  für denselben Nutzer gibt es nichts zu melden, wie beim Refresh). Ein parallel laufender Refresh, der später zurückkommt, verwirft sein Paar
  schon heute (`refreshLocked`: gespeichertes Refresh-Token hat sich geändert → `logout` + aktuelles Token).
- `foodly.auth.changePassword` in `src/api/index.ts`; Mock-Zweig über `socket.request('auth.password', …)`, Mock-
  Handler: aktuelles Passwort „falsch“ → `ApiError(403, 'PASSWORD_INVALID')`, sonst Erfolg.

## UI

- Profil, Karte „Konto“: neue Zeile „Passwort ändern“ vor „Abmelden“, auch im Mock (dort gegen den Mock-Handler,
  damit die Vorschau sie zeigt). Offline: `aria-disabled` + Hinweis
  „Passwort ändern ist offline nicht möglich.“ (gleiches Muster wie „Bearbeiten“, #576; ein `requireOnline` gibt es
  im Code nicht).
- `ChangePasswordDialog` in `src/components/profile/` im Gerüst von `ProfileEditDialog`: Desktop `Dialog`, Handy
  `Sheet` + `BottomSheet`. Felder über `AuthField` / `NewPasswordFields` (#578):
  - „Aktuelles Passwort“ (`current-password`, eigener Anzeigen-Knopf)
  - „Neues Passwort“ + „Neues Passwort wiederholen“ (`new-password`, ein Knopf für beide), `newPasswordErrors`.
  - Zusätzlich: neu = aktuell → „Das neue Passwort muss sich vom aktuellen unterscheiden.“ am Feld „Neues Passwort“.
  - Fehler erscheinen wie bei der Registrierung beim Verlassen eines bearbeiteten Feldes; „Speichern“ ist
    deaktiviert (`aria-disabled`, Fokus bleibt), bis alle drei Felder gültig sind (aktuelles nicht leer).
- Enter bei noch ungültigen Feldern: wie bei der Registrierung alle Fehler zeigen und das erste ungültige Feld
  fokussieren, nichts senden. Ändert sich „Aktuelles Passwort“, wird „neu ≠ aktuell“ am Feld „Neues Passwort“ neu
  geprüft (wie die Wiederholung bei der Registrierung).
- Antworten: 403 mit `code` `PASSWORD_INVALID` → „Das aktuelle Passwort stimmt nicht.“ am Feld „Aktuelles Passwort“ (Fokus dorthin). 422 mit
  Server-Text → Text am Feld „Neues Passwort“. 429 → `TOO_MANY_ATTEMPTS` aus `texts.ts` („Zu viele Versuche. Bitte warte kurz …“, dieselbe Formulierung
  wie bei der Anmeldung statt des Issue-Wortlauts) als Alert. 422-Text vom Server wie bei der Registrierung
  (englisch; die Client-Prüfung verhindert beide 422-Fälle schon). Sonst
  (Netz, 5xx, 401; nach einem Neuladen holt die normale Sitzungslogik das Token neu) → „Passwort ändern hat nicht geklappt. Bitte versuch es noch einmal.“ als Alert.
- Server-Fehler am Feld (403, 422) bleiben stehen, bis das Feld bearbeitet wird (ein Blur prüft nur die
  Client-Regeln neu). Keine Antwort (Netz, Zeitüberschreitung nach 30 s, `NetworkError`) → „Keine Antwort vom
  Server. Vielleicht wurde das Passwort trotzdem geändert, dann gilt ab jetzt das neue.“ (Code-Review).
- Erfolg: Toast „Passwort geändert. Andere Geräte wurden abgemeldet.“ (`toast.success`), Dialog zu, Fokus zurück
  auf die Zeile. Während des Requests lässt sich der Dialog nicht schließen.

## Tests

- `auth.test.ts`: 200 ersetzt die gespeicherte Sitzung (Tokens, `userId`, `email` bleibt), sendet Bearer + Body.
  403 lässt die Sitzung unberührt, kein `signed-out`, kein Refresh. Abgemeldet während des Requests → neues Paar
  wird widerrufen, nicht gespeichert. 401 meldet nicht ab, kein Refresh. Gesendet wird unter der Refresh-Sperre.

## Doku

CLAUDE.md und `docs/architecture.md` (`auth.ts` sendet auch `/auth/password`, ersetzt die Sitzung),
`docs/design.md` (Profil, Karte „Konto“).
- Komponententest (Mock-Modus): Wiederholung ungleich → Text + Speichern deaktiviert; zu kurz → Text; „falsch“ →
  Text am Feld; Erfolg → Toast.
