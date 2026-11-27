import { Component, computed, forwardRef, input, signal } from '@angular/core';
import {
  AbstractControl, ControlValueAccessor, NG_VALIDATORS, NG_VALUE_ACCESSOR, ValidationErrors, Validator,
} from '@angular/forms';

const MONATE = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
                'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MIN_JAHR = 1000;

/**
 * Datumseingabe aus drei Teilen: Tag (Auswahl), Monat (Auswahl), Jahr (Eingabe).
 * Wert im Formular: 'JJJJ-MM-TT' oder '' (leer). Halb ausgefüllte oder unmögliche Daten sind ungültig.
 */
@Component({
  selector: 'app-datum-feld',
  templateUrl: './datum-feld.html',
  styleUrl: './datum-feld.css',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DatumFeld), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => DatumFeld), multi: true },
  ],
})
export class DatumFeld implements ControlValueAccessor, Validator {
  /** Beschriftung für Screenreader, z.B. "Дата рождения". */
  readonly bezeichnung = input('Дата');

  protected readonly monate = MONATE;
  readonly tag = signal('');
  readonly monat = signal('');
  readonly jahr = signal('');
  readonly gesperrt = signal(false);

  /** Anzahl Tage im gewählten Monat (31, solange Monat/Jahr unbekannt). */
  readonly tage = computed(() => {
    const m = Number(this.monat());
    const j = /^\d{4}$/.test(this.jahr()) ? Number(this.jahr()) : 2000; // 2000 = Schaltjahr
    const anzahl = m ? new Date(j, m, 0).getDate() : 31;
    return Array.from({ length: anzahl }, (_, i) => i + 1);
  });

  readonly ausgefuellt = computed(() => !!(this.tag() || this.monat() || this.jahr()));

  private onChange: (wert: string) => void = () => {};
  private onTouched: () => void = () => {};

  // ----- Eingaben -----
  tagGewaehlt(e: Event): void { this.tag.set((e.target as HTMLSelectElement).value); this.melden(); }
  monatGewaehlt(e: Event): void { this.monat.set((e.target as HTMLSelectElement).value); this.melden(); }

  jahrEingegeben(e: Event): void {
    const feld = e.target as HTMLInputElement;
    const nurZiffern = feld.value.replace(/\D/g, '').slice(0, 4);
    if (feld.value !== nurZiffern) feld.value = nurZiffern;
    this.jahr.set(nurZiffern);
    this.melden();
  }

  leeren(): void {
    this.tag.set('');
    this.monat.set('');
    this.jahr.set('');
    this.melden();
  }

  beruehrt(): void { this.onTouched(); }

  // ----- ControlValueAccessor -----
  writeValue(wert: string | null | undefined): void {
    const [j = '', m = '', t = ''] = /^\d{4}-\d{2}-\d{2}$/.test(wert ?? '') ? wert!.split('-') : [];
    this.jahr.set(j);
    this.monat.set(m ? String(Number(m)) : '');
    this.tag.set(t ? String(Number(t)) : '');
  }
  registerOnChange(fn: (wert: string) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(gesperrt: boolean): void { this.gesperrt.set(gesperrt); }

  // ----- Validator -----
  validate(_control: AbstractControl): ValidationErrors | null {
    return this.fehler();
  }

  private fehler(): ValidationErrors | null {
    const [t, m, j] = [this.tag(), this.monat(), this.jahr()];
    if (!t && !m && !j) return null;
    if (!t || !m || !j) return { datumUnvollstaendig: true };
    const jahr = Number(j);
    if (j.length !== 4 || jahr < MIN_JAHR) return { jahrUngueltig: true };
    if (Number(t) > new Date(jahr, Number(m), 0).getDate()) return { datumUngueltig: true };
    if (this.iso() > heute()) return { datumInZukunft: true };
    return null;
  }

  private iso(): string {
    return `${this.jahr()}-${this.monat().padStart(2, '0')}-${this.tag().padStart(2, '0')}`;
  }

  private melden(): void {
    this.onChange(this.ausgefuellt() && !this.fehler() ? this.iso() : '');
  }
}

function heute(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Fehlermeldung zu den Fehlern des Datumsfelds (für das Formular). */
export function datumFehlerText(fehler: ValidationErrors | null | undefined): string {
  if (!fehler) return '';
  if (fehler['datumUnvollstaendig']) return 'Укажите день, месяц и год';
  if (fehler['jahrUngueltig']) return 'Год должен состоять из 4 цифр';
  if (fehler['datumUngueltig']) return 'В этом месяце нет такого дня';
  if (fehler['datumInZukunft']) return 'Дата не может быть в будущем';
  return '';
}
