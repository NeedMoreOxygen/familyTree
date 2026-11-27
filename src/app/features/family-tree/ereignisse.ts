import { Person } from './person.model';
import { istVerstorben, jahreWort } from './person-utils';

export type EreignisArt = 'geburtstag' | 'gedenktag';

/** Ein bevorstehendes Familienereignis (Geburtstag eines Lebenden, Gedenktag eines Verstorbenen). */
export interface Ereignis {
  /** Eindeutig pro Person, Art und Jahr – für "gelesen"/"ungelesen" */
  id: string;
  art: EreignisArt;
  personId: string;
  name: string;
  /** Datum des Ereignisses (JJJJ-MM-TT) */
  datum: string;
  /** 0 = heute, 1 = morgen … */
  inTagen: number;
  /** Geburtstag: Alter, das erreicht wird · Gedenktag: Jahre seit dem Tod */
  jahre: number;
}

const MONATE_GENITIV = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
                        'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/**
 * Geburtstage (lebende Personen) und Gedenktage (Todestag verstorbener Personen)
 * von heute bis in `tage` Tagen, sortiert nach Datum.
 */
export function anstehendeEreignisse(personen: Person[], heute: Date, tage = 7): Ereignis[] {
  const start = tagesbeginn(heute);
  const liste: Ereignis[] = [];
  for (const p of personen) {
    const name = `${p.vorname} ${p.nachname}`.trim();
    if (!istVerstorben(p) && p.geburtsdatum) {
      const e = naechsterJahrestag(p.geburtsdatum, start, tage);
      if (e) liste.push({ id: `geburtstag-${p.id}-${e.datum.slice(0, 4)}`, art: 'geburtstag', personId: p.id, name, ...e });
    }
    if (p.sterbedatum) {
      const e = naechsterJahrestag(p.sterbedatum, start, tage);
      if (e && e.jahre > 0) liste.push({ id: `gedenktag-${p.id}-${e.datum.slice(0, 4)}`, art: 'gedenktag', personId: p.id, name, ...e });
    }
  }
  return liste.sort((a, b) => a.inTagen - b.inTagen || a.name.localeCompare(b.name));
}

/** Verständlicher Text, z.B. "Сегодня день рождения: Алӣ Валиев — 46 лет" */
export function ereignisText(e: Ereignis): string {
  const wann = e.inTagen === 0 ? 'Сегодня' : e.inTagen === 1 ? 'Завтра' : `${datumKurz(e.datum)} (через ${e.inTagen} ${tageWort(e.inTagen)})`;
  return e.art === 'geburtstag'
    ? `${wann} день рождения: ${e.name} — ${e.jahre} ${jahreWort(e.jahre)}`
    : `${wann} день памяти: ${e.name} — ${e.jahre} ${jahreWort(e.jahre)} со дня смерти`;
}

/** "28 ноября" */
export function datumKurz(iso: string): string {
  const [, m, t] = iso.split('-').map(Number);
  return `${t} ${MONATE_GENITIV[m - 1]}`;
}

function tageWort(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'день';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дня';
  return 'дней';
}

/** Nächster Jahrestag eines Datums ab `start` innerhalb von `tage` Tagen (29.02. -> 28.02. in Nicht-Schaltjahren). */
function naechsterJahrestag(iso: string, start: Date, tage: number): { datum: string; inTagen: number; jahre: number } | undefined {
  const [jahr, monat, tag] = iso.split('-').map(Number);
  for (const j of [start.getFullYear(), start.getFullYear() + 1]) {
    const t = monat === 2 && tag === 29 && !istSchaltjahr(j) ? 28 : tag;
    const termin = new Date(j, monat - 1, t);
    const inTagen = Math.round((termin.getTime() - start.getTime()) / 86_400_000);
    if (inTagen >= 0 && inTagen <= tage) {
      return { datum: `${j}-${pad(monat)}-${pad(t)}`, inTagen, jahre: j - jahr };
    }
  }
  return undefined;
}

function tagesbeginn(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function istSchaltjahr(j: number): boolean {
  return (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
