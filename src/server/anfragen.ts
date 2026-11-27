import { verbindung, allePersonen, personAktualisieren, personName } from './datenbank';
import { entschluesseln, entschluesselnJson, verschluesseln } from './krypto';
import { PersonDaten } from '../app/features/family-tree/person.model';
import { Benutzer } from './benutzer';
import { Konflikt, KeineBerechtigung, NichtGefunden, UngueltigeDaten } from './fehler';
import { pruefeDaten } from './validierung';

/**
 * Anfragen von Benutzern an den Administrator:
 *  - verknuepfung: "Diese Person im Baum bin ich" -> nach Bestätigung darf der Benutzer seine Daten ändern
 *  - aufnahme:     "Ich bin noch nicht im Baum"   -> Admin/Redakteur legt die Person an, Admin markiert als erledigt
 */

export type AnfrageArt = 'verknuepfung' | 'aufnahme';
export type AnfrageStatus = 'offen' | 'bestaetigt' | 'abgelehnt' | 'erledigt';

export interface Anfrage {
  id: number;
  art: AnfrageArt;
  status: AnfrageStatus;
  benutzerId: number;
  benutzername: string;
  anzeigename: string;
  personId?: string;
  personName?: string;
  personJahre?: string;
  nachricht?: string;
  antwort?: string;
  erstelltAm: string;
  bearbeitetAm?: string;
  bearbeitetVon?: string;
}

const MAX_NACHRICHT = 1000;

interface AnfrageZeile {
  id: number; art: AnfrageArt; status: AnfrageStatus; benutzer_id: number; benutzername: string; anzeigename: string;
  person_id: string | null; person_daten: string | null;
  nachricht: string | null; antwort: string | null; erstellt_am: string; bearbeitet_am: string | null; bearbeitet_von: string | null;
}

const ABFRAGE = `
  SELECT a.*, b.benutzername, b.anzeigename, p.daten AS person_daten
  FROM anfragen a
  JOIN benutzer b ON b.id = a.benutzer_id
  LEFT JOIN personen p ON p.id = a.person_id`;

const iso = (t: string | null) => (t ? t.replace(' ', 'T') + 'Z' : undefined);

/** Verschlüsselte Textspalten der Anfragen */
const enc = (text: string | null | undefined, spalte: 'nachricht' | 'antwort' | 'bearbeitet_von') => verschluesseln(text, `anfrage.${spalte}`);
const dec = (wert: string | null, spalte: 'nachricht' | 'antwort' | 'bearbeitet_von') => entschluesseln(wert, `anfrage.${spalte}`);

function alsAnfrage(z: AnfrageZeile): Anfrage {
  const person = z.person_id && z.person_daten ? entschluesselnJson<PersonDaten>(z.person_daten, `person:${z.person_id}`) : undefined;
  const jahre = [person?.geburtsdatum?.slice(0, 4), person?.sterbedatum?.slice(0, 4)].filter(Boolean).join(' – ');
  return {
    id: z.id, art: z.art, status: z.status,
    benutzerId: z.benutzer_id,
    benutzername: entschluesseln(z.benutzername, 'benutzer.benutzername') ?? '',
    anzeigename: entschluesseln(z.anzeigename, 'benutzer.anzeigename') ?? '',
    personId: z.person_id ?? undefined,
    personName: person ? `${person.vorname} ${person.nachname ?? ''}`.trim() : undefined,
    personJahre: jahre || undefined,
    nachricht: dec(z.nachricht, 'nachricht'), antwort: dec(z.antwort, 'antwort'),
    erstelltAm: iso(z.erstellt_am)!, bearbeitetAm: iso(z.bearbeitet_am), bearbeitetVon: dec(z.bearbeitet_von, 'bearbeitet_von'),
  };
}

function anfrageNachId(id: number): Anfrage {
  const z = verbindung().prepare(`${ABFRAGE} WHERE a.id = ?`).get(id) as unknown as AnfrageZeile | undefined;
  if (!z) throw new NichtGefunden('Запрос не найден');
  return alsAnfrage(z);
}

function verknuepftePerson(benutzerId: number): string | undefined {
  const z = verbindung().prepare('SELECT person_id FROM benutzer WHERE id = ?').get(benutzerId) as { person_id: string | null } | undefined;
  return z?.person_id ?? undefined;
}

