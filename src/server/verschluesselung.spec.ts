import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Sicherheit der gespeicherten Daten: Wer nur an die Datenbank-Dateien (oder Sicherungskopien,
 * Archiv-Dateien) kommt, darf keine persönlichen Informationen lesen können.
 */

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const SCHLUESSEL = randomBytes(32).toString('base64');
let ordner: string;
let db: typeof import('./datenbank');
let auth: typeof import('./benutzer');
let medien: typeof import('./medien');
let protokoll: typeof import('./protokoll');
let anfragen: typeof import('./anfragen');
let krypto: typeof import('./krypto');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

/** Alle Dateien eines Ordners (rekursiv) als ein großer Text – so sucht ein Angreifer nach Klartext. */
function rohinhalt(pfad: string): string {
  return readdirSync(pfad, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => readFileSync(join(e.parentPath, e.name)).toString('latin1') + readFileSync(join(e.parentPath, e.name)).toString('utf8'))
    .join('\n');
}

function datenordner(name: string): string {
  const pfad = join(ordner, name);
  mkdirSync(pfad, { recursive: true });
  process.env['FAMILY_DATA_DIR'] = pfad;
  return pfad;
}

beforeAll(async () => {
  ordner = mkdtempSync(join(tmpdir(), 'familybaum-krypto-'));
  process.env['FAMILY_SCHLUESSEL'] = SCHLUESSEL;
  datenordner('neu');
  krypto = await import('./krypto');
  db = await import('./datenbank');
  auth = await import('./benutzer');
  medien = await import('./medien');
  protokoll = await import('./protokoll');
  anfragen = await import('./anfragen');
});

afterAll(() => {
  db?.schliessen();
  rmSync(ordner, { recursive: true, force: true });
});

describe('Neue Datenbank: alles Persönliche nur verschlüsselt', () => {
  it('Namen, Adressen, Profile, Benutzer, Anfragen, Protokoll und Archiv sind in den Rohdateien nicht lesbar', () => {
    const admin = auth.ersteinrichtung({ benutzername: 'geheimadmin', anzeigename: 'Анна Секретова', passwort: 'passwort123' });
    db.personAnlegen({
      id: 'p1', vorname: 'Зарина', nachname: 'Тайная', geschlecht: 'weiblich', geburtsdatum: '1990-05-17',
      adresse: 'улица Скрытая 42', biografie: 'Очень личная история', elternIds: [],
      profil: { hobbys: ['Вышивка'], muttersprache: 'таджикский' },
    }, admin.anzeigename);
    const leser = auth.benutzerAnlegen({ benutzername: 'zarina_login', anzeigename: 'Зарина', passwort: 'passwort456', rolle: 'leser' });
    anfragen.aufnahmeAnfragen(leser, 'Я внучка Мухаммада из Худжанда');
    protokoll.protokollieren(admin, 'anmeldung', 'IP 10.20.30.40');
    medien.hochladen(admin, 'p1', PNG, { kategorie: 'familienfotos', titel: 'Свадьба Зарины', dateiname: 'zarina_hochzeit.png' });
    db.backupErstellen('manuell');
    db.schliessen(); // alles auf die Platte schreiben

    const roh = rohinhalt(process.env['FAMILY_DATA_DIR']!);
    for (const geheim of ['Зарина', 'Тайная', 'Скрытая', 'личная история', 'Вышивка', 'таджикский', 'geheimadmin',
      'Секретова', 'zarina_login', 'Мухаммада', '10.20.30.40', 'Свадьба', 'zarina_hochzeit', '1990-05-17']) {
      expect(roh.includes(geheim), `Klartext gefunden: ${geheim}`).toBe(false);
    }
    // Archiv-Datei ist kein lesbares PNG mehr
    const dateien = readdirSync(join(process.env['FAMILY_DATA_DIR']!, 'medien'));
    expect(dateien).toHaveLength(1);
    expect(readFileSync(join(process.env['FAMILY_DATA_DIR']!, 'medien', dateien[0])).subarray(0, 4).toString()).toBe('FBV1');
  });

  it('mit dem Schlüssel funktioniert alles wie gewohnt', () => {
    const p = db.allePersonen().find(x => x.id === 'p1')!;
    expect(p).toMatchObject({ vorname: 'Зарина', adresse: 'улица Скрытая 42', profil: { hobbys: ['Вышивка'] }, geaendertVon: 'Анна Секретова' });
    expect(auth.anmelden('zarina_login', 'passwort456')?.benutzer.anzeigename).toBe('Зарина');
    expect(auth.anmelden('ZARINA_LOGIN', 'passwort456')).toBeTruthy(); // Groß-/Kleinschreibung egal
    expect(auth.anmelden('zarina_login', 'falsch')).toBeUndefined();
    expect(anfragen.anfragenListe(true)[0].nachricht).toBe('Я внучка Мухаммада из Худжанда');
    expect(protokoll.protokollLesen().some(e => e.details === 'IP 10.20.30.40')).toBe(true);
    const m = medien.medienListe('p1')[0];
    expect(m).toMatchObject({ titel: 'Свадьба Зарины', dateiname: 'zarina_hochzeit.png' });
    expect([...medien.inhaltLesen(medien.mediumNachId(m.id))]).toEqual([...PNG]);
  });

  it('vertauschte Geheimtexte werden erkannt (an die jeweilige Person gebunden)', () => {
    db.personAnlegen({ id: 'p2', vorname: 'Другой', nachname: 'Человек', geschlecht: 'maennlich', geburtsdatum: '1980-01-01', elternIds: [] }, 'x');
    db.schliessen();
    const roh = new DatabaseSync(join(process.env['FAMILY_DATA_DIR']!, 'familie.db'));
    const p1 = (roh.prepare("SELECT daten FROM personen WHERE id = 'p1'").get() as { daten: string }).daten;
    roh.prepare("UPDATE personen SET daten = ? WHERE id = 'p2'").run(p1);
    roh.close();
    expect(() => db.allePersonen()).toThrow(/entschlüsselt/);
  });
});

