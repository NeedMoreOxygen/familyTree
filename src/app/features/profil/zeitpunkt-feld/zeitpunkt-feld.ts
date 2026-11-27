import { Component, computed, model } from '@angular/core';

const MONATE = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** Zeitpunkt als 'JJJJ' oder 'JJJJ-MM' – Monat optional, Jahr zum Eintippen. */
@Component({
  selector: 'app-zeitpunkt-feld',
  template: `
    <span class="zeit">
      <select [value]="monat()" (change)="setzen($any($event.target).value, jahr())" aria-label="Месяц">
        <option value="">мес.</option>
        @for (m of monate; track $index) {
          <option [value]="pad($index + 1)" [selected]="monat() === pad($index + 1)">{{ m }}</option>
        }
      </select>
      <input type="text" inputmode="numeric" maxlength="4" placeholder="год" [value]="jahr()" aria-label="Год"
             (input)="setzen(monat(), $any($event.target).value)" />
    </span>
  `,
  styles: `
    .zeit { display: inline-flex; gap: 4px; }
    select, input { font: inherit; font-size: 0.9rem; padding: 7px 6px; border: 1px solid #d6c4a5; border-radius: 8px; background: #fff; color: #4a3b2a; }
    select { width: 72px; }
    input { width: 62px; text-align: center; }
    select:focus, input:focus { outline: 2px solid #c9a97a; outline-offset: 0; }
  `,
})
export class ZeitpunktFeld {
  readonly wert = model<string | undefined>(undefined);
  protected readonly monate = MONATE;

  // Auch Zwischenstände beim Tippen ("19", "-05") korrekt anzeigen
  readonly jahr = computed(() => this.wert()?.match(/^\d{0,4}/)?.[0] ?? '');
  readonly monat = computed(() => this.wert()?.match(/-(\d{2})$/)?.[1] ?? '');

  pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  setzen(monat: string, jahr: string): void {
    const j = jahr.replace(/\D/g, '').slice(0, 4);
    // Unvollständige Angaben (Monat ohne Jahr, Jahr mit < 4 Ziffern) meldet die Prüfung beim Speichern
    const wert = monat ? `${j}-${monat}` : j;
    this.wert.set(wert || undefined);
  }
}