function besitzerVon(personId: string): { id: number; benutzername: string } | undefined {
  const z = verbindung().prepare('SELECT id, benutzername FROM benutzer WHERE person_id = ?').get(personId) as
    { id: number; benutzername: string } | undefined;
  return z ? { id: z.id, benutzername: entschluesseln(z.benutzername, 'benutzer.benutzername') ?? '' } : undefined;
}

// ===================== Für den angemeldeten Benutzer =====================

/** Eigene Verknüpfung, eigene letzte Anfragen und welche Personen schon vergeben sind. */
export function eigenerStatus(benutzer: Benutzer) {
  const d = verbindung();
  const anfragen = (d.prepare(`${ABFRAGE} WHERE a.benutzer_id = ? ORDER BY a.id DESC LIMIT 10`).all(benutzer.id) as unknown as AnfrageZeile[])
    .map(alsAnfrage);
  const vergeben = (d.prepare('SELECT person_id FROM benutzer WHERE person_id IS NOT NULL AND id != ?').all(benutzer.id) as
    { person_id: string }[]).map(z => z.person_id);
  return { personId: verknuepftePerson(benutzer.id) ?? null, anfragen, vergeben };
}

/** "Das bin ich": Anfrage an den Admin. Administratoren werden sofort verknüpft. */
export function verknuepfungAnfragen(benutzer: Benutzer, personId: unknown): Anfrage {
  if (typeof personId !== 'string' || !personId) throw new UngueltigeDaten('Выберите человека');
  const d = verbindung();
  if (!d.prepare('SELECT 1 FROM personen WHERE id = ?').get(personId)) throw new NichtGefunden('Человек не найден');
  const eigene = verknuepftePerson(benutzer.id);
  if (eigene) throw new Konflikt('Вы уже связаны с человеком в дереве. Чтобы изменить связь, обратитесь к администратору.');
  const besitzer = besitzerVon(personId);
  if (besitzer) throw new Konflikt('Этот человек уже связан с другим пользователем');
  if (d.prepare("SELECT 1 FROM anfragen WHERE benutzer_id = ? AND art = 'verknuepfung' AND status = 'offen'").get(benutzer.id)) {
    throw new Konflikt('У вас уже есть запрос, ожидающий подтверждения');
  }
  const r = d.prepare("INSERT INTO anfragen (art, benutzer_id, person_id) VALUES ('verknuepfung', ?, ?)").run(benutzer.id, personId);
  const id = Number(r.lastInsertRowid);
  if (benutzer.rolle === 'admin') return bestaetigen(id, benutzer);
  return anfrageNachId(id);
}

/** "Ich bin noch nicht im Baum": Nachricht an den Admin. */
export function aufnahmeAnfragen(benutzer: Benutzer, nachricht: unknown): Anfrage {
  const text = typeof nachricht === 'string' ? nachricht.trim() : '';
  if (text.length < 5) throw new UngueltigeDaten('Напишите, кто вы и кем приходитесь семье (не менее 5 символов)');
  if (text.length > MAX_NACHRICHT) throw new UngueltigeDaten(`Сообщение слишком длинное (макс. ${MAX_NACHRICHT} символов)`);
  const d = verbindung();
  if (d.prepare("SELECT 1 FROM anfragen WHERE benutzer_id = ? AND art = 'aufnahme' AND status = 'offen'").get(benutzer.id)) {
    throw new Konflikt('Ваше сообщение уже отправлено и ожидает ответа администратора');
  }
  const r = d.prepare("INSERT INTO anfragen (art, benutzer_id, nachricht) VALUES ('aufnahme', ?, ?)").run(benutzer.id, enc(text, 'nachricht'));
  return anfrageNachId(Number(r.lastInsertRowid));
}

/** Eigene offene Anfrage zurückziehen. */
export function anfrageZurueckziehen(benutzer: Benutzer, id: number): void {
  const r = verbindung().prepare("DELETE FROM anfragen WHERE id = ? AND benutzer_id = ? AND status = 'offen'").run(id, benutzer.id);
  if (!r.changes) throw new NichtGefunden('Открытый запрос не найден');
}