describe('Schlüssel', () => {
  it('mit falschem Schlüssel startet die Datenbank nicht', () => {
    db.schliessen();
    process.env['FAMILY_SCHLUESSEL'] = randomBytes(32).toString('base64');
    krypto.schluesselVergessen();
    expect(() => db.allePersonen()).toThrow(/schlüssel passt nicht/i);
    process.env['FAMILY_SCHLUESSEL'] = SCHLUESSEL;
    krypto.schluesselVergessen();
  });

  it('ohne Umgebungsvariable wird eine Schlüsseldatei außerhalb des Datenordners angelegt (nur für den Besitzer lesbar)', () => {
    delete process.env['FAMILY_SCHLUESSEL'];
    process.env['FAMILY_SCHLUESSEL_DATEI'] = join(ordner, 'konfig', 'schluessel.key');
    krypto.schluesselVergessen();
    expect(krypto.verschluesseln('x', 't')).toMatch(/^v1:/);
    expect(existsSync(process.env['FAMILY_SCHLUESSEL_DATEI'])).toBe(true);
    const { mode } = require('node:fs').statSync(process.env['FAMILY_SCHLUESSEL_DATEI']);
    expect(mode & 0o777).toBe(0o600);
    process.env['FAMILY_SCHLUESSEL'] = SCHLUESSEL;
    delete process.env['FAMILY_SCHLUESSEL_DATEI'];
    krypto.schluesselVergessen();
  });
});

