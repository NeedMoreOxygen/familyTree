import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FamilyService } from '../../features/family-tree/family.service';
import { Person } from '../../features/family-tree/person.model';
import { initialen, lebensjahre } from '../../features/family-tree/person-utils';
import { normalisiereName } from '../../features/family-tree/regeln';

/** Admin wählt eine Person im Baum aus (z.B. um einen Benutzer direkt zu verknüpfen). */
@Component({
  selector: 'app-person-auswahl-dialog',
  templateUrl: './person-auswahl-dialog.html',
  styleUrl: './person-auswahl-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class PersonAuswahlDialog {
  protected readonly family = inject(FamilyService);
  protected readonly initialen = initialen;

  /** Für wen wird gewählt (Überschrift) */
  readonly fuer = input.required<string>();
  /** Aktuell verknüpfte Person dieses Benutzers */
  readonly aktuell = input<string | undefined>(undefined);
  /** Personen, die schon anderen Benutzern gehören: personId -> Benutzername */
  readonly vergeben = input<Map<string, string>>(new Map());

  readonly gewaehlt = output<Person>();
  readonly geschlossen = output<void>();

  readonly suche = signal('');

  readonly treffer = computed(() => {
    const woerter = normalisiereName(this.suche()).split(' ').filter(Boolean);
    return this.family.personen()
      .filter(p => {
        if (!woerter.length) return true;
        const teile = normalisiereName(`${p.vorname} ${p.nachname}`).split(/[\s-]+/);
        return woerter.every(w => teile.some(t => t.startsWith(w)));
      })
      .sort((a, b) => a.vorname.localeCompare(b.vorname));
  });

  unterzeile(p: Person): string {
    const eltern = p.elternIds.map(id => this.family.finde(id)?.vorname).filter(Boolean);
    const wer = eltern.length ? `${p.geschlecht === 'maennlich' ? 'сын' : 'дочь'}: ${eltern.join(', ')}` : '';
    return [lebensjahre(p), wer].filter(Boolean).join(' · ') || '—';
  }
}
