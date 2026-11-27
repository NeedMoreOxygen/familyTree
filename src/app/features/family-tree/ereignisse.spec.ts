import { anstehendeEreignisse, ereignisText } from './ereignisse';
import { Person } from './person.model';

const p = (id: string, extra: Partial<Person>): Person =>
  ({ id, vorname: id, nachname: 'Т', geschlecht: 'maennlich', elternIds: [], ...extra });

describe('Familienereignisse', () => {
  const heute = new Date(2026, 10, 24); // 24.11.2026

  it('Geburtstag heute mit richtigem Alter', () => {
    const [e] = anstehendeEreignisse([p('a', { geburtsdatum: '1980-11-24' })], heute);
    expect(e).toMatchObject({ art: 'geburtstag', inTagen: 0, jahre: 46, datum: '2026-11-24' });
    expect(ereignisText(e)).toBe('Сегодня день рождения: a Т — 46 лет');
  });

  it('Geburtstag in 3 Tagen, aber nicht in 8 Tagen', () => {
    const l = anstehendeEreignisse([p('a', { geburtsdatum: '2000-11-27' }), p('b', { geburtsdatum: '2000-12-02' })], heute);
    expect(l.map(e => e.personId)).toEqual(['a']);
    expect(ereignisText(l[0])).toBe('27 ноября (через 3 дня) день рождения: a Т — 26 лет');
  });

  it('gestern war kein anstehender Geburtstag', () => {
    expect(anstehendeEreignisse([p('a', { geburtsdatum: '2000-11-23' })], heute)).toEqual([]);
  });

  it('über den Jahreswechsel', () => {
    const [e] = anstehendeEreignisse([p('a', { geburtsdatum: '1990-01-02' })], new Date(2026, 11, 30));
    expect(e).toMatchObject({ datum: '2027-01-02', inTagen: 3, jahre: 37 });
  });

  it('29. Februar wird in Nicht-Schaltjahren am 28. gefeiert', () => {
    const [e] = anstehendeEreignisse([p('a', { geburtsdatum: '2000-02-29' })], new Date(2027, 1, 27));
    expect(e).toMatchObject({ datum: '2027-02-28', inTagen: 1 });
  });

  it('Verstorbene: kein Geburtstag, aber Gedenktag', () => {
    const l = anstehendeEreignisse([p('a', { geburtsdatum: '1940-11-24', sterbedatum: '2005-11-25' })], heute);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ art: 'gedenktag', inTagen: 1, jahre: 21 });
    expect(ereignisText(l[0])).toBe('Завтра день памяти: a Т — 21 год со дня смерти');
  });

  it('ohne Datum oder verstorben ohne Sterbedatum: nichts', () => {
    expect(anstehendeEreignisse([p('a', {}), p('b', { geburtsdatum: '1940-11-24', verstorben: true })], heute)).toEqual([]);
  });

  it('ID ändert sich jedes Jahr (Meldung wird wieder "neu")', () => {
    const [e] = anstehendeEreignisse([p('a', { geburtsdatum: '1980-11-24' })], heute);
    expect(e.id).toBe('geburtstag-a-2026');
  });
});
