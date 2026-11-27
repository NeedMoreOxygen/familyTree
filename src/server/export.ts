import { Person } from '../app/features/family-tree/person.model';

export const EXPORT_FORMAT = 'familyBaum';
export const EXPORT_VERSION = 1;

/** Vollständiger Export – kann später wieder importiert werden. */
export function alsJson(personen: Person[]): string {
  return JSON.stringify({
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportiertAm: new Date().toISOString(),
    anzahl: personen.length,
    personen,
  }, null, 2);
}
