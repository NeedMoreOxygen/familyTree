import { alter, istVerstorben, jahreWort, lebensjahre } from './person-utils';
import { Person } from './person.model';

const p = (extra: Partial<Person>): Person => ({ id: '1', vorname: 'A', nachname: 'B', geschlecht: 'weiblich', elternIds: [], ...extra });

describe('Alter', () => {
  it('zählt erst ab dem Geburtstag ein Jahr mehr', () => {
    expect(alter(p({ geburtsdatum: '2000-06-15', sterbedatum: '2020-06-14' }))).toBe(19);
    expect(alter(p({ geburtsdatum: '2000-06-15', sterbedatum: '2020-06-15' }))).toBe(20);
  });
  it('verstorben ohne Sterbedatum: Alter unbekannt', () => {
    expect(alter(p({ geburtsdatum: '1900-01-01', verstorben: true }))).toBeUndefined();
  });
  it('ohne Geburtsdatum: Alter unbekannt', () => {
    expect(alter(p({}))).toBeUndefined();
  });
});

describe('Lebensjahre und Status', () => {
  it('zeigt Zeitraum bzw. Geburtsjahr', () => {
    expect(lebensjahre(p({ geburtsdatum: '1940-01-01', sterbedatum: '2005-01-01' }))).toBe('1940 – 2005');
    expect(lebensjahre(p({ geburtsdatum: '1990-01-01' }))).toBe('* 1990');
    expect(lebensjahre(p({ geburtsdatum: '1940-01-01', verstorben: true }))).toBe('1940 – ?');
  });
  it('Sterbedatum bedeutet verstorben', () => {
    expect(istVerstorben(p({ sterbedatum: '2000-01-01' }))).toBe(true);
    expect(istVerstorben(p({}))).toBe(false);
  });
});

describe('Russische Pluralformen', () => {
  it.each([[1, 'год'], [2, 'года'], [4, 'года'], [5, 'лет'], [11, 'лет'], [12, 'лет'], [21, 'год'], [22, 'года'], [100, 'лет']])(
    '%i -> %s', (n, wort) => expect(jahreWort(n)).toBe(wort),
  );
});

describe('kinderSortieren', () => {
  it('gewählte Nummer zuerst, dann Geburtsdatum, dann ID', async () => {
    const { kinderSortieren } = await import('./person-utils');
    const kinder = [
      { id: 'a', geburtsdatum: '2000-01-01' },
      { id: 'b', geburtsdatum: '2005-01-01', reihenfolge: 1 },
      { id: 'c', geburtsdatum: '1999-01-01' },
      { id: 'd', reihenfolge: 2 },
      { id: 'e' },
    ];
    expect(kinderSortieren(kinder).map(k => k.id)).toEqual(['b', 'd', 'c', 'a', 'e']);
  });
});
