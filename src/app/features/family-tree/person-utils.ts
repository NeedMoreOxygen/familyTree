import { Person } from './person.model';

export function istVerstorben(p: Person): boolean {
  return !!p.verstorben || !!p.sterbedatum;
}

export function initialen(p: Person): string {
  return (p.vorname[0] ?? '') + (p.nachname[0] ?? '');
}

/** z.B. "1940 – 2010", "* 1980" oder "† 2010" */
export function lebensjahre(p: Person): string {
  const von = p.geburtsdatum?.slice(0, 4);
  const bis = p.sterbedatum?.slice(0, 4);
  if (von && bis) return `${von} – ${bis}`;
  if (von) return istVerstorben(p) ? `${von} – ?` : `* ${von}`;
  if (bis) return `? – ${bis}`;
  return '';
}

/** Alter in Jahren (bei Verstorbenen: erreichtes Alter). */
export function alter(p: Person): number | undefined {
  if (!p.geburtsdatum) return undefined;
  if (istVerstorben(p) && !p.sterbedatum) return undefined;
  const geb = new Date(p.geburtsdatum);
  const ende = p.sterbedatum ? new Date(p.sterbedatum) : new Date();
  let jahre = ende.getFullYear() - geb.getFullYear();
  const vorGeburtstag =
    ende.getMonth() < geb.getMonth() ||
    (ende.getMonth() === geb.getMonth() && ende.getDate() < geb.getDate());
  if (vorGeburtstag) jahre--;
  return jahre >= 0 ? jahre : undefined;
}

/** "12 мая 1978" */
export function datumText(iso?: string): string {
  if (!iso) return '';
  return new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric',
  }).replace(' г.', '');
}

/** Russische Pluralform für "год/года/лет". */
export function jahreWort(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'год';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'года';
  return 'лет';
}

/**
 * Geschwister von links nach rechts sortieren:
 * zuerst nach selbst gewählter Nummer (1, 2, 3 …), Kinder ohne Nummer danach nach Geburtsdatum.
 * Bei Gleichstand entscheidet die ID – so bleibt der Baum immer gleich angeordnet.
 */
export function kinderSortieren<T extends Pick<Person, 'id' | 'reihenfolge' | 'geburtsdatum'>>(kinder: T[]): T[] {
  return [...kinder].sort((a, b) =>
    (a.reihenfolge ?? Infinity) - (b.reihenfolge ?? Infinity)
    || (a.geburtsdatum ?? '9999').localeCompare(b.geburtsdatum ?? '9999')
    || a.id.localeCompare(b.id));
}
