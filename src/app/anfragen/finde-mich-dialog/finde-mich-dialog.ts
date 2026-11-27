import { Component, computed, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FamilyService } from '../../features/family-tree/family.service';
import { Person } from '../../features/family-tree/person.model';
import { initialen, lebensjahre } from '../../features/family-tree/person-utils';
import { normalisiereName } from '../../features/family-tree/regeln';
import { VerknuepfungService } from '../verknuepfung.service';
import { STATUS_TEXT } from '../anfrage.model';
import { fehlerText } from '../../fehler-text';

/** Neuer Benutzer sucht sich im Baum ("Это я") oder meldet sich beim Admin ("Меня нет в дереве"). */
@Component({
  selector: 'app-finde-mich-dialog',
  imports: [DatePipe],
  templateUrl: './finde-mich-dialog.html',
  styleUrl: './finde-mich-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class FindeMichDialog {
  protected readonly family = inject(FamilyService);
  protected readonly verknuepfung = inject(VerknuepfungService);
  protected readonly initialen = initialen;
  protected readonly statusText = STATUS_TEXT;

  readonly geschlossen = output<void>();
  /** Person im Baum zeigen */
  readonly zeigen = output<string>();

  readonly suche = signal('');
  readonly nachricht = signal('');
  readonly beschaeftigt = signal(false);
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);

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

  /** "Сын/дочь: Rustam, Malika" – hilft bei gleichen Namen */
  eltern(p: Person): string {
    const namen = p.elternIds.map(id => this.family.finde(id)?.vorname).filter(Boolean);
    if (!namen.length) return '';
    return `${p.geschlecht === 'maennlich' ? 'сын' : 'дочь'}: ${namen.join(', ')}`;
  }

  /** "* 2005 · сын: Rustam, Malika" */
  unterzeile(p: Person): string {
    return [lebensjahre(p), this.eltern(p)].filter(Boolean).join(' · ') || '—';
  }

  async dasBinIch(p: Person): Promise<void> {
    if (!confirm(`Отправить администратору запрос: «Это я — ${p.vorname} ${p.nachname}»?\n\nПосле подтверждения вы сможете изменять свои данные.`)) return;
    await this.ausfuehren(async () => {
      const a = await this.verknuepfung.dasBinIch(p.id);
      return a.status === 'bestaetigt'
        ? 'Готово: вы связаны с этим человеком.'
        : 'Запрос отправлен. Администратор скоро его проверит.';
    });
  }

  async nachrichtSenden(): Promise<void> {
    await this.ausfuehren(async () => {
      await this.verknuepfung.nichtImBaum(this.nachricht());
      this.nachricht.set('');
      return 'Сообщение отправлено. Когда администратор добавит вас в дерево, найдите себя здесь.';
    });
  }

  async zurueckziehen(id: number): Promise<void> {
    if (!confirm('Отозвать этот запрос?')) return;
    await this.ausfuehren(async () => {
      await this.verknuepfung.zurueckziehen(id);
      return 'Запрос отозван';
    });
  }

  private async ausfuehren(aktion: () => Promise<string>): Promise<void> {
    this.beschaeftigt.set(true);
    this.meldung.set(undefined);
    try {
      this.meldung.set({ text: await aktion() });
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не получилось'), fehler: true });
    } finally {
      this.beschaeftigt.set(false);
    }
  }
}
