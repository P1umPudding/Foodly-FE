// The text of the page „Datenschutz“ (#623), approved by Kolja on 16.12.2026. A new version is a one-file change here.
// It lives in the bundle (no fetch), so the page reads offline.

// Inline text: plain, bold, or an e-mail address (a mailto: link).
export type Inline = string | { strong: string } | { email: string }
export type Block = { paragraph: Inline[] } | { list: Inline[][] }
export type PrivacySection = { heading: string; blocks: Block[] }

export const privacy: {
  title: string
  updated: string
  // While true the page says „Entwurf – Text folgt“.
  draft: boolean
  intro: Block[]
  sections: PrivacySection[]
} = {
  title: 'Datenschutz bei Foodly',
  updated: 'Dezember 2026',
  draft: false,
  intro: [
    {
      paragraph: [
        'Foodly ist ein privates Projekt von Kolja Kempe für Familie und Freunde. Konten gibt es nur auf Einladung. Es gibt keine Werbung, kein Tracking und keinen Verkauf oder sonstige Weitergabe von Daten.',
      ],
    },
  ],
  sections: [
    {
      heading: 'Was gespeichert wird',
      blocks: [
        {
          list: [
            [
              { strong: 'Konto:' },
              ' Name, E-Mail-Adresse, Passwort (nur als sicherer Hash, nie im Klartext), optional ein Profilbild.',
            ],
            [
              { strong: 'Deine Inhalte:' },
              ' Rezepte mit Bildern, Kategorien, Bewertungen, Notizen, Kommentare, Gruppen und Freigaben.',
            ],
            [
              { strong: 'Technisch nötig:' },
              ' Anmelde-Sitzungen, damit du angemeldet bleibst. Server-Protokolle (z. B. IP-Adresse) nutzen wir nur zur Fehlersuche und Abwehr von Missbrauch; sie sind in der Größe begrenzt und werden automatisch überschrieben.',
            ],
            [
              { strong: 'Auf deinem Gerät:' },
              ' Für den Offline-Modus speichert die App Rezepte, Einkaufslisten und Einstellungen lokal im Browser bzw. in der App. Das bleibt auf deinem Gerät.',
            ],
          ],
        },
      ],
    },
    {
      heading: 'Wer was sieht',
      blocks: [
        {
          list: [
            [
              'Deine Rezepte sehen nur du und die Personen oder Gruppen, mit denen du sie teilst, bzw. wer einen öffentlichen Link oder einen Einladungslink hat.',
            ],
            [
              'Die Betreiber (Admins) können technisch auf alle Daten zugreifen, schauen sich private Inhalte aber nur an, wenn es für Fehlerbehebung nötig ist oder du darum bittest.',
            ],
          ],
        },
      ],
    },
    {
      heading: 'Auswertung zur Verbesserung der App',
      blocks: [
        {
          paragraph: [
            'Um den Zutaten-Katalog und die App zu verbessern, werten wir aus, welche Zutaten wie oft verwendet werden – auch frei eingetippte Zutatennamen, die (noch) nicht im Katalog sind. Diese Auswertung zeigt nur Zahlen (z. B. „Lauchzwiebeln: 5 Rezepte“), nicht, wer welches Rezept geschrieben hat. Grundlage ist unser berechtigtes Interesse an einer gut funktionierenden App (Art. 6 Abs. 1 lit. f DSGVO).',
          ],
        },
      ],
    },
    {
      heading: 'Wo die Daten liegen',
      blocks: [
        {
          list: [
            [{ strong: 'Server und Datenbank:' }, ' Oracle Cloud, Rechenzentrum in Stockholm (EU).'],
            [
              { strong: 'Webseite und Verbindung:' },
              ' Cloudflare liefert die Webseite aus und leitet Anfragen weiter. Dabei verarbeitet Cloudflare technisch nötige Verbindungsdaten wie die IP-Adresse.',
            ],
            [
              { strong: 'Spracheingabe:' },
              ' Wenn du Artikel einsprichst, wandelt die Spracherkennung deines Geräts oder Browsers den Ton in Text um. Je nach Gerät geschieht das auf Servern des Anbieters, z. B. Google oder Apple. Foodly speichert keine Aufnahmen.',
            ],
            [
              { strong: 'Backups:' },
              ' verschlüsselt bei Cloudflare R2 (Speicherort Europa), ältere Sicherungen werden automatisch gelöscht.',
            ],
          ],
        },
      ],
    },
    {
      heading: 'Deine Rechte',
      blocks: [
        {
          paragraph: [
            'Du kannst jederzeit Auskunft über deine Daten verlangen, sie korrigieren oder dein Konto samt Inhalten löschen lassen. Nach dem Löschen verschwinden die Daten spätestens mit dem Ablauf der Backups (höchstens 6 Monate). Kontakt: Kolja Kempe – ',
            { email: 'kolja.kempe@web.de' },
            '.',
          ],
        },
      ],
    },
  ],
}
