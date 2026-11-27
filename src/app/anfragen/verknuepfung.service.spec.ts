import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { VerknuepfungService } from './verknuepfung.service';
import { Anfrage } from './anfrage.model';

const anfrage = (teil: Partial<Anfrage>): Anfrage => ({
  id: 1, art: 'verknuepfung', status: 'offen', benutzerId: 7, benutzername: 'oma', anzeigename: 'Бибимоҳ',
  personId: '4', personName: 'Farrukh Karimov', erstelltAm: '2026-11-24T10:00:00Z', ...teil,
});

describe('VerknuepfungService', () => {
  let service: VerknuepfungService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(VerknuepfungService);
    http = TestBed.inject(HttpTestingController);
  });

  const laden = async (personId: string | null, anfragen: Anfrage[], vergeben: string[] = []) => {
    const p = service.laden();
    http.expectOne('/api/ich/verknuepfung').flush({ personId, anfragen, vergeben });
    await p;
  };

  it('vor dem Laden darf nichts angefragt werden', () => {
    expect(service.darfAnfragen()).toBe(false);
  });

  it('neuer Benutzer ohne Anfrage darf "Это я" wählen', async () => {
    await laden(null, [], ['1']);
    expect(service.darfAnfragen()).toBe(true);
    expect(service.vergeben().has('1')).toBe(true);
  });

  it('mit offener Anfrage keine zweite', async () => {
    await laden(null, [anfrage({})]);
    expect(service.offeneVerknuepfung()?.personId).toBe('4');
    expect(service.darfAnfragen()).toBe(false);
  });

  it('nach Bestätigung verknüpft, keine weitere Anfrage', async () => {
    await laden('4', [anfrage({ status: 'bestaetigt' })]);
    expect(service.personId()).toBe('4');
    expect(service.darfAnfragen()).toBe(false);
    expect(service.letzteBearbeitete()?.status).toBe('bestaetigt');
  });

  it('nach Ablehnung darf erneut angefragt werden', async () => {
    await laden(null, [anfrage({ status: 'abgelehnt', antwort: 'Это не вы' })]);
    expect(service.darfAnfragen()).toBe(true);
    expect(service.letzteBearbeitete()?.antwort).toBe('Это не вы');
  });

  it('"Это я" sendet die Anfrage und lädt den Stand neu', async () => {
    await laden(null, []);
    const p = service.dasBinIch('4');
    const req = http.expectOne('/api/ich/verknuepfung');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ personId: '4' });
    req.flush(anfrage({}));
    await Promise.resolve();
    http.expectOne('/api/ich/verknuepfung').flush({ personId: null, anfragen: [anfrage({})], vergeben: [] });
    await p;
    expect(service.offeneVerknuepfung()).toBeTruthy();
  });
});
