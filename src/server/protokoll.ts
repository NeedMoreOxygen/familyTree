import { verbindung } from './datenbank';
import { entschluesseln, verschluesseln } from './krypto';

/** Mögliche Aktionen im Protokoll (die Oberfläche übersetzt sie). */
export type Aktion =
  | 'anmeldung' | 'anmeldung-fehlgeschlagen' | 'abmeldung' | 'passwort-geaendert'
  | 'person-angelegt' | 'person-geaendert' | 'person-geloescht' | 'partner-angelegt'
  | 'export' | 'import' | 'reset'
  | 'backup-erstellt' | 'backup-wiederhergestellt' | 'backup-geloescht'
  | 'benutzer-angelegt' | 'benutzer-geaendert' | 'benutzer-geloescht' | 'sitzungen-beendet'
  | 'verknuepfung-angefragt' | 'verknuepfung-bestaetigt' | 'verknuepfung-abgelehnt' | 'verknuepfung-geloest'
  | 'verknuepfung-gesetzt'
  | 'eltern-geaendert' | 'ehe-geaendert' | 'kinder-reihenfolge' | 'medium-hochgeladen' | 'medium-geloescht' | 'profilbild-geaendert'
  | 'aufnahme-angefragt' | 'aufnahme-erledigt' | 'aufnahme-abgelehnt' | 'eigene-daten-geaendert';

export interface ProtokollEintrag {
  id: number;
  zeit: string; // ISO
  benutzerId?: number;
  benutzername?: string;
  aktion: Aktion;
  details?: string;
}

/** Ältere Einträge werden automatisch entfernt. */
const MAX_EINTRAEGE = 10_000;

export function protokollieren(
  wer: { id: number; benutzername: string } | null, aktion: Aktion, details?: string,
): void {
  const d = verbindung();
  d.prepare('INSERT INTO protokoll (benutzer_id, benutzername, aktion, details) VALUES (?, ?, ?, ?)')
    .run(wer?.id ?? null, verschluesseln(wer?.benutzername, 'protokoll.benutzername'), aktion,
      verschluesseln(details, 'protokoll.details'));
  d.prepare('DELETE FROM protokoll WHERE id <= (SELECT MAX(id) FROM protokoll) - ?').run(MAX_EINTRAEGE);
}

export function protokollLesen(filter: { benutzerId?: number; limit?: number } = {}): ProtokollEintrag[] {
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 1000);
  const zeilen = (filter.benutzerId
    ? verbindung().prepare('SELECT * FROM protokoll WHERE benutzer_id = ? ORDER BY id DESC LIMIT ?').all(filter.benutzerId, limit)
    : verbindung().prepare('SELECT * FROM protokoll ORDER BY id DESC LIMIT ?').all(limit)) as unknown as {
      id: number; zeit: string; benutzer_id: number | null; benutzername: string | null; aktion: Aktion; details: string | null;
    }[];
  return zeilen.map(z => ({
    id: z.id,
    zeit: z.zeit.replace(' ', 'T') + 'Z',
    benutzerId: z.benutzer_id ?? undefined,
    benutzername: entschluesseln(z.benutzername, 'protokoll.benutzername'),
    aktion: z.aktion,
    details: entschluesseln(z.details, 'protokoll.details'),
  }));
}
