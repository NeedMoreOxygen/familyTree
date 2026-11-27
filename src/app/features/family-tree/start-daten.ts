import { Person } from './person.model';

/**
 * Startdaten für einen neuen (oder zurückgesetzten) Stammbaum:
 * eine Beispielperson mit typischem tadschikischem Platzhalternamen
 * (vergleichbar mit "Max Mustermann"). Kann danach bearbeitet oder gelöscht werden.
 */
export const START_DATEN: Person[] = [
  {
    id: 'beispiel',
    vorname: 'Алӣ',
    nachname: 'Валиев',
    geschlecht: 'maennlich',
    geburtsdatum: '1980-01-01',
    geburtsort: 'Душанбе',
    biografie: 'Пример. Измените данные этого человека или добавьте к нему родственников.',
    elternIds: [],
  },
];
