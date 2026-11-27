import { Person, PersonDaten } from './person.model';

/**
 * Fachliche Regeln für Personen und Beziehungen.
 * Werden im Browser (Formular) UND auf dem Server (Datenbank) verwendet.
 */

/** Für Namensvergleiche: Kleinbuchstaben, ё = е, Leerzeichen vereinheitlicht. */
export function normalisiereName(text: string | undefined): string {
  return (text ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

function gleicherName(a: Pick<PersonDaten, 'vorname' | 'nachname'>, b: Pick<PersonDaten, 'vorname' | 'nachname'>): boolean {
  return normalisiereName(a.vorname) === normalisiereName(b.vorname)
    && normalisiereName(a.nachname) === normalisiereName(b.nachname);
}

/** Sicher doppelt: gleicher Vor- und Nachname UND gleiches (bekanntes) Geburtsdatum. */
export function istDuplikat(neu: PersonDaten, vorhanden: Person): boolean {
  return gleicherName(neu, vorhanden) && !!neu.geburtsdatum && neu.geburtsdatum === vorhanden.geburtsdatum;
}

/** Vielleicht doppelt: gleicher Name, und mindestens ein Geburtsdatum fehlt. */
export function istAehnlich(neu: PersonDaten, vorhanden: Person): boolean {
  return gleicherName(neu, vorhanden) && (!neu.geburtsdatum || !vorhanden.geburtsdatum);
}

export function findeDuplikat(neu: PersonDaten, personen: Person[], ohneId?: string): Person | undefined {
  return personen.find(p => p.id !== ohneId && istDuplikat(neu, p));
}

export function findeAehnliche(neu: PersonDaten, personen: Person[], ohneId?: string): Person[] {
  return personen.filter(p => p.id !== ohneId && istAehnlich(neu, p));
}

/**
 * Geburtsreihenfolge: Eltern müssen vor ihren Kindern geboren sein.
 * Gibt eine verständliche Fehlermeldung zurück oder undefined.
 */
export function geburtsReihenfolgeFehler(
  geburtsdatum: string | undefined, eltern: Person[], kinder: Person[],
): string | undefined {
  if (!geburtsdatum) return undefined;
  const aelter = eltern.find(e => e.geburtsdatum && e.geburtsdatum >= geburtsdatum);
  if (aelter) return `Дата рождения должна быть позже, чем у родителя (${aelter.vorname}, ${aelter.geburtsdatum})`;
  const juenger = kinder.find(k => k.geburtsdatum && k.geburtsdatum <= geburtsdatum);
  if (juenger) return `Дата рождения должна быть раньше, чем у ребёнка (${juenger.vorname}, ${juenger.geburtsdatum})`;
  return undefined;
}

/** Findet Kreise in den Eltern-Beziehungen (jemand wäre sein eigener Vorfahre). */
export function findeZyklus(personen: Pick<Person, 'id' | 'elternIds'>[]): string | undefined {
  const eltern = new Map(personen.map(p => [p.id, p.elternIds]));
  const status = new Map<string, 'besucht' | 'fertig'>();
  const besuchen = (id: string): string | undefined => {
    if (status.get(id) === 'fertig') return undefined;
    if (status.get(id) === 'besucht') return id;
    status.set(id, 'besucht');
    for (const e of eltern.get(id) ?? []) {
      const kreis = besuchen(e);
      if (kreis) return kreis;
    }
    status.set(id, 'fertig');
    return undefined;
  };
  for (const p of personen) {
    const kreis = besuchen(p.id);
    if (kreis) return kreis;
  }
  return undefined;
}

/** Erlaubte Foto-Adressen: eigener Pfad (/images/...) oder http(s). Verhindert z.B. "javascript:". */
export function istErlaubteFotoUrl(url: string): boolean {
  return /^\/[^/]/.test(url) || /^https?:\/\/[^\s]+$/i.test(url);
}
