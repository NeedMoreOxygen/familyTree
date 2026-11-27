import type { DatabaseSync as DatabaseSyncTyp } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Person, PersonDaten } from '../app/features/family-tree/person.model';
import { START_DATEN } from '../app/features/family-tree/start-daten';
import { findeDuplikat, findeZyklus, geburtsReihenfolgeFehler } from '../app/features/family-tree/regeln';
import { Konflikt, NichtGefunden, UngueltigeDaten } from './fehler';
import {
  SchluesselFehler, blinderIndex, dateiVerschluesseln, entschluesseln, entschluesselnJson, istVerschluesselt,
  istVerschluesselteDatei, verschluesseln, verschluesselnJson,
} from './krypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

// SQLite ist in Node (ab 22.5) eingebaut. Über getBuiltinModule laden, weil der
// Build-Bundler "node:sqlite" sonst fälschlich als npm-Paket "sqlite" sucht.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
export type DatabaseSync = DatabaseSyncTyp;

/** Speicherort; mit FAMILY_DATA_DIR änderbar (z.B. auf dem Server oder in Tests). */
function datenOrdner(): string {
  return process.env['FAMILY_DATA_DIR'] ?? join(process.cwd(), 'data');
}
function backupOrdner(): string {
  return join(datenOrdner(), 'backups');
}
/** Hochgeladene Fotos, Videos und Dokumente (Archiv) */
export function medienOrdner(): string {
  return join(datenOrdner(), 'medien');
}

/** So viele automatische Sicherungen werden aufbewahrt (ältere werden gelöscht). */
const MAX_AUTO_BACKUPS = 30;
const EIN_TAG_MS = 24 * 60 * 60 * 1000;

export type BackupArt = 'manuell' | 'auto' | 'vor-import' | 'vor-reset' | 'vor-wiederherstellung';

