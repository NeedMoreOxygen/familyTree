import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FilterService } from './filter.service';
import { FamilyService } from './family.service';
import { Person } from './person.model';

const personen: Person[] = [
  { id: 'v', vorname: 'Турахон', nachname: 'Туранов', geschlecht: 'maennlich', geburtsdatum: '1950-01-01', partnerId: 'm', elternIds: [] },
  { id: 'm', vorname: 'Сабо', nachname: 'Туранова', geschlecht: 'weiblich', sterbedatum: '2020-01-01', partnerId: 'v', elternIds: [] },
  { id: 'a', vorname: 'Рано', nachname: 'Туранова', geschlecht: 'weiblich', geburtsdatum: '1980-01-01', partnerId: 'x', elternIds: ['v', 'm'],
    beruf: 'Главный врач', profil: { faehigkeiten: ['Шитьё', 'Английский язык'] } },
  { id: 'x', vorname: 'Алишер', nachname: 'Каримов', geschlecht: 'maennlich', partnerId: 'a', elternIds: [] },
  { id: 'e', vorname: 'Внук', nachname: 'Каримов', geschlecht: 'maennlich', geburtsdatum: '2010-01-01', elternIds: ['a', 'x'] },
  { id: 'b', vorname: 'Сунат', nachname: 'Туранов', geschlecht: 'maennlich', geburtsdatum: '1985-01-01', elternIds: ['v', 'm'],
    beruf: 'Программист', profil: { faehigkeiten: ['Excel', 'C++', 'Английский язык'] } },
];

describe('FilterService', () => {
  let filter: FilterService;
  let family: FamilyService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    family = TestBed.inject(FamilyService);
    filter = TestBed.inject(FilterService);
    TestBed.inject(HttpTestingController).expectOne('/api/personen').flush(personen);
    family.personen.set(personen);
  });

  const ids = () => filter.treffer().map(p => p.id).sort();

  it('ohne Filter ist nichts aktiv', () => {
    expect(filter.aktiv()).toBe(false);
    expect(filter.istTreffer('v')).toBeUndefined();
  });

  it('sucht in Vor- und Nachnamen, mehrere Wörter', () => {
    filter.suchtext.set('туранова');
    expect(ids()).toEqual(['a', 'm']);
    filter.suchtext.set('рано туран');
    expect(ids()).toEqual(['a']);
  });

  it('findet Menschen über den Beruf', () => {
    filter.suchtext.set('врач');
    expect(ids()).toEqual(['a']);
    filter.suchtext.set('программ');
    expect(ids()).toEqual(['b']);
  });

  it('findet Menschen über Навыки, auch kombiniert mit dem Namen', () => {
    filter.suchtext.set('английский');
    expect(ids()).toEqual(['a', 'b']);
    filter.suchtext.set('excel');
    expect(ids()).toEqual(['b']);
    filter.suchtext.set('c++');
    expect(ids()).toEqual(['b']);
    filter.suchtext.set('рано английский');
    expect(ids()).toEqual(['a']);
  });

  it('filtert nach Geburtsjahr (von – bis)', () => {
    filter.jahrVon.set(1979);
    filter.jahrBis.set(1986);
    expect(ids()).toEqual(['a', 'b']);
  });

  it('Familienzweig enthält Kind, eingeheirateten Partner und Enkel', () => {
    expect(filter.zweige().map(z => z.id)).toEqual(['a', 'b']);
    filter.zweigId.set('a');
    expect(ids()).toEqual(['a', 'e', 'x']);
    expect(filter.istTreffer('b')).toBe(false);
  });
});
