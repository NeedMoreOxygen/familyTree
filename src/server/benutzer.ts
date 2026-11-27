import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { personNamen, verbindung } from './datenbank';
import { blinderIndex, entschluesseln, verschluesseln } from './krypto';
import { KeineBerechtigung, Konflikt, NichtGefunden, UngueltigeDaten } from './fehler';

export type Rolle = 'admin' | 'bearbeiter' | 'leser';
export const ROLLEN: Rolle[] = ['admin', 'bearbeiter', 'leser'];

export interface Benutzer {
  id: number;
  benutzername: string;
  anzeigename: string;
  rolle: Rolle;
  erstelltAm?: string;
  letzterLogin?: string;
  /** Gesperrte Konten können sich nicht anmelden */
  gesperrt?: boolean;
  /** Anzahl aktiver Anmeldungen (nur in der Benutzerliste) */
  sitzungen?: number;
  /** Vom Admin bestätigte eigene Person im Baum */
  personId?: string;
  /** Name dieser Person (nur in der Benutzerliste) */
  personName?: string;
}

/** Wie lange eine Anmeldung gültig bleibt. */
export const SITZUNG_TAGE = 14;
const MIN_PASSWORT = 8;

// ===================== Passwörter =====================

/** scrypt mit zufälligem Salt; Format: scrypt$<salt>$<hash> */
export function passwortHashen(passwort: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(passwort, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function passwortPruefen(passwort: string, gespeichert: string): boolean {
  const [verfahren, salt, hash] = gespeichert.split('$');
  if (verfahren !== 'scrypt' || !salt || !hash) return false;
  const erwartet = Buffer.from(hash, 'base64');
  const tatsaechlich = scryptSync(passwort, Buffer.from(salt, 'base64'), erwartet.length);
  return timingSafeEqual(erwartet, tatsaechlich);
}

// ===================== Eingaben prüfen =====================

/**
 * Login-Namen einheitlich machen: Leerzeichen am Rand weg, Unicode vereinheitlicht (z.B. "й" vom Handy).
 * Groß-/Kleinschreibung spielt beim Vergleich keine Rolle (der Index wird klein geschrieben gebildet).
 */
function nameNormalisieren(wert: string): string {
  return wert.normalize('NFC').trim();
}

function pruefeBenutzername(wert: unknown): string {
  const t = typeof wert === 'string' ? nameNormalisieren(wert) : '';
  if (!/^[\p{L}\d._-]{3,40}$/u.test(t)) {
    throw new UngueltigeDaten('Логин: 3–40 символов (буквы, цифры, «.», «_», «-»)');
  }
  return t;
}

function pruefeAnzeigename(wert: unknown, fallback: string): string {
  const t = typeof wert === 'string' ? wert.trim() : '';
  if (t.length > 60) throw new UngueltigeDaten('Имя слишком длинное (макс. 60 символов)');
  return t || fallback;
}

export function pruefePasswort(wert: unknown): string {
  if (typeof wert !== 'string' || wert.length < MIN_PASSWORT) {
    throw new UngueltigeDaten(`Пароль должен содержать не менее ${MIN_PASSWORT} символов`);
  }
  if (wert.length > 200) throw new UngueltigeDaten('Пароль слишком длинный');
  return wert;
}

function pruefeRolle(wert: unknown): Rolle {
  if (!ROLLEN.includes(wert as Rolle)) throw new UngueltigeDaten('Неизвестная роль');
  return wert as Rolle;
}

// ===================== Benutzer =====================

interface BenutzerZeile {
  id: number; benutzername: string; anzeigename: string; passwort_hash: string; rolle: Rolle;
  erstellt_am: string; letzter_login: string | null; gesperrt: number; person_id: string | null;
}

function alsBenutzer(z: BenutzerZeile): Benutzer {
  return {
    id: z.id,
    // Namen liegen verschlüsselt in der Datenbank
    benutzername: entschluesseln(z.benutzername, 'benutzer.benutzername') ?? '',
    anzeigename: entschluesseln(z.anzeigename, 'benutzer.anzeigename') ?? '',
    rolle: z.rolle,
    erstelltAm: isoZeit(z.erstellt_am), letzterLogin: z.letzter_login ? isoZeit(z.letzter_login) : undefined,
    gesperrt: !!z.gesperrt,
    personId: z.person_id ?? undefined,
  };
}

/** SQLite "JJJJ-MM-TT HH:MM:SS" (UTC) -> ISO */
function isoZeit(sqlite: string): string {
  return sqlite.replace(' ', 'T') + 'Z';
}

export function anzahlBenutzer(): number {
  return (verbindung().prepare('SELECT COUNT(*) AS n FROM benutzer').get() as { n: number }).n;
}

export function benutzerListe(): Benutzer[] {
  const zeilen = verbindung().prepare(
    `SELECT b.*, (SELECT COUNT(*) FROM sitzungen s WHERE s.benutzer_id = b.id AND s.laeuft_ab > ?) AS sitzungen
     FROM benutzer b`,
  ).all(new Date().toISOString()) as unknown as (BenutzerZeile & { sitzungen: number })[];
  const namen = personNamen();
  // Sortieren erst nach dem Entschlüsseln möglich
  return zeilen
    .map(z => ({ ...alsBenutzer(z), sitzungen: z.sitzungen, personName: z.person_id ? namen.get(z.person_id) : undefined }))
    .sort((a, b) => a.benutzername.localeCompare(b.benutzername));
}

export function benutzerAnlegen(eingabe: Record<string, unknown>): Benutzer {
  const benutzername = pruefeBenutzername(eingabe['benutzername']);
  const anzeigename = pruefeAnzeigename(eingabe['anzeigename'], benutzername);
  const passwort = pruefePasswort(eingabe['passwort']);
  // Standardrolle für neue Benutzer: nur ansehen
  const rolle = eingabe['rolle'] === undefined || eingabe['rolle'] === '' ? 'leser' : pruefeRolle(eingabe['rolle']);
  const d = verbindung();
  const index = blinderIndex(benutzername, 'benutzername');
  if (d.prepare('SELECT 1 FROM benutzer WHERE benutzername_index = ?').get(index)) {
    throw new Konflikt('Пользователь с таким логином уже существует');
  }
  const r = d.prepare('INSERT INTO benutzer (benutzername, benutzername_index, anzeigename, passwort_hash, rolle) VALUES (?, ?, ?, ?, ?)')
    .run(verschluesseln(benutzername, 'benutzer.benutzername'), index, verschluesseln(anzeigename, 'benutzer.anzeigename'),
      passwortHashen(passwort), rolle);
  return benutzerNachId(Number(r.lastInsertRowid))!;
}

/**
 * Optionaler Einrichtungscode (Umgebungsvariable FAMILY_EINRICHTUNGSCODE).
 * Ist er gesetzt, kann nur anlegen, wer ihn kennt – sonst könnte auf einem frisch
 * gestarteten, öffentlich erreichbaren Server ein Fremder zuerst Administrator werden.
 */
export function einrichtungscodeNoetig(): boolean {
  return !!process.env['FAMILY_EINRICHTUNGSCODE'];
}

function einrichtungscodePruefen(code: unknown): void {
  const erwartet = process.env['FAMILY_EINRICHTUNGSCODE'];
  if (!erwartet) return;
  const a = createHash('sha256').update(String(code ?? '')).digest();
  const b = createHash('sha256').update(erwartet).digest();
  if (!timingSafeEqual(a, b)) throw new KeineBerechtigung('Неверный код установки');
}

/** Ersten Administrator anlegen – nur möglich, solange es noch keinen Benutzer gibt. */
export function ersteinrichtung(eingabe: Record<string, unknown>): Benutzer {
  einrichtungscodePruefen(eingabe['code']);
  const d = verbindung();
  d.exec('BEGIN IMMEDIATE');
  try {
    if (anzahlBenutzer() > 0) throw new Konflikt('Программа уже настроена');
    const benutzer = benutzerAnlegen({ ...eingabe, rolle: 'admin' });
    d.exec('COMMIT');
    return benutzer;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

export function benutzerNachId(id: number): Benutzer | undefined {
  const z = verbindung().prepare('SELECT * FROM benutzer WHERE id = ?').get(id) as unknown as BenutzerZeile | undefined;
  return z ? alsBenutzer(z) : undefined;
}

/**
 * Rolle / Anzeigename / Passwort / Sperre ändern.
 * Der letzte aktive Administrator kann nicht herabgestuft oder gesperrt werden.
 */
export function benutzerAendern(id: number, eingabe: Record<string, unknown>, ausfuehrender: Benutzer): Benutzer {
  const d = verbindung();
  const vorher = benutzerNachId(id);
  if (!vorher) throw new NichtGefunden('Пользователь не найден');
  if (eingabe['anzeigename'] !== undefined) {
    const anzeigename = pruefeAnzeigename(eingabe['anzeigename'], vorher.benutzername);
    d.prepare('UPDATE benutzer SET anzeigename = ? WHERE id = ?').run(verschluesseln(anzeigename, 'benutzer.anzeigename'), id);
  }
  if (eingabe['rolle'] !== undefined) {
    const rolle = pruefeRolle(eingabe['rolle']);
    if (vorher.rolle === 'admin' && rolle !== 'admin') {
      if (id === ausfuehrender.id) throw new Konflikt('Нельзя снять права администратора с самого себя');
      if (!vorher.gesperrt && anzahlAdmins() <= 1) throw new Konflikt('Должен остаться хотя бы один администратор');
    }
    d.prepare('UPDATE benutzer SET rolle = ? WHERE id = ?').run(rolle, id);
  }
  if (eingabe['gesperrt'] !== undefined) {
    const sperren = eingabe['gesperrt'] === true;
    if (sperren && id === ausfuehrender.id) throw new Konflikt('Нельзя заблокировать самого себя');
    if (sperren && vorher.rolle === 'admin' && !vorher.gesperrt && anzahlAdmins() <= 1) {
      throw new Konflikt('Должен остаться хотя бы один активный администратор');
    }
    d.prepare('UPDATE benutzer SET gesperrt = ? WHERE id = ?').run(sperren ? 1 : 0, id);
    if (sperren) d.prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(id);
  }
  if (eingabe['passwort'] !== undefined) {
    d.prepare('UPDATE benutzer SET passwort_hash = ? WHERE id = ?').run(passwortHashen(pruefePasswort(eingabe['passwort'])), id);
    // Nach Passwort-Reset: alle Sitzungen dieses Benutzers beenden
    d.prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(id);
  }
  return benutzerNachId(id)!;
}

export function benutzerLoeschen(id: number, ausfuehrender: Benutzer): void {
  const b = benutzerNachId(id);
  if (!b) throw new NichtGefunden('Пользователь не найден');
  if (id === ausfuehrender.id) throw new Konflikt('Нельзя удалить самого себя');
  if (b.rolle === 'admin' && !b.gesperrt && anzahlAdmins() <= 1) throw new Konflikt('Должен остаться хотя бы один администратор');
  verbindung().prepare('DELETE FROM benutzer WHERE id = ?').run(id);
}

export function eigenesPasswortAendern(benutzer: Benutzer, alt: unknown, neu: unknown, aktuellesToken: string): void {
  const z = verbindung().prepare('SELECT passwort_hash FROM benutzer WHERE id = ?').get(benutzer.id) as { passwort_hash: string };
  if (typeof alt !== 'string' || !passwortPruefen(alt, z.passwort_hash)) throw new UngueltigeDaten('Текущий пароль неверен');
  const d = verbindung();
  d.prepare('UPDATE benutzer SET passwort_hash = ? WHERE id = ?').run(passwortHashen(pruefePasswort(neu)), benutzer.id);
  // Andere Geräte abmelden, aktuelle Sitzung behalten
  d.prepare('DELETE FROM sitzungen WHERE benutzer_id = ? AND token_hash != ?').run(benutzer.id, tokenHash(aktuellesToken));
}

/** Aktive (nicht gesperrte) Administratoren */
function anzahlAdmins(): number {
  return (verbindung().prepare("SELECT COUNT(*) AS n FROM benutzer WHERE rolle = 'admin' AND gesperrt = 0").get() as { n: number }).n;
}

/** Alle Anmeldungen eines Benutzers beenden (z.B. verlorenes Handy). */
export function sitzungenBeenden(id: number): number {
  if (!benutzerNachId(id)) throw new NichtGefunden('Пользователь не найден');
  return Number(verbindung().prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(id).changes);
}

// ===================== Anmeldung / Sitzungen =====================

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Prüft Benutzername + Passwort. Gibt bei Erfolg ein neues Sitzungs-Token zurück.
 * Gesperrte Konten: Fehler (erst nach richtigem Passwort, damit nichts über Konten verraten wird).
 */
export function anmelden(benutzername: unknown, passwort: unknown): { token: string; benutzer: Benutzer } | undefined {
  if (typeof benutzername !== 'string' || typeof passwort !== 'string') return undefined;
  const d = verbindung();
  // Groß-/Kleinschreibung egal: "Anna", "anna" und "ANNA" sind derselbe Login
  const z = d.prepare('SELECT * FROM benutzer WHERE benutzername_index = ?')
    .get(blinderIndex(nameNormalisieren(benutzername), 'benutzername')) as unknown as BenutzerZeile | undefined;
  // Auch bei unbekanntem Benutzer hashen, damit die Antwortzeit nichts verrät
  const ok = z ? passwortPruefen(passwort, z.passwort_hash) : (passwortPruefen(passwort, passwortHashen('x')), false);
  if (!z || !ok) return undefined;
  if (z.gesperrt) throw new Konflikt('Учётная запись заблокирована. Обратитесь к администратору.');
  return { token: sitzungStarten(z.id), benutzer: alsBenutzer(z) };
}

export function sitzungStarten(benutzerId: number): string {
  const d = verbindung();
  const token = randomBytes(32).toString('base64url');
  const ablauf = new Date(Date.now() + SITZUNG_TAGE * 24 * 3600 * 1000).toISOString();
  d.prepare("DELETE FROM sitzungen WHERE laeuft_ab < ?").run(new Date().toISOString());
  d.prepare('INSERT INTO sitzungen (token_hash, benutzer_id, laeuft_ab) VALUES (?, ?, ?)').run(tokenHash(token), benutzerId, ablauf);
  d.prepare("UPDATE benutzer SET letzter_login = datetime('now') WHERE id = ?").run(benutzerId);
  return token;
}

export function sitzungPruefen(token: string | undefined): Benutzer | undefined {
  if (!token) return undefined;
  const z = verbindung().prepare(
    `SELECT b.* FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id
     WHERE s.token_hash = ? AND s.laeuft_ab > ? AND b.gesperrt = 0`,
  ).get(tokenHash(token), new Date().toISOString()) as unknown as BenutzerZeile | undefined;
  return z ? alsBenutzer(z) : undefined;
}

export function abmelden(token: string | undefined): void {
  if (token) verbindung().prepare('DELETE FROM sitzungen WHERE token_hash = ?').run(tokenHash(token));
}

// ===================== Schutz gegen Passwort-Raten =====================

/** Nach so vielen falschen Passwörtern hintereinander ... */
export const FEHLVERSUCHE_MAX = 5;
/** ... muss man so lange warten (30 Sekunden). */
export const SPERRE_MS = 30 * 1000;
/** Fehlversuche, die länger als das zurückliegen, werden vergessen. */
const ZAEHL_FENSTER_MS = 15 * 60 * 1000;
const fehlversuche = new Map<string, { anzahl: number; letzter: number; gesperrtBis: number }>();

/** Sekunden bis zur Entsperrung, oder 0 wenn nicht gesperrt. */
export function gesperrtFuer(schluessel: string): number {
  const f = fehlversuche.get(schluessel);
  if (!f) return 0;
  const rest = f.gesperrtBis - Date.now();
  if (rest > 0) return Math.ceil(rest / 1000);
  if (f.letzter + ZAEHL_FENSTER_MS < Date.now()) fehlversuche.delete(schluessel);
  return 0;
}

export function fehlversuchMerken(schluessel: string): void {
  const jetzt = Date.now();
  let f = fehlversuche.get(schluessel);
  if (!f || f.letzter + ZAEHL_FENSTER_MS < jetzt) {
    f = { anzahl: 0, letzter: jetzt, gesperrtBis: 0 };
    fehlversuche.set(schluessel, f);
  }
  f.anzahl++;
  f.letzter = jetzt;
  if (f.anzahl >= FEHLVERSUCHE_MAX) {
    // 30 Sekunden warten, danach wieder 5 Versuche
    f.gesperrtBis = jetzt + SPERRE_MS;
    f.anzahl = 0;
  }
}

export function fehlversucheLoeschen(schluessel: string): void {
  fehlversuche.delete(schluessel);
}
