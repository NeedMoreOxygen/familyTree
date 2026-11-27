import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Verschlüsselung gespeicherter Daten ("Encryption at Rest").
 *
 *  - Texte/JSON:   AES-256-GCM, Format "v1:" + base64(IV | Tag | Geheimtext)
 *  - Dateien:      AES-256-GCM, Kopf "FBV1" + IV + Tag + Geheimtext
 *  - Suchschlüssel (z.B. Anmeldename): HMAC-SHA256 ("blinder Index") – ohne Schlüssel nicht zurückzurechnen
 *
 * Jeder Wert ist an seinen Kontext gebunden (z.B. "person:<id>"): ein Geheimtext lässt sich nicht
 * unbemerkt in eine andere Zeile kopieren.
 *
 * Der Hauptschlüssel liegt NICHT im Datenordner, sondern:
 *  1. in der Umgebungsvariable FAMILY_SCHLUESSEL (base64, 32 Byte) oder
 *  2. in der Datei FAMILY_SCHLUESSEL_DATEI (Standard: ~/.config/familybaum/schluessel.key).
 * Fehlt beides, wird beim ersten Start eine Schlüsseldatei erzeugt.
 */

const PRAEFIX = 'v1:';
const DATEI_KOPF = Buffer.from('FBV1');
const IV_LAENGE = 12;
const TAG_LAENGE = 16;

interface Schluessel { daten: Buffer; index: Buffer; }
let schluessel: Schluessel | undefined;

export class SchluesselFehler extends Error {}

export function schluesselDatei(): string {
  return process.env['FAMILY_SCHLUESSEL_DATEI'] ?? join(homedir(), '.config', 'familybaum', 'schluessel.key');
}

function hauptschluessel(): Buffer {
  const ausUmgebung = process.env['FAMILY_SCHLUESSEL'];
  if (ausUmgebung) return pruefen(Buffer.from(ausUmgebung.trim(), 'base64'), 'FAMILY_SCHLUESSEL');

  const datei = schluesselDatei();
  if (existsSync(datei)) return pruefen(Buffer.from(readFileSync(datei, 'utf8').trim(), 'base64'), datei);

  const neu = randomBytes(32);
  mkdirSync(dirname(datei), { recursive: true, mode: 0o700 });
  writeFileSync(datei, neu.toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
  console.warn(
    `\n[familyBaum] Neuer Verschlüsselungsschlüssel erzeugt: ${datei}\n` +
    '[familyBaum] WICHTIG: Diese Datei sicher aufbewahren (z.B. Passwort-Manager oder USB-Stick).\n' +
    '[familyBaum] Ohne sie sind die Daten und Sicherungskopien NICHT wiederherstellbar.\n',
  );
  return neu;
}

function pruefen(k: Buffer, quelle: string): Buffer {
  if (k.length !== 32) throw new SchluesselFehler(`Schlüssel aus ${quelle} ist ungültig (erwartet: 32 Byte, base64)`);
  return k;
}

function laden(): Schluessel {
  if (schluessel) return schluessel;
  const haupt = hauptschluessel();
  // Getrennte Unterschlüssel für Verschlüsselung und Suchindex
  const ableiten = (zweck: string) => Buffer.from(hkdfSync('sha256', haupt, Buffer.alloc(0), `familyBaum/${zweck}`, 32));
  schluessel = { daten: ableiten('daten-v1'), index: ableiten('index-v1') };
  return schluessel;
}

/** Nur für Tests: Schlüssel neu einlesen (z.B. nach Änderung der Umgebungsvariable). */
export function schluesselVergessen(): void {
  schluessel = undefined;
}

function verschluesselnRoh(klartext: Buffer, kontext: string): Buffer {
  const iv = randomBytes(IV_LAENGE);
  const c = createCipheriv('aes-256-gcm', laden().daten, iv);
  c.setAAD(Buffer.from(kontext));
  const geheim = Buffer.concat([c.update(klartext), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), geheim]);
}

function entschluesselnRoh(paket: Buffer, kontext: string): Buffer {
  const iv = paket.subarray(0, IV_LAENGE);
  const tag = paket.subarray(IV_LAENGE, IV_LAENGE + TAG_LAENGE);
  const d = createDecipheriv('aes-256-gcm', laden().daten, iv);
  d.setAAD(Buffer.from(kontext));
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(paket.subarray(IV_LAENGE + TAG_LAENGE)), d.final()]);
  } catch {
    throw new SchluesselFehler('Daten können nicht entschlüsselt werden (falscher Schlüssel oder beschädigte Daten)');
  }
}

export function istVerschluesselt(wert: unknown): boolean {
  return typeof wert === 'string' && wert.startsWith(PRAEFIX);
}

/** Text verschlüsseln; null/undefined/'' bleiben null. */
export function verschluesseln(text: string | null | undefined, kontext: string): string | null {
  if (text === null || text === undefined || text === '') return null;
  return PRAEFIX + verschluesselnRoh(Buffer.from(text, 'utf8'), kontext).toString('base64');
}

/** Text entschlüsseln. Noch unverschlüsselte Altwerte werden unverändert zurückgegeben. */
export function entschluesseln(wert: string | null | undefined, kontext: string): string | undefined {
  if (wert === null || wert === undefined) return undefined;
  if (!istVerschluesselt(wert)) return wert;
  return entschluesselnRoh(Buffer.from(wert.slice(PRAEFIX.length), 'base64'), kontext).toString('utf8');
}

export function verschluesselnJson(wert: unknown, kontext: string): string {
  return verschluesseln(JSON.stringify(wert), kontext)!;
}

export function entschluesselnJson<T>(wert: string, kontext: string): T {
  return JSON.parse(entschluesseln(wert, kontext)!) as T;
}

/** Blinder Index: gleiche Eingabe -> gleicher Wert, aber ohne Schlüssel nicht umkehrbar. */
export function blinderIndex(text: string, zweck: string): string {
  return createHmac('sha256', laden().index).update(`${zweck}:${text.trim().toLowerCase()}`).digest('hex');
}

export function istVerschluesselteDatei(inhalt: Buffer): boolean {
  return inhalt.subarray(0, DATEI_KOPF.length).equals(DATEI_KOPF);
}

export function dateiVerschluesseln(inhalt: Buffer, kontext: string): Buffer {
  return Buffer.concat([DATEI_KOPF, verschluesselnRoh(inhalt, kontext)]);
}

export function dateiEntschluesseln(inhalt: Buffer, kontext: string): Buffer {
  if (!istVerschluesselteDatei(inhalt)) return inhalt; // Altbestand (wird bei der Migration verschlüsselt)
  return entschluesselnRoh(inhalt.subarray(DATEI_KOPF.length), kontext);
}