export interface BackupInfo {
  name: string;
  art: BackupArt;
  erstelltAm: string; // ISO
  groesse: number;    // Bytes
  anzahlPersonen: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS personen (
    id            TEXT PRIMARY KEY,
    vorname       TEXT NOT NULL,
    nachname      TEXT NOT NULL DEFAULT '',
    geschlecht    TEXT NOT NULL CHECK (geschlecht IN ('maennlich', 'weiblich')),
    geburtsdatum  TEXT,
    verstorben    INTEGER NOT NULL DEFAULT 0,
    sterbedatum   TEXT,
    geburtsort    TEXT,
    beruf         TEXT,
    biografie     TEXT,
    foto_url      TEXT,
    partner_id    TEXT REFERENCES personen(id) ON DELETE SET NULL,
    erstellt_am   TEXT NOT NULL DEFAULT (datetime('now')),
    geaendert_am  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS eltern (
    kind_id       TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
    elternteil_id TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
    PRIMARY KEY (kind_id, elternteil_id)
  );
  CREATE INDEX IF NOT EXISTS idx_eltern_elternteil ON eltern(elternteil_id);

  CREATE TABLE IF NOT EXISTS benutzer (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    benutzername   TEXT NOT NULL UNIQUE COLLATE NOCASE,
    anzeigename    TEXT NOT NULL,
    passwort_hash  TEXT NOT NULL,
    rolle          TEXT NOT NULL CHECK (rolle IN ('admin', 'bearbeiter', 'leser')),
    erstellt_am    TEXT NOT NULL DEFAULT (datetime('now')),
    letzter_login  TEXT
  );
  CREATE TABLE IF NOT EXISTS medien (
    id              TEXT PRIMARY KEY,
    person_id       TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
    kategorie       TEXT NOT NULL,
    titel           TEXT,
    dateiname       TEXT NOT NULL,
    mime            TEXT NOT NULL,
    groesse         INTEGER NOT NULL,
    erstellt_am     TEXT NOT NULL DEFAULT (datetime('now')),
    hochgeladen_von TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_medien_person ON medien(person_id);
  CREATE TABLE IF NOT EXISTS anfragen (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    art             TEXT NOT NULL CHECK (art IN ('verknuepfung', 'aufnahme')),
    benutzer_id     INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    person_id       TEXT REFERENCES personen(id) ON DELETE CASCADE,
    nachricht       TEXT,
    status          TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'bestaetigt', 'abgelehnt', 'erledigt')),
    antwort         TEXT,
    erstellt_am     TEXT NOT NULL DEFAULT (datetime('now')),
    bearbeitet_am   TEXT,
    bearbeitet_von  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_anfragen_status ON anfragen(status);
  CREATE TABLE IF NOT EXISTS protokoll (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    zeit          TEXT NOT NULL DEFAULT (datetime('now')),
    benutzer_id   INTEGER,
    benutzername  TEXT,
    aktion        TEXT NOT NULL,
    details       TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_protokoll_benutzer ON protokoll(benutzer_id);
  CREATE TABLE IF NOT EXISTS meta (
    schluessel TEXT PRIMARY KEY,
    wert       TEXT
  );
  CREATE TABLE IF NOT EXISTS sitzungen (
    token_hash   TEXT PRIMARY KEY,
    benutzer_id  INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    laeuft_ab    TEXT NOT NULL
  );
`;

let db: DatabaseSync | undefined;

/** Datenbank erst beim ersten Zugriff öffnen (nicht schon beim Build). */
export function verbindung(): DatabaseSync {
  if (db) return db;
  mkdirSync(backupOrdner(), { recursive: true });
  mkdirSync(medienOrdner(), { recursive: true });
  const neu = new DatabaseSync(join(datenOrdner(), 'familie.db'));
  try {
    // secure_delete: gelöschte Inhalte werden überschrieben statt nur freigegeben
    neu.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
    einrichten(neu, true);
  } catch (e) {
    neu.close();
    throw e;
  }
  db = neu;
  sicherungenVerschluesseln();
  const { anzahl } = db.prepare('SELECT COUNT(*) AS anzahl FROM personen').get() as { anzahl: number };
  if (anzahl === 0) schreiben(db, START_DATEN);
  return db;
}

// ===================== Verschlüsselung der gespeicherten Daten =====================

const SCHEMA_VERSION = '2'; // 2 = persönliche Daten verschlüsselt
const PRUEF_KLARTEXT = 'familyBaum-schluessel-ok';

function metaLesen(d: DatabaseSync, schluessel: string): string | undefined {
  return (d.prepare('SELECT wert FROM meta WHERE schluessel = ?').get(schluessel) as { wert: string } | undefined)?.wert;
}

function metaSchreiben(d: DatabaseSync, schluessel: string, wert: string): void {
  d.prepare('INSERT INTO meta (schluessel, wert) VALUES (?, ?) ON CONFLICT(schluessel) DO UPDATE SET wert = excluded.wert').run(schluessel, wert);
}

function spaltenVon(d: DatabaseSync, tabelle: string): string[] {
  return (d.prepare(`PRAGMA table_info(${tabelle})`).all() as { name: string }[]).map(s => s.name);
}

/**
 * Tabellen anlegen, ältere Datenbanken aktualisieren und auf Verschlüsselung umstellen.
 * Prüft außerdem, ob der Schlüssel zu dieser Datenbank passt.
 */
function einrichten(d: DatabaseSync, mitDateien: boolean): void {
  d.exec(SCHEMA);
  const pruefwert = metaLesen(d, 'schluessel_pruefung');
  if (pruefwert) {
    let ok = false;
    try { ok = entschluesseln(pruefwert, 'meta') === PRUEF_KLARTEXT; } catch { ok = false; }
    if (!ok) {
      throw new SchluesselFehler(
        'Der Verschlüsselungsschlüssel passt nicht zu dieser Datenbank. Bitte die ursprüngliche Schlüsseldatei ' +
        '(FAMILY_SCHLUESSEL_DATEI bzw. ~/.config/familybaum/schluessel.key) oder FAMILY_SCHLUESSEL wiederherstellen.',
      );
    }
  }
  if (metaLesen(d, 'version') !== SCHEMA_VERSION) {
    migrieren(d);
    verschluesselungEinfuehren(d, mitDateien);
  }
}

/**
 * Einmalige Umstellung: alle persönlichen Daten verschlüsseln.
 * Personen- und Benutzertabelle werden neu aufgebaut (Klartext-Spalten verschwinden),
 * danach wird die Datei mit VACUUM bereinigt, damit keine Klartext-Reste übrig bleiben.
 */
function verschluesselungEinfuehren(d: DatabaseSync, mitDateien: boolean): void {
  d.exec('PRAGMA foreign_keys = OFF'); // Tabellen-Neuaufbau ohne Kaskaden-Löschungen
  try {
    transaktion(d, () => {
      // --- Personen: alle Inhalte in einen verschlüsselten Block ---
      if (!spaltenVon(d, 'personen').includes('daten')) {
        const personen = lesenAlt(d);
        const zeiten = new Map((d.prepare('SELECT id, erstellt_am, geaendert_am FROM personen').all() as
          { id: string; erstellt_am: string; geaendert_am: string }[]).map(z => [z.id, z]));
        d.exec(`CREATE TABLE personen_neu (
          id           TEXT PRIMARY KEY,
          partner_id   TEXT REFERENCES personen(id) ON DELETE SET NULL,
          daten        TEXT NOT NULL,
          erstellt_am  TEXT NOT NULL DEFAULT (datetime('now')),
          geaendert_am TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
        const einfuegen = d.prepare('INSERT INTO personen_neu (id, partner_id, daten, erstellt_am, geaendert_am) VALUES (?, ?, ?, ?, ?)');
        for (const p of personen) {
          const z = zeiten.get(p.id)!;
          einfuegen.run(p.id, p.partnerId ?? null, personBlob(p, p.geaendertVon ?? null), z.erstellt_am, z.geaendert_am);
        }
        d.exec('DROP TABLE personen; ALTER TABLE personen_neu RENAME TO personen;');
      }

      // --- Benutzer: Namen verschlüsseln, Anmeldename zusätzlich als blinder Index ---
      if (!spaltenVon(d, 'benutzer').includes('benutzername_index')) {
        const benutzer = d.prepare('SELECT * FROM benutzer').all() as Record<string, string | number | null>[];
        d.exec(`CREATE TABLE benutzer_neu (
          id                 INTEGER PRIMARY KEY AUTOINCREMENT,
          benutzername       TEXT NOT NULL,
          benutzername_index TEXT NOT NULL UNIQUE,
          anzeigename        TEXT NOT NULL,
          passwort_hash      TEXT NOT NULL,
          rolle              TEXT NOT NULL CHECK (rolle IN ('admin', 'bearbeiter', 'leser')),
          erstellt_am        TEXT NOT NULL DEFAULT (datetime('now')),
          letzter_login      TEXT,
          gesperrt           INTEGER NOT NULL DEFAULT 0,
          person_id          TEXT REFERENCES personen(id) ON DELETE SET NULL
        )`);
        const einfuegen = d.prepare(`INSERT INTO benutzer_neu (id, benutzername, benutzername_index, anzeigename, passwort_hash,
          rolle, erstellt_am, letzter_login, gesperrt, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const b of benutzer) {
          const name = entschluesseln(b['benutzername'] as string, 'benutzer.benutzername')!;
          einfuegen.run(b['id'], verschluesseln(name, 'benutzer.benutzername'), blinderIndex(name, 'benutzername'),
            verschluesseln(entschluesseln(b['anzeigename'] as string, 'benutzer.anzeigename')!, 'benutzer.anzeigename'),
            b['passwort_hash'], b['rolle'], b['erstellt_am'], b['letzter_login'] ?? null, b['gesperrt'] ?? 0, b['person_id'] ?? null);
        }
        d.exec(`DROP TABLE benutzer; ALTER TABLE benutzer_neu RENAME TO benutzer;
                CREATE UNIQUE INDEX IF NOT EXISTS idx_benutzer_person ON benutzer(person_id) WHERE person_id IS NOT NULL;`);
      }

      // --- Anfragen, Protokoll, Archiv-Angaben: Textspalten verschlüsseln ---
      spaltenVerschluesseln(d, 'anfragen', 'id', ['nachricht', 'antwort', 'bearbeitet_von'], (spalte) => `anfrage.${spalte}`);
      spaltenVerschluesseln(d, 'protokoll', 'id', ['benutzername', 'details'], (spalte) => `protokoll.${spalte}`);
      spaltenVerschluesseln(d, 'medien', 'id', ['titel', 'dateiname', 'hochgeladen_von'], (spalte, id) => `medium.${spalte}:${id}`);

      if (!metaLesen(d, 'schluessel_pruefung')) metaSchreiben(d, 'schluessel_pruefung', verschluesseln(PRUEF_KLARTEXT, 'meta')!);
      metaSchreiben(d, 'version', SCHEMA_VERSION);
    });
  } finally {
    d.exec('PRAGMA foreign_keys = ON');
  }
  if (mitDateien) archivDateienVerschluesseln(d);
  // Klartext-Reste aus freien Seiten und dem WAL-Protokoll entfernen
  d.exec('VACUUM');
  try { d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* kein WAL (z.B. Sicherungskopie) */ }
}

function spaltenVerschluesseln(
  d: DatabaseSync, tabelle: string, idSpalte: string, spalten: string[], kontext: (spalte: string, id: string) => string,
): void {
  const zeilen = d.prepare(`SELECT ${idSpalte} AS id, ${spalten.join(', ')} FROM ${tabelle}`).all() as Record<string, string | null>[];
  for (const z of zeilen) {
    for (const spalte of spalten) {
      const wert = z[spalte];
      if (wert === null || istVerschluesselt(wert)) continue;
      d.prepare(`UPDATE ${tabelle} SET ${spalte} = ? WHERE ${idSpalte} = ?`).run(verschluesseln(wert, kontext(spalte, String(z['id']))), z['id']);
    }
  }
}

/** Archiv-Dateien auf der Festplatte verschlüsseln (bereits verschlüsselte werden übersprungen). */
function archivDateienVerschluesseln(d: DatabaseSync): void {
  for (const { id } of d.prepare('SELECT id FROM medien').all() as { id: string }[]) {
    const pfad = join(medienOrdner(), id);
    if (!existsSync(pfad)) continue;
    const inhalt = readFileSync(pfad);
    if (istVerschluesselteDatei(inhalt)) continue;
    writeFileSync(pfad + '.neu', dateiVerschluesseln(inhalt, `medium-datei:${id}`), { mode: 0o600 });
    renameSync(pfad + '.neu', pfad);
  }
}

/** Ältere Sicherungskopien ebenfalls verschlüsseln (Klartext-Kopien sollen nicht herumliegen). */
function sicherungenVerschluesseln(): void {
  for (const name of readdirSync(backupOrdner()).filter(istGueltigerBackupName)) {
    const pfad = join(backupOrdner(), name);
    try {
      const kopie = new DatabaseSync(pfad);
      try {
        if (metaLesen(sicherSchema(kopie), 'version') !== SCHEMA_VERSION) einrichten(kopie, false);
      } finally {
        kopie.close();
      }
    } catch (e) {
      console.warn(`[familyBaum] Sicherungskopie ${name} konnte nicht verschlüsselt werden: ${(e as Error).message}`);
    }
  }
}

/** Stellt sicher, dass die meta-Tabelle existiert (für sehr alte Sicherungskopien). */
function sicherSchema(d: DatabaseSync): DatabaseSync {
  d.exec('CREATE TABLE IF NOT EXISTS meta (schluessel TEXT PRIMARY KEY, wert TEXT)');
  return d;
}

/** Nur für Tests: Verbindung schließen (z.B. um einen Neustart zu simulieren). */
export function schliessen(): void {
  db?.close();
  db = undefined;
}

/** Ältere Datenbanken auf den aktuellen Stand bringen. */
function migrieren(d: DatabaseSync): void {
  const spalten = (d.prepare('PRAGMA table_info(personen)').all() as { name: string }[]).map(s => s.name);
  if (!spalten.includes('geaendert_von')) d.exec('ALTER TABLE personen ADD COLUMN geaendert_von TEXT');
  if (!spalten.includes('profil')) d.exec('ALTER TABLE personen ADD COLUMN profil TEXT');     // JSON
  if (!spalten.includes('adresse')) d.exec('ALTER TABLE personen ADD COLUMN adresse TEXT');
  if (!spalten.includes('adresse_oeffentlich')) d.exec('ALTER TABLE personen ADD COLUMN adresse_oeffentlich INTEGER NOT NULL DEFAULT 0');
  const benutzerSpalten = (d.prepare('PRAGMA table_info(benutzer)').all() as { name: string }[]).map(s => s.name);
  if (!benutzerSpalten.includes('gesperrt')) d.exec('ALTER TABLE benutzer ADD COLUMN gesperrt INTEGER NOT NULL DEFAULT 0');
  // Verknüpfung Benutzer -> eigene Person im Baum (vom Admin bestätigt); jede Person höchstens einmal
  if (!benutzerSpalten.includes('person_id')) {
    d.exec('ALTER TABLE benutzer ADD COLUMN person_id TEXT REFERENCES personen(id) ON DELETE SET NULL');
  }
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_benutzer_person ON benutzer(person_id) WHERE person_id IS NOT NULL');
}

// ===================== Lesen =====================

/** Verschlüsselter Inhalt einer Person (alles außer IDs und Verknüpfungen) */
type PersonBlob = PersonDaten & { geaendertVon?: string };

function personBlob(p: PersonDaten | Person, von: string | null): string {
  const { id: _id, partnerId: _p, elternIds: _e, geaendertAm: _a, geaendertVon: _v, ...daten } = p as Person;
  return verschluesselnJson({ ...daten, geaendertVon: von ?? undefined }, `person:${(p as Person).id}`);
}

function blobLesen(d: DatabaseSync, id: string): PersonBlob | undefined {
  const z = d.prepare('SELECT daten FROM personen WHERE id = ?').get(id) as { daten: string } | undefined;
  return z ? entschluesselnJson<PersonBlob>(z.daten, `person:${id}`) : undefined;
}

/** Inhalt einer Person lesen, ändern und verschlüsselt zurückschreiben. */
function blobAendern(d: DatabaseSync, id: string, aendern: (b: PersonBlob) => PersonBlob, zeitstempel = true): void {
  const alt = blobLesen(d, id);
  if (!alt) return;
  const neu = aendern(alt);
  d.prepare(`UPDATE personen SET daten = ?${zeitstempel ? ", geaendert_am = datetime('now')" : ''} WHERE id = ?`)
    .run(verschluesselnJson(neu, `person:${id}`), id);
}

/** Einzelne Felder ändern (z.B. Profilbild) und "geändert von" setzen. */
export function personFelderSetzen(id: string, felder: Partial<PersonDaten>, von: string): void {
  blobAendern(verbindung(), id, b => ({ ...b, ...felder, geaendertVon: von }));
}

/** "Vorname Nachname" einer Person (für Protokoll und Meldungen). */
export function personName(id: string): string | undefined {
  const b = blobLesen(verbindung(), id);
  return b ? `${b.vorname} ${b.nachname}`.trim() : undefined;
}

/** Namen aller Personen: id -> "Vorname Nachname" */
export function personNamen(): Map<string, string> {
  return new Map(lesen(verbindung()).map(p => [p.id, `${p.vorname} ${p.nachname}`.trim()]));
}

function lesen(d: DatabaseSync): Person[] {
  if (!spaltenVon(d, 'personen').includes('daten')) return lesenAlt(d);
  const zeilen = d.prepare('SELECT id, partner_id, daten, geaendert_am FROM personen ORDER BY erstellt_am, rowid').all() as
    { id: string; partner_id: string | null; daten: string; geaendert_am: string | null }[];
  const elternVon = elternLesen(d);
  return zeilen.map(z => {
    const b = entschluesselnJson<PersonBlob>(z.daten, `person:${z.id}`);
    return ohneLeere({
      ...b,
      id: z.id,
      partnerId: z.partner_id ?? undefined,
      elternIds: elternVon.get(z.id) ?? [],
      geaendertAm: z.geaendert_am ? z.geaendert_am.replace(' ', 'T') + 'Z' : undefined,
    } as Person);
  });
}

function elternLesen(d: DatabaseSync): Map<string, string[]> {
  const eltern = d.prepare('SELECT kind_id, elternteil_id FROM eltern').all() as unknown as
    { kind_id: string; elternteil_id: string }[];
  const elternVon = new Map<string, string[]>();
  for (const e of eltern) elternVon.set(e.kind_id, [...(elternVon.get(e.kind_id) ?? []), e.elternteil_id]);
  return elternVon;
}

/** Altes, unverschlüsseltes Format (nur noch für die Umstellung und alte Sicherungskopien). */
interface PersonZeile {
  id: string; vorname: string; nachname: string; geschlecht: Person['geschlecht'];
  geburtsdatum: string | null; verstorben: number; sterbedatum: string | null;
  geburtsort: string | null; beruf: string | null; biografie: string | null;
  foto_url: string | null; partner_id: string | null;
  geaendert_am: string | null; geaendert_von: string | null;
  profil: string | null; adresse: string | null; adresse_oeffentlich: number | null;
}

function lesenAlt(d: DatabaseSync): Person[] {
  const zeilen = d.prepare('SELECT * FROM personen ORDER BY erstellt_am, rowid').all() as unknown as PersonZeile[];
  const elternVon = elternLesen(d);

  return zeilen.map(z => ohneLeere({
    id: z.id,
    vorname: z.vorname,
    nachname: z.nachname,
    geschlecht: z.geschlecht,
    geburtsdatum: z.geburtsdatum ?? undefined,
    verstorben: z.verstorben ? true : undefined,
    sterbedatum: z.sterbedatum ?? undefined,
    geburtsort: z.geburtsort ?? undefined,
    beruf: z.beruf ?? undefined,
    biografie: z.biografie ?? undefined,
    fotoUrl: z.foto_url ?? undefined,
    partnerId: z.partner_id ?? undefined,
    elternIds: elternVon.get(z.id) ?? [],
    geaendertAm: z.geaendert_am ? z.geaendert_am.replace(' ', 'T') + 'Z' : undefined,
    geaendertVon: z.geaendert_von ?? undefined,
    profil: z.profil ? JSON.parse(z.profil) : undefined,
    adresse: z.adresse ?? undefined,
    adresseOeffentlich: z.adresse_oeffentlich ? true : undefined,
  }));
}

export function allePersonen(): Person[] {
  return lesen(verbindung());
}

// ===================== Schreiben =====================

/** Führt fn in einer Transaktion aus; bei Fehler wird alles zurückgerollt. */
function transaktion<T>(d: DatabaseSync, fn: () => T): T {
  d.exec('BEGIN IMMEDIATE');
  try {
    const ergebnis = fn();
    d.exec('COMMIT');
    return ergebnis;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

function einfuegenOhneTransaktion(d: DatabaseSync, p: Person, von: string | null, mitPartner = true): void {
  d.prepare('INSERT INTO personen (id, partner_id, daten) VALUES (?, ?, ?)')
    .run(p.id, mitPartner ? (p.partnerId ?? null) : null, personBlob({ ...p, verstorben: p.verstorben || !!p.sterbedatum || undefined }, von));
  const eltern = d.prepare('INSERT INTO eltern (kind_id, elternteil_id) VALUES (?, ?)');
  for (const e of p.elternIds) eltern.run(p.id, e);
}

/**
 * Ersetzt den gesamten Datenbestand (Import, Zurücksetzen, Wiederherstellen).
 * Verknüpfungen Benutzer -> Person bleiben erhalten, wenn es die Person danach noch gibt.
 */
function schreiben(d: DatabaseSync, personen: Person[], von: string | null = null): void {
  transaktion(d, () => {
    const verknuepfungen = d.prepare('SELECT id, person_id FROM benutzer WHERE person_id IS NOT NULL').all() as
      { id: number; person_id: string }[];
    const medien = d.prepare('SELECT * FROM medien').all() as Record<string, string | number | null>[];
    d.exec('DELETE FROM eltern; DELETE FROM personen;');
    // Erst alle Personen, dann Partner-Verweise – sonst fehlt der Partner evtl. noch.
    for (const p of personen) einfuegenOhneTransaktion(d, { ...p, elternIds: [] }, von, false);
    const partner = d.prepare('UPDATE personen SET partner_id = ? WHERE id = ?');
    const eltern = d.prepare('INSERT INTO eltern (kind_id, elternteil_id) VALUES (?, ?)');
    for (const p of personen) {
      if (p.partnerId) partner.run(p.partnerId, p.id);
      for (const e of p.elternIds) eltern.run(p.id, e);
    }
    const ids = new Set(personen.map(p => p.id));
    const verknuepfen = d.prepare('UPDATE benutzer SET person_id = ? WHERE id = ?');
    for (const v of verknuepfungen) if (ids.has(v.person_id)) verknuepfen.run(v.person_id, v.id);
    // Archiv-Einträge von Personen, die es weiterhin gibt, wieder zuordnen
    const medium = d.prepare(`INSERT INTO medien (id, person_id, kategorie, titel, dateiname, mime, groesse, erstellt_am, hochgeladen_von)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const m of medien) {
      if (ids.has(String(m['person_id']))) {
        medium.run(m['id'], m['person_id'], m['kategorie'], m['titel'], m['dateiname'], m['mime'], m['groesse'], m['erstellt_am'], m['hochgeladen_von']);
      }
    }
  });
  verwaisteMedienLoeschen(d);
}

/** Dateien im Archiv-Ordner löschen, zu denen es keinen Datenbank-Eintrag mehr gibt. */
export function verwaisteMedienLoeschen(d: DatabaseSync = verbindung()): void {
  const bekannt = new Set((d.prepare('SELECT id FROM medien').all() as { id: string }[]).map(m => m.id));
  if (!existsSync(medienOrdner())) return;
  for (const datei of readdirSync(medienOrdner())) {
    if (!bekannt.has(datei)) rmSync(join(medienOrdner(), datei), { force: true });
  }
}

/** Gemeinsame Prüfungen für neue/geänderte Personen gegen den aktuellen Datenbestand. */
function pruefeGegenBestand(alle: Person[], daten: PersonDaten, elternIds: string[], selbstId?: string): void {
  const duplikat = findeDuplikat(daten, alle, selbstId);
  if (duplikat) {
    throw new Konflikt(`Такой человек уже есть в дереве: ${duplikat.vorname} ${duplikat.nachname}, ${duplikat.geburtsdatum}`);
  }
  const eltern = elternIds.map(id => alle.find(p => p.id === id)).filter((p): p is Person => !!p);
  const kinder = selbstId ? alle.filter(p => p.elternIds.includes(selbstId)) : [];
  const fehler = geburtsReihenfolgeFehler(daten.geburtsdatum, eltern, kinder);
  if (fehler) throw new UngueltigeDaten(fehler);
}

/** Neue Person (ohne Partner-Verknüpfung – dafür gibt es partnerAnlegen). */
export function personAnlegen(p: Person, von: string): void {
  const d = verbindung();
  const alle = lesen(d);
  if (alle.some(x => x.id === p.id)) throw new Konflikt('Этот человек уже сохранён');
  const fehlend = p.elternIds.find(e => !alle.some(x => x.id === e));
  if (fehlend) throw new UngueltigeDaten('Родитель не найден – возможно, его удалили');
  pruefeGegenBestand(alle, p, p.elternIds);
  autoBackupFallsNoetig();
  transaktion(d, () => einfuegenOhneTransaktion(d, { ...p, partnerId: undefined }, von));
}

/**
 * Daten einer Person ändern.
 * adresseBehalten: Wer die Adresse nicht ändern darf (Redakteur bei fremder Person), überschreibt sie nicht.
 * Zertifikat-Fotos (bildId) müssen zu dieser Person gehören, sonst werden sie entfernt.
 */
export function personAktualisieren(id: string, daten: PersonDaten, von: string, optionen: { adresseBehalten?: boolean } = {}): void {
  const d = verbindung();
  const alle = lesen(d);
  const person = alle.find(p => p.id === id);
  if (!person) throw new NichtGefunden('Человек не найден – возможно, его удалили');
  pruefeGegenBestand(alle, daten, person.elternIds, id);
  if (optionen.adresseBehalten) daten = { ...daten, adresse: person.adresse, adresseOeffentlich: person.adresseOeffentlich };
  daten = mitGueltigenBildern(d, id, daten);
  daten = mitGueltigemProfilbild(d, id, daten, person.fotoUrl);
  // Die Position unter den Geschwistern wird nur über kinderReihenfolgeSetzen geändert
  daten = { ...daten, reihenfolge: person.reihenfolge };
  autoBackupFallsNoetig();
  d.prepare(`UPDATE personen SET daten = ?, geaendert_am = datetime('now') WHERE id = ?`)
    .run(personBlob({ ...daten, id, verstorben: daten.verstorben || !!daten.sterbedatum || undefined } as Person, von), id);
}

/** Zertifikat-Fotos nur behalten, wenn sie im Archiv genau dieser Person liegen. */
function mitGueltigenBildern(d: DatabaseSync, personId: string, daten: PersonDaten): PersonDaten {
  if (!daten.profil?.bildung?.some(b => b.bildId)) return daten;
  const eigene = new Set((d.prepare('SELECT id FROM medien WHERE person_id = ?').all(personId) as { id: string }[]).map(m => m.id));
  const bildung = daten.profil.bildung.map(b => (b.bildId && !eigene.has(b.bildId) ? { ...b, bildId: undefined } : b));
  return { ...daten, profil: { ...daten.profil, bildung } };
}

/**
 * Hochgeladenes Profilbild (/api/medien/<id>) nur übernehmen, wenn es noch existiert und zu dieser Person gehört.
 * Sonst (z.B. veraltetes Formular mit inzwischen ersetztem Foto) bleibt das aktuelle Foto erhalten.
 */
function mitGueltigemProfilbild(d: DatabaseSync, personId: string, daten: PersonDaten, aktuell: string | undefined): PersonDaten {
  const treffer = /^\/api\/medien\/([\w-]+)$/.exec(daten.fotoUrl ?? '');
  if (!treffer || daten.fotoUrl === aktuell) return daten;
  const vorhanden = d.prepare('SELECT 1 FROM medien WHERE id = ? AND person_id = ?').get(treffer[1], personId);
  return vorhanden ? daten : { ...daten, fotoUrl: aktuell };
}

/** Wird ein Archiv-Eintrag gelöscht, verschwindet auch der Verweis im Bildungsweg. */
export function bildVerweisEntfernen(personId: string, medienId: string): void {
  const d = verbindung();
  const b = blobLesen(d, personId);
  if (!b?.profil?.bildung?.some(x => x.bildId === medienId)) return;
  blobAendern(d, personId, alt => ({
    ...alt,
    profil: { ...alt.profil, bildung: alt.profil!.bildung!.map(({ bildId, ...rest }) => (bildId === medienId ? rest : { ...rest, bildId })) },
  }), false);
}

/**
 * Vater und Mutter einer Person festlegen (Verknüpfung mit vorhandenen Profilen).
 * Prüft Geschlecht, Kreise und Geburtsreihenfolge.
 */
export function elternSetzen(id: string, vaterId: string | null, mutterId: string | null, von: string): void {
  const d = verbindung();
  const alle = lesen(d);
  const person = alle.find(p => p.id === id);
  if (!person) throw new NichtGefunden('Человек не найден');
  const eltern: Person[] = [];
  for (const [elternId, geschlecht, rolle] of [[vaterId, 'maennlich', 'Отец'], [mutterId, 'weiblich', 'Мать']] as const) {
    if (!elternId) continue;
    const e = alle.find(p => p.id === elternId);
    if (!e) throw new NichtGefunden(`${rolle}: человек не найден`);
    if (e.id === id) throw new UngueltigeDaten('Человек не может быть своим родителем');
    if (e.geschlecht !== geschlecht) throw new UngueltigeDaten(`${rolle}: выбран человек другого пола`);
    eltern.push(e);
  }
  if (person.partnerId && eltern.some(e => e.id === person.partnerId)) {
    throw new UngueltigeDaten('Супруг(а) не может быть родителем');
  }
  const kreis = findeZyklus(alle.map(p => (p.id === id ? { ...p, elternIds: eltern.map(e => e.id) } : p)));
  if (kreis) throw new UngueltigeDaten('Так нельзя: человек оказался бы своим собственным предком');
  const kinder = alle.filter(p => p.elternIds.includes(id));
  const fehler = geburtsReihenfolgeFehler(person.geburtsdatum, eltern, kinder);
  if (fehler) throw new UngueltigeDaten(fehler);
  autoBackupFallsNoetig();
  transaktion(d, () => {
    d.prepare('DELETE FROM eltern WHERE kind_id = ?').run(id);
    const neu = d.prepare('INSERT INTO eltern (kind_id, elternteil_id) VALUES (?, ?)');
    for (const e of eltern) neu.run(id, e.id);
    blobAendern(d, id, b => ({ ...b, geaendertVon: von }));
  });
}

/**
 * Reihenfolge der Kinder einer Person (bzw. eines Paares) festlegen: kinderIds[0] steht ganz links.
 * Es müssen genau alle Kinder dieser Person/dieses Paares übergeben werden.
 */
export function kinderReihenfolgeSetzen(elternId: string, kinderIds: string[], von: string): void {
  const d = verbindung();
  const alle = lesen(d);
  const elternteil = alle.find(p => p.id === elternId);
  if (!elternteil) throw new NichtGefunden('Человек не найден');
  const eltern = [elternteil.id, elternteil.partnerId].filter(Boolean);
  const kinder = alle.filter(p => p.elternIds.some(e => eltern.includes(e))).map(p => p.id);
  const eindeutig = new Set(kinderIds);
  if (eindeutig.size !== kinderIds.length || kinderIds.length !== kinder.length || !kinder.every(k => eindeutig.has(k))) {
    throw new Konflikt('Список детей изменился – обновите страницу и попробуйте снова');
  }
  autoBackupFallsNoetig();
  transaktion(d, () => {
    kinderIds.forEach((kindId, i) => blobAendern(d, kindId, b => ({ ...b, reihenfolge: i + 1, geaendertVon: von })));
  });
}

/** Zwei vorhandene Personen als Ehepaar verknüpfen (partnerId) oder die Ehe-Verknüpfung lösen (null). */
export function partnerVerknuepfen(id: string, partnerId: string | null, von: string): void {
  const d = verbindung();
  const alle = lesen(d);
  const person = alle.find(p => p.id === id);
  if (!person) throw new NichtGefunden('Человек не найден');
  if (!partnerId) {
    transaktion(d, () => {
      d.prepare('UPDATE personen SET partner_id = NULL WHERE id = ? OR partner_id = ?').run(id, id);
      blobAendern(d, id, b => ({ ...b, geaendertVon: von }));
    });
    return;
  }
  const partner = alle.find(p => p.id === partnerId);
  if (!partner) throw new NichtGefunden('Супруг(а): человек не найден');
  if (partner.id === id) throw new UngueltigeDaten('Человек не может быть своим супругом');
  if (person.partnerId && person.partnerId !== partnerId) throw new Konflikt(`У человека ${person.vorname} уже есть супруг(а)`);
  if (partner.partnerId && partner.partnerId !== id) throw new Konflikt(`У человека ${partner.vorname} уже есть супруг(а)`);
  if (person.elternIds.includes(partnerId) || partner.elternIds.includes(id)) {
    throw new UngueltigeDaten('Родитель и ребёнок не могут быть супругами');
  }
  autoBackupFallsNoetig();
  transaktion(d, () => {
    d.prepare('UPDATE personen SET partner_id = ? WHERE id = ?').run(partnerId, id);
    d.prepare('UPDATE personen SET partner_id = ? WHERE id = ?').run(id, partnerId);
    blobAendern(d, id, b => ({ ...b, geaendertVon: von }));
    blobAendern(d, partnerId, b => ({ ...b, geaendertVon: von }));
  });
}

/** Legt den Partner an und verknüpft beide Personen miteinander. */
export function partnerAnlegen(personId: string, partner: Person, von: string): void {
  const d = verbindung();
  const alle = lesen(d);
  const person = alle.find(p => p.id === personId);
  if (!person) throw new NichtGefunden('Человек не найден – возможно, его удалили');
  if (person.partnerId) throw new Konflikt(`У человека ${person.vorname} уже есть супруг(а)`);
  if (alle.some(x => x.id === partner.id)) throw new Konflikt('Этот человек уже сохранён');
  pruefeGegenBestand(alle, partner, []);
  autoBackupFallsNoetig();
  transaktion(d, () => {
    einfuegenOhneTransaktion(d, { ...partner, partnerId: personId, elternIds: [] }, von);
    d.prepare('UPDATE personen SET partner_id = ? WHERE id = ?').run(partner.id, personId);
    blobAendern(d, personId, b => ({ ...b, geaendertVon: von }));
  });
}

/** Löscht die Person; Eltern-Verknüpfungen und Partner-Verweise räumt die Datenbank selbst auf. */
export function personLoeschen(id: string): string {
  const d = verbindung();
  const zeile = blobLesen(d, id);
  if (!zeile) throw new NichtGefunden('Человек не найден – возможно, его уже удалили');
  autoBackupFallsNoetig();
  d.prepare('DELETE FROM personen WHERE id = ?').run(id); // Archiv-Einträge werden mitgelöscht (CASCADE)
  verwaisteMedienLoeschen(d);
  return `${zeile.vorname} ${zeile.nachname}`.trim();
}

export function allesErsetzen(personen: Person[], art: BackupArt, von: string | null = null): BackupInfo {
  const backup = backupErstellen(art);
  schreiben(verbindung(), personen, von);
  return backup;
}

export function aufStartdatenZuruecksetzen(von: string): BackupInfo {
  return allesErsetzen(START_DATEN, 'vor-reset', von);
}

// ===================== Sicherungskopien =====================

export function backupErstellen(art: BackupArt): BackupInfo {
  const d = verbindung();
  const zeit = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  let name = `${zeit}_${art}.db`;
  for (let i = 2; existsSync(join(backupOrdner(), name)); i++) name = `${zeit}_${art}-${i}.db`;
  // VACUUM INTO erzeugt eine konsistente, kompakte Kopie der Datenbank.
  d.prepare('VACUUM INTO ?').run(join(backupOrdner(), name));
  if (art === 'auto') alteAutoBackupsLoeschen();
  return backupInfo(name);
}

export function backupsAuflisten(): BackupInfo[] {
  verbindung();
  return readdirSync(backupOrdner())
    .filter(istGueltigerBackupName)
    .map(backupInfo)
    .sort((a, b) => b.erstelltAm.localeCompare(a.erstelltAm));
}

/** Stellt nur die Familiendaten wieder her – Benutzerkonten bleiben unverändert. */
export function backupWiederherstellen(name: string, von: string): BackupInfo {
  const pfad = backupPfad(name);
  if (!pfad) throw new NichtGefunden('Резервная копия не найдена');
  const quelle = new DatabaseSync(pfad, { readOnly: true });
  try {
    return allesErsetzen(lesen(quelle), 'vor-wiederherstellung', von);
  } finally {
    quelle.close();
  }
}

export function backupLoeschen(name: string): void {
  const pfad = backupPfad(name);
  if (!pfad) throw new NichtGefunden('Резервная копия не найдена');
  rmSync(pfad);
}

/** Vollständiger Pfad – nur für gültige, vorhandene Dateinamen (verhindert "../"-Tricks). */
export function backupPfad(name: string): string | undefined {
  if (!istGueltigerBackupName(name)) return undefined;
  const pfad = join(backupOrdner(), name);
  return existsSync(pfad) ? pfad : undefined;
}

function istGueltigerBackupName(name: string): boolean {
  return /^[\w-]+\.db$/.test(name);
}

function backupInfo(name: string): BackupInfo {
  const pfad = join(backupOrdner(), name);
  const art = (name.match(/_(manuell|auto|vor-import|vor-reset|vor-wiederherstellung)(-\d+)?\.db$/)?.[1] ?? 'manuell') as BackupArt;
  let anzahlPersonen = 0;
  try {
    const q = new DatabaseSync(pfad, { readOnly: true });
    anzahlPersonen = (q.prepare('SELECT COUNT(*) AS n FROM personen').get() as { n: number }).n;
    q.close();
  } catch { /* beschädigte Datei: trotzdem anzeigen */ }
  const stat = statSync(pfad);
  return { name, art, erstelltAm: stat.mtime.toISOString(), groesse: stat.size, anzahlPersonen };
}

/** Vor der ersten Änderung eines Tages automatisch sichern. */
function autoBackupFallsNoetig(): void {
  const letzte = backupsAuflisten().find(b => b.art === 'auto');
  if (!letzte || Date.now() - new Date(letzte.erstelltAm).getTime() > EIN_TAG_MS) backupErstellen('auto');
}

function alteAutoBackupsLoeschen(): void {
  backupsAuflisten()
    .filter(b => b.art === 'auto')
    .slice(MAX_AUTO_BACKUPS)
    .forEach(b => rmSync(join(backupOrdner(), b.name)));
}

function ohneLeere<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}
