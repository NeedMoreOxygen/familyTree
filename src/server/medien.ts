import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bildVerweisEntfernen, medienOrdner, personFelderSetzen, verbindung } from './datenbank';
import { dateiEntschluesseln, dateiVerschluesseln, entschluesseln, verschluesseln } from './krypto';
import { Benutzer } from './benutzer';
import { KeineBerechtigung, NichtGefunden, UngueltigeDaten } from './fehler';

/** Archiv-Kategorien ("profilbild" ist das Profilfoto und erscheint nicht im Archiv). */
export const KATEGORIEN = ['kinderfotos', 'jugendfotos', 'familienfotos', 'hochzeitsfotos', 'abschluesse', 'zertifikate', 'videos', 'dokumente', 'profilbild'] as const;
export type Kategorie = typeof KATEGORIEN[number];

/** Maximale Dateigröße */
export const MAX_BYTES = 50 * 1024 * 1024;

export interface Medium {
  id: string;
  personId: string;
  kategorie: Kategorie;
  titel?: string;
  dateiname: string;
  mime: string;
  groesse: number;
  erstelltAm: string;
  hochgeladenVon?: string;
  url: string;
}

interface MediumZeile {
  id: string; person_id: string; kategorie: Kategorie; titel: string | null; dateiname: string;
  mime: string; groesse: number; erstellt_am: string; hochgeladen_von: string | null;
}

/** Kontext für die verschlüsselten Angaben eines Archiv-Eintrags */
const kontext = (spalte: 'titel' | 'dateiname' | 'hochgeladen_von', id: string) => `medium.${spalte}:${id}`;

function alsMedium(z: MediumZeile): Medium {
  return {
    id: z.id, personId: z.person_id, kategorie: z.kategorie, titel: entschluesseln(z.titel, kontext('titel', z.id)),
    dateiname: entschluesseln(z.dateiname, kontext('dateiname', z.id)) ?? 'datei', mime: z.mime, groesse: z.groesse,
    erstelltAm: z.erstellt_am.replace(' ', 'T') + 'Z', hochgeladenVon: entschluesseln(z.hochgeladen_von, kontext('hochgeladen_von', z.id)),
    url: `/api/medien/${z.id}`,
  };
}

/**
 * Dateityp anhand der ersten Bytes erkennen (nicht der Angabe des Browsers vertrauen).
 * Nur Bilder, Videos und PDF sind erlaubt.
 */
