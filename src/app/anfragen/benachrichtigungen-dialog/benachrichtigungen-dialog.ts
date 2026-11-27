import { Component, OnInit, computed, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AnfragenService } from '../anfragen.service';
import { Anfrage, STATUS_TEXT } from '../anfrage.model';
import { fehlerText } from '../../fehler-text';
import { AuthService } from '../../auth/auth.service';
import { MeldungenService, VORSCHAU_TAGE } from '../meldungen.service';

/**
 * Benachrichtigungen:
 *  - "События" (alle Benutzer): Geburtstage, Gedenktage, Antworten auf eigene Anfragen
 *  - "Запросы" (nur Admin): Anfragen bestätigen, ablehnen oder als erledigt markieren
 */
@Component({
  selector: 'app-benachrichtigungen-dialog',
  imports: [DatePipe],
  templateUrl: './benachrichtigungen-dialog.html',
  styleUrl: './benachrichtigungen-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class BenachrichtigungenDialog implements OnInit {
  private readonly service = inject(AnfragenService);
  protected readonly auth = inject(AuthService);
  protected readonly meldungen = inject(MeldungenService);
  protected readonly statusText = STATUS_TEXT;
  protected readonly vorschauTage = VORSCHAU_TAGE;

  readonly reiter = signal<'ereignisse' | 'anfragen'>('ereignisse');
  /** Beim Öffnen ungelesene Meldungen – bleiben hervorgehoben, obwohl sie sofort als gelesen gelten */
  readonly neu = signal<Set<string>>(new Set());

  readonly geschlossen = output<void>();
  /** Person im Baum zeigen */
  readonly zeigen = output<string>();

  readonly alle = signal<Anfrage[]>([]);
  readonly nurOffene = signal(true);
  readonly beschaeftigt = signal(false);
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);

  readonly angezeigt = computed(() => this.nurOffene() ? this.alle().filter(a => a.status === 'offen') : this.alle());
  readonly anzahlOffen = computed(() => this.alle().filter(a => a.status === 'offen').length);

  ngOnInit(): void {
    this.neu.set(new Set(this.meldungen.meldungen().filter(m => this.meldungen.istNeu(m.id)).map(m => m.id)));
    this.meldungen.alleGelesen();
    if (this.auth.istAdmin()) {
      // Admin mit offenen Anfragen landet direkt bei den Anfragen
      if (this.service.offen() > 0) this.reiter.set('anfragen');
      void this.laden();
    }
  }

  symbol(art: string): string {
    return ({ 'geburtstag': '🎂', 'gedenktag': '🕯', 'antwort-ok': '✓', 'antwort-nein': '✕' } as Record<string, string>)[art] ?? '•';
  }

  async bestaetigen(a: Anfrage): Promise<void> {
    if (!confirm(`Подтвердить, что пользователь «${a.anzeigename}» — это ${a.personName}?\n\nПосле этого он сможет изменять свои данные (кроме даты рождения, пола и даты смерти).`)) return;
    await this.ausfuehren(async () => {
      await this.service.bestaetigen(a.id);
      return `Подтверждено: ${a.anzeigename} = ${a.personName}`;
    });
  }

  async ablehnen(a: Anfrage): Promise<void> {
    const grund = prompt('Причина отказа (её увидит пользователь, можно оставить пустым):', '');
    if (grund === null) return;
    await this.ausfuehren(async () => {
      await this.service.ablehnen(a.id, grund);
      return `Запрос от ${a.anzeigename} отклонён`;
    });
  }

  async erledigt(a: Anfrage): Promise<void> {
    const antwort = prompt('Ответ пользователю (например: «Добавил вас, найдите себя в дереве»):', 'Добавил вас в дерево — найдите себя и нажмите «Это я».');
    if (antwort === null) return;
    await this.ausfuehren(async () => {
      await this.service.erledigt(a.id, antwort);
      return `Отмечено как выполненное`;
    });
  }

  private async laden(): Promise<void> {
    try {
      this.alle.set(await this.service.liste());
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось загрузить уведомления'), fehler: true });
    }
  }

  private async ausfuehren(aktion: () => Promise<string>): Promise<void> {
    this.beschaeftigt.set(true);
    this.meldung.set(undefined);
    try {
      this.meldung.set({ text: await aktion() });
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Ошибка'), fehler: true });
    } finally {
      await this.laden();
      this.beschaeftigt.set(false);
    }
  }
}
