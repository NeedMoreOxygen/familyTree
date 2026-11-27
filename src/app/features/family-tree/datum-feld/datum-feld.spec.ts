import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { DatumFeld, datumFehlerText } from './datum-feld';

describe('DatumFeld', () => {
  let feld: DatumFeld;
  let wert: string | undefined;

  beforeEach(() => {
    feld = TestBed.createComponent(DatumFeld).componentInstance;
    wert = undefined;
    feld.registerOnChange(w => (wert = w));
  });

  const waehlen = (tag: string, monat: string, jahr: string) => {
    feld.tagGewaehlt({ target: { value: tag } } as unknown as Event);
    feld.monatGewaehlt({ target: { value: monat } } as unknown as Event);
    feld.jahrEingegeben({ target: { value: jahr } } as unknown as Event);
  };
  const fehler = () => feld.validate(new FormControl());

  it('liest einen gespeicherten Wert ein', () => {
    feld.writeValue('1975-03-10');
    expect([feld.tag(), feld.monat(), feld.jahr()]).toEqual(['10', '3', '1975']);
    expect(fehler()).toBeNull();
  });

  it('liefert ISO-Datum bei vollständiger Eingabe', () => {
    waehlen('3', '10', '1955');
    expect(wert).toBe('1955-10-03');
    expect(fehler()).toBeNull();
  });

  it('erkennt unvollständige Eingaben', () => {
    waehlen('3', '', '1955');
    expect(wert).toBe('');
    expect(datumFehlerText(fehler())).toContain('день, месяц и год');
  });

  it('erkennt den 30. Februar', () => {
    waehlen('30', '2', '2020');
    expect(fehler()).toEqual({ datumUngueltig: true });
  });

  it('erkennt Daten in der Zukunft', () => {
    waehlen('1', '1', String(new Date().getFullYear() + 1));
    expect(fehler()).toEqual({ datumInZukunft: true });
  });

  it('Februar hat im Schaltjahr 29 Tage, sonst 28', () => {
    waehlen('', '2', '2024');
    expect(feld.tage().length).toBe(29);
    feld.jahrEingegeben({ target: { value: '2023' } } as unknown as Event);
    expect(feld.tage().length).toBe(28);
  });

  it('leeren setzt alles zurück und ist gültig', () => {
    waehlen('3', '10', '1955');
    feld.leeren();
    expect(wert).toBe('');
    expect(fehler()).toBeNull();
  });
});
