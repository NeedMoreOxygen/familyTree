import { findeAehnliche, findeDuplikat, findeZyklus, geburtsReihenfolgeFehler, istErlaubteFotoUrl } from './regeln';
import { Person } from './person.model';

const p = (id: string, vorname: string, extra: Partial<Person> = {}): Person =>
  ({ id, vorname, nachname: 'Турaнов', geschlecht: 'maennlich', elternIds: [], ...extra });

describe('Duplikate', () => {
  const vorhanden = [p('1', 'Алёна', { geburtsdatum: '1990-01-01' }), p('2', 'Иван')];

  it('gleicher Name + gleiches Datum ist ein Duplikat (ё = е, Groß/klein egal)', () => {
    expect(findeDuplikat({ ...p('x', 'АЛЕНА'), geburtsdatum: '1990-01-01' }, vorhanden)?.id).toBe('1');
  });

  it('anderes Datum ist kein Duplikat', () => {
    expect(findeDuplikat({ ...p('x', 'Алёна'), geburtsdatum: '1991-01-01' }, vorhanden)).toBeUndefined();
  });

  it('beim Bearbeiten zählt die Person selbst nicht', () => {
    expect(findeDuplikat({ ...p('1', 'Алёна'), geburtsdatum: '1990-01-01' }, vorhanden, '1')).toBeUndefined();
  });

  it('gleicher Name ohne Datum gilt als "ähnlich" (Rückfrage)', () => {
    expect(findeAehnliche(p('x', 'Иван'), vorhanden).map(a => a.id)).toEqual(['2']);
    expect(findeAehnliche(p('x', 'Пётр'), vorhanden)).toEqual([]);
  });
});

describe('Geburtsreihenfolge', () => {
  const vater = p('v', 'Отец', { geburtsdatum: '1960-05-05' });
  const kind = p('k', 'Сын', { geburtsdatum: '1990-01-01' });

  it('Kind nach den Eltern geboren: in Ordnung', () => {
    expect(geburtsReihenfolgeFehler('1985-01-01', [vater], [kind])).toBeUndefined();
  });
  it('Kind vor dem Elternteil geboren: Fehler', () => {
    expect(geburtsReihenfolgeFehler('1950-01-01', [vater], [])).toContain('позже');
  });
  it('Elternteil nach dem eigenen Kind geboren: Fehler', () => {
    expect(geburtsReihenfolgeFehler('1995-01-01', [], [kind])).toContain('раньше');
  });
  it('ohne Datum keine Prüfung', () => {
    expect(geburtsReihenfolgeFehler(undefined, [vater], [kind])).toBeUndefined();
  });
});

describe('Kreise in Beziehungen', () => {
  it('erkennt, wenn jemand sein eigener Vorfahre wäre', () => {
    expect(findeZyklus([p('a', 'A', { elternIds: ['b'] }), p('b', 'B', { elternIds: ['c'] }), p('c', 'C', { elternIds: ['a'] })])).toBeTruthy();
  });
  it('normaler Baum hat keinen Kreis', () => {
    expect(findeZyklus([p('a', 'A'), p('b', 'B', { elternIds: ['a'] }), p('c', 'C', { elternIds: ['a', 'b'] })])).toBeUndefined();
  });
});

describe('Foto-Adressen', () => {
  it('erlaubt eigene Pfade und http(s)', () => {
    expect(istErlaubteFotoUrl('/images/family-bilder/a.jpg')).toBe(true);
    expect(istErlaubteFotoUrl('https://example.org/a.jpg')).toBe(true);
  });
  it('blockiert gefährliche oder fremde Schemata', () => {
    expect(istErlaubteFotoUrl('javascript:alert(1)')).toBe(false);
    expect(istErlaubteFotoUrl('//evil.example/a.jpg')).toBe(false);
    expect(istErlaubteFotoUrl('data:text/html,x')).toBe(false);
  });
});