/**
 * Eigene Daten ändern – nur mit bestätigter Verknüpfung.
 * Geburtsdatum, Geschlecht und Tod (inkl. Sterbeort) bleiben unverändert (dürfen nur Admin/Redakteur ändern).
 * Die eigene Adresse und ihre Sichtbarkeit legt die Person selbst fest.
 */
export function eigeneDatenAendern(benutzer: Benutzer, eingabe: unknown): string {
  const personId = verknuepftePerson(benutzer.id);
  if (!personId) throw new KeineBerechtigung('Вы ещё не связаны с человеком в дереве (или связь не подтверждена)');
  const person = allePersonen().find(p => p.id === personId);
  if (!person) throw new NichtGefunden('Ваш человек в дереве не найден');
  const roh = (eingabe && typeof eingabe === 'object' ? eingabe : {}) as Record<string, unknown>;
  const profil = (roh['profil'] && typeof roh['profil'] === 'object' ? roh['profil'] : {}) as Record<string, unknown>;
  const daten = pruefeDaten({
    ...roh,
    // gesperrte Felder: immer die gespeicherten Werte verwenden
    geschlecht: person.geschlecht,
    geburtsdatum: person.geburtsdatum,
    verstorben: person.verstorben,
    sterbedatum: person.sterbedatum,
    profil: { ...profil, sterbeort: person.profil?.sterbeort },
  }, { geburtsdatumPflicht: false });
  personAktualisieren(personId, daten, benutzer.anzeigename);
  return `${daten.vorname} ${daten.nachname}`.trim();
}

// ===================== Für den Administrator =====================

export function anfragenListe(nurOffene: boolean): Anfrage[] {
  const sql = nurOffene
    ? `${ABFRAGE} WHERE a.status = 'offen' ORDER BY a.id`
    : `${ABFRAGE} ORDER BY CASE a.status WHEN 'offen' THEN 0 ELSE 1 END, a.id DESC LIMIT 300`;
  return (verbindung().prepare(sql).all() as unknown as AnfrageZeile[]).map(alsAnfrage);
}

export function anzahlOffen(): number {
  return (verbindung().prepare("SELECT COUNT(*) AS n FROM anfragen WHERE status = 'offen'").get() as { n: number }).n;
}

function offeneAnfrage(id: number): Anfrage {
  const a = anfrageNachId(id);
  if (a.status !== 'offen') throw new Konflikt('Этот запрос уже обработан');
  return a;
}