describe('Umstellung einer alten Datenbank (Klartext)', () => {
  let pfad: string;

  beforeAll(() => {
    db.schliessen();
    pfad = datenordner('alt');
    mkdirSync(join(pfad, 'backups'), { recursive: true });
    mkdirSync(join(pfad, 'medien'), { recursive: true });
    // Datenbank im bisherigen (unverschlüsselten) Format
    const alt = new DatabaseSync(join(pfad, 'familie.db'));
    alt.exec(`
      CREATE TABLE personen (id TEXT PRIMARY KEY, vorname TEXT NOT NULL, nachname TEXT NOT NULL DEFAULT '',
        geschlecht TEXT NOT NULL, geburtsdatum TEXT, verstorben INTEGER NOT NULL DEFAULT 0, sterbedatum TEXT,
        geburtsort TEXT, beruf TEXT, biografie TEXT, foto_url TEXT, partner_id TEXT REFERENCES personen(id) ON DELETE SET NULL,
        erstellt_am TEXT NOT NULL DEFAULT (datetime('now')), geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
        geaendert_von TEXT, profil TEXT, adresse TEXT, adresse_oeffentlich INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE eltern (kind_id TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
        elternteil_id TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE, PRIMARY KEY (kind_id, elternteil_id));
      CREATE TABLE benutzer (id INTEGER PRIMARY KEY AUTOINCREMENT, benutzername TEXT NOT NULL UNIQUE COLLATE NOCASE,
        anzeigename TEXT NOT NULL, passwort_hash TEXT NOT NULL, rolle TEXT NOT NULL, erstellt_am TEXT NOT NULL DEFAULT (datetime('now')),
        letzter_login TEXT, gesperrt INTEGER NOT NULL DEFAULT 0, person_id TEXT REFERENCES personen(id) ON DELETE SET NULL);
      CREATE TABLE sitzungen (token_hash TEXT PRIMARY KEY, benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE, laeuft_ab TEXT NOT NULL);
      CREATE TABLE medien (id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES personen(id) ON DELETE CASCADE, kategorie TEXT NOT NULL,
        titel TEXT, dateiname TEXT NOT NULL, mime TEXT NOT NULL, groesse INTEGER NOT NULL, erstellt_am TEXT NOT NULL DEFAULT (datetime('now')), hochgeladen_von TEXT);
      CREATE TABLE protokoll (id INTEGER PRIMARY KEY AUTOINCREMENT, zeit TEXT NOT NULL DEFAULT (datetime('now')), benutzer_id INTEGER, benutzername TEXT, aktion TEXT NOT NULL, details TEXT);
    `);
    alt.exec(`
      INSERT INTO personen (id, vorname, nachname, geschlecht, geburtsdatum, adresse, profil, geaendert_von)
        VALUES ('v', 'Дилшод', 'Старый', 'maennlich', '1950-01-01', 'Адрес Старый 1', '{"hobbys":["Рыбалка"]}', 'Админ Старый');
      INSERT INTO personen (id, vorname, nachname, geschlecht, geburtsdatum, partner_id) VALUES ('k', 'Малика', 'Старая', 'weiblich', '1980-01-01', NULL);
      INSERT INTO eltern VALUES ('k', 'v');
      INSERT INTO medien (id, person_id, kategorie, titel, dateiname, mime, groesse, hochgeladen_von)
        VALUES ('m1', 'v', 'familienfotos', 'Старое фото', 'staroe.png', 'image/png', 11, 'Админ Старый');
      INSERT INTO protokoll (benutzer_id, benutzername, aktion, details) VALUES (1, 'altadmin', 'anmeldung', 'IP 99.88.77.66');
    `);
    alt.prepare('INSERT INTO benutzer (benutzername, anzeigename, passwort_hash, rolle, person_id) VALUES (?, ?, ?, ?, ?)')
      .run('altadmin', 'Админ Старый', auth.passwortHashen('altpasswort1'), 'admin', 'k');
    alt.close();
    writeFileSync(join(pfad, 'medien', 'm1'), PNG);
    // alte Sicherungskopie (ebenfalls Klartext)
    const kopie = new DatabaseSync(join(pfad, 'familie.db'));
    kopie.prepare('VACUUM INTO ?').run(join(pfad, 'backups', '2026-01-01T00-00-00_manuell.db'));
    kopie.close();
  });

  it('Daten, Benutzer, Verknüpfungen und Archiv bleiben erhalten', () => {
    const personen = db.allePersonen();
    expect(personen.find(p => p.id === 'v')).toMatchObject({ vorname: 'Дилшод', adresse: 'Адрес Старый 1', profil: { hobbys: ['Рыбалка'] } });
    expect(personen.find(p => p.id === 'k')?.elternIds).toEqual(['v']);
    const login = auth.anmelden('altadmin', 'altpasswort1');
    expect(login?.benutzer).toMatchObject({ anzeigename: 'Админ Старый', personId: 'k' });
    expect([...medien.inhaltLesen(medien.mediumNachId('m1'))]).toEqual([...PNG]);
    expect(protokoll.protokollLesen().some(e => e.details === 'IP 99.88.77.66')).toBe(true);
  });

  it('danach steht nirgends mehr Klartext – auch nicht in der alten Sicherungskopie', () => {
    db.schliessen();
    const roh = rohinhalt(pfad);
    for (const geheim of ['Дилшод', 'Малика', 'Старый', 'Рыбалка', 'altadmin', 'Старое фото', 'staroe', '99.88.77.66', '1950-01-01']) {
      expect(roh.includes(geheim), `Klartext gefunden: ${geheim}`).toBe(false);
    }
    expect(readFileSync(join(pfad, 'medien', 'm1')).subarray(0, 4).toString()).toBe('FBV1');
  });

  it('die umgestellte Sicherungskopie lässt sich wiederherstellen', () => {
    db.personLoeschen('k');
    db.backupWiederherstellen('2026-01-01T00-00-00_manuell.db', 'test');
    expect(db.allePersonen().map(p => p.vorname).sort()).toEqual(['Дилшод', 'Малика']);
  });
});
