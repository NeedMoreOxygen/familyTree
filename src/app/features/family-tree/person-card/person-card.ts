import { Component, computed, inject, input, output } from '@angular/core';
import { FamilyService } from '../family.service';
import { FilterService } from '../filter.service';
import { Person } from '../person.model';
import { alter, initialen, istVerstorben, jahreWort, lebensjahre } from '../person-utils';
import { Lorbeer } from '../lorbeer/lorbeer';
import { berufSymbol } from '../berufe';
import { VerknuepfungService } from '../../../anfragen/verknuepfung.service';

@Component({
  selector: 'app-person-card',
  imports: [Lorbeer],
  templateUrl: './person-card.html',
  styleUrl: './person-card.css',
  host: {
    // Für Navigation/Zoom/Linien: Karte im DOM wiederfinden
    '[attr.data-person-id]': 'person().id',
    '[attr.data-generation]': 'generation()',
    '[class.treffer]': 'treffer() === true',
    '[class.gedimmt]': 'treffer() === false',
    '[class.ich]': 'istIch()',
  },
})
export class PersonCard {
  private readonly family = inject(FamilyService);
  private readonly filter = inject(FilterService);
  private readonly verknuepfung = inject(VerknuepfungService);

  readonly person = input.required<Person>();
  /** Nummer unter den Geschwistern (1, 2, 3 … von links nach rechts) */
  readonly nummer = input<number>();
  readonly gewaehlt = output<Person>();

  readonly initialen = computed(() => initialen(this.person()));
  /** Symbol des Berufs (oben rechts), z.B. 💻 für Программист */
  readonly berufSymbol = computed(() => berufSymbol(this.person().beruf));
  readonly verstorben = computed(() => istVerstorben(this.person()));
  /** Alter heute bzw. erreichtes Alter bei Verstorbenen */
  readonly alter = computed(() => alter(this.person()));
  /** z.B. "48 лет"; bei Verstorbenen das erreichte Alter */
  readonly alterText = computed(() => {
    const a = this.alter();
    return a === undefined ? '' : `${a} ${jahreWort(a)}`;
  });
  readonly generation = computed(() => this.family.generationen().get(this.person().id));
  readonly treffer = computed(() => this.filter.istTreffer(this.person().id));
  /** Karte des angemeldeten Benutzers selbst */
  readonly istIch = computed(() => this.verknuepfung.personId() === this.person().id);
  readonly aktiv = computed(() => this.family.ausgewaehltId() === this.person().id);

  readonly tooltip = computed(() => {
    const p = this.person();
    const jahre = lebensjahre(p);
    return `${p.vorname} ${p.nachname}`.trim() + (jahre ? ` (${jahre})` : '') + (p.beruf ? ` · ${p.beruf}` : '');
  });
}