/** Verknüpfung bestätigen. Andere offene Anfragen für dieselbe Person werden automatisch abgelehnt. */
export function bestaetigen(id: number, admin: Benutzer): Anfrage {
  const a = offeneAnfrage(id);
  if (a.art !== 'verknuepfung' || !a.personId) throw new UngueltigeDaten('Этот запрос нельзя подтвердить – отметьте его как выполненный');
  if (verknuepftePerson(a.benutzerId)) throw new Konflikt(`${a.anzeigename} уже связан(а) с человеком в дереве`);
  const besitzer = besitzerVon(a.personId);
  if (besitzer) throw new Konflikt(`Этот человек уже связан с пользователем ${besitzer.benutzername}`);
  const d = verbindung();
  d.exec('BEGIN IMMEDIATE');
  try {
    d.prepare('UPDATE benutzer SET person_id = ? WHERE id = ?').run(a.personId, a.benutzerId);
    d.prepare(`UPDATE anfragen SET status = 'bestaetigt', bearbeitet_am = datetime('now'), bearbeitet_von = ? WHERE id = ?`)
      .run(enc(admin.anzeigename, 'bearbeitet_von'), id);
    d.prepare(`UPDATE anfragen SET status = 'abgelehnt', antwort = ?, bearbeitet_am = datetime('now'), bearbeitet_von = ?
               WHERE art = 'verknuepfung' AND status = 'offen' AND person_id = ? AND id != ?`)
      .run(enc('Этот человек уже связан с другим пользователем', 'antwort'), enc(admin.anzeigename, 'bearbeitet_von'), a.personId, id);
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
  return anfrageNachId(id);
}

export function ablehnen(id: number, admin: Benutzer, grund: unknown): Anfrage {
  offeneAnfrage(id);
  const text = typeof grund === 'string' ? grund.trim().slice(0, 500) : '';
  verbindung().prepare(`UPDATE anfragen SET status = 'abgelehnt', antwort = ?, bearbeitet_am = datetime('now'), bearbeitet_von = ? WHERE id = ?`)
    .run(enc(text, 'antwort'), enc(admin.anzeigename, 'bearbeitet_von'), id);
  return anfrageNachId(id);
}

/** Aufnahme-Anfrage: Person wurde angelegt (oder Anliegen anders geklärt). */
export function erledigt(id: number, admin: Benutzer, antwort: unknown): Anfrage {
  const a = offeneAnfrage(id);
  if (a.art !== 'aufnahme') throw new UngueltigeDaten('Запрос «это я» нужно подтвердить или отклонить');
  const text = typeof antwort === 'string' ? antwort.trim().slice(0, 500) : '';
  verbindung().prepare(`UPDATE anfragen SET status = 'erledigt', antwort = ?, bearbeitet_am = datetime('now'), bearbeitet_von = ? WHERE id = ?`)
    .run(enc(text, 'antwort'), enc(admin.anzeigename, 'bearbeitet_von'), id);
  return anfrageNachId(id);
}

/**
 * Admin verknüpft einen Benutzer direkt mit einer Person (ohne Anfrage) oder ändert die Verknüpfung.
 * Offene "Это я"-Anfragen dieses Benutzers und anderer Benutzer für dieselbe Person werden dabei abgeschlossen.
 */
export function verknuepfungSetzen(benutzerId: number, personId: unknown, admin: Benutzer): { benutzername: string; personName: string } {
  if (typeof personId !== 'string' || !personId) throw new UngueltigeDaten('Выберите человека');
  const d = verbindung();
  const zeile = d.prepare('SELECT benutzername FROM benutzer WHERE id = ?').get(benutzerId) as { benutzername: string } | undefined;
  if (!zeile) throw new NichtGefunden('Пользователь не найден');
  const b = { benutzername: entschluesseln(zeile.benutzername, 'benutzer.benutzername') ?? '' };
  const name = personName(personId);
  if (name === undefined) throw new NichtGefunden('Человек не найден');
  const besitzer = besitzerVon(personId);
  if (besitzer && besitzer.id !== benutzerId) {
    throw new Konflikt(`Этот человек уже связан с пользователем ${besitzer.benutzername}`);
  }
  d.exec('BEGIN IMMEDIATE');
  try {
    d.prepare('UPDATE benutzer SET person_id = ? WHERE id = ?').run(personId, benutzerId);
    // eigene offene Anfragen: gleiche Person = bestätigt, andere Person = abgelehnt
    d.prepare(`UPDATE anfragen SET
                 status = CASE WHEN person_id = ? THEN 'bestaetigt' ELSE 'abgelehnt' END,
                 antwort = CASE WHEN person_id = ? THEN NULL ELSE ? END,
                 bearbeitet_am = datetime('now'), bearbeitet_von = ?
               WHERE benutzer_id = ? AND art = 'verknuepfung' AND status = 'offen'`)
      .run(personId, personId, enc('Администратор связал вас с другим человеком в дереве', 'antwort'),
        enc(admin.anzeigename, 'bearbeitet_von'), benutzerId);
    // Anfragen anderer Benutzer für diese Person
    d.prepare(`UPDATE anfragen SET status = 'abgelehnt', antwort = ?, bearbeitet_am = datetime('now'), bearbeitet_von = ?
               WHERE art = 'verknuepfung' AND status = 'offen' AND person_id = ? AND benutzer_id != ?`)
      .run(enc('Этот человек уже связан с другим пользователем', 'antwort'), enc(admin.anzeigename, 'bearbeitet_von'), personId, benutzerId);
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
  return { benutzername: b.benutzername, personName: name };
}

/** Admin löst die Verknüpfung eines Benutzers. Gibt den Namen der Person zurück. */
export function verknuepfungLoesen(benutzerId: number): string {
  const personId = verknuepftePerson(benutzerId);
  if (!personId) throw new NichtGefunden('Пользователь не связан с человеком');
  const name = allePersonen().find(p => p.id === personId);
  verbindung().prepare('UPDATE benutzer SET person_id = NULL WHERE id = ?').run(benutzerId);
  return name ? `${name.vorname} ${name.nachname}`.trim() : personId;
}
