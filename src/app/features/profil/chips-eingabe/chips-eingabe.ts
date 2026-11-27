import { Component, input, model, signal } from '@angular/core';

/** Liste kurzer Einträge (Hobbys, Sprachen, Länder …): Tippen + Enter fügt hinzu, × entfernt. */
@Component({
  selector: 'app-chips-eingabe',
  template: `
    <div class="chips" (click)="feld.focus()">
      @for (w of werte(); track w; let i = $index) {
        <span class="chip">{{ w }}
          <button type="button" (click)="entfernen(i); $event.stopPropagation()" [attr.aria-label]="'Удалить ' + w">×</button>
        </span>
      }
      <input #feld enterkeyhint="enter" [placeholder]="werte().length ? '' : platzhalter()" [value]="text()" maxlength="200"
             [attr.aria-label]="platzhalter()"
             (input)="text.set(feld.value)" (keydown)="taste($event)" (blur)="uebernehmen()" />
    </div>
    <small class="tipp">Введите и нажмите Enter</small>
  `,
  styles: `
    :host { display: block; min-width: 0; max-width: 100%; }
    .chips {
      display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
      box-sizing: border-box; width: 100%; max-width: 100%; min-height: 44px; padding: 5px 8px; border: 1px solid #d6c4a5; border-radius: 8px; background: #fff; cursor: text;
    }
    .chips:focus-within { outline: 2px solid #c9a97a; }
    .chip {
      display: inline-flex; align-items: center; gap: 4px;
      max-width: 100%; overflow-wrap: anywhere;
      padding: 2px 4px 2px 10px; border-radius: 12px; background: #f5eee1; font-size: 0.88rem;
    }
    .chip button { flex-shrink: 0; width: 26px; height: 26px; border: none; border-radius: 50%; background: transparent; color: #8a7458; cursor: pointer; font-size: 1rem; line-height: 1; }
    .chip button:hover { background: #e8dcc6; }
    input { flex: 1 1 120px; min-width: 80px; width: 100%; border: none; outline: none; font: inherit; padding: 4px; background: transparent; }
    .tipp { display: block; margin-top: 2px; font-size: 0.72rem; color: #a5927a; }
  `,
})
export class ChipsEingabe {
  readonly werte = model<string[]>([]);
  readonly platzhalter = input('');
  readonly text = signal('');

  taste(e: KeyboardEvent): void {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      this.uebernehmen();
    } else if (e.key === 'Backspace' && !this.text() && this.werte().length) {
      this.entfernen(this.werte().length - 1);
    }
  }

  uebernehmen(): void {
    const t = this.text().trim();
    if (t && !this.werte().includes(t)) this.werte.set([...this.werte(), t]);
    this.text.set('');
  }

  entfernen(i: number): void {
    this.werte.set(this.werte().filter((_, j) => j !== i));
  }
}
