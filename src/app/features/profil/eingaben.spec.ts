import { TestBed } from '@angular/core/testing';
import { ChipsEingabe } from './chips-eingabe/chips-eingabe';
import { ZeitpunktFeld } from './zeitpunkt-feld/zeitpunkt-feld';

describe('ChipsEingabe', () => {
  let c: ChipsEingabe;
  beforeEach(() => { c = TestBed.createComponent(ChipsEingabe).componentInstance; });
  const taste = (key: string) => c.taste(new KeyboardEvent('keydown', { key }));

  it('Enter fügt den Eintrag hinzu, ohne Doppelte und ohne Leere', () => {
    c.text.set(' Футбол '); taste('Enter');
    c.text.set('Футбол'); taste('Enter');
    c.text.set('   '); taste('Enter');
    expect(c.werte()).toEqual(['Футбол']);
  });

  it('Komma trennt ebenfalls, Rücktaste im leeren Feld entfernt den letzten', () => {
    c.text.set('чай'); taste(',');
    c.text.set('кофе'); taste('Enter');
    taste('Backspace');
    expect(c.werte()).toEqual(['чай']);
  });

  it('beim Verlassen des Feldes wird übernommen', () => {
    c.text.set('Душанбе'); c.uebernehmen();
    expect(c.werte()).toEqual(['Душанбе']);
  });
});

describe('ZeitpunktFeld', () => {
  let z: ZeitpunktFeld;
  beforeEach(() => { z = TestBed.createComponent(ZeitpunktFeld).componentInstance; });

  it('nur Jahr oder Monat + Jahr', () => {
    z.setzen('', '2019');
    expect(z.wert()).toBe('2019');
    z.setzen('06', '2019');
    expect(z.wert()).toBe('2019-06');
    expect([z.monat(), z.jahr()]).toEqual(['06', '2019']);
  });

  it('Zwischenstände beim Tippen bleiben erhalten (keine verlorenen Ziffern)', () => {
    z.setzen('', '19');
    expect(z.jahr()).toBe('19');
    z.setzen('05', '');
    expect([z.monat(), z.jahr()]).toEqual(['05', '']);
  });

  it('Buchstaben werden entfernt, leer = kein Wert', () => {
    z.setzen('', '20a2b4');
    expect(z.wert()).toBe('2024');
    z.setzen('', '');
    expect(z.wert()).toBeUndefined();
  });
});
