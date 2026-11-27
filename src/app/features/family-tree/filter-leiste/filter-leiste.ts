import { Component, inject, signal } from '@angular/core';
import { FilterService } from '../filter.service';

@Component({
  selector: 'app-filter-leiste',
  templateUrl: './filter-leiste.html',
  styleUrl: './filter-leiste.css',
})
export class FilterLeiste {
  protected readonly filter = inject(FilterService);
  /** Weitere Filter (Geburtsjahr, Familienzweig) auf-/zuklappen – nur auf größeren Bildschirmen */
  protected readonly mehrOffen = signal(false);

  text(e: Event): string {
    return (e.target as HTMLInputElement | HTMLSelectElement).value;
  }

  /** Leeres Feld = kein Filter; sonst vierstellige Jahreszahl. */
  jahr(e: Event): number | undefined {
    const wert = (e.target as HTMLInputElement).value.trim();
    return /^\d{4}$/.test(wert) ? Number(wert) : undefined;
  }
}