export function dateitypErkennen(daten: Buffer): string | undefined {
  const beginn = (bytes: number[], ab = 0) => bytes.every((b, i) => daten[ab + i] === b);
  if (beginn([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (beginn([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (beginn([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (beginn([0x52, 0x49, 0x46, 0x46]) && beginn([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (beginn([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (beginn([0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  if (beginn([0x66, 0x74, 0x79, 0x70], 4)) return 'video/mp4'; // ....ftyp (MP4/MOV)
  return undefined;
}

/** Wer darf Dateien zu dieser Person hochladen/löschen: Admin, Redakteur oder die Person selbst. */
export function darfPersonBearbeiten(benutzer: Benutzer, personId: string): boolean {
  if (benutzer.rolle === 'admin' || benutzer.rolle === 'bearbeiter') return true;
  const z = verbindung().prepare('SELECT person_id FROM benutzer WHERE id = ?').get(benutzer.id) as { person_id: string | null } | undefined;
  return z?.person_id === personId;
}

function personPruefen(personId: string): void {
  if (!verbindung().prepare('SELECT 1 FROM personen WHERE id = ?').get(personId)) throw new NichtGefunden('Человек не найден');
}

export function medienListe(personId: string): Medium[] {
  personPruefen(personId);
  const zeilen = verbindung().prepare(
    "SELECT * FROM medien WHERE person_id = ? AND kategorie != 'profilbild' ORDER BY erstellt_am DESC, rowid DESC",
  ).all(personId) as unknown as MediumZeile[];
  return zeilen.map(alsMedium);
}

export function mediumNachId(id: string): Medium & { pfad: string } {
  if (!/^[\w-]+$/.test(id)) throw new NichtGefunden('Файл не найден');
  const z = verbindung().prepare('SELECT * FROM medien WHERE id = ?').get(id) as unknown as MediumZeile | undefined;
  if (!z) throw new NichtGefunden('Файл не найден');
  return { ...alsMedium(z), pfad: join(medienOrdner(), z.id) };
}

export function hochladen(
  benutzer: Benutzer, personId: string, daten: Buffer,
  angaben: { kategorie?: unknown; titel?: unknown; dateiname?: unknown },
): Medium {
  personPruefen(personId);
  if (!darfPersonBearbeiten(benutzer, personId)) throw new KeineBerechtigung('Недостаточно прав для загрузки файлов этому человеку');
  if (!KATEGORIEN.includes(angaben.kategorie as Kategorie)) throw new UngueltigeDaten('Неизвестная категория');
  if (!daten?.length) throw new UngueltigeDaten('Файл пустой');
  if (daten.length > MAX_BYTES) throw new UngueltigeDaten('Файл слишком большой (макс. 50 МБ)');
  const mime = dateitypErkennen(daten);
  if (!mime) throw new UngueltigeDaten('Этот тип файла не поддерживается. Можно: JPG, PNG, GIF, WebP, MP4, WebM, PDF');
  const kategorie = angaben.kategorie as Kategorie;
  if (kategorie === 'profilbild' && !mime.startsWith('image/')) throw new UngueltigeDaten('Для фото профиля нужна картинка');

  const titel = typeof angaben.titel === 'string' ? angaben.titel.trim().slice(0, 200) || null : null;
  const dateiname = (typeof angaben.dateiname === 'string' ? angaben.dateiname : 'datei')
    .replace(/[\\/\r\n"]/g, '_').trim().slice(0, 200) || 'datei';
  const id = randomUUID();
  // Datei nur verschlüsselt auf die Festplatte schreiben
  writeFileSync(join(medienOrdner(), id), dateiVerschluesseln(daten, `medium-datei:${id}`), { mode: 0o600 });
  try {
    verbindung().prepare(`INSERT INTO medien (id, person_id, kategorie, titel, dateiname, mime, groesse, hochgeladen_von)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, personId, kategorie, verschluesseln(titel, kontext('titel', id)), verschluesseln(dateiname, kontext('dateiname', id)),
        mime, daten.length, verschluesseln(benutzer.anzeigename, kontext('hochgeladen_von', id)));
  } catch (e) {
    rmSync(join(medienOrdner(), id), { force: true });
    throw e;
  }
  return mediumNachId(id);
}

/** Neues Profilbild: als Medium speichern, foto_url setzen, altes Profilbild entfernen. */
export function profilbildSetzen(benutzer: Benutzer, personId: string, daten: Buffer, dateiname: unknown): Medium {
  const alt = verbindung().prepare("SELECT id FROM medien WHERE person_id = ? AND kategorie = 'profilbild'").all(personId) as { id: string }[];
  const neu = hochladen(benutzer, personId, daten, { kategorie: 'profilbild', dateiname });
  personFelderSetzen(personId, { fotoUrl: neu.url }, benutzer.anzeigename);
  for (const a of alt) loeschenOhnePruefung(a.id);
  return neu;
}

/** Dateiinhalt entschlüsselt lesen (zum Ausliefern an angemeldete Benutzer). */
export function inhaltLesen(m: Medium & { pfad: string }): Buffer {
  return dateiEntschluesseln(readFileSync(m.pfad), `medium-datei:${m.id}`);
}

export function loeschen(benutzer: Benutzer, id: string): Medium {
  const m = mediumNachId(id);
  if (!darfPersonBearbeiten(benutzer, m.personId)) throw new KeineBerechtigung('Недостаточно прав для удаления этого файла');
  loeschenOhnePruefung(id);
  return m;
}

function loeschenOhnePruefung(id: string): void {
  const z = verbindung().prepare('SELECT person_id FROM medien WHERE id = ?').get(id) as { person_id: string } | undefined;
  if (z) bildVerweisEntfernen(z.person_id, id);
  verbindung().prepare('DELETE FROM medien WHERE id = ?').run(id);
  rmSync(join(medienOrdner(), id), { force: true });
}
